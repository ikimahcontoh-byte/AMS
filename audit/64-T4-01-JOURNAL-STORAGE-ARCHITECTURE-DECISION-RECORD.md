# T4-01 — Journal Storage Architecture Decision Record (ADR) #64

**Date:** 27 December 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft, Open, Unmerged  
**Review mode:** Strict read-only architecture analysis  
**Decision status:** CONDITIONAL RECOMMENDATION ONLY — NO STORAGE SELECTED OR PROVISIONED

## 1. Decision summary

This ADR compares three candidate journal stores for the proposed T4 payment-operation coordinator:

1. Apps Script `PropertiesService.getScriptProperties()` only.
2. A dedicated journal worksheet in an explicitly isolated disposable staging spreadsheet.
3. Hybrid storage (compact Properties index plus detailed Sheet journal).

**Recommendation for the next design iteration:** evaluate a dedicated journal worksheet as the primary durable record, with one shared ScriptLock and explicit read-after-write verification, but do not create it yet. This is not a claim that Sheets provides database transactions or that a worksheet is already approved. The design must first prove schema, row identity, permissions, backup/restore, retention, recovery, and staging isolation.

**No option is approved for production. No option is approved for staging provisioning.** The ADR does not create a sheet, headers, properties, cache keys, Drive files, or deployment.

## 2. Decision drivers and non-negotiable requirements

The T4 journal must support:

- Stable `operationId` distinct from transaction number, approval request ID, request ID, legacy actionId/requestKey, and offline queue ID.
- Immutable accepted intent, independent fingerprint/version fields, actor provenance, and authorization evidence.
- Immutable prepared plan with absolute before/after projections, stable target references, required/optional classification, and preconditions.
- Lifecycle transitions RECEIVED → VALIDATED → PREPARED → APPLYING → VERIFYING → COMMITTED, with REJECTED, CONFLICT, and MANUAL_REVIEW terminal outcomes.
- Durable transition evidence before the next business side effect; exact readback after every journal transition.
- Safe duplicate lookup and conflict detection under the shared ScriptLock.
- Recovery after ambiguous write/timeout without blindly repeating append or balance mutations.
- Retention sufficient to answer duplicate retries for the approved idempotency window.
- Operator inspection, export, backup, restore, and auditable manual-review resolution.
- Fail-closed behavior when journal reads/writes/verification fail.
- No changes to billing arithmetic, payment business rules, spreadsheet business schema, auth/session, offline queue layout, or production resources.

A fingerprint alone is not a journal. LockService is not a transaction manager. A successful API call or `flush()` is not proof that every target is committed.

## 3. Candidate comparison

| Criterion | ScriptProperties only | Dedicated journal worksheet | Hybrid Properties + Sheet |
|---|---|---|---|
| Record capacity | Poor fit for full plans/history: official limits currently list 9 KB per property value and 500 KB total per property store. | More practical for structured rows and growing history, but bounded by spreadsheet/service constraints and execution time. | Detailed plan can live in Sheet, but index/value limits still apply. |
| Atomic multi-step transaction | No transaction across multiple property keys and spreadsheet targets. | No transaction across journal rows and business sheets; individual operations still need state machine/readback. | Cross-store consistency introduces additional failure windows. |
| Unique operation ID | Requires key naming/index discipline; no general uniqueness constraint beyond serialized code. | Requires ScriptLock-protected lookup/reservation and duplicate scan or carefully maintained index; Sheets does not provide a relational unique constraint. | Index can accelerate lookup but index and journal can disagree. |
| Concurrency | ScriptLock can serialize cooperating callers, but property store itself is not a compare-and-swap database. | Same shared ScriptLock can serialize cooperating callers; all entrypoints must participate. | Shared lock still required; two stores enlarge critical section. |
| Readback | Read key after write; must compare exact serialized record/version. | Read row by stable operation ID and compare full record/digest/version. Need detect duplicate rows. | Must verify both index and detailed record; recovery must handle partial cross-store writes. |
| Retention and audit | 500 KB total makes indefinite operation history unsuitable; deletion may destroy duplicate proof. | Easier to inspect/export and apply a documented retention policy; deletion still needs safe terminal/tombstone semantics. | More complex retention coordination and index rebuild. |
| Operator repair | Manual inspection is less transparent; property keys/values are awkward for bulk review. | Human-readable table is more inspectable, with strict protected access and documented repair process. | Operator must understand both stores and reconcile divergence. |
| Backup/restore | Requires explicit export/restore procedure; project properties are not a transactionally coupled backup with Sheets. | Spreadsheet backup/versioning/export can be operationally reviewed, but restoration must preserve journal identity and not replay old operations. | Both stores must be backed up/restored to a mutually consistent point. |
| Quota/exhaustion risk | High: per-value and total-store caps; property read/write quotas; global scans are expensive. | Spreadsheet limits, Apps Script execution time, Sheets service quotas, row growth, and read/write performance must be measured. | Combined quota and cross-service failure risk. |
| Failure mode | Quota exception may prevent lifecycle update; no fallback to unjournaled writes allowed. | Journal append/update/readback ambiguity must be resolved by re-reading exact operation record; otherwise MANUAL_REVIEW. | A write to one store may succeed while the other fails; requires explicit reconciliation protocol. |
| Implementation complexity | Superficially simple, but safe compaction/index/retention and plan-size handling are difficult. | Moderate/high; one store and one primary record model are easier to reason about. | Highest; multiple consistency domains and repair paths. |
| Current disposition | NOT RECOMMENDED as primary full journal. | PREFERRED CANDIDATE FOR STAGING EVALUATION ONLY. | NOT RECOMMENDED for first implementation absent a proven need. |

