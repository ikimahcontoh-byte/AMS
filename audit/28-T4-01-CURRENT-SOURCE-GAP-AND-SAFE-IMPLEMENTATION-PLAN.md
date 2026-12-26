# T4-01 — Current Source Gap and Safe Implementation Plan

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch inspected:** `work/wave1b-hardening-review`  
**Inspection mode:** static source review only  
**Status:** implementation blocked at transaction-journal gate; this document does not authorize Google resource provisioning or runtime mutation.

## 1. Executive result

The current payment revision/cancellation code has a request-local recovery-intent mechanism in `Code.gs` using ScriptProperties (`AIR_T4_PENDING_*`). It is a useful partial safeguard, but it is **not** the approved T4-01 contract:

- no `TXN_JOURNAL` ledger or lifecycle states;
- no stable generic `operationId`;
- no canonical intent/operation fingerprint;
- no read-after-write verification of every business target before clearing the pending marker;
- no explicit `MANUAL_REVIEW` state and operator status/recovery workflow;
- no safe policy for legacy offline queue items without identity.

It would be unsafe to label this implementation as transaction-safe or to extend it by adding an ID field alone. The missing pieces are coupled: the backend, browser, offline replay, direct menu entry points, and recovery contract must agree.

## 2. Findings verified in the current branch source

### T4-F01 — Existing pending marker is keyed by transaction number, not operation identity

`kunciPendingTransaksiT4_` hashes `noTransaksi` into a ScriptProperties key. The stored object contains an operation label and transaction number, but no generic operation ID, intent fingerprint, operation fingerprint, schema version, lifecycle status, or target verification evidence.

**Risk:** transaction number is a business identifier, not a unique identity for every user intent or retry lifecycle.

### T4-F02 — Revision idempotency uses an action marker without payload binding

`revisiPembayaranApi` derives `requestKey` from `data.actionId`, stores it in the pending object, and also writes `[id:<requestKey>]` into the history note. Cache `AIR_REVPAY_<requestKey>` is temporary. Neither mechanism binds the key to a canonical payload fingerprint.

When a matching pending revision is found, the function resumes the stored intent. That is safer than recomputing a delta, but the request is not checked for same-ID/same-fingerprint versus same-ID/different-fingerprint conflict.

### T4-F03 — Cancellation has no request identity

`batalkanPembayaran` resumes any pending `CANCEL_PAYMENT` intent for the same transaction number. The API payload carries no cancellation operation identity/fingerprint. A repeated cancellation request with a different reason/actor cannot be distinguished from a retry of the original intent.

### T4-F04 — Recovery writes are absolute, but not comprehensively verified

`selesaikanPendingTransaksiT4_` writes payment mirror, customer balance/status, meter status, optional archive, then history fields; it flushes and removes the ScriptProperties marker. The writes are mostly absolute targets, which reduces delta-replay risk. However, it does not read back and compare every target row/field before deleting the marker. It also does not record which stages completed or classify ambiguous target states as `MANUAL_REVIEW`.

### T4-F05 — Normal payment duplicate handling is ID-only

`prosesPembayaran` searches history by requested `noTransaksi`. If it finds the ID, it can return `alreadyProcessed: true` without comparing the incoming customer, amount, method, period, or a final operation fingerprint. It may attempt a limited customer-balance adjustment, but does not verify all payment mirror/meter/archive targets.

**Risk:** the same transaction ID with a different payload is not explicitly rejected as an identity conflict.

### T4-F06 — API request correlation is not business operation identity

`doPost` generates a new `requestId` per request for audit correlation. It is not supplied by the client and changes on retry. The global catch can return `retryable: true` after an exception, even though a business function may already have completed some writes. Under the approved D-05 rule, `retryable` must not be interpreted as permission to replay a mutation.

### T4-F07 — Offline replay cannot yet enforce D-17

The current offline queue stores its local queue item ID and payload, but does not establish the approved stable `operationId` plus canonical fingerprints. Existing queue items without these fields must remain retained and be flagged for operator review; they must not be assigned replacement IDs or automatically replayed.

### T4-F08 — Entry points extend beyond the API dispatcher

Payment/revision/cancellation are reachable through React API calls, offline queue replay, and Google Sheets menu/direct functions. Revision approvals can also call business mutation functions. Protecting only `doPost` would leave paths that bypass the journal contract.

## 3. Why a partial T4 patch is rejected

Adding `operationId` to one API payload or wrapping only `revisiPembayaranApi` would create inconsistent semantics:

1. retries through the API could be identified while menu actions remain unjournaled;
2. a queued item could be replayed without a matching backend contract;
3. the same ID could be reused with a changed payload unless both fingerprints are enforced;
4. journal PREPARED could be written while some mutation entry point bypasses it;
5. a success response could be returned before all mirror rows have been read back;
6. recovery could clear its only pending marker while one target is still divergent.

Therefore no T4 business mutation code is changed in this commit.

## 4. Required implementation sequence

### Gate A — Freeze shared identity contract

- Define per-operation canonical field lists and validation for payment, revision, cancellation, and replace-master.
- Freeze UTF-8 canonical byte rules, Unicode normalization, null/empty distinction, integer Rupiah representation, period/date rules, and photo digest rules where applicable.
- Implement independent browser and Apps Script canonicalizers.
- Add known-answer SHA-256 tests and shared fixtures; compare canonical bytes before comparing digest.
- Enforce: same operation ID + same fingerprint = same intent; same ID + different fingerprint = conflict.
- Keep `requestId`, `queueItemId`, `actionId`, `noTransaksi`, and `operationId` distinct.

### Gate B — Verify isolated staging resources and approve provisioning

Before any journal sheet or Drive snapshot folder is created or mutated, independently record and verify:
- staging spreadsheet ID and owner/editor access;
- Apps Script project/script ID and deployment identity;
- staging Drive folder IDs, ownership, and access;
- backup/reset target and cleanup scope;
- explicit authorization to add a separate `TXN_JOURNAL` sheet and apply its protection.

No resource IDs or isolation proof are inferred from a project/repository name.

### Gate C — Implement journal schema and lifecycle

- Provision the separately approved `TXN_JOURNAL` schema with `schemaVersion`.
- Enforce unique operation IDs under the same ScriptLock; duplicate rows are corruption and fail closed.
- Write and read-verify PREPARED before business side effects.
- Implement lifecycle: PREPARED, APPLYING, VERIFYING, RECOVERY_REQUIRED, COMMITTED, RECOVERED, MANUAL_REVIEW.
- Only COMMITTED means business success. RECOVERED does not authorize replay.
- Lock timeout must return LOCK_TIMEOUT and stop before mutation.
- Keep non-terminal journal entries; no automatic deletion or stale PREPARED replay.

### Gate D — Integrate every mutation path

- Payment create, revision, cancellation, replace-master, approval flows, direct menu functions, and offline replay must use the same validated operation contract.
- Legacy queue items without identity are retained and surfaced for manual review, not replayed.
- Client retries must preserve the same operation ID and fingerprints.
- A new legitimate duplicate payment requires an explicit new intent and a new operation ID after the prior operation is terminal.
- Preserve existing billing calculations, sheet business columns, authentication/session rules, and queue/IndexedDB storage compatibility except for explicitly approved additive metadata.

### Gate E — Recovery and verification

- Capture before/after targets and bounded snapshot metadata before mutation.
- Verify each intended target by read-back after flush.
- Automatic recovery only when journal, snapshot, and all observed target states match approved before/after expectations.
- Unknown external changes, missing/invalid snapshot, duplicate journal IDs, or partial/unexpected target values => MANUAL_REVIEW.
- Never delete the journal marker merely because a write call returned without throwing.

### Gate F — Evidence

- Cross-runtime canonicalization fixtures.
- GAS harness tests for journal lifecycle and each mutation stage.
- Fault injection after every write boundary, flush, read-back, and terminal status update.
- Duplicate, changed-payload conflict, concurrent same-ID, timeout, stale PREPARED, missing snapshot, and manual-review tests.
- Read-only reconciliation tests proving no writes to Sheets, PropertiesService, CacheService, Drive, audit log, or version fields.
- Real staging and Android verification only after resource-isolation gate passes.

## 5. Current PR scope and safety boundary

This PR currently contains:
- T3-02 request-local snapshot/rollback/read-back hardening in `Api.gs`;
- an Admin-only READ-ONLY `reconcileTransactions` API route to the existing diagnostic;
- a photo-cleanup guard that preserves newly uploaded photos if rollback cannot be verified;
- this T4-01 gap/implementation-plan document.

No T4 payment mutation semantics, TXN_JOURNAL provisioning, queue replay policy, Google Sheets, Drive, or deployment is changed by this document. PR remains Draft and must not be merged/deployed as a completed Wave 1B package.
