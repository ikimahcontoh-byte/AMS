# T4-01 Recovery Fault-Injection Test Specification

**Status:** Design-only specification; execution blocked pending disposable staging resources and explicit resource approval.  
**Scope:** Synthetic payment-operation recovery protocol proposed in audit documents 47–56.  
**Change class:** Documentation only. This document does not authorize application-code, spreadsheet-schema, ScriptProperties, CacheService, Drive, production, or deployment changes.

## 1. Purpose and test boundary

Define deterministic tests for the proposed operation coordinator before any payment mutation path is integrated. Tests must prove both sides of the transaction boundary:

1. the durable operation record and its lifecycle state; and
2. every business target that the prepared plan says must change.

An API response, a successful `flush()`, or a journal status alone is never sufficient evidence of commit. A test passes only when the persisted journal record and all required target rows agree with the expected state, with exact cardinality and readback.

All tests use synthetic identifiers, synthetic customer/payment data, and a disposable staging spreadsheet and Drive location. No production spreadsheet, account, folder, property store, cache, or deployment may be used.

## 2. Preconditions and test harness contract

Before execution, the owner must explicitly approve:
- a dedicated disposable staging spreadsheet and its ID;
- a dedicated disposable Drive folder, if photo/archive paths are exercised;
- isolated ScriptProperties/CacheService expectations for the staging deployment;
- test cleanup and retention policy;
- the exact staging deployment URL and account boundary.

The harness must expose deterministic fault hooks at each journal and business-write boundary. A hook can simulate:
- **NOT_APPLIED:** write did not reach storage;
- **APPLIED_THEN_THROW:** write reached storage, then caller received an exception;
- **PARTIAL:** only a defined subset of a multi-target plan was applied;
- **READBACK_UNAVAILABLE:** write may have occurred, but readback fails;
- **DUPLICATE:** target lookup returns more than one matching row;
- **MISSING:** required target is absent;
- **CORRUPTED:** persisted value differs from the prepared after-image.

Fault hooks must be test-only, impossible to activate through production requests, and absent from production builds/deployments. Prefer dependency injection or a separate test harness over hidden production switches.

Every test captures a before-state snapshot, operation record history, target-row snapshots, lock outcome, and final state. Assertions compare normalized exact values, row cardinality, fingerprint/version fields, and lifecycle version. Do not rely on display formatting alone.

## 3. Canonical synthetic fixtures

Use stable fixture constants so repeated runs produce the same expected canonical bytes and fingerprints. Use a test namespace that cannot collide with real records.

| Fixture | Synthetic values | Purpose |
|---|---|---|
| F-CREATE-01 | operation ID `ams1:payment.create:00000000-0000-4000-8000-000000000101`; transaction `TST-PAY-0001`; customer `TST-CUST-0001`; amount 125000; applied amount 125000; active period | Initial payment create and retry |
| F-REVISE-01 | operation ID `ams1:payment.revise:00000000-0000-4000-8000-000000000102`; transaction `TST-PAY-0002`; customer `TST-CUST-0002`; old amount 90000; new amount 110000; reason `Uji revisi sintetis` | Revision replay and balance idempotency |
| F-CANCEL-01 | operation ID `ams1:payment.cancel:00000000-0000-4000-8000-000000000103`; transaction `TST-PAY-0003`; customer `TST-CUST-0003`; reason `Pembatalan uji sintetis`; actor `test-admin-01` | Cancellation intent binding |
| F-APPROVAL-01 | approval request `TST-APP-0001`; linked operation `ams1:payment.revise:00000000-0000-4000-8000-000000000104`; target transaction `TST-PAY-0004` | Approval/payment state separation |
| F-CONFLICT-01 | reuse F-CREATE-01 operation ID with amount 126000 | Same ID, changed intent conflict |
| F-LEGACY-01 | queue item `q-test-legacy-01` without operation ID/fingerprint; legacy pending marker keyed by transaction | Quarantine; no automatic migration/replay |

Fixture actors, dates, cashier display labels, and periods must be fixed in the test clock. Authenticated actor identity is supplied by the test authentication boundary, not trusted from caller payload. Transport request IDs and offline queue IDs are deliberately distinct from operation IDs.

## 4. Lifecycle transition tests

The coordinator lifecycle under test is:

`RECEIVED → VALIDATED → PREPARED → APPLYING → VERIFYING → COMMITTED`

