# Wave 1B — Payment Mutation Entry-Point and Retry Matrix

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Review baseline:** `6254fef3f038da412a77327dc7815c221ff75333`  
**Status:** STATIC SOURCE MAPPING ONLY — NO APPLICATION CODE CHANGED  
**Scope:** payment creation, revision, cancellation, revision approval, cash reconciliation, Apps Script menu entry points, browser calls, and offline queue replay.

## 1. Executive summary

The payment mutation surface is not a single API route. It consists of at least four caller families:

1. Browser payment creation, revision, and cancellation handlers in `src/App.tsx`.
2. GAS Web App actions dispatched by `Api.gs::doPost`.
3. Spreadsheet menu functions in `Code.gs`, which call business functions directly and do not pass through the Web App dispatcher.
4. Revision-request approval in `Api.gs::approveRevisionRequestApi_`, which calls payment revision/cancellation functions internally after reading a pending request.

Offline replay is a transport/retry path layered over the browser actions. It replays the stored payload, but the current queue record does not provide the stable operation identity and canonical fingerprint required by the proposed T4 protocol.

**Conclusion:** integrating T4 only in `doPost` would leave direct menu and internal approval paths outside the same identity/recovery contract. The canonical identity boundary must be shared by the browser, Web App, menu callers, approval execution, and queue replay. No implementation is authorized by this mapping document.

## 2. Source inventory and entry-point matrix

| ID | Entry point | Source location | Called operation | Identity currently present | Lock / authorization boundary | Retry and gap |
|---|---|---|---|---|---|---|
| E-01 | Browser new payment | `src/components/views/PembayaranView.tsx` submit; `src/App.tsx` payment handler around 4470–4560 | `processPayment` → `prosesPembayaran` | UI creates `noTransaksi`; no `operationId` or fingerprint | Browser role/UI checks; GAS `requireAuth` allows admin/petugas; dispatcher lock applies to protected actions | Offline queue stores same payload; server duplicate handling is keyed by transaction number but does not compare full retry payload fingerprint |
| E-02 | Browser revision | `src/components/modals/PaymentRevisionModal.tsx` → `PembayaranView.tsx` → `src/App.tsx` around 4941–5130 | `revisePayment` → `revisiPembayaranApi` | Client creates random `actionId`; server sanitizes to `requestKey`; no fingerprint | Admin-only `requireAuth`; Web App dispatcher | Pending recovery resumes when sanitized actionId matches; same ID with changed business payload is not detected |
| E-03 | Browser cancellation | `PaymentRevisionModal.tsx` → `PembayaranView.tsx` → `src/App.tsx` around 5190–5351 | `cancelPayment` → `batalkanPembayaran` | No stable operation identity in request; transaction number is target key | Admin-only `requireAuth`; Web App dispatcher | Pending CANCEL_PAYMENT is resumed by transaction number without comparing current reason/actor/operation fingerprint |
| E-04 | Browser revision request submission | `src/App.tsx` around 5443; modal request mode | `submitRevisionRequest` → `submitRevisionRequestApi_` | Request ID is generated/stored by request workflow; not a payment mutation identity | Authenticated request submission; does not itself mutate payment ledger | Submission is separate from approval. Request ID must not be reused as an operation identity without a frozen contract |
| E-05 | Browser approval of revision request | `src/App.tsx` around 5533; `Api.gs::doPost`; `Api.gs::approveRevisionRequestApi_` around 3985–4107 | For REVISI_BAYAR calls `revisiPembayaranApi`; for BATAL_BAYAR calls `batalkanPembayaran` | Approval uses `idAjuan`; revision forwards it as `actionId`; cancellation does not bind it to pending intent | Admin-only approval action; underlying functions execute inside dispatcher | Request row is marked APPROVED after execution. The downstream mutation identity remains inconsistent between revision and cancellation |
| E-06 | Spreadsheet menu: new payment | `Code.gs::dialogPembayaran` around 2493–2540 | Direct `prosesPembayaran(... requestedNoTransaksi="")` | No stable operation ID; server generates transaction number | Menu staging guard plus explicit ScriptLock in wrapper | Bypasses `doPost`; retry after uncertain completion can create a second transaction because no caller-stable ID is supplied |
| E-07 | Spreadsheet menu: cancellation | `Code.gs::dialogRevisiPembayaran` around 2542–2590 | Direct `batalkanPembayaran` | Transaction number and reason only; no operation ID | Menu staging guard plus explicit ScriptLock in wrapper | Bypasses `doPost`; pending cancellation recovery is keyed only by transaction number |
| E-08 | Spreadsheet menu: cash reconciliation | `Code.gs::dialogRekonsiliasiKas`; `rekonsiliasiKas` around 1901+ | Appends PENYESUAIAN history and mirror row | Optional `REKONSILIASI-...` transaction ID; no operation fingerprint | Menu staging guard plus explicit ScriptLock in wrapper | Separate financial adjustment, not ordinary payment create/revise/cancel. Must be classified as its own operation domain; duplicate ID path may repair mirror without payload comparison |
| E-09 | Offline queue replay | `src/utils/offlineSync.ts` around 120, 528–758, 780–975 | Replays stored `item.payload` to same Web App action | Queue item ID, `createdAt`, username, attempts, retry time; payload may contain `noTransaksi` or `actionId`; no common operationId/fingerprint | Queue ownership and authenticated replay; server authorization still applies | Success deletes queue item; failed/rejected outcomes follow existing queue policy. Legacy items cannot be silently assigned new identities or auto-replayed under a new protocol |
| E-10 | Internal direct function calls | `Api.gs::approveRevisionRequestApi_`; `Code.gs` menu wrappers | Calls business functions without re-entering `doPost` | Depends on caller | Caller-specific lock/auth; business functions are not a universal identity boundary | Any T4 guard only in dispatcher can be bypassed by these internal calls |

