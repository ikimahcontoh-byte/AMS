# T4-01 — AUDIT_LOG Writer, API Wrapper, dan Direct Menu Callsite Review

**Tanggal:** 27 Desember 2026  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Jenis:** source-only review; tidak ada perubahan aplikasi.

## 1. Kesimpulan

AM-07 **belum dapat ditutup sebagai keputusan bisnis**, tetapi perilaku teknis legacy kini lebih jelas:

1. `tulisAudit_(entry)` menangkap semua exception dan mengembalikan `false`; kegagalan audit tidak dilempar kembali ke pemanggil.
2. Pemanggil API `doPost` mengabaikan nilai return `tulisAudit_`. Karena itu API dapat mengembalikan response sukses setelah business handler sukses walaupun audit row gagal ditulis.
3. Jika `appendRow` berhasil tetapi pengaturan format timestamp sesudahnya gagal, fungsi mengembalikan `false` meskipun row mungkin sudah tercipta. Retry audit tanpa idempotency dapat menghasilkan duplikat.
4. Direct Spreadsheet menu memanggil `tulisAudit_` terpisah setelah fungsi bisnis; nilai return juga tidak diperiksa. Jalur menu tidak melalui audit wrapper API.
5. `ensureAuditLogSheet_` bukan operasi read-only: dapat membuat sheet, menambah kolom, dan mengisi header kosong.
6. Audit write tidak atomic dengan payment write, tidak punya outbox/journal durable, dan tidak punya stable audit event ID atau readback uniqueness check.

**Disposition:** `AUDIT_LOG` saat ini adalah best-effort side effect/observability, bukan bukti commit finansial dan bukan commit-critical gate yang dapat dibuktikan dari source. Apakah ia wajib untuk compliance/operasional tetap keputusan owner. Jangan mengubah payment success semantics sebelum keputusan itu ditetapkan.

## 2. Source evidence

### 2.1 Writer dan perilaku kegagalan

`Code.gs::tulisAudit_`, baris 250–277:
- Mengambil active spreadsheet.
- Memanggil `ensureAuditLogSheet_(ss)`; jika tidak ada sheet yang dikembalikan, return false.
- Membentuk 11 kolom: timestamp, requestId, username, role, aksi, entityType, entityId, sebelum, sesudah, alasan, meta.
- Memanggil `sheet.appendRow(row)`.
- Setelah append, memanggil `sheet.getRange(sheet.getLastRow(), 1).setNumberFormat("@").setValue(ts)`.
- Return true hanya bila seluruh rangkaian selesai.
- Catch mencatat `console.error("Gagal menulis AUDIT_LOG: " + errAudit)` lalu return false.

**Implikasi:** false tidak membedakan gagal sebelum append, gagal saat append, atau gagal setelah append. Tidak ada readback untuk mengetahui apakah row telah tercipta. Karena catch menelan exception, caller tidak dapat membedakan kondisi ini kecuali memeriksa return—dan current callers umumnya tidak melakukannya.

### 2.2 Sheet ensure memiliki side effect

`Code.gs::ensureAuditLogSheet_`, baris 140–170:
- Jika AUDIT_LOG tidak ada, dapat memanggil `setupSheetAuditLog` atau `insertSheet`, menulis header, formatting, dan frozen row.
- Jika kolom kurang, dapat `insertColumnsAfter`.
- Header kosong diisi dengan label kolom dan styling.
- Tidak terlihat validasi ketat atas header non-kosong yang salah urutan/nama pada cuplikan yang ditinjau.

**Implikasi:** pemanggilan audit pertama dapat mengubah struktur spreadsheet. T4 tidak boleh menganggap writer sebagai side effect tanpa schema impact. Ini bukan izin untuk menjalankan setup pada staging/production.

### 2.3 API doPost wrapper