Terminal alternatives: `REJECTED`, `CONFLICT`, and `MANUAL_REVIEW`.

For each transition, test a journal write that is not applied, applied then throws, and applied but cannot be read back. The coordinator must not assume success from the exception shape.

| ID | Fault point | Expected recovery | Required assertions |
|---|---|---|---|
| J-01 | RECEIVED record NOT_APPLIED | Retry may create the record once | Exactly one operation record; no business writes |
| J-02 | RECEIVED APPLIED_THEN_THROW | Reload by operation ID and verify exact immutable identity | One record; same fingerprint/version; no duplicate record |
| J-03 | VALIDATED transition ambiguous | Read persisted lifecycle/version; resume only if exact expected transition exists | No target writes before validated state is proven |
| J-04 | PREPARED transition ambiguous | Reload immutable prepared plan and compare plan hash/targets | No plan recomputation; no target writes until plan is proven |
| J-05 | APPLYING transition ambiguous | Inspect journal and target states; continue only under deterministic recovery rules | No blind replay |
| J-06 | VERIFYING transition ambiguous | Re-read journal and every target; verify before terminal transition | No COMMITTED based only on flush |
| J-07 | COMMITTED transition APPLIED_THEN_THROW | Lookup operation record; return stored committed result if exact and targets still verify | No second mutation; stable result |
| J-08 | Any transition has wrong version or malformed record | Stop in MANUAL_REVIEW or fail closed | No mutation based on malformed lifecycle state |

For all journal transitions, assert monotonically increasing lifecycle version, immutable operation ID/fingerprint/accepted intent, and an auditable transition history. If storage cannot establish whether a transition persisted, the result must be non-replayable until reconciled.

## 5. Business-write fault matrix

### 5.1 Payment creation

| ID | Fault | Expected state and assertions |
|---|---|---|
| C-01 | Fail before first business write | No transaction row, no balance change; operation remains recoverable and not COMMITTED |
| C-02 | Append transaction row APPLIED_THEN_THROW | Recovery finds exactly one row by transaction ID, verifies exact prepared after-image, and does not append again |
| C-03 | Append NOT_APPLIED | Recovery confirms zero matching rows, then applies the same immutable prepared append once |
| C-04 | Customer balance update fails after transaction append | Journal/targets show partial state; recovery applies only missing prepared target if preconditions still hold, otherwise MANUAL_REVIEW |
| C-05 | Duplicate transaction ID exists before operation | CONFLICT or MANUAL_REVIEW; do not mutate customer balance/status |
| C-06 | Two rows share transaction ID after ambiguous append | MANUAL_REVIEW; never select first row and declare success |
| C-07 | Target row exists but amount/customer/period differs | MANUAL_REVIEW; do not overwrite the unexpected row |
| C-08 | All targets applied, one readback unavailable | No COMMITTED; subsequent recovery must verify all targets before commit |

Creation recovery must use exact transaction-ID cardinality and compare all required prepared fields. It must never treat “row exists” as proof that the row belongs to the same intent.

### 5.2 Payment revision

| ID | Fault | Expected state and assertions |
|---|---|---|
| R-01 | Fail before revision write | Original payment and customer balance unchanged |
| R-02 | Revision row/target APPLIED_THEN_THROW | Read after-image; do not apply the delta twice |
| R-03 | Payment target updated but customer balance not updated | Recover only from immutable prepared absolute writes; otherwise MANUAL_REVIEW |
| R-04 | Customer balance updated but payment target unchanged | Same: reconcile exact before/after states; no recalculation from current mutable inputs |
| R-05 | Existing target matches neither prepared before nor after image | MANUAL_REVIEW; preserve evidence |
| R-06 | Retry uses same operation ID but changed amount/reason/target | CONFLICT; zero business writes |
| R-07 | Same operation ID and same fingerprint after COMMITTED | Return stored result; assert all target values unchanged |
| R-08 | Legacy actionId/requestKey is empty or reused | Must not be accepted as canonical operation identity |

Revision tests must prove that a retry does not recompute a delta from the latest balance or current UI state. The prepared absolute target values and source preconditions are authoritative.

### 5.3 Payment cancellation

