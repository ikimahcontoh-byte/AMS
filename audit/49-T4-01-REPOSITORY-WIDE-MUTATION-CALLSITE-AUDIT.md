# T4-01 — Repository-Wide Payment Mutation Call-Site Audit

**Date:** 27 December 2026  
**Baseline:** `17734566c511ee6899180077d3a8f46735457cc2` on `work/wave1b-hardening-review`  
**PR:** #16 — Draft, open, unmerged  
**Mode:** read-only source inventory; this commit adds this document only.

## 1. Result

The focused repository-wide scan confirms the previously identified direct bypasses and adds a clearer distinction between **mutation entrypoints**, **UI wrappers**, **transport/replay helpers**, and **approval orchestration**.

The scan covered all eight Apps Script source files in the PR head (`Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, `StagingBootstrap.gs`, `StagingConfig.gs`, `CanonicalFingerprintEnvelope.gs`, `CanonicalFingerprintEnvelopeGasTests.gs`) and the relevant frontend mutation/queue files.

### Confirmed direct server-side mutation call sites

| Function | Definition | Call sites found | Assessment |
|---|---|---|---|
| `prosesPembayaran` | `Code.gs:1069` | `Api.gs:336` (browser API); `Code.gs:2510` (Spreadsheet menu) | Two distinct entry paths. Menu call bypasses API authentication/route wrapper and has no stable operation ID. |
| `revisiPembayaranApi` | `Code.gs:1495` | `Api.gs:354` (browser API); `Api.gs:4069` (approval executor) | Browser and approval paths converge on function, but approval reuses `idAjuan` as `actionId`. |
| `batalkanPembayaran` | `Code.gs:1739` | `Api.gs:384` (browser API); `Api.gs:4080` (approval executor); `Code.gs:2559` (Spreadsheet menu) | Three distinct callers; approval/menu lack a common stable operation envelope. |
| `rekonsiliasiKas` | `Code.gs:1901` | `Api.gs:395` (browser API); `Code.gs:2610` (Spreadsheet menu) | Separate domain; do not mix into initial payment coordinator without its own ledger/confirmation contract. |

No additional direct invocation of these four mutation functions was found in the other Apps Script files listed above. This is a source-text call-site scan, not runtime proof against dynamically constructed calls or external Apps Script projects.

## 2. Full path map

### 2.1 Browser create payment
`PembayaranView.tsx` invokes the callback `onProcessPayment`; the callback is wired from `App.tsx` to `handleProcessPayment` → `executeProcessPayment`. The handler sends `action: 'processPayment'` through `sendOrQueueActionWithResult`. `Api.gs` routes that action to `prosesPembayaran`.

**Gap:** the transaction number is generated as business transaction identity. It is not a separate operation ID bound to a canonical intent fingerprint. Offline retries therefore lack a durable server-side idempotency key.

### 2.2 Browser revise payment
The history view callback is wired to `handleRevisePayment` → `executeRevisePayment`. The handler creates `actionId` and sends `revisePayment`; API routes to `revisiPembayaranApi`.

**Gap:** `actionId` is currently a cache/retry hint, not a complete operation contract. The pending recovery path is transaction-keyed. Approval also supplies `idAjuan` as `actionId`, conflating two identity domains.

### 2.3 Browser cancel payment
The history view callback is wired to `handleCancelPayment` → `executeCancelPayment`. The handler sends `cancelPayment` with transaction number/reason, but no stable operation ID.

**Gap:** a retry after response loss cannot prove whether it is the same intent. Generating a new ID on each retry would make this worse.

### 2.4 Browser cash reconciliation
`CashReconciliationModal` calls `onReconcileCash`, wired to `handleReconcileCash` in `App.tsx`, which sends `reconcileCash`. API calls `rekonsiliasiKas`.

**Boundary:** this is not a payment create/revise/cancel operation. Exclude from the first payment coordinator slice until its own snapshot, target, and confirmation semantics are specified.

### 2.5 Offline initial send and replay
All relevant App handlers use `sendOrQueueActionWithResult`. The utility can persist an action payload and later replay it through `flushOfflineActions` → `flushQueue`.

**Gap:** queue record `id` is transport metadata, not server operation identity. Replay must preserve an immutable operation envelope from the first attempt. Legacy queue records without one must not be silently upgraded or blindly replayed under a new protocol.

### 2.6 Spreadsheet menu paths
- `dialogPembayaran` calls `prosesPembayaran` directly.
- `dialogRevisiPembayaran` calls `batalkanPembayaran` directly.
- `dialogRekonsiliasiKas` calls `rekonsiliasiKas` directly.

These are genuine direct callers, not hypothetical risks. The payment menu paths bypass `doPost` and therefore cannot be secured by changing only API routing. They require a shared server-side coordinator or an explicit decision to disable/exclude the menu workflows with operator-facing messaging.

### 2.7 Approval orchestration
`Api.gs::approveRevisionRequestApi_` routes an approved `REVISI_BAYAR` request to `revisiPembayaranApi` with `actionId: idAjuan`; `BATAL_BAYAR` calls `batalkanPembayaran` directly.

Approval request state and payment operation state are separate writes. The implementation needs a persisted one-to-one immutable relation `approvalRequestId → operationId` and recovery behavior for either side succeeding while the other fails. Do not use the approval ID itself as the operation ID.

## 3. API action coverage

The API dispatcher contains:
- `processPayment` → `prosesPembayaran`
- `revisePayment` → `revisiPembayaranApi`
- `cancelPayment` → `batalkanPembayaran`
- `reconcileCash` → `rekonsiliasiKas`
- `approveRevisionRequest` → `approveRevisionRequestApi_`

These routes are not the only server entrypoints because menu functions call business functions directly.

## 4. Updated allowlist recommendation

The earlier candidate allowlist remains valid but needs these clarifications:

| File | Decision |
|---|---|
| `Api.gs` | Required for API adapters and approval linkage. Preserve current authentication/authorization checks; do not rely on API route as sole boundary. |
| `Code.gs` | Required for coordinator and direct menu routing. Must prevent uncoordinated direct mutation calls, including internal callers. |
| `src/App.tsx` | Required to create operation identity before first attempt and preserve it through retry/queue for create, revise, cancel. |
| `src/utils/offlineSync.ts` | Required to preserve immutable operation envelope; legacy queue handling is a separate approved cutover. |
| `src/components/views/PembayaranView.tsx` | No change currently indicated; it is a callback consumer, not the mutation owner. |
| `src/components/modals/SyncModal.tsx` | Conditional only if manual-review/legacy queue operator flow requires UI. |
| `Setup.gs`, `Migrasi.gs` | Not allowlisted unless approved storage provisioning/migration is selected and isolated staging resources are verified. |
| New tests | Required: every caller, same-ID/same-fingerprint, same-ID/different-fingerprint, response loss, concurrency, menu retries, approval split failure, queue replay, and fault injection. |

### First slice exclusions
- Cash reconciliation (`reconcileCash` / `rekonsiliasiKas`).
- Meter revision/reset flows.
- Billing arithmetic, sheet schema/formulas, authentication/session, PWA, offline photos.
- Automatic legacy queue identity backfill.
- Any staging/production resource write or deployment.

## 5. Important remaining unknowns

The source scan cannot decide:
1. Whether Spreadsheet payment create/cancel menus remain supported in the first release or are explicitly disabled.
2. How menu callers obtain stable operation IDs before mutation.
3. The business fingerprint fields and actor/cashier semantics.
4. Whether archive/mirror targets are mandatory or optional.
5. Journal storage, retention, quota, and operational recovery design.
6. The operator workflow for legacy offline queue entries.
7. Whether external Apps Script projects or manually invoked functions call these functions outside this repository.

These are release gates, not implementation details to guess.

## 6. Verification limits

- Static source inventory only; no Apps Script runtime was executed.
- No Sheets/Drive/Properties/Cache mutation occurred.
- No staging fault injection, concurrency test, Android test, or browser runtime test occurred.
- The call-site scan covers the repository files at the recorded PR head; external scripts and dynamic invocation cannot be ruled out.

**Conclusion:** direct payment mutation call sites inside this repository are now mapped. T4 implementation is still **BLOCKED** pending business decision closure, storage approval, and explicit final allowlist approval. PR #16 must remain Draft and unmerged.
