# T4-01 — Phase-by-Phase Recovery Decision Table

**Date:** 27 December 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Mode:** strict read-only source-backed design review.

> This document defines proposed recovery decisions for a future T4 coordinator. It does not implement them and does not authorize a journal sheet, schema change, Properties/Cache mutation, payment code change, staging data write, or deployment.

## 1. Executive decision

Recovery must be **evidence-driven, phase-aware, and fail-closed**. A status label by itself is not enough: every recovery decision must inspect the immutable operation record, its transition version, target manifest, and actual target read-back.

The coordinator must never:
- infer “nothing happened” from a timeout or exception;
- recalculate a financial delta from current mutable rows after PREPARED;
- append a second payment row merely because a previous append response was lost;
- choose the first matching transaction/archive row when duplicates exist;
- delete the recovery record before all required targets and the terminal journal state are verified.

The only automatic continuations proposed are those where the persisted plan and current target evidence prove a single safe next action. Any ambiguity routes to `MANUAL_REVIEW`.

## 2. Recovery decision table by journal state

| Stored state | Evidence to collect under the shared ScriptLock | Automatic action allowed? | Otherwise |
|---|---|---|---|
| No operation record | Search exact operation ID; validate envelope and operation ID uniqueness; check business target and legacy pending markers | Start a new operation only after all admission/precondition checks pass | If operation outcome may exist without its record, do not assume new; investigate matching business transaction/legacy state and use MANUAL_REVIEW |
| `RECEIVED` | Verify complete envelope, versions, fingerprint, authenticated actor and request provenance | Continue validation if no business write is possible from this state | Reject malformed/unauthorized request; record REJECTED if journal contract permits |
| `VALIDATED` | Reconfirm authorization; re-read source transaction/customer/period state; confirm no conflicting pending operation | Build and persist one immutable plan if preconditions still hold | Changed/missing/duplicate source or closed-period permission failure → REJECTED before side effects or CONFLICT/MANUAL_REVIEW if state changed ambiguously |
| `PREPARED` | Read back the complete persisted plan; verify plan digest/version, unique target references, and every source precondition | Transition to APPLYING and apply only absolute planned values | Plan unreadable, incomplete, duplicate target, or changed precondition → MANUAL_REVIEW |
| `APPLYING` | Inspect every target in manifest; classify as exact BEFORE, exact AFTER, or OTHER/AMBIGUOUS | Continue only if each target is either exact BEFORE or exact AFTER and the ordered plan can safely finish; never repeat a non-idempotent append | Any OTHER, duplicate, missing required target, conflicting edit, or unknown target identity → MANUAL_REVIEW |
| `VERIFYING` | Read back every required target and all operation invariants; inspect optional-target outcomes separately | If all required targets exactly match expected AFTER and optional policy is satisfied, persist COMMITTED | Any mismatch, duplicate, missing required target, or unavailable readback → MANUAL_REVIEW |
| `COMMITTED` | Verify terminal record and fingerprint/version match incoming request; optionally verify a bounded integrity sample/manifest according to retention policy | Return stored result only; no business writes | Terminal record corrupt or mismatched → MANUAL_REVIEW; do not reapply |
| `REJECTED` | Verify terminal reason and that no business write was admitted | Return stored rejection | If business writes are found, record is inconsistent → MANUAL_REVIEW |
| `CONFLICT` | Verify conflicting identity/fingerprint/version and whether either operation has side effects | Return conflict; no automatic mutation | Operator resolution only if business evidence can be reconciled |
| `MANUAL_REVIEW` | Gather journal, sheet, archive, audit and actor evidence; preserve immutable original plan | No automatic replay | Authorized operator records an explicit resolution with evidence; never silently reset to PREPARED |

**Important:** “Exact BEFORE” and “exact AFTER” require a canonical comparison of the full target identity and all fields owned by the operation, not a partial check of one amount/status cell. Fields outside the operation's ownership must not be overwritten.

## 3. Transition-write ambiguity protocol

Every journal transition has its own uncertain-write window. For example, a write of `APPLYING` may succeed even if the caller receives an exception. Therefore the caller must not decide based only on the return/exception.

Proposed transition procedure:

1. Under ScriptLock, read the current record and expected lifecycle version.
2. Validate the allowed state transition and expected prior version.
3. Write the complete next record with incremented version and transition evidence.
4. Flush where spreadsheet-backed storage is used.
5. Read the record back by exact operation ID.
6. Compare operation ID, fingerprint, lifecycle version, state, plan digest and transition evidence.
7. Only after exact read-back may the coordinator begin the next business side effect.

If the write or read-back outcome is ambiguous:
- re-read the journal under the same lock;
- if exact next state is present, continue from that state;
- if exact prior state is present and it is provable no business write followed, retry only the journal transition;
- if neither state can be proven, or multiple records match, stop in MANUAL_REVIEW.

A monotonic transition version helps detect stale/duplicate transitions but is not a substitute for unique operation ID enforcement or a database compare-and-swap primitive. The chosen storage mechanism must be tested for concurrent read/write behavior.

## 4. Target classification and action rules

For each target in the immutable plan, recovery classifies current data as:

