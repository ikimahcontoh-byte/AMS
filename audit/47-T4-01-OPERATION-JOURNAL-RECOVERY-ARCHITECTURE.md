# T4-01 — Operation Journal and Recovery Lifecycle Architecture Review

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 (Draft; unmerged)  
**Mode:** source-backed architecture review; documentation only.  
**No application code, spreadsheet schema/data, ScriptProperties, Cache, Drive, queue, or deployment was changed.**

## 1. Executive conclusion

The current `AIR_T4_PENDING_<hash(noTransaksi)>` ScriptProperties record is a legacy recovery intent for revision/cancellation. It is not a general operation journal and cannot safely serve as the final T4 idempotency ledger.

T4 needs two related but distinct concepts:

- **Operation identity record:** binds a caller-stable operation ID to operation type, versioned fingerprint, actor/provenance, and lifecycle.
- **Prepared execution plan:** immutable snapshot of source preconditions, unique target references, absolute target values, required/optional classification, and deterministic recovery instructions.

The current implementation stores only a pending object keyed by transaction number. It does not enforce uniqueness on operation ID, bind a fingerprint, record lifecycle transitions, classify/verify every target, or retain a committed result for safe duplicate response.

**Recommendation:** design one server-side coordinator and journal contract first; do not retrofit the existing pending helper piecemeal.

## 2. Current source facts

### 2.1 Existing pending storage

Source functions:
- `kunciPendingTransaksiT4_(noTransaksi)` hashes the transaction number and prefixes the ScriptProperties key with `AIR_T4_PENDING_`.
- `simpanPendingTransaksiT4_(intent)` serializes the supplied object and stores it under that transaction-derived key.
- `ambilPendingTransaksiT4_(noTransaksi)` loads and parses the object; malformed JSON throws and is treated as a recovery lock.
- `cariPendingPelangganT4_` and `cariPendingTransaksiT4ApaPun_` scan all ScriptProperties to find pending intents.
- `selesaikanPendingTransaksiT4_` writes multiple sheets, flushes, then deletes the pending property without exact read-back verification of all targets.

### 2.2 Consequences

1. **Identity is target-keyed, not operation-keyed.** Two different requested operations against one transaction do not have an independently durable operation identity.
2. **No same-ID/different-intent conflict check exists.** The stored intent is found by transaction number/requestKey patterns, not by an operation ID + fingerprint comparison.
3. **No explicit lifecycle exists.** A JSON intent effectively means “pending”; there are no durable PREPARED, APPLYING, VERIFYING, COMMITTED, CONFLICT, or MANUAL_REVIEW transitions.
4. **No immutable plan boundary is enforced.** Callers can enter recovery code with mutable current data; the helper itself does not prove the plan was frozen before the first side effect.
5. **No complete target manifest exists.** Required/optional targets, unique row identity, source versions, expected before/after values, and verification rules are not uniformly recorded.
6. **No commit proof is retained.** The pending key is deleted, leaving no operation-ID lookup record that can return a stable committed result on later duplicate requests.
7. **Properties scans are operationally weak as a journal index.** They require scanning unrelated script properties and provide no explicit bounded lifecycle query or administrative reconciliation index.

These findings are source-proven; they do not assert that ScriptProperties is inherently non-durable. The issue is the current record contract and its use.

## 3. Proposed lifecycle contract (design only)

Every mutation entering T4 must pass through the same coordinator, irrespective of caller.

| State | Meaning | Allowed next state |
|---|---|---|
| RECEIVED | Authenticated request parsed; no business writes performed | VALIDATED, REJECTED |
| VALIDATED | Operation ID, type, version, fingerprint, actor and authorization checks passed | PREPARED, REJECTED, CONFLICT |
| PREPARED | Immutable source snapshot, target manifest, absolute write plan and recovery metadata persisted and read back | APPLYING, MANUAL_REVIEW |
| APPLYING | One or more planned writes may have started; operation is never blindly replayed | VERIFYING, MANUAL_REVIEW |
| VERIFYING | Every planned target is being checked against exact expected state | COMMITTED, MANUAL_REVIEW |
| COMMITTED | All required targets verified and terminal result persisted/read back | terminal |
| REJECTED | Validation failed before business side effects | terminal |
| CONFLICT | Operation ID exists with different fingerprint/version or incompatible target state | terminal/manual resolution |
| MANUAL_REVIEW | Outcome is ambiguous, a required target is missing/duplicate, or recovery evidence is insufficient | explicit reviewed resolution only |

A timeout, lost HTTP response, lock timeout, or generic exception must never be interpreted as proof that no writes occurred. APPLYING and VERIFYING are not automatic retry authorization.

## 4. Minimum operation record

The exact storage schema is deliberately not selected in this review. At the logical contract level, the record needs:

- `operationId` (server-validated stable format; distinct from transaction ID, request ID, queue ID, actionId, and approval ID)
- `operationType`
- `canonicalEncodingVersion`, `intentFingerprintVersion`, `operationFingerprintVersion`
- `intentFingerprint` and `operationFingerprint`
- `actorUserId/username`, role, authorization provenance, and optional approval request link
- creation/acceptance timestamps and resolved business date/period/timezone/source
- immutable original accepted intent (or canonical bytes sufficient to reconstruct/verify it)
- immutable prepared plan and source preconditions
- target manifest: logical target, stable key, expected row uniqueness, required/optional flag, before-state digest/value, absolute after-state, and verification strategy
- lifecycle state, monotonically increasing transition version, and transition evidence
- terminal result and recovery/manual-review reason
- correlation references to transaction ID, queue item ID, approval request ID, and legacy request key without conflating identities

