# T4-01 — Owner Decision Record and Remaining Evidence

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 (Draft; do not merge)  
**Basis:** decision register #33, closure plan #35, coordinator design #47–#52, and current source review.  
**Mode:** documentation-only; no application, Sheet, Drive, Properties, Cache, queue, or deployment mutation.

## 1. Executive disposition

The review does **not** justify implementing the payment coordinator yet. The remaining items are not merely coding preferences: they determine the accepted meaning of payment requests, operator workflows, or which persistent resource is allowed to become the recovery journal.

This record separates decisions that can be frozen as compatibility constraints from decisions requiring an explicit product/operations choice. It intentionally does not treat silence or a general instruction to continue as approval to change payment semantics, create a journal sheet, or disable existing menu workflows.

**Current recommendation:** keep T4 payment mutations blocked; continue only source-level evidence collection and isolated protocol tests. T3-02 and T7-01 work already in PR #16 remains independent of this T4 gate.

## 2. Decision status

| Register item | What source/design establishes | Conservative disposition | Gate |
|---|---|---|---|
| B-01 / D-01 — browser amount | Browser submits the amount applied to arrears; it does not submit cash received/change. Menu path has different received/applied semantics. | Freeze browser intent as applied amount only. Keep menu adapter distinct. Never synthesize cash received/change. | Compatibility default is safe; product choice about future cash-received capture remains open. |
| B-02 / D-02 — date and period | Online date is server-derived; offline timestamp is stamped before first attempt and period is validated against active settings. | Preserve current acceptance/rejection policy. Persist the first accepted date/period/source/timezone in the prepared plan; never recompute on retry. | Month-boundary product policy remains open; no behavior change authorized. |
| B-03 / D-03 — cashier identity | Web App actor comes from authenticated session; menu may supply a display value. | Separate authenticated actor/provenance from cashier display. Never trust a client display field for authorization. Preserve current per-entry-point display behavior. | Owner must decide whether cashier display is editable in a future product release. |
| B-04 / D-04 — revision note/reason | Both `keterangan` and `alasan` exist and can affect persisted history text. | Keep both distinct; preserve current normalization and formatting. | Can be frozen as a no-behavior-change compatibility rule. |
| B-05 — meter precision | Meter record validation/storage precision is not established as part of the payment protocol review. | Exclude meter operations from T4 payment fingerprint scope. | Separate source audit required before any meter protocol. |
| B-06 / D-06 — archive targets | Archive writes depend on period/archive state; current caller does not prove all outcomes. | Any target classified required must be uniquely identified and read-back verified; otherwise MANUAL_REVIEW. Do not silently skip. | Exact required/optional target matrix must be derived from source and approved before implementation. |
| B-07 / D-07 — cash reconciliation | Difference depends on eligible ledger total at execution; menu and Web App confirmation/identity differ. | Exclude cash reconciliation from first T4 mutation rollout. | Separate ledger inclusion rules and menu parity decision required. |
| B-08 — approval link | Approval mutation and approval-status update are separate writes; request ID is not an operation ID. | Persist an immutable approvalRequestId-to-operationId relation; recover approval completion separately from payment commit. | Journal schema/storage and failure policy require explicit approval. |
| B-09 / D-08 — Spreadsheet menu | Direct menu calls bypass doPost and currently reach mutation functions directly. | Every supported menu mutation must enter the same coordinator before side effects. Do not create an ID after mutation starts. | Decide whether menus are in the first T4 release. If yes, integrate; if no, explicitly disable with operator-visible messaging before rollout. |
| B-10 / D-09 — legacy queue | Existing queue records have transport IDs but lack complete operation identity/fingerprint. | Retain legacy items; do not backfill IDs, auto-replay through new protocol, or delete. | Manual-review/operator resolution workflow must exist before enabling new-protocol replay. |

## 3. Decisions safe to freeze now

The following are protocol safety constraints, not changes to existing business rules:

1. Operation ID, business transaction ID, approval request ID, HTTP request ID, legacy actionId/requestKey, and offline queue item ID remain separate identifiers.
2. Transport metadata is excluded from business intent fingerprints.
3. Authenticated actor/role are server-derived provenance; each retry/recovery rechecks current authorization.
4. Same operation ID + same fingerprint may return the stored lifecycle/result, but must never reapply business writes. Different fingerprint/version is a conflict.
5. A fingerprint alone is never write authorization. The server must durably persist the immutable accepted intent, prepared absolute write plan, source preconditions, target manifest, and lifecycle before the first side effect.
6. A retry resumes only the same immutable prepared plan. It must not recalculate deltas from changed balances, ledger totals, or current period.
7. Ambiguous or unverifiable writes become MANUAL_REVIEW and block conflicting mutation; they are not permission for blind replay.
8. Legacy queue records without the complete envelope remain retained and outside automatic new-protocol replay.
9. Payment creation/revision/cancellation, approval lifecycle, and cash reconciliation are separate operation domains even when linked.
10. No changes to billing arithmetic, spreadsheet schema, auth/session, IndexedDB layout, or production resources are implied by these rules.

