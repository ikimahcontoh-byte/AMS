# T4-01 — Coordinator Contract and Decision Closure Proposal

**Date:** 27 December 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft, open, unmerged  
**Mode:** documentation-only decision proposal; no application or runtime-resource mutation.  
**Status:** CONTRACT PROPOSAL READY FOR OWNER REVIEW; BUSINESS DECISIONS AND STORAGE APPROVAL REMAIN OPEN.

## 1. Purpose and boundary

This document consolidates the canonical-envelope decisions, business decision register, operation-journal architecture, repository-wide call-site map, and legacy retry findings into one implementable contract proposal.

It is not a claim that T4 is implemented or safe to deploy. It does not authorize payment code changes, a journal store, Sheets schema changes, ScriptProperties/Cache writes, queue migration, staging-resource writes, or deployment. Recommendations below are conservative defaults, not owner decisions. Items marked **OWNER DECISION** remain open until explicitly accepted.

The first implementation slice should cover payment create, revise, and cancel only. Cash reconciliation is a separate domain and remains excluded.

## 2. Identity domains — never alias these values

| Identity | Meaning | Creation/authority | Must not be used as |
|---|---|---|---|
| `operationId` | One immutable requested mutation intent and its recovery lifecycle | Generated once by the initiating client before first attempt, or by a server-side menu adapter before any side effect; strict UUID-v4-derived format | Transaction number, approval ID, queue ID, request ID |
| `noTransaksi` | Business payment record identifier | Existing client/server allocation rules; menu may reserve server-side | Retry/idempotency key |
| `approvalRequestId` / `idAjuan` | Workflow request to approve/reject a revision or cancellation | Approval subsystem | Operation ID |
| `offlineQueueItemId` | Local transport queue record identity | Offline queue | Operation ID or business intent |
| `requestId` | One HTTP/API transport attempt | Server/API transport | Stable retry identity |
| legacy `actionId` / `requestKey` | Historical retry hint | Existing code | Proof of same intent or authorization |

Canonical operation ID proposal: `ams1:<operation-kind>:<UUID-v4>`. Operation kind is fixed to the accepted mutation domain. It is generated once, persisted with the client intent before the first network attempt, and preserved byte-for-byte through retry and queue replay. The server validates syntax and kind; it does not trust client-supplied actor identity.

**OWNER DECISION:** confirm whether operation IDs are generated client-side for browser actions and server-side for direct menu actions as proposed. If any other caller exists outside this repository, it must be identified before enforcement.

## 3. Canonical intent and fingerprint contract

Retain the independent version fields already specified in document #33:

- `canonicalEncodingVersion`: byte serialization contract.
- `intentFingerprintVersion`: operation-specific accepted-intent field schema.
- `operationFingerprintVersion`: operation identity/fingerprint envelope contract.

The canonical envelope remains a tagged positional array, compact JSON encoded as UTF-8 without BOM or trailing newline, SHA-256 lowercase 64-character hex. Field ordering is explicit; object-key enumeration is never used. NFC, trimming, case folding, null/empty handling, and numeric conversion are field-specific. Money is a strictly validated whole Rupiah integer represented as a base-10 digit string. Invalid, missing-required, non-finite, fractional, overflow, or malformed values reject before hashing.

Fingerprint input contains only immutable accepted business intent and explicitly versioned semantic fields. Exclude transport metadata (request ID, queue item ID, attempts, retry timestamps, network state, token, server receive timestamp). Bind authenticated actor and authorization evidence separately as immutable provenance; recheck current authorization on every request/recovery.

A fingerprint is not a write authorization. The server must persist the accepted intent, preconditions, exact prepared absolute write plan, target manifest, and lifecycle before the first business side effect.

### Operation-specific adapter rules