Never persist session tokens, passwords, or other authentication secrets in the journal.

## 5. Write/recovery algorithm

1. Authenticate caller and recheck role/closed-period permissions.
2. Validate operation ID and canonical intent. Look up operation ID under the serialization boundary.
3. If the ID exists:
   - same fingerprint + COMMITTED: return stored result only; do not write again.
   - same fingerprint + PREPARED: resume only the persisted immutable plan after revalidating authorization and source invariants.
   - same fingerprint + APPLYING/VERIFYING: run deterministic recovery/verification; do not recalculate deltas.
   - different fingerprint or incompatible version: return conflict; do not write.
   - MANUAL_REVIEW: block automatic replay.
4. If new, validate all business rules and derive source snapshot/absolute target plan without side effects.
5. Persist PREPARED record and verify the persisted record before the first business write.
6. Persist APPLYING before the first target write.
7. Apply only the absolute values in the immutable plan. Each target must have an unambiguous stable identity; never “first matching row wins.”
8. Persist VERIFYING; read back all required targets and compare exact values/identities. Optional target failure must be recorded according to its explicit policy.
9. Persist COMMITTED and verify terminal record. Only then return success.
10. Any ambiguous state, changed source precondition, duplicate target, missing required target, or failed verification becomes MANUAL_REVIEW; preserve all evidence.

This is a protocol proposal, not a claim that Sheets + Properties provide ACID transactions. Cross-service crash consistency must be demonstrated with fault injection.

## 6. Storage decision: deliberately not made

Candidate storage options require separate evaluation:

- **ScriptProperties:** convenient for small records, but current all-properties scans and per-transaction keys are not a suitable journal/index contract. Service quotas/size limits and concurrent transition behavior must be validated.
- **Dedicated journal sheet:** supports inspectability and operational review, but adds spreadsheet schema, row-uniqueness, concurrency, retention, backup, and partial-write concerns. It is a schema/resource change and is not authorized.
- **Hybrid:** compact operation index + detailed immutable plan/evidence elsewhere may improve limits but introduces cross-store consistency and recovery ordering complexity.

Do not create a sheet, add headers, reserve properties, or mutate any staging/production resource until the owner approves the storage choice and disposable staging isolation is independently verified.

## 7. Coordinator coverage — non-negotiable

The coordinator must be reached by all paths, not just `doPost`:

- browser online payment create/revise/cancel
- offline queue initial attempt and replay
- direct Spreadsheet menu create/cancel/reconciliation
- revision approval execution
- internal/direct business function callers

Menu actions either receive a stable operation identity before any side effect and enter the coordinator, or are explicitly excluded/disabled with a clear operator message. No legacy caller may silently bypass the coordinator.

Legacy offline queue entries without operation identity remain retained and non-replayable under the new protocol until a separately approved manual-resolution workflow exists.

## 8. Approval lifecycle coupling

Approval request status and payment operation status are separate state machines. The journal must persist a unique immutable relation between `approvalRequestId` and `operationId`.

If the payment operation commits but writing APPROVED fails, retrying approval must discover the same committed operation and complete only the approval-status transition after verifying the link. It must not create a second payment mutation. If approval status is written first but the payment operation does not commit, the request must not falsely appear fully approved. This two-record coordination needs explicit recovery states and fault-injection coverage.

## 9. Required test matrix before integration

- same operation ID + same fingerprint, sequential and concurrent
- same operation ID + different fingerprint
- two operation IDs targeting the same transaction/customer
- duplicate/missing target rows
- stale source precondition between PREPARED and APPLYING
- interruption after every individual target write
- interruption before/after each lifecycle transition
- journal write/read-back failure
- archive required/optional outcomes
- approval commit succeeds but approval status write fails, and inverse failure
- menu retry after UI timeout
- offline replay after process death/restart
- legacy queue item exclusion and retention
- recovery after response loss and after lock timeout

Tests must run on disposable staging resources with synthetic data. No production sheet, Drive folder, Properties, Cache, queue, or deployment is permitted.

## 10. Release gate and next work

T4 remains BLOCKED until:
1. business decisions B-01–B-10 are closed or explicitly excluded from the first release;
2. storage choice and retention/size strategy are approved;
3. all entry points are mapped to the coordinator;
4. operation-specific schemas and independent known-answer fixtures are frozen;
5. prepared-plan/read-back/recovery implementation is reviewed;
6. fault injection proves recovery at every boundary;
7. staging runtime and Android/offline integration tests pass.

**Next safe step:** produce a file-by-file coordinator integration map and a bounded implementation allowlist proposal. Do not implement journal storage or payment mutation wiring yet.

## 11. Explicit safety boundary

This document does not authorize a journal sheet/schema, ScriptProperties/Cache mutation, queue migration, payment business code change, billing calculation change, deployment, or production/staging data write. PR #16 remains Draft and unmerged.