| ID | Fault | Expected state and assertions |
|---|---|---|
| X-01 | Fail before cancellation mutation | Original transaction and balance remain unchanged |
| X-02 | Cancellation applied then exception | Recovery verifies exact cancellation after-image; no second balance reversal |
| X-03 | Cancellation state changed but balance reversal not applied | Recover only if all prepared preconditions remain valid; otherwise MANUAL_REVIEW |
| X-04 | Balance reversed but cancellation state unchanged | Same; never repeat reversal blindly |
| X-05 | Retry changes reason, actor, approval provenance, or closed-period authorization | CONFLICT |
| X-06 | Closed-period authorization missing/expired | REJECTED before PREPARED/business writes |
| X-07 | Duplicate or missing cancellation target | MANUAL_REVIEW |
| X-08 | Same ID/fingerprint after COMMITTED | Return stored result with no additional writes |

The canonical intent must bind the cancellation reason, authenticated actor/provenance, relevant period authorization, target transaction, and approval linkage where applicable.

## 6. Archive and mirror target tests

| ID | Condition | Expected result |
|---|---|---|
| A-01 | Exactly one archive sheet and exactly one matching row | Verify exact prepared after-image |
| A-02 | Two archive sheets normalize to the same period key | MANUAL_REVIEW; do not update first match only |
| A-03 | Duplicate transaction rows in one archive sheet | MANUAL_REVIEW |
| A-04 | Archive helper reports false | Operation cannot become COMMITTED |
| A-05 | Archive helper reports true but readback differs | MANUAL_REVIEW |
| A-06 | Archive tab exists but required transaction row is absent | Treat as missing target, not complete archive |
| A-07 | Required history/mirror target missing | No COMMITTED |
| A-08 | Optional target unavailable | Only tolerate if explicitly marked optional in the immutable prepared manifest and business contract |

Every target manifest entry must declare a stable target reference, required/optional status, expected before-image, expected after-image, and verification rule. A helper boolean is diagnostic evidence, not commit proof.

## 7. Concurrency and lock tests

Use barriers to control interleaving; do not depend on timing sleeps.

| ID | Concurrent requests | Expected result |
|---|---|---|
| L-01 | Same operation ID + same fingerprint | One mutation; other caller receives in-progress or stored result |
| L-02 | Same operation ID + different fingerprint | One accepted intent; other caller CONFLICT; no second mutation |
| L-03 | Different operation IDs + same transaction ID | Deterministic conflict/serialization; no duplicate transaction or double balance change |
| L-04 | Different operations for same customer | Serialized or rejected by explicit source-precondition conflict; no lost balance update |
| L-05 | API request races with spreadsheet menu entrypoint | Both must use the same coordinator/lock ownership boundary or menu path must be safely disabled |
| L-06 | Approval races with direct browser revision/cancellation | Immutable approval linkage and target preconditions prevent cross-application |
| L-07 | Lock acquisition timeout | No business writes; return retryable/in-progress only if persisted state supports safe retry |
| L-08 | Lock released after crash/timeout | Next caller re-reads journal and targets before resuming |

Test that the coordinator does not recursively acquire a ScriptLock already held by an outer API/menu wrapper. Lock scope must cover journal identity check, plan selection, target application, verification, and terminal journal transition for the initial conservative design.

## 8. Approval, offline queue, and legacy compatibility

| ID | Scenario | Expected result |
|---|---|---|
| P-01 | Approval request creates linked payment operation | Persist immutable approvalRequestId ↔ operationId relation |
| P-02 | Payment commits but approval status write fails | Do not report both committed; recover approval state independently without repeating payment |
| P-03 | Approval state changes but payment operation is not committed | Approval remains pending/recoverable; no false approval completion |
| Q-01 | Offline queue retries same canonical envelope | Same operation ID/fingerprint; one business mutation |
| Q-02 | Queue transport ID changes but operation envelope is same | Idempotent replay; transport metadata excluded from fingerprint |
| Q-03 | Queue payload is edited after first attempt | Fingerprint conflict; no mutation |
| Q-04 | Legacy queue item lacks operation ID/fingerprint | Retain/quarantine for manual review; do not auto-backfill or auto-replay |
| Q-05 | Legacy ScriptProperties pending marker exists without canonical journal | Manual review path; do not infer identity from transaction number/actionId |
| Q-06 | App optimistic state was applied before server commit, then operation conflicts | UI must not present committed success; rollback/reconciliation behavior must be verified |

Approval state and payment operation state are separate state machines. A successful payment mutation does not implicitly prove approval-state completion, and vice versa.

## 9. Fingerprint and identity negative tests