## 4. ScriptProperties assessment

Google's current official Apps Script quota documentation lists:
- 9 KB maximum per property value.
- 500 KB total storage per property store.
- Daily property read/write quotas (currently listed as 50,000 for consumer accounts and 500,000 for Google Workspace accounts).
- Script execution limit currently listed as 6 minutes per execution.

These are current published limits, not guarantees; Google explicitly states quotas and limits can change without notice. Verify them again immediately before any implementation or provisioning.

A T4 prepared plan can contain accepted intent, source preconditions, target manifests, before/after projections, authorization/provenance, and recovery evidence. A verbose record may exceed the 9 KB value limit. Splitting one logical record across multiple properties does not create an atomic write and makes partial-record recovery harder. A growing operation history can exhaust the 500 KB store; deleting committed records too early removes proof needed to answer delayed duplicate retries.

ScriptProperties also shares the script-wide store with unrelated configuration and existing pending/session-related data. A dedicated prefix does not create a separate quota pool. A full `getProperties()` scan to locate operation state scales with all keys, not just journal entries.

**Disposition:** do not use ScriptProperties as the primary store for complete operation records. A small pointer/index could be considered only if a future design demonstrates why it is needed, defines rebuild from the authoritative journal, and proves cross-store recovery. No such need is established now.

## 5. Dedicated journal worksheet assessment

A dedicated worksheet is the most inspectable candidate and can hold one row per lifecycle record or a clearly versioned append-only event model. It is still not a database and does not make payment writes atomic.

### 5.1 Minimum logical record fields (proposal only)

- `operationId`
- `operationType`
- `canonicalEncodingVersion`
- `intentFingerprintVersion`
- `operationFingerprintVersion`
- `intentFingerprint`
- `actorUserId` / authenticated role provenance
- `approvalRequestId` (nullable, separate identity)
- `businessTransactionId` (nullable until reserved, separate identity)
- `lifecycleState`
- `lifecycleVersion`
- `acceptedIntent` (canonical serialized envelope or immutable reference)
- `preparedPlan` (absolute targets, before/after projections, preconditions)
- `planDigest`
- `targetManifest`
- `transitionEvidence`
- `createdAt`, `updatedAt`
- `terminalResult` / `manualReviewReason`
- `retentionClass` and any tombstone/expiry metadata

This is a logical inventory, **not an approved header row or schema**. Large values should not be silently truncated or split without a separately proven encoding and recovery contract. Consider storing one event per row versus one mutable current-state row only after failure-injection tests; append-only history improves forensic evidence but increases row growth and requires a compaction/retention policy.

### 5.2 Required worksheet behavior

- One canonical journal tab in a known spreadsheet; exact spreadsheet and tab identity must be recorded and verified.
- Access limited to the script/operator identities required for recovery; normal app users must not gain direct edit access.
- Every lookup and reservation occurs under the shared ScriptLock.
- Before admission, scan/verify exact `operationId` cardinality. Zero means candidate new operation; one means compare fingerprint/version and lifecycle; more than one means MANUAL_REVIEW.
- Write a complete transition record, flush, read it back by exact operation ID and lifecycle version, and compare the complete digest/content before proceeding.
- No reliance on row number alone. Row coordinates are hints; operation ID plus lifecycle version/digest and exact cardinality define identity.
- Do not update a record in place unless the previous state and transition evidence remain recoverable. If append-only events are chosen, define a deterministic latest-event resolver and duplicate-version conflict handling.
- Protect the tab and its range from normal user edits; protections are operational safeguards, not a substitute for validating every read.
- Export/backup and restoration must preserve operation IDs, lifecycle versions, and original evidence. A restored stale journal must never cause already-committed payment writes to be replayed.