1. **Create:** keep browser `amountApplied` semantics; do not invent cash received/change that the browser does not send. Keep the Spreadsheet menu's `amountReceived` semantics as a distinct adapter until the owner decides otherwise. The prepared plan records the exact applied amount, change (if applicable), reserved transaction ID, customer precondition, accepted date/period, and every target write. Existing billing arithmetic is unchanged.
2. **Revise:** fingerprint normalized requested target and both existing note/reason fields where they affect persisted content. Prepared plan captures source payment/history/customer/meter/archive preconditions and absolute target values. Retry resumes that same plan; it never recalculates a delta against newer mutable state.
3. **Cancel:** fingerprint transaction target and normalized cancellation reason. Preserve requester reason, approval reason, actor, approver, and authorization provenance as separate fields where applicable. Same operation ID with changed reason/target is a conflict.
4. **Cash reconciliation:** excluded from first slice. A future contract must bind active period, exact eligible ledger snapshot/total, computed difference, category/reason, confirmation, and reserved adjustment ID. Target cash alone is insufficient.

## 4. Lifecycle state machine proposal

Persist each transition with a monotonically increasing lifecycle version and verifiable evidence. Suggested states:

| State | Meaning | Allowed next states |
|---|---|---|
| `RECEIVED` | Envelope accepted syntactically; no business write | `VALIDATED`, `REJECTED`, `CONFLICT` |
| `VALIDATED` | Intent schema and authorization checks passed | `PREPARED`, `REJECTED`, `CONFLICT` |
| `PREPARED` | Immutable plan, preconditions, target manifest and before/after evidence persisted | `APPLYING`, `MANUAL_REVIEW` |
| `APPLYING` | Applying only the persisted plan | `VERIFYING`, `MANUAL_REVIEW` |
| `VERIFYING` | Readback of all required targets and invariants | `COMMITTED`, `MANUAL_REVIEW` |
| `COMMITTED` | All required targets verified; terminal result persisted | terminal |
| `REJECTED` | Invalid or unauthorized before side effects | terminal |
| `CONFLICT` | ID/fingerprint/version or precondition conflict | terminal or operator-reviewed resolution |
| `MANUAL_REVIEW` | State cannot be proven safe for automatic continuation | terminal until explicit operator resolution |

A transition must be durable and read back before the next side effect. If the journal cannot be read or written reliably, fail closed before mutation. Once any target write may have happened, uncertainty routes to recovery/manual review; do not blindly rerun the business function.

### Replay matrix

| Incoming request | Required behavior |
|---|---|
| Same operation ID + same versions + same fingerprint; state `COMMITTED` | Return stored committed result/status only; no writes |
| Same operation ID + same fingerprint; state `RECEIVED`/`VALIDATED` | Continue validation/preparation only if no side effect began and current authorization still passes |
| Same operation ID + same fingerprint; state `PREPARED` | Apply the exact persisted plan after rechecking its source preconditions |
| Same operation ID + same fingerprint; state `APPLYING`/`VERIFYING` | Reconcile readback against persisted plan; continue only deterministic missing steps; otherwise `MANUAL_REVIEW` |
| Same operation ID + different fingerprint or incompatible versions | Return conflict; do not readjust the stored intent or write |
| Different operation IDs targeting same business record | Serialize and enforce source preconditions; stale second plan conflicts/manual-review, never overwrite blindly |
| Missing/malformed operation ID for a protected new-protocol path | Reject before any business side effect |
| Journal unavailable/ambiguous | Fail closed; if a write may already have happened, mark/recover as manual review when possible |

## 5. Legacy compatibility and manual-review contract

### Legacy pending ScriptProperties markers

Existing pending records keyed by transaction number are not operation journal entries. They do not contain a complete canonical fingerprint or necessarily immutable actor/approval provenance.

**Proposal:** never auto-convert or resume a legacy marker through the new protocol. Do not delete it or infer a fingerprint. Return a stable `LEGACY_PENDING_MANUAL_REVIEW` response, preserve the marker, and provide a separately approved operator resolution path. An operator may inspect source rows and decide to complete/compensate using a documented procedure; that action must create a new auditable resolution record, not pretend the old marker had a valid operation ID.

### Legacy offline queue items

Queue item ID is transport identity. Existing queue entries without the full operation envelope must be retained, excluded from automatic new-protocol replay, and surfaced for manual review. Do not backfill IDs at replay time, silently delete, rewrite payloads, or auto-retry them under a newly minted identity. Preserve current queue data until a separately approved operator workflow and retention policy exist.

