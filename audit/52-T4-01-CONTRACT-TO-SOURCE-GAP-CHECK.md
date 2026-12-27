# T4-01 — Coordinator Contract vs Current Source: Independent Gap Check

**Date:** 27 December 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Reviewed PR head:** `b1fc353f2d892082231a0cf651e1dd5c25ae718e`  
**Related contract:** `audit/51-T4-01-COORDINATOR-CONTRACT-DECISION-CLOSURE.md`  
**Mode:** strict read-only source verification; documentation-only.  
**Result:** contract is directionally consistent, but implementation prerequisites are still unmet. This review does not authorize code or resource changes.

## 1. Executive result

A fresh read of the current PR head confirms that document #51 describes a future protocol, not behavior already present in the application. The current source still has three independent mutation entry paths (browser API, Spreadsheet menu, approval executor), no stable operation envelope for create/revise/cancel, legacy transaction-keyed pending recovery, and an offline queue whose item ID remains transport-only.

The highest-risk source behavior remains present: duplicate payment creation can update customer balance/status before comparing the incoming intent with the existing transaction. Revision and cancellation can resume a legacy pending operation without proving that the new request has the same complete intent.

**Disposition:** T4 remains BLOCKED. No application source was changed in this review.

## 2. Current source facts verified

### 2.1 Payment create

**Source:** `Code.gs::prosesPembayaran`, current PR-head lines approximately 1069–1120.

- A caller-provided transaction number is validated, then the function scans `RIWAYAT PEMBAYARAN`.
- When the number already exists, the function reads the old payment amount, remaining amount, method and customer ID.
- Before returning `alreadyProcessed: true`, it may update the customer's remaining balance and payment status and call `SpreadsheetApp.flush()`.
- It does not first compare the incoming customer, amount, method, cashier, note, accepted timestamp/period and provenance to a persisted immutable operation intent.
- The normal menu caller supplies an empty transaction number; the function generates the business transaction number within the existing flow.

**Contract implication:** section 5's read-only legacy transaction lookup is a required behavioral change, not an existing guarantee. The balance/status repair branch needs a separately reviewed compatibility disposition; do not delete or preserve it blindly.

### 2.2 Payment revision

**Source:** `Code.gs::revisiPembayaranApi`, current PR-head lines approximately 1495–1530.

- The retry key is derived from `data.actionId` by stripping characters and truncating it.
- A pending record is looked up by transaction number.
- Matching operation type plus matching `requestKey` resumes `selesaikanPendingTransaksiT4_`.
- The resume branch does not compare a canonical fingerprint of amount, method, cashier, note, reason, actor, authorization provenance or approval linkage.
- If both stored and incoming request keys are empty, the equality check can match.
- A separate CacheService key/note marker is a time-bounded legacy hint, not a durable operation journal.

**Contract implication:** require a new operation envelope before the new coordinator can reach any mutation. Legacy pending markers must be routed to manual review; no empty-key compatibility shortcut.

### 2.3 Payment cancellation

**Source:** `Code.gs::batalkanPembayaran`, current PR-head lines approximately 1739–1760.

- Pending cancellation is looked up by transaction number.
- If the pending operation is `CANCEL_PAYMENT`, the helper is called and success is returned.
- The incoming cancellation reason, actor/session, closed-period authorization and approval provenance are not compared with a complete immutable intent before pending completion.

**Contract implication:** new-protocol resume must use operation ID plus exact fingerprint. Legacy pending cancellation cannot be treated as an idempotent replay.

### 2.4 Browser API adapters

**Source:** `Api.gs`, current PR-head lines approximately 318–410.

- `processPayment` authenticates and passes business fields to `prosesPembayaran`; no operation envelope is passed.
- `revisePayment` authenticates an admin and passes the data object to `revisiPembayaranApi`; current legacy `actionId` remains the retry hint.
- `cancelPayment` authenticates an admin and passes transaction, reason, session and closed-period flag; no stable operation envelope is passed.
- Cash reconciliation is a separate API action and remains outside the first payment-coordinator slice.

**Contract implication:** an API dispatcher guard alone cannot secure the system. The business functions and direct callers must be brought behind the same coordinator.

### 2.5 Spreadsheet menu callers

**Source:** `Code.gs::dialogPembayaran` and `dialogRevisiPembayaran`, current PR-head lines approximately 2493–2580.

- `dialogPembayaran` takes customer and amount, acquires ScriptLock, then directly calls `prosesPembayaran(..., requestedNoTransaksi="", ...)`.
- `dialogRevisiPembayaran` is currently a cancellation dialog and directly calls `batalkanPembayaran`.
- These menu functions include a staging menu guard and audit/cache invalidation behavior, but do not create or persist an operation ID before the mutation call.

**Contract implication:** the menu guard is an environment gate, not an idempotency coordinator. If these menu actions remain enabled, the menu must create/persist a stable identity before any side effect and call the shared coordinator. Otherwise disable them explicitly with operator-facing messaging. Do not leave them as direct bypasses.

### 2.6 Approval executor

**Source:** `Api.gs::approveRevisionRequestApi_`, current PR-head lines approximately 4012 onward.

The approval executor remains a separate orchestration layer. Prior call-site review records that revision execution reuses `idAjuan` as legacy `actionId`, while cancellation calls the business function directly. The current source has no persisted generic `approvalRequestId → operationId` journal link or two-state recovery protocol.

**Contract implication:** approval status and payment operation must remain separate lifecycles with an immutable link. Do not alias approval ID and operation ID.

### 2.7 Frontend operation identity

**Source:** `src/App.tsx`, current PR-head around `executeProcessPayment`, `executeRevisePayment`, and `executeCancelPayment`.

