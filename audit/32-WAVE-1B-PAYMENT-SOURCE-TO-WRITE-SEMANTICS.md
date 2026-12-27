# Wave 1B — Payment Source-to-Write Semantics and Fingerprint Boundary

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Review basis:** source tree at `91dfbbfcc72fb7b979e24a80eb336f803314caf9` plus direct source ranges in `Code.gs`, `Api.gs`, `src/App.tsx`, `PembayaranView.tsx`, `PaymentRevisionModal.tsx`, and `offlineSync.ts`.  
**Status:** STATIC SOURCE MAPPING / DESIGN GATE — NO APPLICATION CODE CHANGED.

## 1. Executive result

This review advances document #31 from caller topology into the actual source-to-write semantics. It identifies the values accepted by each business function, the values derived by the server, the sheet columns affected, and the distinctions that a canonical fingerprint must preserve.

**The canonical fingerprint contract is not ready to be implemented yet.** There are material differences between browser values and GAS values, and some server-derived effects depend on mutable ledger/customer state. In particular:

- Browser payment creation sends `jumlahBayar` from the UI's already-applied transaction amount; the UI may separately hold `uangDiterima`, but the API payload does not send it. GAS independently supports a larger received amount and computes change. Do not assume these are the same business field.
- New payment date/period semantics are split between client-created transaction date, `offlineSync.stamp()`'s `clientTs`/`periode`, `offlineQueued`, server time, and the server's closed-period guard.
- Revision's customer balance target depends on current customer balance and closed-period state; its payment and history targets are computed from the original transaction rows.
- Cancellation's balance target depends on the current customer balance at execution, while the payment amount comes from the historical transaction.
- Cash reconciliation's adjustment amount depends on the ledger total at execution, not just the requested physical cash target.
- Approval request ID, transaction number, queue item ID, actionId, and a future operationId are different identities and must not be conflated.

These are blockers for known-answer fingerprint fixtures and for safely authorizing replay. The duplicate payment path's pre-fingerprint customer-balance write is an additional HIGH-risk behavior to address as part of the shared idempotency guard, without broadening or changing billing calculations.

## 2. Authoritative source locations

| Concern | Source |
|---|---|
| New-payment server validation, calculations, and writes | `Code.gs::prosesPembayaran` (1069–1293) |
| Pending recovery intent and completion | `Code.gs::simpanPendingTransaksiT4_`, `selesaikanPendingTransaksiT4_` (1392–1494) |
| Revision calculation and pending intent | `Code.gs::revisiPembayaranApi` (1495–1738) |
| Cancellation calculation and pending intent | `Code.gs::batalkanPembayaran` (1739–1900) |
| Cash reconciliation | `Code.gs::rekonsiliasiKas` (1901–2040) |
| Spreadsheet menu entry points | `Code.gs::dialogPembayaran`, `dialogRevisiPembayaran`, `dialogRekonsiliasiKas` (2493–2646) |
| Web App action/role/lock dispatch | `Api.gs::doPost` (78 onward) |
| Revision request submission and persistence | `Api.gs::submitRevisionRequestApi_` (3763–3984) |
| Revision request approval | `Api.gs::approveRevisionRequestApi_` (3985–4107) |
| Browser new-payment draft and API call | `PembayaranView.tsx::handleSubmitPayment`; `App.tsx::executeProcessPayment` (4382–4565) |
| Browser revision/cancellation | `App.tsx::executeRevisePayment` (4941–5129), `executeCancelPayment` (5190 onward) |
| Revision/cancellation form values | `PaymentRevisionModal.tsx::handleSave`, `handleConfirmCancel` (142–250) |
| Queue stamping, persistence, and replay | `offlineSync.ts::stamp`, `sendOrQueueActionWithResult`, `flushQueue` (476–965) |

## 3. Domain A — payment.create

### 3.1 Accepted caller payload

Web App `processPayment` forwards:

