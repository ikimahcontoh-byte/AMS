# Wave 1B — T4 Business Decision Closure Plan

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Basis:** current staging branch source plus audit documents #28–#34.  
**Mode:** strict source review and documentation only.  
**Status:** SOURCE-PROVEN ITEMS CLOSED; PRODUCT-SEMANTIC ITEMS HELD FOR EXPLICIT OWNER DECISION.

## 1. Executive result

The protocol-level decisions are stable enough to test in isolation. The business-level fingerprint schemas are not. Several questions change the meaning of a payment or the evidence used to recover it; they cannot be safely settled by choosing whichever source path is easiest to implement.

This document narrows the remaining decisions to a small set of explicit product choices, provides a conservative recommendation for each, and identifies what can proceed without changing application behavior.

## 2. Items resolved from source — no product decision required

| ID | Source-proven result | Contract consequence |
|---|---|---|
| S-01 | Browser payment payload sends `jumlahBayar` from the UI's already-applied amount; `uangDiterima` is not sent by `executeProcessPayment`. | Browser intent must not invent a cash-received amount. |
| S-02 | Spreadsheet menu invokes `prosesPembayaran` directly with no requested transaction number; GAS generates one. | Menu path needs a server-issued pre-write operation identity before it can enter the new protocol. |
| S-03 | `offlineSync.stamp()` stamps period and client timestamp before the initial attempt/queue; queue item ID is generated separately. | Queue ID is transport identity, not operation identity. |
| S-04 | Online payment date is server-derived; offline replay may use bounded client timestamp and active-period validation. | Freeze accepted business date/period in the prepared plan; do not recalculate during retry. |
| S-05 | Revision and cancellation derive absolute targets from mutable customer, meter, payment, and archive state. | Persist source preconditions and absolute target plan before first side effect. |
| S-06 | Cash reconciliation difference depends on the eligible ledger total at execution. | Bind the prepared operation to an exact ledger snapshot, not target cash alone. |
| S-07 | Revision request approval executes the payment mutation before marking the request APPROVED. | Request lifecycle and operation lifecycle require a durable link and recoverable two-step completion. |
| S-08 | Existing payment duplicate-ID path may write customer balance/status before verifying payload equality. | Existing-ID branch must become read-only status/conflict resolution before any repair/write. |

These are source findings, not proposals to change business rules.

## 3. Product decisions that cannot be inferred safely

### D-01 — Payment amount meaning

**Observed:** browser sends amount applied to arrears; the menu/server function can represent amount received and calculate change.

**Recommended conservative rule:**
- Keep browser semantics as `amountApplied` because that is the actual payload today.
- Keep menu semantics as a distinct `amountReceived` adapter until the product owner explicitly chooses whether to align them.
- Do not add a synthetic received amount to browser requests.
- Do not change billing calculations or historical note representation as part of fingerprint work.

**Required owner decision:** should future browser payments capture and persist cash received/change, or should browser remain strictly amount-applied?

### D-02 — Business date and period

**Observed:** online requests use server date; offline replay can use a bounded client timestamp, and period is validated against active setting.

**Recommended conservative rule:**
- Preserve current date acceptance policy.
- At first server acceptance, persist the exact resolved business date, period, timezone, and source (server vs accepted offline timestamp).
- All retries use the persisted result; never recompute from a later server date or changed active period.
- Menu actions use server time unless existing menu code explicitly supplies a supported date.

**Required owner decision:** should an offline payment created before a month boundary retain its original accepted client date when synchronized after the active period changes, or continue to be rejected under current active-period policy? Existing source currently rejects period mismatch; this recommendation does not authorize changing that behavior.

### D-03 — Cashier display versus authenticated actor

**Observed:** authenticated username/display name is supplied by session in Web App paths, while legacy direct menu calls can pass a display actor value.

**Recommended conservative rule:**
- Separate `actorUserId/username` and role (authenticated provenance) from `cashierDisplayName` (business display field).
- Never accept client-supplied actor identity as authorization.
- Preserve current display-name write behavior per entry point until the owner decides whether cashier display can be edited.
- Recheck role and closed-period authorization on every retry/recovery request.

**Required owner decision:** should cashier display name be editable and preserved as a business field, or always be the authenticated operator's profile name?

### D-04 — Revision note and reason

**Observed:** revision payload carries `keterangan` and `alasan`; both affect history/note content in different ways.

**Recommended conservative rule:** keep both distinct and preserve existing normalization. Fingerprint both if both can alter persisted effects. Do not merge them or substitute one for the other.

**Required owner decision:** none unless the product intends to simplify the existing two-field behavior. The safe baseline is to retain both.

### D-05 — Cancellation reason and approval provenance

**Observed:** direct browser, menu, and approval paths provide reason text differently; approval has an ID separate from the transaction.