1. Same operation ID and byte-identical canonical intent: replay is accepted without a second mutation.
2. Same operation ID with changed amount, customer, transaction target, reason, actor binding, period, or approval relation: CONFLICT.
3. Same business transaction ID with a new operation ID: must pass duplicate/business-rule checks; operation ID does not authorize duplicate business transaction.
4. Changed requestId, retry count, queue ID, timestamp transport metadata, or network attempt number: fingerprint remains unchanged when those fields are explicitly excluded.
5. Null, empty string, zero, false, and missing values remain distinct according to the canonical contract.
6. Unknown fingerprint/canonical encoding version: reject safely; do not silently reinterpret.
7. Malformed operation ID, malformed hash, unsupported operation kind, or non-canonical payload: reject before business writes.
8. Authenticated actor is resolved server-side; caller-supplied actor text cannot change authorization or impersonate another actor.

Use the existing known-answer fixtures in audit documents 34 and 37 as cross-runtime vectors. A fixture passes only when TypeScript and Apps Script produce identical canonical text, UTF-8 bytes, and SHA-256 digest. The GAS runner described in document 38 still requires execution in an isolated Apps Script runtime; static parsing is not a substitute.

## 10. Global invariants and pass criteria

A test suite is not green unless all applicable invariants hold:

- **I-01 Identity:** one operation ID maps to one immutable operation kind and fingerprint tuple.
- **I-02 Single application:** one accepted operation causes at most one intended business effect.
- **I-03 Exact target set:** every required target exists exactly once and matches the prepared after-image at COMMITTED.
- **I-04 No false commit:** missing, duplicate, unreadable, or unexpected targets prohibit COMMITTED.
- **I-05 Safe replay:** retries use the stored immutable prepared plan; they do not recompute business intent.
- **I-06 Conflict isolation:** changed intent under the same operation ID causes zero business writes.
- **I-07 Recovery honesty:** ambiguous outcomes become MANUAL_REVIEW rather than optimistic success.
- **I-08 Legacy isolation:** legacy queue and pending markers are retained and never silently promoted to canonical operations.
- **I-09 Authorization:** every replay revalidates required authorization and immutable provenance according to the approved contract.
- **I-10 Auditability:** every state transition and manual-review decision has durable evidence and actor/time provenance.
- **I-11 Scope:** cash reconciliation, meter/photo writes, billing calculation, auth/session changes, and production resources remain untouched.
- **I-12 Cross-entrypoint:** browser, offline replay, menu, and approval paths cannot bypass the coordinator for included operations.

A failed assertion must preserve the fixture and diagnostic evidence. Cleanup occurs only after evidence capture and only within the disposable test resources.

## 11. Required execution report

For each test ID, record:
- test run ID, commit SHA, deployment version, staging spreadsheet/folder identifiers (redacted in shared report);
- fixture and canonical fingerprint versions/hashes;
- injected fault type and exact injection boundary;
- initial journal and business-target snapshots;
- observed journal transitions and target readbacks;
- API/UI outcome and queue state;
- invariant assertions with PASS/FAIL and evidence reference;
- whether recovery was automatic, safely retryable, rejected, or MANUAL_REVIEW;
- cleanup outcome and any orphaned artifacts.

Report static syntax, unit tests, Apps Script runtime, staging spreadsheet/Drive fault injection, browser/offline tests, and real Android tests as separate evidence classes. Never label one class as proof of another.

## 12. Release gate and current decision

T4-01 remains **BLOCKED** until all of the following are satisfied:

1. Owner decisions B-01 through B-10 in document 53 are explicitly closed or recorded as accepted conservative defaults.
2. Journal storage, size limits, retention, backup, permissions, and staging isolation are selected and approved.
3. All mutation entrypoints are proven to use one coordinator boundary, or out-of-scope entrypoints are safely disabled.
4. The prepared target manifest and recovery algorithm are implemented without changing billing semantics or spreadsheet schema unless separately approved.
5. Canonical fixtures pass in TypeScript and actual Apps Script runtime.
6. The applicable fault matrix runs against disposable staging resources with evidence.
7. Independent review confirms no false COMMITTED path, duplicate side effect, or unsafe legacy replay.
8. Post-implementation audit and Android/browser regression gates pass.

**No implementation or resource mutation is authorized by this specification.** The document is a deterministic test design to be reviewed before T4 coding and staging execution.