- `idPelanggan`
- `jumlahBayar`
- `metode` (defaulted by API to Tunai)
- cashier display name from authenticated session (not trusted client `kasir`)
- `keterangan`
- `noTransaksi`
- `clientTs`
- `offlineQueued`
- cashier username from authenticated session
- `periode`

Browser `PembayaranView` creates `noTransaksi` locally and creates a `PaymentTransaction`. It computes `diterapkan = min(numBayar, sisaBelumDibayar)`; `jumlahBayar` sent by `App.tsx` is that applied amount. The view can retain `uangDiterima` when the entered amount exceeds the applied amount, but `executeProcessPayment` does not send `uangDiterima` to GAS. This is a source-proven browser/server semantic difference, not a proposed change.

The queue's `stamp()` adds `periode` from offline context and `clientTs` from the current ISO timestamp when absent; the stamped payload is then used for either the initial request or queued item. A queue replay sends the same payload with `offlineQueued: true`; the initial online send sets `offlineQueued: false`. GAS `tanggalDariKlien()` uses server time for online requests. For offline replay only, it accepts the client timestamp if it is not more than five minutes in the future and is within `MAX_OFFLINE_BACKDATE_DAYS`; accepted timestamps are formatted in Asia/Jakarta. The offline payment route also compares the source month (explicit period or inferred from client timestamp/transaction ID) with active SETTING period and rejects a mismatch.

Spreadsheet menu `dialogPembayaran` calls `prosesPembayaran` directly with an empty requested transaction number. GAS generates `noTransaksi` only inside the business function. The menu path therefore has no caller-stable transaction ID or operation ID before the first write.

### 3.2 Server normalization and derived values

GAS:
- trims/validates requested transaction ID if present;
- normalizes payment method, defaulting blank to Tunai;
- requires a positive integer Rupiah amount;
- obtains transaction date through `tanggalDariKlien(clientTs, offlineQueued === true)`;
- checks offline source period against active SETTING period;
- loads the authoritative customer name and current outstanding balance;
- computes `diterapkan = min(diterima, tunggakanAwal)`, `kembalian = diterima - diterapkan`, `sisaTunggakan = tunggakanAwal - diterapkan`, and payment status;
- generates server timestamp and, if no requested transaction number exists, generates a transaction number from server date/time plus UUID fragment.

### 3.3 Persisted write set

| Target | Columns | Persisted semantics |
|---|---|---|
| `RIWAYAT PEMBAYARAN` | A:L | transaction ID, transaction date, customer ID/name, applied amount, remaining balance, normalized method, cashier display name, server timestamp, formatted client timestamp, note including received/change annotation, cashier username |
| `PEMBAYARAN` (if sheet exists) | A:I | transaction ID, date, customer ID/name, initial invoice total, applied amount, remaining balance, payment status, note/cashier/change annotation |
| `DATA PELANGGAN` | D:E | remaining balance and customer billing status |
| `INPUT METER` (matching row, if found) | J | derived meter payment status based on whether meter is recorded and remaining balance |

The payment function appends history first, then payment mirror, then customer and meter status, then flushes. It does not currently persist a durable pending intent for new-payment creation and does not read back every target. Additionally, when a requested transaction ID already exists in history, the duplicate branch does not compare the incoming payload; it may update DATA PELANGGAN D:E when the current balance equals the existing remaining-plus-applied amount, then returns `alreadyProcessed`. Thus the duplicate path itself can perform a write before proving that the retry represents the same intent.

### 3.4 Fingerprint boundary candidates — not frozen

The caller intent must preserve customer identity, transaction date/period intent, accepted/applied amount semantics, normalized method, user note, and operation domain. Authenticated actor fields and server timestamps should be distinguished as provenance/server metadata from user intent. The browser's missing `uangDiterima` field and menu-generated transaction number are unresolved contract blockers.