`Api.gs::doPost`, baris 489–546:
- `writeActions` memuat create/revise/cancel payment, cash reconcile, dan sejumlah operasi lain.
- `auditActions` adalah writeActions ditambah operasi user.
- Setelah handler mengembalikan `res`, wrapper menjalankan cache invalidation/dataVersion untuk write action yang sukses.
- Bila action termasuk auditActions dan response sukses serta bukan alreadyProcessed/alreadyExists, wrapper memanggil `tulisAudit_`.
- Nilai return tidak ditampung atau diperiksa.
- Setelah itu `res._audit` dihapus dan response dikembalikan.
- Outer catch mengembalikan error retryable bila ada exception yang lolos.

**Implikasi:** exception internal writer tidak lolos karena ditangkap writer sendiri. Jadi audit failure normalnya tidak mengubah response business sukses. Audit failure juga tidak menambah status audit delivery pada response.

**Request identity:** wrapper membuat `requestId = Utilities.getUuid()` per request (sekitar baris 252), bukan stable business operation ID. Retry jaringan menghasilkan requestId baru; ia tidak cukup untuk deduplikasi event audit.

### 2.4 Direct Spreadsheet menu callsites

Static source scan menemukan 8 pemanggilan langsung di luar definisi writer, pada Code.gs:

| Baris | Caller | Aksi audit | Mutasi/operasi yang mendahului audit |
|---:|---|---|---|
| 2265 | `eksekusiTutupPeriode` path | `rolloverPeriod` | rollover periode; audit hanya ketika `fromApi !== true` |
| 2364 | menu catat meter | `saveMeter` | `catatMeterPelanggan` |
| 2421 | menu revisi meter | `reviseMeter` | revisi meter |
| 2468 | menu reset meter | `resetMeter` | reset meter |
| 2516 | `dialogPembayaran` | `processPayment` | `prosesPembayaran` |
| 2564 | `dialogRevisiPembayaran` | `cancelPayment` | `batalkanPembayaran` |
| 2616 | `dialogRekonsiliasiKas` | `reconcileCash` | `rekonsiliasiKas` |
| 2895 | `bersihkanFotoArsipLama_` | `updateSettings` | cleanup foto arsip dan pengosongan referensi |

Semua callsites di atas tidak memeriksa return boolean. Untuk payment menu:
- `dialogPembayaran` memperoleh hasil sukses dari `prosesPembayaran`, lalu memanggil writer; setelahnya menampilkan “Pembayaran Berhasil”.
- `dialogRevisiPembayaran` memperoleh hasil sukses dari `batalkanPembayaran`, lalu memanggil writer; setelahnya menampilkan sukses.
- Audit writer false tidak mencegah UI sukses.

Menu pembayaran/revisi/cash memakai ScriptLock sendiri; audit writer berjalan di dalam critical section setelah mutasi bisnis. Itu tidak menjadikan append AUDIT_LOG atomic dengan semua write sebelumnya.

### 2.5 API versus menu

API dan menu menghasilkan metadata actor berbeda:
- API menggunakan username/role dari authenticated session dan requestId transport per request.
- Menu memakai literal `sheet-owner` dan `admin`; beberapa operasi menggunakan label operator display seperti “Admin Kasir” sebagai data domain, bukan authenticated user identity.
- Metadata menu menggunakan `source: "sheet-menu"`.
- Menu payment dan cancel langsung memanggil business functions; mereka tidak melewati blok `auditActions` di doPost.

**Implikasi:** coordinator masa depan harus menerima actor/provenance eksplisit dari trusted entrypoint, bukan menyamakan cashier display, sheet-owner, requestId, atau offline queue ID sebagai operation identity.

## 3. Risiko yang terbukti dan yang belum terbukti

### Terbukti dari source
- Audit failure ditelan dan dilaporkan hanya ke console.
- API dan menu tidak memeriksa hasil writer.
- Business response/UI dapat sukses tanpa audit row yang terverifikasi.
- Append dapat berhasil sebelum operasi format timestamp gagal.
- Ensure dapat membuat/mengubah struktur sheet.
- API requestId bersifat per-request dan tidak cocok sebagai idempotency key.
- Menu/API actor provenance berbeda.