## 3. Backend mutation functions and write effects

### 3.1 New payment — `Code.gs::prosesPembayaran` (around 1069–1290)

- Called by Web App `processPayment` and Spreadsheet menu `dialogPembayaran`.
- Browser sends an already generated `noTransaksi`; Spreadsheet menu sends an empty requested ID and lets the server generate one.
- Business effects include appending to `RIWAYAT PEMBAYARAN`, ensuring/updating `PEMBAYARAN`, and updating customer/meter balance or status state.
- Existing duplicate detection is based on `requestedNoTransaksi`/transaction number; it is not a full comparison of the original intent against customer, amount, method, frozen date/period, note, and all resulting effects.
- T4 must distinguish operation identity from `noTransaksi`. Menu-created payments need a stable operation ID before the first write or must be explicitly excluded/handled by a separately frozen compatibility rule.

### 3.2 Payment revision — `Code.gs::revisiPembayaranApi` (around 1495–1738)

- Called from Web App `revisePayment` and approval execution.
- Current `actionId` is sanitized into `requestKey`; cache and history-note markers are secondary signals, not durable payload identity.
- Durable pending intent is stored in Script Properties before sheet writes.
- The intent includes new amount/method/status, customer balance/status targets, notes, period information, and request key; it does not include a versioned canonical fingerprint or operation ID.
- Completion writes `PEMBAYARAN`, `DATA PELANGGAN`, optionally `INPUT METER`, optionally archive, and `RIWAYAT PEMBAYARAN`.
- Completion currently does not verify every target by exact read-back before deleting the pending marker (see document #30).

### 3.3 Payment cancellation — `Code.gs::batalkanPembayaran` (around 1739–1900)

- Called from Web App `cancelPayment`, approval execution, and Spreadsheet menu.
- Pending cancellation recovery checks transaction number and operation label, then resumes the stored intent. It does not compare a stable operation ID and fingerprint against the current request.
- Cancellation changes payment/history state and customer/meter balance/status; closed-period archive may also be involved.
- Direct menu and approval callers do not carry a common operation identity contract.

### 3.4 Cash reconciliation — `Code.gs::rekonsiliasiKas` (around 1901+)

- Creates a financial adjustment record using method `PENYESUAIAN`, then ensures a `PEMBAYARAN` mirror row.
- It is not the same business operation as customer payment creation, revision, or cancellation.
- It must be explicitly classified in the eventual operation registry, with its own payload semantics and duplicate behavior; do not accidentally include it in a generic payment fingerprint domain.

## 4. Lock and authorization topology

- `Api.gs::doPost` authenticates actions and dispatches `processPayment`, `revisePayment`, `cancelPayment`, `approveRevisionRequest`, and other actions. The payment create route permits admin/petugas; revision/cancellation/approval are admin-only.
- Spreadsheet menu functions use `requireStagingMenuAction_()` and acquire ScriptLock in their wrapper before calling the business function directly.
- `approveRevisionRequestApi_` is an internal call chain. It runs under the approval action's Web App context and invokes business functions directly; it does not send a second Web App request.
- The business functions themselves are not a single universal lock/identity gateway. Any refactor must preserve the current lock ownership and avoid nested ScriptLock acquisition/deadlock.
- Authorization must remain at the caller boundary and be revalidated for every public route. Operation identity is not authorization evidence.
- This review does not certify all global lock details or concurrency safety; it records the observed caller topology to guide the dedicated lock audit.

## 5. Offline queue contract observed

The queue item currently contains a local queue ID, creation timestamp, payload, username/ownership metadata, attempts, and retry scheduling fields. It does not contain mandatory `operationId`, `intentFingerprint`, `operationFingerprint`, or their schema versions.

Consequences:
1. A queue ID is transport identity, not a business operation identity.
2. `noTransaksi` and `actionId` are not interchangeable with operation identity.
3. Replaying a legacy queue item after introducing fingerprints cannot safely backfill a new ID at replay time; that could create a new intent after an uncertain prior server commit.
4. Legacy items without the new identity contract must be retained and surfaced for controlled/manual review under D-17. Do not delete, mutate, auto-upgrade, or automatically replay them as new-protocol operations.
5. New-protocol queue records must persist operation identity and frozen canonical payload at intent creation, then replay those exact values unchanged.

## 6. Required operation-domain registry (proposed; not implemented)

| Domain | Existing caller families | Identity requirements | Required fingerprint coverage (to be finalized from source mapping) |
|---|---|---|---|
| `payment.create` | Browser, Spreadsheet menu, offline replay | Stable operationId created before first side effect; transaction number remains separate business key | Workbook/deployment scope, customer, accepted amount, method, frozen date/period, note, and all persisted payment effects |
| `payment.revise` | Browser, approval execution, offline replay | Stable operationId; approval request ID may be linked as provenance, not substituted without contract | Transaction target, new amount, method, stored note, reason, closed-period semantics, actor/provenance as separately classified metadata |
| `payment.cancel` | Browser, approval execution, Spreadsheet menu, offline replay | Stable operationId; reason and permission context bound to intent | Transaction target, reason, closed-period semantics, resulting financial effects |
| `cash.reconcile` | Browser, Spreadsheet menu, offline replay if supported | Separate operation ID/domain | Target cash, category, reason, frozen period/date, resulting adjustment amount and confirmation semantics |

This registry is a mapping proposal, not a released schema. Final canonical fields and normalization rules remain subject to source-to-write verification and independent fixtures.

## 7. Safe implementation sequence

1. **Complete source mapping:** include the full write set and validation/default semantics for every domain, including `prosesPembayaran`, revision, cancellation, approval, menu entry points, and reconciliation.
2. **Freeze client intent boundary:** create one operation identity at the user-confirmed intent boundary, persist it before network/queue submission, and reuse it for every retry. Do not generate a fresh ID on replay.
3. **Freeze canonical payloads:** map the exact values after business validation but before mutation; freeze date/period and photo bytes/digest where applicable.
4. **Shared identity service:** implement matching browser and GAS canonicalization only after independent known-answer fixtures are committed; compare canonical bytes and SHA-256 exactly.
5. **Integrate every path:** route menu and approval calls through the same guarded operation service without nested locks; preserve caller auth checks and existing public behavior.
6. **Journal/recovery:** add typed lifecycle and target-by-target read-back only after staging spreadsheet/Drive isolation and separate resource-provisioning authorization.
7. **Queue compatibility:** preserve legacy items under D-17; only new items with complete identity metadata may use the new replay contract.
8. **Fault injection and runtime:** test partial writes, timeout, duplicate requests, same-ID/different-payload conflict, lock contention, process restart, and recovery on disposable isolated staging resources.

## 8. Explicit non-goals and safety boundary

- No code, Apps Script, Google Sheets, Drive, or production resource was changed by this review.
- No `TXN_JOURNAL` sheet or Drive artifact was provisioned.
- No `clasp push`, deployment, runtime GAS test, fault injection, or Android test was run.
- No business calculation, spreadsheet schema, auth/session, queue/IndexedDB, or architecture behavior is authorized to change by this document.
- Do not merge PR #14 or PR #16 based on this mapping alone.
- Keep PR #14 and PR #16 Draft; PR #15 remains archive-only.

**Result:** caller topology is mapped sufficiently to reject a doPost-only T4 implementation. Full field-level source mapping, canonical fixtures, and shared integration remain open gates.