Do not fingerprint mutable calculated values such as current balance as if they were client intent. The server must bind the intent to the exact calculated plan/preconditions before the first write, then journal that plan. The canonical contract must explicitly define whether the payment operation is “cash received” or “amount applied to bill”; current browser and GAS call semantics do not prove one uniform interpretation.

## 4. Domain B — payment.revise

### 4.1 Accepted caller payload

Direct browser revision sends:
- `action: revisePayment`
- random `actionId` generated inside `executeRevisePayment`
- `noTransaksi`
- `jumlahBayarBaru`
- `metode`
- `kasir`
- `keterangan`
- `alasan`
- `allowClosedPeriod`

The modal permits edits to amount, method, cashier, and note; validates reason length (5 normally, 15 for closed period) and requires explicit closed-period confirmation. Server derives actor name/role from session, even though a cashier display field can be sent.

Approval execution instead loads the persisted `PENGAJUAN_REVISI` row, passes `idAjuan` as `actionId`, and reconstructs the revision payload from stored `dataBaru`, reason, admin session, and approval's closed-period flag. `idAjuan` is provenance/request identity, not a general operation identity.

### 4.2 Server-derived plan

GAS loads the original transaction from `RIWAYAT PEMBAYARAN`, optionally the matching `PEMBAYARAN` row, the customer master, and meter row. It derives:
- old amount and old remaining from history;
- invoice total from payment mirror or history fallback;
- customer balance delta from new amount minus old amount;
- new customer balance and status when customer exists;
- closed-period remaining from original transaction remaining rather than current master balance;
- normalized method and cashier/actor display values;
- payment note and history note, including actor, server timestamp, reason, and optional sanitized actionId;
- meter status and meter paid/remaining values from current INPUT METER values.

### 4.3 Persisted write set

| Target | Columns | Persisted semantics |
|---|---|---|
| `PEMBAYARAN` | F:I | new applied amount, new remaining, new payment status, payment note |
| `DATA PELANGGAN` | D:E | absolute customer balance and customer status target, when customer master exists |
| `INPUT METER` | J | derived billing status for matching customer row, when found |
| Closed-period archive row | mapped transaction fields | amount, remaining, method, note; only when closed period and archive key exists |
| `RIWAYAT PEMBAYARAN` | E:G and K | new amount, remaining, method, and appended revision note |

Pending intent currently stores `requestKey`, target values, note, customer/period flags, and transaction key, but no canonical fingerprint, stable operation ID, schema version, or target-by-target verified completion evidence.

### 4.4 Fingerprint boundary candidates — not frozen

At minimum, intent fields include transaction target, new amount, normalized method, requested cashier/note semantics, reason, and closed-period authorization/period context. Server actor and server timestamp are provenance. The canonical rule must decide whether `kasir` is an editable business field or is overridden by authenticated actor, and how approval metadata is linked without treating `idAjuan` as operation identity.

Do not include derived new balance as raw client intent; capture the source balance/version or the exact server-calculated target in the durable prepared plan.

## 5. Domain C — payment.cancel

### 5.1 Accepted caller payload

Browser sends `action: cancelPayment`, `noTransaksi`, `alasan` (and a duplicate `reason` alias), and `allowClosedPeriod`. The browser locally applies an optimistic cancellation and creates a local revision-log entry; that local log ID is not sent as a stable server operation identity.

Approval execution calls `batalkanPembayaran` directly with target transaction, combined approval/request reason, admin session, and closed-period permission. Spreadsheet menu calls it directly with transaction number, reason, display actor string, and `false` for closed-period permission.

### 5.2 Server-derived plan

GAS loads transaction date, customer ID, applied amount, old method/cashier, and existing note from history. It derives closed-period state, cancellation actor and timestamp, cancellation note, customer balance target as current customer balance plus the original applied amount, and customer status.

### 5.3 Persisted write set

