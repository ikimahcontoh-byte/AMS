# T4-01 — End-to-End Payment Invocation and Coordinator Bypass Audit

**Tanggal:** 27 Desember 2026  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Jenis:** repository-wide static source trace; dokumentasi saja.

## 1. Kesimpulan

**T4 tetap BLOCKED.** Pemetaan terdahulu #48/#49/#52 benar pada garis besar, tetapi audit ini menambahkan rincian penting: alur persetujuan revisi adalah wrapper bisnis tersendiri yang kemudian memanggil mutator pembayaran secara langsung; Spreadsheet menu juga memanggil mutator langsung. Kedua jalur tersebut tidak melewati satu coordinator pembayaran bersama.

Tidak ditemukan coordinator T4 generik pada source yang ditinjau. Helper pending T4 yang ada adalah mekanisme pemulihan parsial berdasarkan nomor transaksi, bukan admission/coordinator dengan operationId + fingerprint immutable. Browser queue ID adalah identitas transport antrean dan tidak dikirim sebagai operationId.

Audit ini tidak mengubah kode aplikasi.

## 2. Peta jalur lengkap

### A. Browser — pembayaran baru

`PembayaranView.tsx::handleSubmitPayment` membentuk `PaymentTransaction` dan memanggil prop `onProcessPayment` (sekitar baris 220–262). Handler di `App.tsx` menyiapkan optimistic state lalu memanggil `sendOrQueueActionWithResult(..., { action: 'processPayment', ... })`. Fungsi tersebut mengirim POST ke GAS atau menyimpan item offline.

Di `Api.gs::doPost`, action `processPayment` melakukan autentikasi dan memanggil `Code.gs::prosesPembayaran` secara langsung. Argumen termasuk pelanggan, nominal, metode, kasir dari session, keterangan, `noTransaksi`, waktu klien, flag offline, username session, dan periode.

**Gap identitas:** nomor transaksi yang diminta adalah business transaction ID, bukan operationId. Queue item mempunyai `id` sendiri, tetapi replay mengirim `item.payload`, bukan `item.id` sebagai identitas bisnis. Request ID di wrapper API dibuat per request. Tidak ada stable operation envelope yang dibuktikan pada jalur ini.

### B. Browser — revisi pembayaran

UI pembayaran memanggil handler revisi pada `App.tsx`. Handler `executeRevisePayment` mengirim action `revisePayment` ke `sendOrQueueActionWithResult`; source masih memakai `actionId` legacy. API route memerlukan admin lalu memanggil `revisiPembayaranApi(data, session)`.

Di mutator, `actionId` disanitasi/dipotong menjadi `requestKey`; pending intent diperiksa berdasarkan nomor transaksi dan operation `REVISE_PAYMENT` + kesamaan requestKey. Ini bukan pembandingan fingerprint seluruh intent.

### C. Browser — pembatalan pembayaran

`App.tsx::executeCancelPayment` mengirim action `cancelPayment` dengan nomor transaksi, alasan, dan flag periode tertutup. Tidak terlihat operationId immutable pada payload. API route memerlukan admin dan memanggil `batalkanPembayaran` secara langsung.

### D. Offline queue dan replay

`sendOrQueueActionWithResult`:
- Men-stamp payload dan saat offline menyimpan item dengan `id` lokal `q-...`, `createdAt`, payload, username, attempts.
- Saat online mengirim payload dengan `offlineQueued:false`.
- Jika jaringan/timeout/response retryable, dapat memasukkan payload ke queue.

`flushOfflineActions` → `flushQueue`:
- Mengambil item pemilik akun aktif.
- Mengirim `item.payload` dengan `offlineQueued:true`.
- Pada `success:true`, menghapus queue item; pada respons retryable/ambigu, item dipertahankan/backoff.
- Queue item ID dipakai untuk pengelolaan queue lokal, bukan ditambahkan ke request body sebagai operationId.
- Tidak ada upgrade otomatis atas legacy queue menjadi canonical operation identity.

**Konsekuensi:** timeout setelah server commit tetapi sebelum client menerima respons dapat memicu replay payload tanpa operationId stabil. Nomor transaksi existing branch saat ini bukan pengganti fingerprint intent yang membuktikan kesamaan payload.

### E. Spreadsheet menu — pembayaran dan pembatalan

Menu di `Code.gs::onOpen` mendaftarkan:
- `dialogPembayaran` untuk proses pembayaran/cicilan.
- `dialogRevisiPembayaran` untuk revisi/batal pembayaran.
- `dialogRekonsiliasiKas` untuk rekonsiliasi kas.

Menu pembayaran memanggil `prosesPembayaran` secara langsung. Menu revisi/batal memanggil `revisiPembayaranApi` atau `batalkanPembayaran` secara langsung, sesuai pilihan. Jalur ini tidak melalui `Api.gs::doPost`, tidak mendapat session token web, dan tidak memiliki operation envelope bersama.

Menu memiliki lock/actor handling sendiri. Integrasi coordinator tidak boleh sekadar menambah coordinator di doPost; harus menyatukan atau secara eksplisit menonaktifkan jalur menu dengan prosedur operator yang disetujui.

### F. Approval revision request

Browser mengirim `submitRevisionRequest`, `approveRevisionRequest`, atau `rejectRevisionRequest` sebagai API actions. Persetujuan dilakukan oleh `Api.gs::doPost` yang kemudian memanggil `approveRevisionRequestApi_`.

Di `Code.gs::approveRevisionRequestApi_`:
- Membaca `idAjuan` dan mencari baris request.
- Untuk `REVISI_BAYAR`, memanggil `revisiPembayaranApi({ actionId: idAjuan, ... }, session)`.
- Untuk `BATAL_BAYAR`, memanggil `batalkanPembayaran(targetId, combinedReason, session, allowClosedPeriod)`.
- Setelah eksekusi bisnis sukses, status request approval diperbarui.