**Recommended conservative rule:**
- Bind the normalized cancellation reason and closed-period intent to the operation fingerprint.
- Store approval request ID as a separate immutable provenance link.
- Store authenticated approver separately and revalidate authorization.
- Same operation ID with changed reason or target is a conflict.

**Required owner decision:** whether the approval request's reason should be combined with the original requester reason or stored as two distinct fields. Until decided, preserve both fields separately in the journal and continue existing display formatting.

### D-06 — Archive requirements

**Observed:** archive writes are conditional on closed-period/archive state; current helper outcomes are not fully verified by caller.

**Recommended conservative rule:** for a target that the operation plan marks as required, missing, duplicate, or unverifiable archive rows lead to MANUAL_REVIEW. Never silently skip a required target. Optional archive writes must be explicitly marked optional in the prepared plan.

**Required owner decision:** confirm whether each closed-period revision/cancellation archive target is mandatory or optional. No schema changes are assumed.

### D-07 — Cash reconciliation

**Observed:** the difference is calculated from the eligible ledger total; menu and Web App have different identity/confirmation capabilities.

**Recommended conservative rule:** keep cash reconciliation outside the first T4 mutation rollout. Before integration, add stable operation identity to menu and bind the prepared plan to period + exact eligible ledger snapshot + computed difference + category + reason + confirmation. This is a separate operation domain from payment create/revise/cancel.

**Required owner decision:** confirm the ledger inclusion/exclusion rules and whether menu reconciliation must support the same large-difference confirmation as Web App. Do not alter ledger arithmetic.

### D-08 — Direct Spreadsheet menu compatibility

**Observed:** menu functions call business functions directly and cannot be protected solely by doPost.

**Recommended conservative rule:** route menu calls through a shared server-side operation coordinator or create/persist a stable operation ID before calling the business function. Do not create the ID after a mutation begins. Preserve existing menu UI and business validation where possible.

**Required owner decision:** whether menu actions remain supported in the first T4 release. If yes, they must be integrated; if no, they must be explicitly disabled with an operator-visible explanation, not silently bypass the protocol.

### D-09 — Legacy offline queue

**Observed:** legacy queue entries lack operation identity/fingerprint and are replayed by transport ID.

**Recommended conservative rule:** retain legacy items and place them in a non-replayable manual-review state once the new protocol is enabled. Do not delete, auto-upgrade, reassign operation IDs, or replay them through the new mutation path. Preserve access to the existing queue data for controlled reconciliation.

**Required owner decision:** define the operator workflow and UI for manually resolving retained items before rollout. No automatic migration is safe.

## 4. Work that can proceed now without product behavior changes

1. Keep the five synthetic envelope fixtures in #34 as byte-level reference vectors. Their SHA-256 values and UTF-8 hex have now been independently checked.
2. Implement a standalone TypeScript reference encoder and unit tests that consume only synthetic fixtures; do not connect it to application actions.
3. Create a separately reviewed Apps Script-compatible pure encoder/harness that consumes the same synthetic fixtures; do not call it from business functions.
4. Compare canonical text, UTF-8 bytes, and SHA-256 across both runtimes.
5. Add negative encoding fixtures (invalid envelope version, malformed field pair, invalid Unicode handling, forbidden non-finite numbers) only at the protocol layer.
6. Keep operation-specific fixture schemas blocked until D-01 through D-09 are resolved or explicitly scoped out of the first release.

These activities must remain isolated from production payloads and mutations. Any implementation commit must use a separate, explicit code allowlist and remain Draft/unmerged.

## 5. T4 rollout gate

T4 must not be called complete until all of the following are proven:
- Every browser, offline queue, menu, approval, and internal direct caller enters the same operation coordinator.
- Operation identity is persisted before the first side effect.
- Intent and operation fingerprints are bound to frozen schemas and independently verified fixtures.
- Prepared write plan records exact source preconditions, absolute targets, target uniqueness, and required/optional target classification.
- Every target is read back and verified before lifecycle reaches COMMITTED.
- Ambiguous/partial writes remain recoverable and block conflicting mutations; they never become automatic retry authorization.
- Fault injection proves recovery behavior at every write boundary.
- Legacy queue records remain retained and excluded from automatic new-protocol replay.
- Disposable staging resources are independently identified and separately authorized before any runtime mutation.

## 6. Safety boundary

No application code, spreadsheet schema, Properties, Cache, Drive, queue, or deployment was changed. This register does not authorize journal provisioning or production/staging data mutation. It does not close T4-01.

**Conclusion:** continue with isolated cross-runtime encoding harnesses and synthetic protocol tests. Do not create business fingerprints or attach them to payment mutations until the remaining business semantics and all entry points are settled.