| Target | Columns | Persisted semantics |
|---|---|---|
| `PEMBAYARAN` | H:I | status DIBATALKAN and cancellation note |
| `DATA PELANGGAN` | D:E | absolute restored balance and customer status, if customer exists |
| `INPUT METER` | J | status derived from customer balance and meter-recorded state, if row exists |
| Closed-period archive row | mapped transaction fields | method DIBATALKAN and cancellation note, when closed-period archive is applicable |
| `RIWAYAT PEMBAYARAN` | G and K | method DIBATALKAN and appended cancellation note |

The pending intent currently stores transaction number, customer ID, customer target, cancellation note, and closed-period archive key. It does not store reason/actor identity separately as a versioned canonical intent, operation ID, or fingerprint. Retry resumes pending cancellation by transaction number alone.

### 5.4 Fingerprint boundary candidates — not frozen

Intent must bind target transaction, normalized reason, closed-period permission and relevant period context. Authenticated actor should be durably recorded as provenance and authorization must be rechecked on every public retry. Decide explicitly whether actor identity is part of the fingerprint or a separate immutable authorization/provenance binding. Do not derive a new cancellation balance delta during retry; use a journaled absolute target and verify every write target.

## 6. Domain D — cash.reconcile

### 6.1 Accepted caller payload

Web App `reconcileCash` forwards `targetKas`, reason/keterangan, authenticated admin display name, requested reconciliation transaction ID, category, authenticated username, and large-difference confirmation. Spreadsheet menu currently passes an empty requested ID and does not pass the large-difference confirmation argument.

### 6.2 Server-derived plan and writes

GAS:
- validates target cash as integer Rupiah >= 0;
- validates category and reason;
- determines active period from SETTING B3 (or server month fallback);
- sums eligible history rows for that period, excluding cancelled and internal revision entries;
- computes `selisih = targetKas - totalKasTercatat`;
- returns without a write if the difference is zero;
- validates configured difference threshold and confirmation;
- creates a server transaction ID if caller did not supply one;
- appends a `PENYESUAIAN` row to `RIWAYAT PEMBAYARAN` and ensures a `PEMBAYARAN` mirror row.

| Target | Columns | Persisted semantics |
|---|---|---|
| `RIWAYAT PEMBAYARAN` | A:L | reconciliation ID/date, SYS identity, adjustment amount, zero remaining, PENYESUAIAN method, operator, timestamps, category/reason note, username |
| `PEMBAYARAN` | A:I via `ensureReconciliationPaymentRow` | adjustment mirror |

The adjustment amount is a function of the ledger snapshot. A retry using the same target cash after intervening payments can produce a different adjustment. The current duplicate-ID branch can repair/ensure the mirror without comparing the retry payload to the original category, reason, target cash, period, or original computed difference.

### 6.3 Fingerprint boundary candidates — not frozen

A reconciliation intent needs target cash, category, reason, intended period, confirmation flag, and stable operation ID. It also needs a prepared-plan binding to the exact ledger snapshot/total used to calculate the adjustment. A plain fingerprint of target cash alone is insufficient. Menu flow currently lacks caller-stable identity and does not expose the same confirmation input as Web App.

## 7. Approval request identity and lifecycle

`PENGAJUAN_REVISI` stores:
- A ID, B timestamp, C type, D target, E customer name, F period,
- G old-data JSON, H new-data JSON, I reason,
- J requester username, K requester display name, L requester role,
- M status, N admin name, O admin timestamp, P admin note.

Submission can accept a requested `idAjuan` or generate one, checks for duplicate ID and pending request by target/type, then appends the request. Approval reads the row, executes the underlying business operation, and only afterward marks the request APPROVED.

**Important retry gap:** if the underlying payment mutation succeeds but the request row's APPROVED update fails or the response is lost, a later approval retry can re-enter the downstream function. Revision forwards `idAjuan` as its current actionId; cancellation does not. A robust design needs a durable relationship between approval request, operationId, operation fingerprint, and approval lifecycle, with recovery that can distinguish “mutation committed, approval status not yet finalized” from “mutation not started.” The request ID remains a provenance key and must not be reused as a generic queue ID or operation ID without a deliberate versioned mapping.