**Penting:** `idAjuan` adalah approvalRequestId, bukan otomatis operationId. Pada revisi ia dipakai sebagai legacy actionId; pada pembatalan tidak ada parameter operation identity. Hubungan immutable approvalRequestId ↔ operationId belum dipersistenkan sebagai protokol umum.

Browser juga memiliki optimistic approval state dan local helper untuk menerapkan perubahan secara lokal. Jalur offline/local UI tersebut bukan bukti bahwa mutasi server telah committed; regression coordinator harus mempertahankan status queued/committed/conflict/manual-review secara jelas.

### G. Cash reconciliation dan jalur non-scope

Cash reconciliation memiliki jalur API `reconcileCash` → `rekonsiliasiKas` dan menu langsung `dialogRekonsiliasiKas`. Ini bukan payment create/revise/cancel dan tetap dikecualikan dari T4 rollout pertama sesuai B-07 proposal. Jangan memasukkannya ke coordinator tanpa keputusan scope tersendiri.

## 3. Matriks callsite

| Entry point | Perantara | Mutator akhir | Identitas yang tersedia saat ini | Bypass coordinator? |
|---|---|---|---|---|
| Browser create | PembayaranView → App handler → send/queue → API | `prosesPembayaran` | noTransaksi; queue ID lokal; requestId per POST | Ya |
| Browser revise | App handler → send/queue → API | `revisiPembayaranApi` | legacy actionId/requestKey + noTransaksi | Ya |
| Browser cancel | App handler → send/queue → API | `batalkanPembayaran` | noTransaksi; reason; transport queue ID | Ya |
| Offline create/revise/cancel | flushQueue → API | Mutator sesuai action | queue item ID hanya lokal; payload legacy | Ya |
| Spreadsheet menu create | dialogPembayaran | `prosesPembayaran` | noTransaksi jika disediakan; menu actor context | Ya |
| Spreadsheet menu revise | dialogRevisiPembayaran | `revisiPembayaranApi` | actionId legacy jika tersedia | Ya |
| Spreadsheet menu cancel | dialogRevisiPembayaran | `batalkanPembayaran` | noTransaksi + reason | Ya |
| Approval REVISI_BAYAR | API → approveRevisionRequestApi_ | `revisiPembayaranApi` | idAjuan dipakai sebagai actionId legacy | Ya |
| Approval BATAL_BAYAR | API → approveRevisionRequestApi_ | `batalkanPembayaran` | idAjuan ada pada wrapper, tidak diteruskan sebagai op identity | Ya |
| Cash reconciliation | API/menu | `rekonsiliasiKas` | transport/request fields | Out of T4 scope |

## 4. Source-proven findings

1. **API is not the sole mutation boundary.** Spreadsheet menus and approval handler invoke payment mutators internally/directly.
2. **Queue ID is not operation ID.** Queue replay sends payload without promoting queue item ID.
3. **No common stable operation envelope is threaded through all payment paths.**
4. **Approval linkage is incomplete.** `idAjuan` is reused as legacy revision actionId only; cancellation does not bind it to a generic operation identity.
5. **Legacy retry identity is operation-specific and incomplete.** Revision compares sanitized requestKey; cancellation recovery does not compare full intent identity; create duplicate transaction lookup does not prove same original intent before touching customer mirror/status.
6. **A doPost-only integration would be incomplete.** It would leave menu and internal approval calls bypassing the coordinator.
7. **Cash reconciliation must remain excluded** unless owner reopens B-07 and its separate ledger/target semantics.

## 5. Required integration rule

The future coordinator must be a shared server-side boundary called by every supported entrypoint, not an API wrapper feature. Before implementation:
- Define whether menu entrypoints remain supported; if yes, route them through the same coordinator under one documented lock ownership model. If no, approve safe disablement and operator messaging.
- Persist a stable operationId and canonical fingerprint before the first network attempt; preserve them unchanged through browser retries and offline replay.
- Keep `noTransaksi`, `approvalRequestId`, queue item ID, requestId, and legacy actionId/requestKey as distinct fields.
- Bind approval request and payment operation immutably; define approval recovery independently.
- Quarantine legacy queue and pending markers; do not infer operation identity from existing identifiers.
- Make ambiguous outcomes stop at MANUAL_REVIEW, not automatic duplicate mutation.
- Maintain distinct UI states for queued, committed, conflict, rejected, and manual review.

## 6. Follow-up search boundaries

The review searched the payment mutator names and action routes across the current PR head's Apps Script and frontend files. No additional direct invocation path was identified beyond API routes, approval wrapper, and Spreadsheet menu paths documented above. This is a source-text search, not proof against dynamic invocation, external Apps Script projects, installed add-ons, triggers, or external callers.

The `Api.gs` dispatch and `Code.gs` menu/approval paths were inspected on the PR branch. The offline queue implementation and payment UI/handler paths were inspected in `offlineSync.ts`, `PembayaranView.tsx`, and `App.tsx`.

## 7. Gate and non-execution statement

- T4 coordinator integration: **NOT IMPLEMENTED**.
- T4 readiness: **BLOCKED**.
- No payment mutation code, journal/schema, offline queue behavior, approval behavior, menu behavior, Sheet, Drive, Properties, Cache, deployment, or production resource changed.
- No GAS runtime, staging mutation, fault injection, browser test, Android test, Vitest, typecheck, or build was run for this audit.
- Static source tracing cannot establish runtime call coverage or behavior of external Apps Script projects.

**Next safe action:** close the remaining owner decisions and entrypoint policy, then update the coordinator allowlist and target manifest. Do not implement payment mutations or provision journal resources yet.
