# Audit #87 — Consolidated AI Studio Integration Decision & Proposed File Allowlist

**Status:** STRICT READ-ONLY / DECISION DOCUMENT  
**Tanggal:** 28 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `audit/ai-studio-latest-comparison`  
**Basis:** Audit #82–#86 dan source ZIP AI Studio terbaru  
**Tujuan:** menetapkan keputusan integrasi dan proposed file allowlist tanpa memberi izin implementasi.

---

## 1. Keputusan akhir

**ZIP AI Studio tidak boleh diintegrasikan secara massal dan tidak boleh menggantikan project GAS staging.**

ZIP mengandung peningkatan yang dapat dipertimbangkan, tetapi beberapa area menyentuh jalur data kritis dan belum memiliki bukti runtime/fault-injection:

- offline queue mempunyai race lintas-tab;
- pembayaran dan rekonsiliasi kas belum mempunyai kontrak idempotensi intent/fingerprint menyeluruh;
- master push/replace dapat berakhir UNKNOWN saat timeout;
- rollover dapat meninggalkan arsip parsial yang tidak diperbaiki retry;
- bulk parser tidak mendukung quoted CSV;
- ZIP tidak membawa staging guard PR #10.

Kontrol positif yang patut dipertahankan:
- session guard dan rollback optimistik terarah pada frontend;
- validasi UI untuk pembayaran/rekonsiliasi dan bulk replace;
- sanitasi formula injection di export XLSX;
- template XLSX tidak mengekspor kredensial pengguna;
- rollover frontend menolak antrean/inflight/revisi pending dan server memeriksa transisi periode.

Tidak ada hasil audit ini yang membuktikan kesiapan produksi atau runtime staging.

---

## 2. Proposed file allowlist — bukan persetujuan implementasi

Daftar berikut hanya menetapkan batas kandidat perubahan pada fase implementasi berikutnya. **Tidak ada izin untuk mengubah file sampai pengguna menyetujui fase implementasi dan test plan.** File di luar daftar dilarang disentuh tanpa persetujuan baru.

### Wave A — Perbaikan isolasi antrean offline

| File | Status | Batas perubahan yang kelak diizinkan |
|---|---|---|
| `src/utils/offlineSync.ts` | CONDITIONAL — BLOCKED sampai desain dan test siap | Satu primitive Web Lock untuk seluruh queue read-modify-write; lock tidak boleh ditahan saat network request; reread latest queue sesudah response; mutasi item berdasarkan queue ID; fallback tanpa Web Locks harus eksplisit dan dites |
| `src/utils/offlineSync.test.ts` atau lokasi test aktual yang terkonfirmasi | CONDITIONAL | Test concurrency dua tab, enqueue saat flush, retry, dead-letter, stale queue snapshot, fallback tanpa Web Locks |

Larangan:
- jangan mengganti queue storage key, IndexedDB DB/store, queue item schema, atau mekanisme dead-letter;
- jangan mengubah urutan/business payload action;
- jangan mengubah backend action semantics;
- jangan menghapus/migrasikan antrean lama.

Catatan: lokasi test harus diverifikasi dari tree branch sebelum perubahan. Jangan mengarang nama/path test.

### Wave B — Parser impor pelanggan

| File | Status | Batas perubahan yang kelak diizinkan |
|---|---|---|
| `src/utils/bulkParser.ts` | CANDIDATE | Parser delimiter eksplisit atau quote-aware; pertahankan API/hasil `BulkParseResult` bila memungkinkan; validasi angka Indonesia; tidak mengubah aturan ID dan validasi bisnis tanpa bukti |
| Test file parser aktual | CONDITIONAL | Fixture quoted comma, decimal comma, thousands separator, Tab, pipe, semicolon, duplicate ID, negative/empty values |
| `src/components/views/DataPelangganView.tsx` | CONDITIONAL | Hanya perubahan pemilihan delimiter/penjelasan format bila dibutuhkan; tidak mengubah alur konfirmasi replace |