## 8. Retry and queue constraints

Current `OfflineActionItem` stores `id`, `createdAt`, `payload`, optional owner, attempts, and retry time. Queue identity is local transport metadata only. Queue replay:
- selects only current-user-owned items;
- sends the same payload with `offlineQueued: true`;
- removes the queue item on `success === true`;
- keeps transient/ambiguous failures for retry;
- moves permanent rejection to dead-letter after existing retry policy.

No `operationId`, intent fingerprint, operation fingerprint, or schema version is currently mandatory. Preserve D-17: existing records without the new identity fields must not be auto-upgraded, assigned new operation IDs at replay time, deleted, or automatically replayed through a new-protocol path. They require a separately designed retained/manual-review state.

## 9. Contract decisions still required before fixtures can be frozen

1. **Create payment amount semantics:** define whether intent amount is cash received, amount applied, or both; reconcile browser's omitted `uangDiterima` with GAS overpayment/change support.
2. **Date and period:** define canonical business date and period for online, offline-created, replayed, and menu-created payments; define Jakarta timezone normalization and cutoff behavior.
3. **Cashier and actor:** distinguish editable cashier display metadata, authenticated actor identity, and server-generated timestamps; do not trust client-supplied actor identity.
4. **Revision fields:** settle whether cashier and note are business intent or audit-only metadata; define canonical normalization for reason and method.
5. **Closed period:** bind target transaction period, explicit permission, and approval provenance; permission must still be checked server-side.
6. **Customer/meter derived targets:** define the exact source rows and precondition/version evidence used to calculate absolute targets.
7. **Archive semantics:** specify whether archive row is mandatory, optional, or conditionally required, and exact uniqueness/read-back rules.
8. **Cash reconciliation snapshot:** bind adjustment to the exact ledger total/snapshot and period used for computation.
9. **Approval lifecycle:** define operation ID creation/persistence and recovery when payment mutation and request-status write are separated.
10. **Menu compatibility:** define safe behavior for direct Spreadsheet menu calls that currently have no stable caller-generated operation identity.
11. **Legacy queue:** freeze D-17 retention/manual-review behavior before enabling any new replay protocol.

## 10. Recommended next sequence

1. Keep the proposed encoding envelope in document #29 as a proposal only; do not publish a production canonicalizer yet.
2. Resolve decisions 1–11 against the product's existing business rules and actual sheet setup. No schema change is approved here.
3. Build independent known-answer fixtures only after the field/normalization decisions are frozen. Include cross-runtime expected canonical bytes and SHA-256 values.
4. Implement browser and GAS canonicalization as pure functions and test parity before wiring it to mutations.
5. Design a prepared transaction plan and journal lifecycle that records exact write targets and preconditions before any first side effect.
6. Integrate every caller family (Web App, menu, approval, queue) while preserving role checks and avoiding nested ScriptLock.
7. Add fault injection for each write boundary and prove the marker remains when any target is missing, duplicated, mismatched, or unverifiable.
8. Test only on independently verified disposable staging resources after separate authorization.

## 11. Safety and evidence boundary

- Static source review only. No GAS runtime, Google Sheets, Drive, deployment, or Android actions were performed.
- No application code or sheet schema was changed.
- No transaction journal was provisioned.
- No fingerprint fixtures or canonicalizer were implemented.
- No legacy queue item was changed.
- PR #14 and PR #16 remain Draft/unmerged; PR #15 remains an archive snapshot.

**Verdict:** source-to-write mapping now exposes the exact semantic blockers. Proceed with contract decisions and independent fixtures only after the business semantics are explicitly frozen; do not begin a partial T4 mutation patch.
