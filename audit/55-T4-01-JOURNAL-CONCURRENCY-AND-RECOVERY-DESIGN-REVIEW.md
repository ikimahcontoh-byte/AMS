# T4-01 Journal Concurrency and Recovery Design Review

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review`  
**Scope:** Strict read-only source/design review. No application code, Sheets, Drive, Properties, Cache, deployment, or staging resource was changed.

## 1. Executive conclusion

The safest first implementation model is **one shared ScriptLock around the complete payment-operation coordinator**, not a collection of per-transaction locks and not independent locks in individual helpers. The lock must cover identity lookup, fingerprint comparison, immutable plan creation, journal transitions, all business writes, read-back verification, and the terminal commit record.

This is deliberately conservative. Apps Script exposes script-, document-, and user-scoped locks; it does not expose a named lock keyed by operation ID, transaction number, or customer ID. A ScriptLock serializes all cooperating executions of this script, regardless of user identity. It does not protect callers that bypass the coordinator, other Apps Script projects, manual edits, or external writers. Google documents these scope and acquisition semantics in the [LockService reference](https://developers.google.com/apps-script/reference/lock/lock-service.html) and [Lock reference](https://developers.google.com/apps-script/reference/lock/lock).

**No T4 coordinator or journal implementation is authorized by this review.** The owner decisions, storage/resource decision, and runtime/fault-injection gates in documents #51–#54 remain prerequisites.

## 2. Current source evidence

### 2.1 Web API currently has a broad script-lock boundary

In `Api.gs`, the mutating dispatcher obtains `LockService.getScriptLock()` and calls `waitLock(25000)` before entering the main action dispatcher. Payment create, revise, cancel, and cash-reconcile API routes execute inside that protected section. Read-only fast paths, including `reconcileTransactions`, are deliberately handled before this lock because the diagnostic acquires its own ScriptLock.

Implications:
- A coordinator called from these API routes must **reuse the already-held boundary**; it must not blindly acquire a second lock in a nested helper.
- Moving a payment route outside the outer lock without replacing the boundary would create a concurrency hole.
- The 25-second wait can produce a retryable response. A retryable transport response is not proof that the previous execution did not begin or partially write.

Source locations at this reviewed head: `Api.gs` around lines 194–201 and 237–250; payment routes around lines 336–355 and 382–400.

### 2.2 Spreadsheet menu payment paths acquire their own ScriptLock

`Code.gs` menu handlers acquire ScriptLock with `tryLock(10000)` before calling the mutation functions:
- `dialogPembayaran` → `prosesPembayaran` (around lines 2493–2510).
- `dialogRevisiPembayaran` → `batalkanPembayaran` (around lines 2542–2559).

The menu's lock is held by the caller while the underlying helper executes. A future coordinator therefore needs an explicit **lock ownership/call-path contract**: API dispatcher owns the lock; menu entrypoint owns the lock; internal mutation helpers must not independently reacquire it. Approval calls made inside the API dispatcher inherit that outer boundary. Any additional direct/internal caller discovered later must be classified and routed through the same contract.

### 2.3 Existing pending recovery is not a complete journal

`simpanPendingTransaksiT4_` stores a JSON intent in ScriptProperties under a key derived from transaction number. `selesaikanPendingTransaksiT4_` then updates payment/customer/meter/archive/history targets, flushes, and later clears the pending marker in the caller. In the reviewed helper:
- the payment sheet is optional and the first matching row is updated;
- archive synchronization's boolean result is not checked;
- there is no complete read-back manifest for every required target before the pending marker is removed;
- the key is transaction-scoped, not a generic operation ID plus immutable fingerprint.

This is evidence for the existing T4 recovery gaps already recorded in #46, #50, and #52. It is not a reason to patch this helper in isolation.

Source locations: `Code.gs` around lines 1390–1490.

## 3. Concurrency model: serialize first, optimize only with proof

### 3.1 Why per-operation/per-transaction lock keys are not available

The documented Apps Script LockService API offers:
- ScriptLock: one cooperating critical section for the script, across users.
- DocumentLock: one critical section per containing document; may be null outside a containing-document context such as a standalone script or web app.
- UserLock: one critical section per current user.

There is no documented `getLock(key)` or compare-and-swap lock primitive for arbitrary keys. A design that says “lock only transaction TRX-…” would therefore need an additional coordination mechanism and proof of its atomicity; it cannot be implemented merely by passing a transaction key to LockService.

**Recommendation:** retain a single ScriptLock for the first safe coordinator. It is less concurrent, but easier to reason about across API, menu, and approval entrypoints. Do not introduce sharded locks until there is a tested lock registry/lease protocol and a demonstrated need.

### 3.2 Required lock scope

The same critical section must include:

1. Validate operation envelope shape and authenticated actor.
2. Read journal state by operation ID.
3. Compare the stored fingerprint and versions with the incoming envelope.
4. If new, validate business preconditions and resolve unique target references.
5. Persist the immutable accepted intent and prepared absolute-write plan.
6. Persist APPLYING/VERIFYING transitions and apply the planned writes.
7. Read back every required target and compare exact expected values.
8. Persist COMMITTED only after all required read-backs pass.
9. Flush spreadsheet writes before releasing the lock.

Do not release the lock between journal lookup and reservation: two simultaneous requests with the same new operation ID could otherwise both conclude that it is absent and both prepare/apply. Do not release between a journal transition and its corresponding write unless the recovery protocol explicitly models that interruption window and can safely resolve it.

Google's Lock documentation specifically says a lock is not acquired until `tryLock` or `waitLock` is called, describes timeout behavior, and recommends `SpreadsheetApp.flush()` before releasing a lock when working with a spreadsheet.

### 3.3 Lock timeout behavior

- If lock acquisition fails before the coordinator starts, return a clearly retryable “not admitted” result. Do not write a journal record or claim that the operation was accepted.
- If a request times out at the client after the server acquired the lock, the client must retry with the **same immutable operation ID and fingerprint**. It must not mint a new ID for the same user intent.
- If the server catches an error after PREPARED/APPLYING, keep a recoverable nonterminal record; do not convert uncertainty into a success or a safe-to-replay claim.
- If the execution terminates unexpectedly, the lock is automatically released when the script terminates, but the journal state and sheet writes may be at different points. The next request/recovery runner must inspect and reconcile the recorded phase under the same ScriptLock.

LockService is a mutual-exclusion mechanism, not a transaction manager or durable write-ahead log.

## 4. Race and failure matrix

| Scenario | Required serialized outcome | Unsafe behavior to prevent |
|---|---|---|
| Same operation ID + same fingerprint, concurrent | First request reserves; second waits, then returns stored committed result or resumes the same immutable plan | Both create/apply independently |
| Same operation ID + different fingerprint | First reservation wins; second returns conflict without mutation | “Last request wins” or payload overwrite |
| Different operation IDs + same transaction number | Second request re-reads transaction state after first completes; business precondition decides reject/manual review | Both revise/cancel based on stale snapshot |
| Different transactions + same customer | Serialize customer balance derivation/write; second computes only after first committed state is visible | Lost update to customer balance/status |
| Approval request + browser payment operation | Same coordinator lock; approval ID link is immutable and distinct from operation ID | Approval replay creates a second payment mutation |
| Menu + API call for same transaction | Both entrypoints use the same coordinator and ScriptLock boundary | Menu direct call bypasses idempotency journal |
| Lock acquisition timeout | No operation admission; same envelope may be retried | New operation ID generated after timeout |
| Crash after PREPARED, before business writes | Recovery resumes the exact persisted absolute plan after precondition checks | Recompute amount/balance from changed live state |
| Crash between two target writes | Record remains nonterminal; recovery verifies each target and continues only when state is unambiguous | Mark COMMITTED based on a partial write |
| Crash after all writes, before COMMITTED | Recovery verifies the complete target manifest, then commits | Reapply relative/delta writes |
| Journal write fails | Stop before business writes if PREPARED was not durably recorded; if persistence outcome is ambiguous, require read-back/manual review | Continue “best effort” without durable identity |
| Archive has duplicate/missing matching rows | Do not choose first match; stop in MANUAL_REVIEW until canonical target uniqueness is resolved | Update one of multiple duplicate archive rows and report success |
| External/manual Sheet edit during or after operation | ScriptLock only coordinates cooperating script callers; detect stale preconditions/read-back mismatch and require review | Assume LockService excludes human edits or other projects |

## 5. Storage options compared

### Option A — ScriptProperties-only journal

**Advantages**
- Simple to access from Apps Script and independent of spreadsheet row layout.
- A compact state record can be read/written while the ScriptLock is held.
- Does not add a visible spreadsheet tab.

**Hard limits and risks**
- Google currently documents a 9 KB maximum per property value and 500 KB total per property store; quotas can change. See [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).
- A complete immutable plan containing multiple target before/after values, row references, and verification evidence may exceed one value limit.
- A permanent operation history can exhaust the total store unless retention/compaction is designed and audited.
- Multiple property writes plus Sheets writes are not a cross-service atomic transaction.
- The existing transaction-keyed pending marker is not equivalent to a complete operation journal.

**Assessment:** unsuitable as the assumed durable store for full plans/history without measured size budgets, retention policy, and failure tests. A small index or compact pointer may be possible, but that does not solve cross-store consistency.

### Option B — Dedicated journal sheet

**Advantages**
- Inspectable by authorized operators; can retain lifecycle history and structured target manifests.
- More suitable than a single property value for larger plans and audit evidence.
- Can be backed up with the spreadsheet using the existing operational processes, subject to verification.

**Risks**
- A sheet row is not automatically a unique-key constraint or a transactionally isolated record.
- Every lookup/insert/update must occur under the shared ScriptLock; duplicate operation IDs still need explicit detection.
- A journal row and business-sheet writes are separate spreadsheet operations; partial writes and abrupt termination remain possible.
- Schema, permissions, backup, retention, repair, and capacity policies must be specified. Creating the tab is a schema/resource change and requires explicit staging approval.

**Assessment:** best candidate for an inspectable durable journal if the owner approves a new staging-only sheet and its schema. Still not ACID; correctness comes from lock discipline, immutable plans, explicit phases, read-back, and recovery tests.

### Option C — Hybrid (Properties index + journal sheet)

**Advantages**
- A compact property index may speed up operation-ID lookup while the sheet stores full records.
- Could help locate recent/nonterminal records without scanning a large journal.

**Risks**
- Two stores create another consistency boundary: index write succeeds while sheet write fails, or vice versa.
- Rebuild/reconciliation of the index becomes mandatory.
- Quota, retention, and failure handling become more complex, not less.

**Assessment:** do not select for the first implementation. Introduce only after profiling proves the sheet lookup is inadequate and rebuild/recovery behavior is tested.

### Storage recommendation

Prefer evaluating a **dedicated staging journal sheet** as the initial candidate because plans and lifecycle evidence need inspection and may exceed Properties value limits. This is a recommendation for a future owner decision, **not permission to create the sheet or change schema**. Do not combine it with ScriptProperties until a concrete index-rebuild protocol is justified.

## 6. Journal protocol invariants

The future implementation must enforce all of the following:

- Operation ID, business transaction number, approval request ID, offline queue item ID, and transport request ID remain separate identities.
- Same operation ID + same fingerprint returns the stored result or resumes the same immutable plan; same ID + different fingerprint is a conflict.
- A prepared plan contains absolute target values, unique target references, preconditions, required/optional designation, and exact expected read-back values. It must not contain “increment balance by X” as the recovery instruction.
- Resolve and validate archive uniqueness before PREPARED. Existing archive helper behavior that updates first matching rows is insufficient as a canonical target resolver.
- The journal record is retained until every required target is verified and COMMITTED is durably recorded.
- An ambiguous target state becomes MANUAL_REVIEW; never guess whether a write occurred.
- Legacy pending markers and legacy offline queue items without a canonical operation identity are not auto-converted or auto-replayed.
- UI/offline queue must distinguish accepted/queued, committed, conflict, and manual-review states. Optimistic UI state must not be mistaken for server commit.
- All mutation entrypoints must converge on the same coordinator. API-only integration is incomplete while Spreadsheet menu and approval paths bypass it.

## 7. Implementation gates and test plan

Before source implementation:
1. Close owner decisions B-01–B-10 and record any accepted exceptions.
2. Approve staging-only journal storage, schema, access policy, backup, retention, and quota budget.
3. Verify staging spreadsheet, Drive, ScriptProperties, Cache, and deployment identity are isolated from production.
4. Finalize a complete call graph and ensure no payment mutation entrypoint bypasses the coordinator.
5. Define deterministic recovery behavior for every journal phase and every target in the write manifest.

Required tests in a disposable staging project/sheet:
- Barrier-based simultaneous duplicate operation ID requests.
- Same operation ID with altered fingerprint.
- Two operation IDs targeting the same transaction.
- Two payments changing the same customer balance.
- API vs menu vs approval concurrency.
- Forced interruption after each journal transition and each target write.
- Journal read/write failure, quota/size boundary, and lock timeout.
- Missing/duplicate payment and archive target rows.
- Stale precondition and external edit during recovery.
- Read-back mismatch and retry after client timeout.
- Legacy pending marker and legacy offline queue quarantine.
- TypeScript/GAS canonical envelope parity and browser/offline queue persistence.

Run the fault matrix only against a disposable staging project with verified isolated resources. Do not use production Sheets, Drive folders, Properties, Cache, or deployment.

## 8. Scope and evidence limits

This document is a source/design review of the PR #16 head. It did not execute Apps Script, create a journal sheet, inspect live Properties/Cache, mutate a spreadsheet, inject faults, run browser/Android tests, or deploy anything. LockService and quota behavior are described from current official Google documentation; actual behavior under this project's deployment identity and workload still requires staging verification.

## 9. References

- Google Apps Script [LockService](https://developers.google.com/apps-script/reference/lock/lock-service.html)
- Google Apps Script [Lock](https://developers.google.com/apps-script/reference/lock/lock)
- Google Apps Script [Quotas and limitations](https://developers.google.com/apps-script/guides/services/quotas)
- PR #16 source: `Api.gs`, `Code.gs` at the reviewed branch head.
- Prior project evidence: `audit/46-T4-01-PENDING-COMPLETION-READBACK-GAP.md`, `audit/47-T4-01-OPERATION-JOURNAL-RECOVERY-ARCHITECTURE.md`, `audit/48-T4-01-COORDINATOR-ENTRYPOINT-AND-ALLOWLIST-MAP.md`, `audit/49-T4-01-REPOSITORY-WIDE-MUTATION-CALLSITE-AUDIT.md`, `audit/50-T4-01-LEGACY-RETRY-IDENTITY-FINDINGS.md`, `audit/51-T4-01-COORDINATOR-CONTRACT-DECISION-CLOSURE.md`, `audit/52-T4-01-CONTRACT-TO-SOURCE-GAP-CHECK.md`, `audit/53-T4-01-OWNER-DECISION-RECORD-AND-UNRESOLVED-EVIDENCE.md`, and `audit/54-T4-01-ARCHIVE-TARGET-AND-JOURNAL-STORAGE-CONSTRAINTS.md`.