Larangan:
- jangan mengubah rumus biaya/tagihan;
- jangan mengubah format ID pelanggan tanpa migrasi terencana;
- jangan mengubah semantik append/replace backend.

### Wave C — Rollover archive integrity

| File | Status | BUKAN untuk implementasi sekarang |
|---|---|---|
| `Code.gs` | BLOCKED | Perlu desain arsip staging/finalization, verifikasi readback dan recovery. File ini juga memuat jalur pembayaran yang sensitif sehingga tidak boleh diubah dengan patch sempit tanpa pemetaan dependensi/fungsi lengkap |
| `Api.gs` | BLOCKED | Perlu review dispatcher/lock/error handling dan integrasi staging guard PR #10; jangan mengganti dengan ZIP |
| `src/App.tsx` | BLOCKED | Hanya jika diperlukan untuk status UNKNOWN/recovery UX; file sangat luas dan memuat session, sync, billing, transaksi, dan rollback |

Tidak ada perubahan rollover yang diizinkan pada tahap ini. Sebelum implementasi diperlukan fault-injection staging dan desain yang disetujui untuk:
- arsip sementara dan status final;
- verifikasi header, row count, serta readback;
- penanganan sheet arsip yang sudah ada tetapi tidak lengkap;
- retry aman setelah setiap fase write;
- finalisasi periode sebagai langkah terakhir.

### Wave D — Timeout UNKNOWN dan master push

| File | Status | Batas perubahan yang kelak diizinkan |
|---|---|---|
| `src/components/modals/SyncModal.tsx` | CANDIDATE setelah kontrak status disetujui | Tampilkan status UNKNOWN dan instruksi verifikasi; jangan otomatis retry request yang mungkin sudah commit |
| `src/App.tsx` | BLOCKED | Hanya bila dibutuhkan untuk status/reconciliation flow; perubahan dibatasi pada handler yang dipetakan |
| `Api.gs` / `Code.gs` | BLOCKED | Butuh operation status/fingerprint contract dan staging guards; jangan implementasi terpisah di frontend saja |

### Wave E — Pembayaran dan cash reconciliation

| File | Status | Keputusan |
|---|---|---|
| `src/App.tsx` | BLOCKED | Memuat lifecycle pembayaran, revisi, pembatalan, rekonsiliasi, optimistic state, rollback |
| `src/components/views/PembayaranView.tsx` | BLOCKED | Tidak diubah sebelum kontrak backend tersedia |
| `src/components/views/RiwayatPembayaranView.tsx` | BLOCKED | Tidak diubah sebelum kontrak backend tersedia |
| `src/components/modals/PaymentRevisionModal.tsx` | BLOCKED | Tidak diubah sebelum kontrak backend tersedia |
| `src/components/modals/CashReconciliationModal.tsx` | HOLD / UI VALIDATION ONLY | Pertahankan validasi UI; perubahan lain menunggu backend idempotency |
| `Api.gs` / `Code.gs` | BLOCKED | Butuh operation ID/fingerprint, durable state/recovery, readback verification, fault injection |

Tidak ada perubahan pembayaran yang masuk allowlist implementasi saat ini.

### Wave F — Export/report

| File | Status | Keputusan |
|---|---|---|
| `src/utils/sheetGenerator.ts` | KEEP | Pertahankan sanitasi formula injection; tidak perlu perubahan kecuali test menemukan bug |
| `src/utils/formatters.ts` | KEEP | Pertahankan `sanitizeSpreadsheetFormulaValue()` |
| `src/utils/pdfGenerator.ts` | KEEP | Tidak ada perubahan berdasarkan source review |
| `src/components/views/LaporanView.tsx` | KEEP | Hanya penjelasan sumber snapshot/sinkronisasi bila dibutuhkan, bukan perubahan angka |
| Export tests aktual | CONDITIONAL | Test formula injection dan angka/format pada workbook/PDF |

### File yang secara eksplisit tidak boleh diubah pada fase ini