- **BEFORE:** full owned-field projection equals the recorded pre-state and the target identity is unique.
- **AFTER:** full owned-field projection equals the recorded expected post-state and the target identity is unique.
- **OTHER:** target exists uniquely but owned fields match neither BEFORE nor AFTER.
- **MISSING:** required target cannot be found.
- **DUPLICATE:** more than one row/sheet satisfies the target identity.
- **UNREADABLE:** service/readback failure prevents classification.

| Classification | Permitted response |
|---|---|
| BEFORE | Apply the exact absolute after-state only if the operation phase permits it and all preconditions remain valid |
| AFTER | Do not write that target again; record it as already applied and continue verification |
| OTHER | MANUAL_REVIEW |
| MISSING required target | MANUAL_REVIEW |
| MISSING optional target | Apply the explicitly approved optional-target policy; never silently ignore |
| DUPLICATE | MANUAL_REVIEW; do not select first match |
| UNREADABLE | Preserve state and retry read-only inspection within a bounded policy; then MANUAL_REVIEW |

Target matching must use a stable unique key plus expected cardinality. A row number alone is not a durable identity if rows can be inserted, sorted, or deleted. If row coordinates are part of a prepared plan, they must be paired with stable key and precondition checks.

## 5. Operation-specific recovery requirements

### 5.1 Payment creation

Current source behavior in `prosesPembayaran` appends to `RIWAYAT PEMBAYARAN`, optionally appends to `PEMBAYARAN`, updates `DATA PELANGGAN`, updates `INPUT METER`, then flushes. The legacy duplicate-`requestedNoTransaksi` path can update customer balance/status before comparing the incoming request intent to the existing transaction. This is already documented in #50 and #52.

A future coordinator must treat create as a special **multi-target insert/update operation**:

- Reserve one immutable business transaction ID in PREPARED; retries never generate another.
- Before first write, prove zero existing rows for that transaction ID in every required transaction ledger.
- Persist the exact planned row values for history and payment records, customer absolute balance/status, and meter status.
- For append targets, recovery must search by stable transaction ID and classify cardinality:
  - zero matching rows + phase/manifest proves write not attempted or all other evidence consistent → append the planned row once;
  - exactly one row matching full planned content → treat as AFTER;
  - exactly one row with different content → MANUAL_REVIEW;
  - more than one row → MANUAL_REVIEW.
- Do not rely on `getLastRow()+1` as identity and do not append again after a timeout without checking the transaction ID.
- Verify exact row uniqueness and content in every required ledger before updating customer/meter projections or marking COMMITTED.
- Customer balance must be an absolute prepared target derived from the validated source snapshot. If another operation has changed that customer's balance since preparation, stop and re-evaluate under a new operation only after the first is resolved; do not overwrite the intervening update.
- Preserve the existing business rule that the applied amount, not an invented cash-received value, is the transaction amount for the browser flow. Do not alter billing arithmetic.

**Create-specific ambiguity:** if a row is partially written or its transaction ID/content is inconsistent, do not “repair” by appending a new row. Manual reconciliation is safer than risking duplicate money records.

### 5.2 Payment revision

A future revision plan must snapshot the exact source transaction, customer, meter projection and (when closed period) canonical archive target. It must persist absolute target values and the exact expected note content before the first write.

Recovery:
- verify transaction and customer identity/cardinality;
- classify each owned field as BEFORE/AFTER/OTHER;
- do not recompute `newBalance`, `newRemaining`, or meter status from current values;
- do not append the revision note twice; the prepared exact note value is the only acceptable AFTER state;
- archive target must be unique and verified when required;
- missing customer may only be treated as optional if the owner explicitly accepts the existing admin exception in the operation contract; it must be visible in the result and audit record;
- any unexpected change to the source transaction, customer balance, or archive target → MANUAL_REVIEW.

### 5.3 Payment cancellation

Cancellation recovery follows the same absolute-plan rules. The prepared plan binds transaction ID, cancellation reason, authenticated actor, closed-period authorization, approval provenance (if any), customer refund/balance target, meter projection and archive updates.

Same operation ID with a changed reason, actor provenance, target or authorization envelope is a conflict. Existing transaction already marked DIBATALKAN is not by itself proof that the incoming cancellation request is the same operation. The journal must establish that link.

### 5.4 Approval workflow

Approval request and payment operation are separate state machines. Store an immutable `approvalRequestId ↔ operationId` link.

- Payment COMMITTED + approval status not updated: verify the linked committed operation, then finish only the approval-status transition.
- Approval marked approved + payment not committed: do not report end-to-end success; retain pending/recovery state and reconcile.
- Link missing, changed, or pointing to multiple operations: MANUAL_REVIEW.
- Approval retries must reuse the same linked operation ID and fingerprint.

## 6. Failure-point matrix