### 5.3 Risks requiring measurement

- Spreadsheet cell/row growth and execution time at expected transaction volume.
- Latency of exact operation lookup and duplicate detection as the journal grows.
- Whether reads/writes through the actual bound Apps Script deployment behave as assumed.
- Protected range ownership and script execution identity.
- Backup/export frequency and recovery-point objective.
- Retention period required to cover offline retry windows, support investigations, and legal/accounting policy.
- Behavior under simultaneous menu/API/approval requests and lock timeouts.
- Applied-then-throw and read-after-write ambiguity for journal transitions.
- Manual edit/corruption, missing tab, renamed tab, deleted row, duplicate operation ID, and restored backup.

**Disposition:** preferred candidate for isolated staging evaluation only. No tab creation or header design is authorized by this ADR.

## 6. Hybrid assessment

A hybrid model might keep a small Properties index for quick lookup and detailed records in a journal sheet. However, every operation then has at least two durable state locations. Failure after updating one but before the other creates an index/journal split. Rebuilding an index requires a deterministic scan of the journal, but a stale or partially restored journal complicates that recovery. A cache cannot be authoritative because it may expire or be evicted.

Hybrid should be considered only if measured sheet lookup latency makes the single-store design untenable and if the Sheet remains authoritative, the index is rebuildable, and all cross-store failure states are explicitly fault-tested. No evidence currently demonstrates that need.

**Disposition:** reject for the first T4 implementation absent measured performance evidence and a complete rebuild protocol.

## 7. Required lock and transaction boundary

The existing source has API and menu callers with different lock ownership. The initial coordinator should use one shared ScriptLock held across:

1. Operation ID admission and duplicate lookup.
2. Fingerprint/version comparison.
3. Authorization and business precondition checks.
4. Prepared-plan creation and journal PREPARED readback.
5. Every APPLYING/VERIFYING transition and business target write.
6. Exact readback of required targets.
7. COMMITTED transition and readback.
8. Spreadsheet flush before lock release.

The API dispatcher currently has a broad ScriptLock boundary; menu handlers acquire their own ScriptLock. The future coordinator must explicitly accept an already-held lock or be invoked by a single owner wrapper. It must not nest-acquire the same ScriptLock. Internal mutators must not be callable around the coordinator. A lock timeout before admission means not admitted; a client timeout after admission requires retry with the same immutable envelope. LockService only serializes cooperating executions of this Apps Script project; it does not protect manual edits, other script projects, or external writers.

No per-operation lock is proposed. Apps Script LockService exposes script/document/user scopes, not a documented arbitrary keyed lock.

## 8. Retention, tombstones, and manual review

A committed operation record cannot be deleted merely because the UI received success. The system needs an explicit idempotency/duplicate-response retention window based on the maximum supported offline retry duration and operational/accounting requirements. That duration is not currently established.

Recommended policy shape (not a numeric duration):
- Preserve full immutable intent/plan and transition evidence while operation is nonterminal or in MANUAL_REVIEW.
- Preserve COMMITTED identity, fingerprint, terminal result, and plan digest for at least the approved duplicate/replay window.
- After full-plan retention expires, retain a compact tombstone containing operation ID, fingerprint versions/hash, terminal state, transaction ID, and expiry evidence if policy permits.
- Never expire nonterminal, conflicting, or MANUAL_REVIEW records automatically.
- Retention cleanup runs under the same coordination rules, is bounded, and must be restartable/idempotent.
- Export/backup before deletion; restore procedure must reconcile with business ledgers before any coordinator replay is enabled.
- Manual resolution must append/record operator, timestamp, reason, evidence references, chosen disposition, and authorization; it must not silently reset state to PREPARED.

Owner must approve the retention period, who can resolve MANUAL_REVIEW, and whether terminal tombstones may be retained longer than detailed plans.

## 9. Storage-specific failure matrix

| Failure point | Properties-only | Journal worksheet | Hybrid |
|---|---|---|---|
| Record write applied, caller throws | Re-read exact key/value; if not provable, stop | Re-read exact operation/version/digest; duplicate or ambiguous row = MANUAL_REVIEW | Reconcile Sheet and index; any divergence = MANUAL_REVIEW |
| Per-value / store quota exceeded | Fail closed; preserve old evidence; no unjournaled fallback | Spreadsheet/quota/runtime failure → no next side effect; preserve previous state | Any side failure blocks; reconcile stores |
| Duplicate operation ID rows/keys | Key overwrite risk if naming/collision logic faulty; validate record | More than one row = MANUAL_REVIEW | Index uniqueness does not prove Sheet uniqueness |
| Backup restore | Restore can roll back duplicate proof | Restored stale journal must be reconciled with business sheets before replay | Restore both stores to compatible state or rebuild index from authoritative journal |
| Retention cleanup interruption | Re-read key/tombstone state; never delete active records | Restart bounded cleanup; preserve nonterminal/manual-review and tombstones | Index and Sheet cleanup may diverge |
| Readback unavailable | No business write after uncertain transition | No business write after uncertain transition | No business write; reconcile cross-store state |
| Concurrent same operation ID | One shared lock; second reads first state | One shared lock; second reads first state | Same lock; verify both stores |
| Caller bypasses coordinator | Unprotected mutation remains possible | Same | Same |