### Existing transaction number without matching operation journal

A business transaction ID match is not proof that the incoming intent is identical. In particular, the existing create duplicate branch may write customer balance/status before proving intent equality.

**Proposal:** existing transaction lookup is read-only. If a linked committed operation with matching fingerprint is found, return its stored result. If a transaction exists without a trustworthy operation link, return `LEGACY_TRANSACTION_REVIEW_REQUIRED` or a conflict; do not perform repair writes or claim same-intent success. Preserve legacy balance-repair behavior only after a separate compatibility analysis and explicit owner approval.

## 6. Direct menu and approval integration

### Spreadsheet menu

Menu functions directly invoke business functions and bypass `doPost`. Therefore API-only middleware is insufficient.

For the first release, choose one of two explicit policies:

- **Preferred if menus remain supported:** menu adapter obtains and durably records operation identity before calling the coordinator; it must be safe across dialog timeout/retry and double-click. Server-side identity generation must happen before any business side effect.
- **Alternative:** explicitly disable the affected payment menu actions with an operator-visible explanation until they can use the coordinator.

Never leave menu callers as an uncoordinated bypass. Menu operation identity must not be generated after mutation begins.

**OWNER DECISION:** confirm whether payment create/cancel menu workflows remain supported in the first release.

### Approval workflow

Approval request and payment operation are separate state machines. Persist an immutable one-to-one link `approvalRequestId → operationId`, with requester, approver, decision, and operation fingerprint provenance. Do not reuse `idAjuan` as `operationId`.

If payment operation commits but approval status update fails, retry must find the same committed operation and complete only the approval transition after verifying the immutable link. It must not create a second payment. If approval status is updated but payment operation is not committed, the request must not be represented as fully approved; enter an explicit recoverable pending/error state. Approval authorization is rechecked on every recovery attempt.

## 7. Storage decision — not selected or authorized

| Option | Benefits | Risks / validation required |
|---|---|---|
| ScriptProperties | No sheet schema change; server-side access | Per-value/store quotas, size limits, indexing, concurrency, retention, scan cost and write/readback behavior need measured validation |
| Dedicated journal sheet | Inspectable operational records and easier review | New schema, row uniqueness, locks, partial writes, backup, retention, permissions and migration; explicit resource/schema approval required |
| Hybrid | Can separate compact lookup index from detailed immutable plan/evidence | Cross-store consistency and ordering make recovery more complex |

**Recommendation:** do not select a store based on convenience. First define maximum operation/plan size, expected volume, retention, concurrency, atomicity assumptions, lookup/index strategy, backup and operator access. Then compare measured quotas on disposable staging. A dedicated journal sheet is not implicitly approved by this document.

**OWNER DECISION:** approve one storage architecture and its retention/size strategy only after staging isolation and quota evidence are supplied. No Properties, Cache, Sheet, Drive, or deployment resource is to be mutated during this proposal stage.

## 8. Business decision register — proposal, not closure

| Ref | Decision required | Conservative default proposal | Status |
|---|---|---|---|
| B-01 | Browser applied amount vs received/change semantics | Preserve browser applied amount; keep menu received amount adapter distinct | OWNER DECISION |
| B-02 | Online/offline/menu business date and period | Preserve current acceptance rules; persist accepted date/period/timezone/source in prepared plan; retries do not recompute | OWNER DECISION |
| B-03 | Cashier display vs authenticated actor | Separate display field from authenticated provenance; never trust client actor for authorization | OWNER DECISION |
| B-04 | Revision note and reason | Keep both separate and preserve existing normalization | Proposed safe baseline; owner may confirm |
| B-05 | Meter precision/range | Exclude meter operation from first T4 slice | Excluded from first slice |
| B-06 | Required archive targets | Required missing/duplicate/unverifiable targets cause manual review; explicitly mark optional targets | OWNER DECISION |
| B-07 | Cash reconciliation snapshot semantics | Exclude cash reconciliation from first slice | Excluded from first slice |
| B-08 | Approval-to-operation linkage | Immutable separate ID link and recoverable two-state workflow | OWNER DECISION |
| B-09 | Spreadsheet menu support | Integrate before mutation or explicitly disable with clear message | OWNER DECISION |
| B-10 | Legacy queue operator workflow | Retain and quarantine; no replay/backfill/delete until manual-resolution procedure approved | OWNER DECISION |