- `src/utils/auth.ts` — baseline identik dan tidak ada alasan perubahan.
- `src/utils/periodReports.ts` — baseline identik dari audit sebelumnya.
- `src/types/index.ts` — tidak ada schema/type migration yang disetujui.
- `src/constants/initialData.ts` — tidak ada perubahan data awal yang dibutuhkan.
- `src/utils/offlinePhotoStore.ts` — DB/store/key harus dipertahankan; perubahan hanya setelah test foto/quota/lifecycle.
- `src/utils/photoLoader.ts` — tidak ada perubahan yang diizinkan sekarang.
- `public/sw.js`, `src/main.tsx`, `vite.config.ts` — perubahan PWA kandidat memerlukan test build dan Android runtime terlebih dahulu.
- `Setup.gs`, `Migrasi.gs`, `StagingConfig.gs`, `StagingBootstrap.gs` — jangan diganti dengan versi ZIP; file staging PR #10 harus dipertahankan.
- `.github/workflows/ci.yml` — pertahankan konfigurasi CI yang telah disetujui; jangan menyalin workflow ZIP yang menghilangkan filter branch staging.

---

## 3. Kontrak yang wajib diselesaikan sebelum coding transaksi

Satu kontrak canonical harus mencakup:
- `processPayment`
- `revisePayment`
- `cancelPayment`
- `reconcileCash`
- operasi meter yang memiliki efek samping finansial/foto/audit
- retry dari offline queue dan retry setelah timeout

Ketentuan minimum:
1. Operation ID stabil dibuat sekali sebelum enqueue/request dan dipertahankan selama retry.
2. Fingerprint mewakili intent bisnis, bukan transport metadata.
3. ID sama + fingerprint sama: hasil/status operasi sebelumnya.
4. ID sama + fingerprint berbeda: conflict; tidak boleh diproses sebagai duplicate sukses.
5. Status operasi dapat ditanyakan setelah timeout.
6. Write lintas-sheet mempunyai marker/fase recovery yang durable dan readback verification.
7. Tidak menghapus marker/queue sebelum seluruh efek wajib diverifikasi.
8. Legacy queue tidak boleh auto-backfill/replay tanpa strategi kompatibilitas dan review data.

Kontrak ini belum dianggap selesai oleh audit #82–#86.

---

## 4. Test gate wajib

Sebelum merge kode:
- TypeScript strict check;
- Vitest penuh;
- production build;
- static parse semua file GAS;
- test unit canonical envelope TypeScript dan GAS;
- GAS runtime test di project staging yang benar;
- fault injection tiap fase write/rollback/arsip;
- concurrency test multi-tab dan fallback tanpa Web Locks;
- Android 9 Chrome aktual, Android 14, desktop;
- verifikasi staging Spreadsheet/Drive/Script Properties;
- audit ulang source parity dan tidak ada perubahan file di luar allowlist.

Hasil CI yang tidak berjalan atau tidak mencakup GAS/runtime tidak boleh dinyatakan sebagai lulus penuh.

---

## 5. Operasional dan batas persetujuan

- PR #17 tetap PR dokumentasi, OPEN/DRAFT/UNMERGED.
- Tidak ada implementasi aplikasi/GAS yang dilakukan.
- Tidak ada merge, deploy, Apps Script save/run, perubahan Script Properties, triggers, Sheets, Drive, atau resource Google.
- PR #16 tetap belum diterapkan ke GAS staging.
- PR #10 tetap baseline guard staging yang harus dipertahankan.
- Setiap implementasi nanti harus menggunakan branch/PR terpisah, per-file allowlist yang disetujui, test plan, dan laporan hasil.

**Keputusan final:** tahan integrasi massal ZIP. Prioritaskan desain queue concurrency dan archive integrity sebagai perbaikan integritas data yang terisolasi; pembayaran tetap diblokir sampai kontrak idempotensi/recovery lintas lifecycle selesai. Dokumen ini adalah proposed allowlist dan bukan otorisasi untuk mulai mengubah file.