## 10. Staging evaluation plan (no resources provisioned)

Before choosing a storage implementation, obtain explicit approval for a **disposable staging spreadsheet and deployment identity**. Verify all linked resources and code configuration before any write test:

- Staging spreadsheet ID and owner; prove it is not production.
- Staging Apps Script project/deployment ID and executing identity.
- Staging Drive folder IDs used for meter photos/backups; prove no global fallback reaches production.
- ScriptProperties/Cache scope and project identity; prove the script project is dedicated to staging.
- OAuth scopes and permissions; normal app users cannot edit journal.
- Backup destination and restoration procedure; backup cannot silently point to production.
- Staging base branch/commit and deployment version are recorded.
- Synthetic data only; no real customer/payment records.

After approval, measure (with synthetic records):
1. Record size distribution for create/revise/cancel plan projections.
2. Lookup/read/write/readback latency at 1, 100, 1,000, and projected production-like record counts.
3. Concurrent same-ID/same-fingerprint and same-ID/different-fingerprint behavior.
4. Lock contention and timeout handling for API/menu/approval paths.
5. Applied-then-throw for each journal transition.
6. Journal write succeeds but readback fails; read succeeds but content differs.
7. Duplicate/missing/renamed journal tab, duplicate operation ID, manual edit, and stale restore.
8. Retention/tombstone interruption and restart.
9. Script execution time and quota behavior under bounded load.
10. Verify no business mutation occurs if journal admission/transition cannot be proven.

The above tests must run only after separate staging authorization. This ADR does not execute or authorize them.

## 11. Decision and open items

| Decision | ADR recommendation | Status |
|---|---|---|
| Primary storage | Dedicated journal worksheet candidate | CONDITIONAL — not selected |
| ScriptProperties | Not primary full journal; possible future rebuildable pointer only with proof | REJECTED AS DEFAULT |
| Hybrid | Avoid first release absent measured need and rebuild proof | DEFERRED |
| Concurrency | One shared ScriptLock across full coordinator; explicit lock ownership | DESIGN RECOMMENDATION |
| Journal model | Immutable intent/plan; versioned transitions; exact readback; MANUAL_REVIEW on ambiguity | DESIGN RECOMMENDATION |
| Retention | Full record for approved replay window; tombstone thereafter; never auto-expire nonterminal/manual-review | OWNER POLICY REQUIRED |
| Journal schema | No headers/schema approved | BLOCKED |
| Staging resource identity | Not established in this ADR | BLOCKED |
| Backup/restore | Procedure and recovery-point policy not approved | BLOCKED |
| T4 implementation | Not authorized by this ADR | BLOCKED |

## 12. Explicit non-actions

- No journal worksheet, tab, header, named range, protection, or spreadsheet schema was created or changed.
- No ScriptProperties or Cache keys were created, read, or changed as part of runtime testing.
- No Drive folder/file, payment, customer, queue, auth/session, or billing calculation was changed.
- No GAS deployment, staging runtime test, quota benchmark, fault injection, browser test, Android test, Vitest, typecheck, or build was run.
- No production resource was accessed or mutated.
- PR #16 remains Draft, open, and unmerged.

## 13. References

Official Google documentation consulted (limits can change):
- Apps Script quotas: https://developers.google.com/apps-script/guides/services/quotas
- Properties Service: https://developers.google.com/apps-script/guides/properties
- LockService reference: https://developers.google.com/apps-script/reference/lock/lock-service
- Lock reference: https://developers.google.com/apps-script/reference/lock/lock

Related repository evidence:
- #54 — archive target and journal storage constraints.
- #55 — journal concurrency and recovery design.
- #56 — phase-by-phase recovery decision table.
- #58 — implementation readiness gate.
- #63 — owner decision closure package B-01–B-10 and AM-01–AM-10.

**Final conclusion:** a dedicated staging journal worksheet is the most reasonable candidate to evaluate next because it is more inspectable and avoids ScriptProperties' documented record/store size constraints. It is not yet proven safe, approved, or provisioned. The next gate is resource-isolation and capacity/retention evidence, not payment code. T4 remains **BLOCKED / NOT READY**.