No business decision is marked closed merely because this document recommends a default. The owner must explicitly accept or reject each open choice.

## 9. Bounded implementation allowlist proposal

The following is a proposed future allowlist, not authorization to start implementation:

| File / area | Proposed scope | Guardrail |
|---|---|---|
| `Code.gs` | Coordinator, server-side lifecycle, menu adapters, legacy pending/duplicate handling | No business arithmetic changes; no direct mutation bypass |
| `Api.gs` | Browser envelope validation, approval linkage, authenticated provenance | Preserve current auth/role checks; API is not sole boundary |
| `src/App.tsx` | Create and persist operation ID before first attempt; preserve same immutable envelope on retry | No session/auth/UI redesign |
| `src/utils/offlineSync.ts` | Persist and replay exact envelope; quarantine legacy entries without envelope | No automatic legacy migration or deletion |
| `Setup.gs`, `Migrasi.gs` | Only if the approved storage choice requires provisioning/migration | Not included until separately approved |
| Tests | Pure unit, fake-store, concurrency, failure-injection and adapter parity tests | Must cover every caller and lifecycle boundary |
| UI files | Only if a manual-review/disabled-menu operator flow requires visible messaging | Conditional; do not modify speculatively |

### Explicit exclusions

- `rekonsiliasiKas` / cash reconciliation in first slice.
- Meter revision/reset flows and photo/offline-media behavior.
- Billing formulas, tariff arithmetic, payment calculation rules, sheet schema outside a separately approved journal decision.
- Authentication/session, role model, PWA, deployment pipeline, production GAS/Sheets/Drive.
- Automatic legacy queue backfill, replay, deletion, or silent payload rewrite.
- Any unlisted application file without a new explicit allowlist approval.

Before implementation, re-fetch and re-map the current branch because line numbers and call sites can drift. Confirm no external Apps Script project or manual trigger calls the protected functions.

## 10. Required verification gates

1. Freeze owner decisions B-01–B-10 or explicitly exclude the unresolved domains.
2. Approve storage, retention, size and operational recovery model.
3. Verify disposable staging Sheet/Drive/Properties isolation; production resources are prohibited.
4. Implement all entrypoints through one coordinator; prove no direct bypass remains.
5. Freeze operation-specific field schemas and independent known-answer fingerprints for create/revise/cancel.
6. Test same ID/same fingerprint, same ID/different fingerprint, distinct IDs/same target, concurrent requests, stale preconditions, duplicate/missing rows, journal failure, response loss, and process restart.
7. Inject interruption before/after every journal transition and every individual target write; prove deterministic recovery or manual-review fail-closed behavior.
8. Test menu double-click/timeout, approval split failure, offline queue restart/replay, and legacy quarantine.
9. Run Apps Script runtime tests and disposable staging integration tests. Then browser and real Android 9/14 offline tests.
10. Independent read-only review of implementation and test evidence before any merge/deployment decision.

Current evidence is only static source review and isolated canonical-envelope tests/fixtures. No live Apps Script execution, journal storage test, staging fault injection, browser runtime, or Android runtime is claimed here.

## 11. Decision requested

This proposal is ready for owner review, but implementation must remain blocked until the owner explicitly decides:

1. Whether payment Spreadsheet menus stay supported in the first release.
2. Whether unresolved business semantics B-01, B-02, B-03, B-06, and B-08 accept the conservative defaults above (and confirms B-04/B-09/B-10).
3. Which journal storage architecture and retention/size policy to approve.
4. Whether the bounded allowlist in section 9 is approved.

Until then, PR #16 remains Draft and unmerged. No application code, Sheets, Drive, Properties, Cache, queue, staging, or production resources are changed by this document.