## 4. Remaining decisions that require an owner choice

### 4.1 Scope of first T4 rollout

**Recommendation:** limit the first coordinator rollout to payment create/revise/cancel only if every browser, offline, menu, approval, and internal caller for those three operations can be covered. Do not include cash reconciliation or meter writes in the first release.

If the menu path cannot be made safe in the same release, do not leave it as an unguarded bypass. Either include it or explicitly defer rollout of the protected mutation protocol until a safe operator workflow is approved.

### 4.2 Journal storage and provisioning

Options previously identified are ScriptProperties, a dedicated journal sheet, or a hybrid. None is proven sufficient yet for quota, concurrency, retention, recovery, and operational inspection.

**Recommendation:** do not choose storage based on implementation convenience. First produce a bounded comparison covering:
- atomicity/concurrency guarantees available in Apps Script;
- per-record and total storage limits, quota behavior, and growth/retention;
- ability to persist before/after write manifests and verify transitions;
- lock scope and contention with existing ScriptLock usage;
- operator inspection/export and manual-review workflow;
- backup/restore and staging isolation;
- behavior when journal persistence fails before or after a business write.

No `TXN_JOURNAL` sheet, headers, Properties keys, or Cache keys may be provisioned until the storage decision and staging resource identity are explicitly approved.

### 4.3 Month-boundary offline policy

**Recommendation:** retain the current active-period mismatch rejection. A queued payment must not silently be reassigned to a new period. If a future policy accepts a prior-period offline payment, it needs a separately specified authorization and accounting rule, not a retry shortcut.

### 4.4 Cashier display and approval reasons

**Recommendation:** preserve existing display output and store provenance fields separately. For cancellation/revision approvals, preserve requester reason and approver/approval reason separately; do not concatenate or overwrite them in the journal. Existing user-facing formatting should remain unchanged until separately approved.

## 5. Evidence still required before implementation

| Evidence | Why it matters | Status |
|---|---|---|
| Exact archive target matrix by operation and open/closed period | Defines required targets and safe MANUAL_REVIEW conditions. | Not complete. |
| Complete internal/direct caller inventory, including dynamic dispatch and menu handlers | Prevents uncoordinated bypasses. Existing scan is static source-text evidence only. | Static inventory exists; runtime proof absent. |
| Storage/quota/concurrency/retention comparison | Prevents choosing a journal that cannot safely support recovery. | Not complete. |
| Disposable staging resource identity and isolation proof | Prevents accidental production Sheet/Drive/Properties mutation. | Not established for journal provisioning. |
| Deterministic recovery plan for each write boundary | Needed to resume/stop safely after partial execution. | Architecture proposed; not implemented or fault-tested. |
| Cross-runtime operation-specific known-answer fixtures | Prevents TS/GAS canonicalization divergence for actual intent schemas. | Generic envelope fixtures exist; operation schemas blocked. |
| Legacy queue manual-review workflow | Prevents silent loss or unsafe replay of existing pending actions. | Not implemented. |
| Browser/menu/offline/approval integration tests and injected failures | Proves every entry point shares one coordinator. | Not run. |
| Apps Script runtime and disposable Sheet/Drive fault-injection evidence | Static parsing is not runtime proof. | Not run. |

## 6. Proposed implementation gate

T4 code work may be re-opened only after all of the following are recorded:

- [ ] Product/operations scope for browser, menu, approval, and legacy queue is explicit.
- [ ] B-01 through B-10 are either accepted as conservative defaults, explicitly deferred out of scope, or answered with a documented business rule.
- [ ] Journal storage is selected with quota, concurrency, retention, recovery, and inspection evidence.
- [ ] Staging spreadsheet/Drive resources are identified as disposable and isolated from production.
- [ ] Final per-file allowlist and exact permitted changes are approved.
- [ ] Operation-specific schemas and independent TS/GAS fixtures are complete.
- [ ] All entry points are routed through the same coordinator before side effects.
- [ ] Readback verification and fault injection cover every write boundary.
- [ ] Legacy queue retention/manual review is implemented and tested.
- [ ] Independent review confirms no uncoordinated mutation path remains.

## 7. Explicit non-actions

This document adds no application code and does not:
- create or alter a spreadsheet tab/schema;
- write ScriptProperties or Cache;
- mutate Drive files or offline queue data;
- alter billing/payment calculations or historical records;
- deploy Apps Script, publish the web app, merge a PR, or touch production.

**Conclusion:** the next safe T4 step is a focused source-evidence review of archive targets and journal-storage constraints, not coordinator implementation. PR #16 must remain Draft and unmerged.