- The payment handlers currently construct optimistic local state and send action payloads through the existing offline transport.
- Revision continues to use the legacy action/retry identifier path; cancellation does not have a stable operation ID.
- The handlers do not persist one immutable operation envelope before the first network attempt and reuse it through all retries.

**Contract implication:** client operation ID creation must occur at the user-intent boundary before the first attempt, not inside a retry callback. The immutable envelope must be preserved across online attempt, enqueue, reload and replay.

### 2.8 Offline queue

**Source:** `src/utils/offlineSync.ts`, current PR-head around `sendOrQueueActionWithResult` and `flushQueue`.

- The queue item has a generated `q-...` ID, creation timestamp, payload, owner and attempt metadata.
- Queue ID is generated by the transport layer and is not a server operation identity.
- Replay sends the saved payload with `offlineQueued: true`; no generic operation envelope is enforced by the transport.
- Current owner filtering and backoff behavior are useful transport protections but do not establish business idempotency.

**Contract implication:** preserve an operation envelope inside the business payload; never promote the queue ID to operation ID. Legacy records lacking the envelope must be quarantined/retained under a separately approved manual-review process.

## 3. Contract consistency and corrections

The following points in #51 are supported by current source and should remain:

1. Operation ID, transaction number, approval ID, request ID and queue ID are distinct domains.
2. The payment create duplicate branch must not mutate before intent comparison.
3. Pending revision/cancellation recovery cannot rely on legacy request keys or transaction number alone.
4. Browser, offline replay, Spreadsheet menu, approval and internal callers must share the same server-side boundary.
5. Cash reconciliation should remain excluded from the first payment slice.
6. Storage selection and provisioning remain blocked pending explicit approval and staging isolation evidence.

One important implementation nuance should be made explicit in future code design: the frontend currently performs optimistic state updates before the server response. The server journal protocol cannot by itself make local optimistic state durable or correct. The implementation must preserve existing rollback/queue semantics and ensure the UI distinguishes queued, committed, conflict and manual-review outcomes without treating local optimistic success as server commit. Do not redesign the optimistic model until its existing invariants and tests are mapped.

## 4. Additional release blockers surfaced by the fresh read

| ID | Blocker | Why it matters | Required before integration |
|---|---|---|---|
| GAP-01 | Existing create duplicate branch performs customer repair writes before intent equality | A transaction ID collision or changed retry payload can mutate state and still return already-processed | Define legacy duplicate disposition and prove lookup is read-only before any write |
| GAP-02 | Revision pending recovery accepts request-key equality, including empty-key equality | A retry hint is not full intent identity | New operation envelope mandatory; legacy pending marker manual review |
| GAP-03 | Cancellation pending recovery ignores incoming reason/provenance | Different intent can complete an earlier pending mutation | Exact operation fingerprint match required |
| GAP-04 | Spreadsheet menu directly calls mutation functions | API-only guard leaves bypass | Integrate menu before first side effect or explicitly disable |
| GAP-05 | Approval/payment lifecycles have no durable operation link | Split failure can cause false approval or duplicate mutation | Immutable link and recovery state machine |
| GAP-06 | Offline queue ID is generated in transport layer | It changes meaning across retries and cannot identify immutable intent | Generate operation ID at user-intent boundary and persist envelope |
| GAP-07 | Frontend optimistic state precedes server commit | Server result and local optimistic state can diverge | Map and test queued/committed/conflict/manual-review rollback behavior |
| GAP-08 | No selected journal storage or quota/retention evidence | Recovery guarantees cannot be implemented or measured | Approve storage after disposable staging validation |

## 5. Required implementation order — no partial payment mutation patch

Once the owner approves decisions and allowlist, implement in this order:

1. **Coordinator contract tests first:** lifecycle transitions, replay matrix, canonical field schemas, conflict behavior and prepared-plan invariants.
2. **Storage adapter and readback:** only after storage architecture, size, retention and staging isolation are approved. Fail closed on unavailable/ambiguous journal state.
3. **Server coordinator:** make it the only path to protected payment writes; preserve existing calculation rules and record immutable plan/preconditions/target manifest.
4. **Legacy guard:** route old pending markers and old queue records to retained manual review; make legacy duplicate transaction lookup read-only until explicitly resolved.
5. **Browser adapter:** create operation ID before first attempt and preserve exact envelope through retry.
6. **Offline queue adapter:** persist/replay exact envelope; quarantine legacy items without mutating or deleting them.
7. **Menu adapter:** stable identity before mutation, or disable with visible explanation.
8. **Approval adapter:** immutable request-to-operation relation and split-failure recovery.
9. **Fault injection and staging:** interruption at every lifecycle transition and every target write, concurrent duplicate requests, response loss, restart, queue replay and menu timeout.
10. **Independent review:** no merge or deployment until source review and runtime evidence pass.

Do not implement only a fingerprint comparison in one function, only an API middleware guard, or only a journal marker around existing non-idempotent writes. Those partial changes would leave known bypasses and recovery gaps.

## 6. Verification limits

- Static source review against the PR head recorded above.
- No Apps Script runtime execution.
- No live Sheets/Drive/Properties/Cache changes.
- No staging fault injection or concurrent request tests.
- No browser or Android runtime tests.
- External Apps Script projects and dynamic invocation outside this repository are not ruled out.

**Final disposition:** #51 is a coherent target contract proposal, not proof of readiness. T4-01 remains **BLOCKED** pending explicit owner decisions, storage approval, final allowlist approval, complete coordinator implementation and runtime recovery evidence. PR #16 must remain Draft and unmerged.