| Failure point | Recovery inspection | Safe automatic action | Stop condition |
|---|---|---|---|
| Before RECEIVED record | Verify no operation record and no evidence of admitted mutation | Re-submit same envelope only if no side effect is possible | Matching transaction already exists without provable operation link |
| During RECEIVED write | Read exact operation record | Continue if exact record is present; otherwise retry admission only if absence is proven | Duplicate/corrupt/ambiguous record |
| During VALIDATED write | Read record and recheck auth | Continue from exact stored state | Auth provenance or state cannot be verified |
| During PREPARED write | Read record and plan digest | Continue only with complete exact plan | Partial/incomplete plan |
| After PREPARED, before APPLYING | Verify all targets still BEFORE and plan valid | Start APPLYING | Any changed precondition |
| During APPLYING transition | Re-read lifecycle version/state | Continue if exact APPLYING record is present | State ambiguous |
| Between target writes | Classify every target BEFORE/AFTER/OTHER | Apply only remaining BEFORE targets in deterministic order | Any OTHER/MISSING/DUPLICATE/UNREADABLE required target |
| During target write | Read target back; classify | Treat exact AFTER as applied; exact BEFORE may be retried only if write is absolute and idempotent | Partial/other value |
| During flush | Re-read all targets; do not infer from thrown exception | Continue only after exact classification | Unavailable or inconsistent readback |
| During VERIFYING transition | Re-read journal and target manifest | Continue verification if transition is exact | Journal ambiguous |
| After all target writes, before COMMITTED | Re-verify every required target | Persist COMMITTED after complete proof | Any target cannot be proven AFTER |
| During COMMITTED write | Read journal by operation ID | Return committed only if exact terminal record is present and verified | Terminal state absent/ambiguous |
| After COMMITTED, before HTTP response | Retry same envelope; return stored result | No business writes | Fingerprint mismatch or corrupted terminal record |

## 7. MANUAL_REVIEW record requirements

A manual-review state must preserve, not overwrite:
- original accepted envelope and all fingerprint versions;
- authenticated actor and authorization provenance;
- prepared plan and plan digest;
- last verified lifecycle state/version;
- each target's last observed classification and read-back evidence;
- exact failure point and exception category (without secrets);
- transaction, customer, archive and approval references;
- operator resolution identity, timestamp, reason, evidence and resulting state.

A manual-review record must not be cleared merely to “unlock” the customer or transaction. Any operational unblock requires a separate reviewed procedure that reconciles the actual ledgers and records the decision.

## 8. Audit, retention and operator controls

- Keep committed operation records long enough to cover the maximum supported offline retry/replay window plus an explicitly chosen safety margin.
- Do not prune nonterminal, CONFLICT, or MANUAL_REVIEW records automatically.
- If committed records are compacted, retain an immutable tombstone binding operation ID, fingerprint/version, transaction ID and terminal result so old retries cannot become new operations.
- Retention duration, archive policy, permissions, and operator tooling remain owner decisions; do not assume a fixed number of days.
- Never expose journal write controls to ordinary clients. Admin diagnostic access must be read-only unless a separate operator workflow is approved.
- Journal records must not contain tokens, passwords, or session secrets.

## 9. Required fault-injection tests

Use only disposable staging resources after explicit storage and isolation approval.

1. Stop execution after each lifecycle transition, then retry the same operation ID.
2. Stop after each individual create/revise/cancel target write.
3. Simulate a write that succeeds but whose caller receives an exception/timeout.
4. Simulate journal write success with read-back failure, and journal write failure with ambiguous read-back.
5. Duplicate transaction rows and duplicate archive tabs/rows.
6. Missing optional and required targets.
7. External edit between PREPARED and APPLYING.
8. Concurrent same-ID/same-fingerprint and same-ID/different-fingerprint requests.
9. Different operation IDs against same transaction and same customer.
10. Approval/payment split failure in both directions.
11. Client response loss after COMMITTED.
12. Legacy pending marker and legacy offline queue replay attempts.

For each test, assert both the business sheets and journal state. A passing API response alone is insufficient.

## 10. Source evidence and limitations

Reviewed PR #16 source at `work/wave1b-hardening-review`:
- `Code.gs::prosesPembayaran`: history append, optional payment-sheet append, customer and meter updates, then flush; legacy duplicate transaction branch may update customer before incoming intent is compared.
- `Code.gs::revisiPembayaranApi`: derives a plan-like pending intent, stores it before sheet mutation, then calls the existing completion helper.
- `Code.gs::batalkanPembayaran`: resumes a pending cancellation by transaction and operation kind, without a canonical operation fingerprint contract.
- `Code.gs::selesaikanPendingTransaksiT4_`: performs multiple writes and archive synchronization; current helper lacks complete required-target read-back verification before the pending marker is deleted.
- `Code.gs::sinkronkanBarisArsipTransaksi_`: updates first matching row in every matching archive sheet; this is not a unique-target resolver.

This is static source review and design only. No Apps Script execution, Sheets/Drive/Properties/Cache inspection or mutation, fault injection, browser/Android test, or deployment was performed.

## 11. Decision and next gate

**T4 remains BLOCKED.** Before implementation, owner approval is still required for B-01–B-10, staging journal storage/schema/retention, complete coordinator entrypoint coverage, and disposable staging fault-test resources.

Recommended next artifact: a testable recovery protocol specification with state-transition invariants and synthetic fault fixtures, followed by independent review. Do not begin journal or payment mutation implementation based only on this design document.