### Belum dibuktikan
- Apakah `appendRow` benar-benar gagal/berhasil pada kondisi runtime tertentu.
- Apakah AUDIT_LOG diwajibkan oleh kebijakan legal/compliance/operasional AMS.
- Apakah ada external trigger, Apps Script project, atau workflow di luar repo yang membaca AUDIT_LOG sebagai ledger.
- Apakah semua menu yang memanggil helper memiliki akses/lock behavior yang sama pada deployment nyata.
- Apakah concurrent append dapat menghasilkan urutan atau metadata yang memerlukan rekonsiliasi tambahan.
- Retention, capacity, dan backup policy AUDIT_LOG.

## 4. Rekomendasi desain T4

Jangan sekadar membuat `tulisAudit_` melempar exception: itu dapat mengubah operasi yang sudah committed menjadi response retryable, mendorong client mengulang mutasi, dan menciptakan duplikasi atau state ambigu.

Pilih secara eksplisit salah satu model:

### Model A — Audit best-effort (rekomendasi default sementara)
- Payment business commit tidak bergantung pada keberhasilan audit sink.
- Hasil audit delivery harus tetap terukur: `PENDING`, `WRITTEN`, `FAILED_RETRYABLE`, `MANUAL_REVIEW`.
- Kegagalan tidak boleh disembunyikan sebagai “audit sukses”; response/logging harus membedakan business result dari audit delivery.
- Audit event memakai stable event ID yang berasal dari committed operation ID, bukan requestId.
- Retry audit hanya mengulang event yang sama dan melakukan exact readback/dedup check.

### Model B — Audit wajib/commit-critical
- Owner harus menetapkan requirement dan menerima dampak availability.
- Audit intent harus dipersistenkan secara durable sebelum/bersama business mutation melalui mekanisme journal/outbox yang dirancang; append ke AUDIT_LOG setelah commit saja tidak cukup.
- COMMITTED dan audit delivery harus punya lifecycle/status yang jelas; tidak boleh mengubah business mutation yang sudah terjadi menjadi retryable tanpa recovery protocol.
- Harus ada prosedur recovery dan manual review ketika sink tidak tersedia.

**Jangan pilih Model B hanya karena audit log dianggap penting.** Kewajiban dan toleransi kegagalan harus dinyatakan oleh owner.

## 5. Keputusan owner yang masih diperlukan

1. Apakah AUDIT_LOG merupakan observability log, audit operasional wajib, atau record compliance yang commit-critical?
2. Jika sink gagal setelah payment commit, apakah transaksi tetap sukses dengan audit pending, diblok sebelum commit, atau memerlukan outbox/recovery?
3. Retention, akses, backup, dan kapasitas log?
4. Apakah direct Spreadsheet menu tetap menjadi entrypoint pembayaran yang didukung? Jika ya, ia harus masuk coordinator yang sama; jika tidak, perlu keputusan deprecation terpisah.
5. Siapa actor terpercaya untuk menu execution (email/session identity vs sheet-owner), dan bagaimana cashier/operator display dipisahkan?

## 6. T4 gate

- AM-07 source behavior: **CLOSED (source facts only)**.
- AM-07 business criticality: **OPEN — owner decision required**.
- T4 readiness: **BLOCKED**.
- Tidak ada payment code, writer, schema, journal, queue, Apps Script deployment, Sheet, Drive, Properties, Cache, atau production resource yang diubah.
- Tidak ada GAS runtime, staging mutation, fault injection, browser, Android, atau test suite yang dijalankan.

**Next safe step:** susun decision register khusus audit semantics dan entrypoint policy; setelah owner memutuskan, perbarui readiness gate serta target manifest sebelum mengubah kode.
