# T4-01 — Coordinator Entrypoint Map and File-Level Allowlist Proposal

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review` · **PR:** #16 (Draft; unmerged)  
**Source baseline:** `b63f90b4e5bf81528873b709eec053ce62c59cb8`  
**Scope:** read-only source map; this commit changes documentation only. No app code, Sheets, ScriptProperties, Cache, Drive, offline queue, or deployment was changed.

## 1. Conclusion

T4-01 mutation integration remains **BLOCKED**. Current payment callers converge on legacy business functions, not one operation coordinator. A server-side boundary is mandatory: changing only `doPost` would leave Spreadsheet menu and internal Apps Script callers able to bypass it.

Mapped paths:
- Browser payment create → `doPost(processPayment)` → `prosesPembayaran`.
- Browser payment revise → `doPost(revisePayment)` → `revisiPembayaranApi`.
- Browser payment cancel → `doPost(cancelPayment)` → `batalkanPembayaran`.
- Browser cash reconciliation → `doPost(reconcileCash)` → `rekonsiliasiKas`.
- Offline initial attempt/replay → `sendOrQueueActionWithResult` / `flushQueue` → same API routes.
- Spreadsheet menu create/cancel/reconcile → direct calls to business functions, bypassing `doPost`.
- Revision approval → approval route → internal payment revise/cancel calls.
- Other internal callers still require exhaustive repository-wide call-site verification before integration.

## 2. Entrypoint inventory

| Path | Current source and behavior | Identity gap / T4 requirement |
|---|---|---|
| Browser create | `src/App.tsx` sends `processPayment` with locally generated `noTransaksi`; `Api.gs` authenticates Admin/Petugas then calls `prosesPembayaran`. | Transaction number is business identity, not operation identity. Require stable operation ID + fingerprint before first side effect. |
| Browser revise | `src/App.tsx` generates `actionId` (UUID or fallback) and sends `revisePayment`; `Code.gs::revisiPembayaranApi` uses it for a Cache key, while pending recovery remains transaction-keyed. | Existing actionId is not yet a server-enforced immutable operation identity. Bind to a versioned fingerprint and frozen plan only after contract closure. |
| Browser cancel | `src/App.tsx` sends `cancelPayment` with transaction and reason; no operation ID. | No stable retry identity. Never generate a fresh ID on each retry. |
| Browser cash reconcile | `src/App.tsx` sends `reconcileCash` with a reconciliation transaction number, target, category, reason and confirmation. | Separate operation domain; exclude from first payment create/revise/cancel rollout pending ledger-snapshot and menu-parity decisions. |
| Offline initial attempt | `src/utils/offlineSync.ts::sendOrQueueActionWithResult` stamps payload and may enqueue it. Queue record has transport `id`, timestamp, owner and retry metadata. | Queue ID is not operation ID. Stable operation envelope must be part of payload before first network attempt and remain unchanged. |
| Offline replay | `flushOfflineActions` / `flushQueue` replay FIFO for current owner; Web Locks reduce duplicate local flushes. | No operation identity enforcement today. Legacy items without identity must be retained and excluded from new-protocol auto replay after separately approved cutover; never auto-backfill. |
| Spreadsheet create menu | `Code.gs::dialogPembayaran` calls `prosesPembayaran` directly with blank requested transaction number. | Bypasses API coordinator; must enter shared coordinator or be explicitly disabled with clear operator messaging. |
| Spreadsheet cancel menu | `Code.gs::dialogRevisiPembayaran` calls `batalkanPembayaran` directly. | Same bypass and no operation ID. |
| Spreadsheet cash menu | `Code.gs::dialogRekonsiliasiKas` calls `rekonsiliasiKas` directly. | Separate domain; not in first payment slice. |
| Approval revise | Approval executor in `Api.gs` calls `revisiPembayaranApi` for `REVISI_BAYAR`, passing `idAjuan` as `actionId`. | Approval ID and operation ID are conflated. Persist immutable `approvalRequestId → operationId` relation; separate state machines. |
| Approval cancel | Approval executor calls `batalkanPembayaran` for `BATAL_BAYAR`; no stable operation ID is passed. | Must pass a previously persisted operation identity. Never create it after mutation starts. |
| Internal callers | Business functions are callable from within Apps Script. | Final exhaustive call-site scan and enforced no-bypass boundary required. |

## 3. Source-backed findings

1. `Api.gs::doPost` dispatches create/revise/cancel/reconcile to legacy functions. Auth checks exist at the route, but they do not cover internal/menu callers.
2. `Code.gs::prosesPembayaran` checks transaction-number duplicates and pending customer recovery. That is not a same-operation-ID/same-fingerprint contract.
3. `Code.gs::revisiPembayaranApi` uses `actionId` for a cache key, but recovery lookup uses transaction number and requestKey.
4. `Code.gs::batalkanPembayaran` can resume a pending cancellation by transaction number without a canonical operation fingerprint comparison.
5. `selesaikanPendingTransaksiT4_` is a legacy pending-intent recovery helper, not a general journal with immutable operation identity, full target manifest, verified lifecycle transitions, and retained committed result.
6. `Api.gs` approval execution performs payment mutation separately from approval-request status update. Partial failure can leave the two state machines divergent unless linked and recoverable.
7. Offline queue `id` is transport metadata; it cannot prove whether an earlier request already mutated the server before a response was lost.

## 4. Required coordinator boundary

One server-side coordinator must own all payment mutations regardless of caller. Suggested conceptual stages (names are illustrative, not an approved API):
- accept/authenticate and validate operation envelope;
- look up operation ID under a serialization boundary;
- derive a read-only source snapshot and immutable absolute write plan;
- persist PREPARED and verify it before business writes;
- persist APPLYING before first target write;
- apply only the immutable plan;
- read back every required target;
- persist and verify COMMITTED result;
- route ambiguity to MANUAL_REVIEW, never blind replay.

Same ID + same fingerprint may return the committed result without rewriting. Same ID + changed fingerprint must conflict. APPLYING/VERIFYING are recovery states, not automatic retry authorization. Storage choice remains open; do not provision resources yet.

## 5. Candidate file-level allowlist (proposal only)

This is **not authorization to edit these files now**. Final allowlist depends on business-decision closure, storage choice, and a separately approved implementation scope.

| File | Candidate scope | Guardrails |
|---|---|---|
| `Api.gs` | Route browser create/revise/cancel and approval execution through coordinator; preserve existing auth/role checks. | No unrelated routes, auth/session changes, meter actions, or reconciliation in first slice. |
| `Code.gs` | Add coordinator/journal adapters; route direct payment menu callers through same coordinator; prevent internal bypass. | No billing arithmetic, period policy, sheet layout/header/formula, or cash reconciliation changes. |
| `src/App.tsx` | Generate stable operation IDs before optimistic mutation/first request; retain identity across retries and queue payload; handle conflict/manual-review results. | Preserve existing optimistic rollback and unrelated UI behavior. |
| `src/utils/offlineSync.ts` | Preserve immutable operation envelope on enqueue/replay; implement safe legacy-item retention/non-replay only after cutover approval. | Never delete, auto-backfill, reassign IDs, or silently replay legacy items. |
| `src/components/modals/SyncModal.tsx` | Only if an agreed manual-resolution workflow requires operator visibility. | No destructive queue controls; conditional. |
| `src/components/views/PembayaranView.tsx` | Only if final call graph shows it owns mutation identity/state. | Current inspected mutation handlers are in App.tsx; avoid unnecessary edits. |
| `Setup.gs` / `Migrasi.gs` | Only if approved journal storage requires provisioning/migration in independently verified disposable staging. | Not currently allowlisted. No resource mutation authorized. |
| New tests | Coordinator contract, fake storage, cross-runtime fixtures, concurrency and fault-injection tests. | Synthetic fixtures first; staging only after separate approval. |
| New docs | Decision register, implementation plan, runbook and test matrix. | Documentation-only work may continue in Draft PR. |

### Explicit first-slice exclusions
- `rekonsiliasiKas` / `reconcileCash` (separate ledger and confirmation contract).
- Meter revisions/resets except approval wrapper behavior strictly needed for payment approvals.
- Billing formulas, balances, period rules, payment display semantics, auth/session, PWA, offline photo subsystem.
- Automatic migration of legacy offline queue.
- Production/staging writes, deployment, or merge.

## 6. Unresolved gates

Before code integration, close or explicitly defer:
- stable operation-ID ownership across browser, offline, menus and approval;
- exact create duplicate-intent behavior and fingerprint fields;
- authenticated actor versus editable cashier display name;
- revision/cancellation reason and closed-period authorization semantics;
- required/optional archive targets;
- whether menu create/cancel remain supported;
- legacy queue manual-resolution and cutover workflow;
- storage choice, limits, retention, locking, backup and recovery;
- explicit exclusion and future treatment of cash reconciliation.

The prior decision register contains proposals, not owner-approved decisions. Do not infer approval from current implementation.

## 7. Verification and limits

Completed: inspected relevant source ranges in `Api.gs`, `Code.gs`, `src/App.tsx`, and `src/utils/offlineSync.ts`; mapped the paths above.

Not completed: exhaustive repository-wide search for every direct/indirect caller; Apps Script runtime; disposable staging Sheet/Drive tests; fault injection; concurrent request tests; browser/Android tests; queue migration tests; live storage quota validation.

Therefore this is a high-confidence initial map, **not** proof that every internal caller has been enumerated.

## 8. Next safe step

Run a focused repository-wide call-site audit for `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, `rekonsiliasiKas`, approval execution, and all four API action strings. Reconcile that inventory with the decision register, then request explicit approval for the final bounded allowlist and storage design.

T4 mutation-path integration remains **BLOCKED**. PR #16 remains Draft and unmerged.