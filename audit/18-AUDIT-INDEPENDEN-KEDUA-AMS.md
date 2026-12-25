# AUDIT INDEPENDEN KEDUA AMS — AUDIT #18

**AIR Management System (AMS) — `air-management-system` v2.0.0**  
Tanggal: 25 Desember 2026  
Branch: `main`  
Commit terkini: `9bf22a172b1201f8575b09d0cfe615b6522028c6`  
Repository: `ikimahcontoh-byte/AMS`  
Mode: **STRICT READ-ONLY**

## 1. Identitas Audit

| Item | Keterangan |
|---|---|
| Objek audit | Frontend React/Vite, Service Worker/PWA, Google Apps Script, sinkronisasi, autentikasi, integritas data |
| Sumber kode | GitHub repository `ikimahcontoh-byte/AMS`, ref `main`, SHA `9bf22a172b1201f8575b09d0cfe615b6522028c6` |
| Workflow CI | GitHub Actions run `51818742336`, job `160200475062`, seluruh steps lint/test/build berhasil |
| Laporan sebelumnya yang diperiksa | Audit #11 sampai #16 |
| Perubahan aplikasi | Tidak ada |
| Perubahan konfigurasi/deployment/data eksternal | Tidak ada |

## 2. Ruang Lingkup dan Metodologi

Audit dilakukan dengan membaca pohon repository, kode GAS, konfigurasi Vite, Service Worker, CSS, unit test, workflow CI, dan log build. Verifikasi statis didukung oleh hasil CI pada SHA terverifikasi. Tidak ada checkout lokal aplikasi, sehingga build tidak dijalankan ulang secara lokal; bukti build berasal dari run CI aktual dan hasil bundle yang tercatat pada log, bukan klaim produksi browser.

Dokumentasi audit #11–#16 dibandingkan terhadap kode dan CI utama. Pemeriksaan khusus meliputi dependency graph entry chunk, static/dynamic import, precache, cache v4→v5, auth/role, mutasi pembayaran, sinkronisasi master, retry/offline, dan hasil lint/test/build.

## 3. Keterbatasan Audit

- **B. Terbukti otomatis:** CI lint, test, dan build berhasil pada SHA utama.
- **Tidak terbukti browser/perangkat:** cold-start PWA, Android 9 Pie, Android 14, PWA standalone, tab lama, IndexedDB di perangkat nyata, lazy load PDF/Excel end-to-end.
- **Tidak terbukti produksi:** Google Sheets/Apps Script aktual, eksekusi pembayaran, refund, rollback, sinkronisasi, dan live cache aktual tidak dioperasikan karena larangan strict read-only.
- Checkout lokal tidak tersedia pada lingkungan audit. Pemeriksaan build dilakukan melalui GitHub Actions dan source remote read-only.
- Domain produksi yang disebut di laporan tidak dapat di-resolve dari lingkungan ini, sehingga deployed output tidak dapat diverifikasi langsung.

## 4. Ringkasan Eksekutif

Perbaikan NW-09 pada konfigurasi chunk terbukti efektif pada build CI: build melewati plugin precache, chunk `vendor-pdf` dan `vendor-excel` diproduksi sebagai chunk terpisah/lazy, serta hasil Vite tidak menampilkan vendor berat pada entry dependency graph berdasarkan bukti CI dan validasi plugin.

Namun audit tetap **GAGAL / PERLU PERBAIKAN** karena terdapat empat risiko tinggi yang belum diselesaikan: fallback role backend ke `pencatat`, replacement data master yang tidak atomik, revisi/pembatalan pembayaran yang menulis beberapa sheet secara terpisah, dan konsistensi dual-write RIWAYAT/PEMBAYARAN yang dapat kehilangan atau menduplikasi perubahan bila partial write terjadi.

Ada pula risiko sedang pada direct fetch tanpa timeout/sesssion guard yang tersebar, lifecycle request SyncModal, validasi precache yang belum mencakup seluruh jenis aset, penyimpanan retry/backoff yang dapat gagal menulis, serta cold-start offline pertama sebelum Service Worker pernah terpasang.

## 5. Verifikasi NW-09

Konfigurasi `vite.config.ts` menggunakan `rolldownOptions.output.codeSplitting.groups`:

- `vite-preload` memiliki priority `100` dan test `/vite\/preload-helper/`.
- `vendor-excel`, `vendor-pdf`, `vendor-icons`, dan `vendor-react` dipisahkan.
- `build.modulePreload` dinonaktifkan.
- Plugin `precacheCoreShellPlugin` menelusuri `item.imports` secara rekursif dari entry chunk, memeriksa CSS `viteMetadata.importedCss`, serta menggagalkan build bila dependency lokal tidak ditemukan atau memuat pola pengecualian.

Hasil build CI pada SHA `9bf22a...` berhasil, memproses `1910 modules` dan tidak memicu kegagalan NW-09. CI mencatat `vendor-pdf-CRRVqzqe.js` `429.78 kB` dan `vendor-excel-DCjFH7Xz.js` `927.54 kB` sebagai chunk terpisah. Plugin hanya bisa lolos jika `vendor-pdf` dan `vendor-excel` bukan static dependency entry.

**Status NW-09: SELESAI untuk graf JS entry yang terbukti oleh build; validator masih memiliki batas cakupan.**

## 6. Hasil Pemeriksaan Dependency Graph

| Bukti | Kesimpulan |
|---|---|
| CI build sukses pada SHA utama | Plugin tidak menemukan pelanggaran static dependency entry |
| `vite.config.ts` `vite-preload` priority `100` | Helper preload tidak lagi digabung ke vendor PDF |
| Build log memisahkan `vendor-pdf` dan `vendor-excel` | Vendor berat tidak masuk output entry utama |
| Plugin menelusuri `item.imports` rekursif | Siklus ditangani oleh `visited` |
| Plugin tidak menelusuri `dynamicImports` | Sesuai dengan tujuan menghindari lazy vendor di precache |

Catatan teknis: plugin tidak memeriksa `item.assets`, `viteMetadata.importedAssets`, atau aset yang dirujuk melalui CSS `url(...)`/HTML secara eksplisit. Ini dapat menghasilkan false negative bila dependency dibungkus di luar metadata Vite. Penamaan `EXCLUDED_PRECACHE_PATTERNS` dapat juga false positive pada nama chunk yang kebetulan mengandung `vendor-pdf`, tetapi perilaku sekarang sengaja fail-safe untuk pengecualian.

## 7. Hasil Pemeriksaan Lazy Loading PDF dan Excel

PDF dan Excel:

- Vendor Excel tercatat sebagai `vendor-excel-DCjFH7Xz.js` pada build log.
- Vendor PDF tercatat sebagai `vendor-pdf-CRRVqzqe.js`.
- Konfigurasi memetakan vendor berdasarkan `node_modules/*` ke chunk terpisah.
- Plugin precache secara eksplisit menghentikan build bila vendor berat menjadi static dependency entry atau transitive dependency entry.

PDF/Excel memang benar-benar bukan dependensi entry berdasarkan kombinasi konfigurasi, build log, dan pelolosan validator. Eksekusi lazy end-to-end PDF/Excel di browser belum terbukti.

## 8. Hasil Pemeriksaan Service Worker dan PWA

`public/sw.js`:

- Cache page `air-pages-v5` dan asset `air-assets-v5` konsisten.
- Install precache `/init.js`, core shell yang diinjeksi build, dan aset manifest/icon.
- Aktivasi menghapus cache lama yang diawali `air-*` kecuali `air-pages-v5` dan `air-assets-v5`.
- `clients.claim()` aktif pada activate.
- Pesan `SKIP_WAITING` tersedia, tetapi tidak ditemukan pengirim dari source frontend saat audit.
- Tanpa pesan skip waiting, update menunggu tab lama melepas kendali; ini dapat menyebabkan tab lama memakai aset lama dan tab baru memakai cache v5.
- Navigasi network-first dengan fallback cache.
- Hanya hashed `/assets/*` atau precache asset yang dilayani dari cache.
- Permintaan Google Apps Script tidak ditangani oleh SW.

Untuk cold-start pertama tanpa internet, aplikasi tetap tidak dapat dibuka sebelum proses registrasi/install awal berhasil. SW tidak menyelesaikan masalah absence-of-first-contact. Untuk pengguna yang pernah berhasil membuka dan menginstal SW, offline cold-start dapat memiliki shell/cache yang lengkap, tetapi belum diuji browser.

## 9. Verifikasi Regresi NW-01, NW-02, NW-03, NW-04, NW-08

| ID | Status | Bukti |
|---|---|---|
| NW-01 | Perlu catatan | Entry static JS/CSS core diinjeksikan dan CI build lolos validator. Cakupan aset CSS/url/HTML eksternal belum lengkap dan cold-start browser belum diuji. |
| NW-02 | Sebagian besar selesai | Timeout 20 detik, klasifikasi HTTP, backoff `[15s,60s,5m,15m,30m]`, dan dead-letter setelah batas permanen. Ditemukan celah penyimpanan retry/backoff pada NW-11. |
| NW-03 | Gagal | Role unknown/empty dipetakan ke `pencatat` frontend maupun backend. Ini fail-open pada definisi least-privilege yang tidak selalu aman. |
| NW-04 | Selesai secara kode | Sinkronisasi menolak tanggal kosong/tidak valid dan tidak menulis; month key invalid juga dihentikan. |
| NW-08 | Selesai secara kode | Cache v5 eksplisit dan cleanup v4 lama; konsistensi trigger update belum terbukti browser. |

## 10. Status T3-02, T4-01, T7-01

| ID | Status | Bukti |
|---|---|---|
| T3-02 | Belum selesai | Replace-master membangun baris di memori dan membuat backup, tetapi setelah itu menulis setting, clear/write PELANGGAN, dan clear/write INPUT METER tanpa transaction/rollback. Kegagalan antar operasi dapat meninggalkan master parsial. |
| T4-01 | Belum selesai | Revisi dan pembatalan menulis sheet PEMBAYARAN, DATA PELANGGAN, INPUT METER, arsip, dan RIWAYAT melalui beberapa `setValue/setValues/flush`. Tidak ada snapshot-restore atau atomic transaction. Idempotensi mengecek cache/riwayat, tetapi tidak mengubah sifat non-atomik. |
| T7-01 | Belum selesai | Proses pembayaran menulis RIWAYAT lalu PEMBAYARAN lalu saldo pelanggan dan meter. Jika operasi gagal di tengah, dual-write dapat divergen. Sinkronisasi append juga menulis dua sheet terpisah. |

## 11. Status NW-05 sampai NW-14

| ID | Status | Bukti |
|---|---|---|
| NW-05 | Belum selesai | SyncModal memakai `AbortController` dengan timeout 30 detik tetapi controller tidak disimpan untuk abort saat modal ditutup/unmount. Guard hanya mencegah state update untuk session tidak aktif. |
| NW-06 | Belum selesai | Banyak `fetch()` langsung di `src/App.tsx`, LoginView, dan view lain tidak memakai wrapper timeout. OfflineSync memakai timeout 20 detik, tetapi tidak semua request. |
| NW-07 | Sebagian selesai | Backend menolak perubahan periode tertutup tanpa `allowClosedPeriod=true` dan alasan minimal 15 karakter. Ini menggabungkan autentikasi Admin dengan konfirmasi eksplisit, tetapi tidak ada nonce/konfirmasi server terpisah. |
| NW-08 | Selesai secara kode | Versi SW dan cache v5 konsisten. Risiko tab lama dan update timing tetap belum terbukti runtime. |
| NW-09 | Selesai dengan catatan | Vendor PDF/Excel terpisah dan build validator lolos. Batas cakupan aset/cakupan kode harus ditambah. |
| NW-10 | Sebagian selesai | Urutan session check dihitung setelah HTTP response pada offline flush dan digunakan untuk mencegah auth-expired lintas akun; namun direct fetch di banyak lokasi tidak memiliki guard seragam. |
| NW-11 | Belum selesai | Queue, attempts, dan nextRetryAt disimpan di localStorage. Jika `saveOfflineQueue/updateQueue` gagal, update retry dapat hanya gagal diam-diam; queue utama juga dapat kehilangan item saat storage penuh. Dead-letter menyimpan fallback tetapi failure handling belum menyelesaikan penyimpanan antrean yang gagal. |
| NW-12 | Belum selesai | `requireAuth` memeriksa session dan role Admin pada endpoint sensitif, tetapi role yang tidak dikenal dinalisasi menjadi `pencatat` dan tidak ditolak sebagai role invalid. |
| NW-13 | Sebagian selesai | Sinkronisasi dan transaksi memiliki validasi tanggal fail-closed untuk batch dan month key. `tanggalDariKlien` masih hanya menerima timestamp offline maksimum 7 hari ke belakang/5 menit ke depan dan fallback ke server, tetapi ini dibatasi untuk pembayaran. |
| NW-14 | Selesai secara kode | Aktivasi v5 menghapus cache `air-*` lama kecuali cache v5 saat ini. Migrasi v4→v5 browser tidak diuji. |

## 12. Hasil Audit Keamanan dan Integritas Data

Autentikasi dan session:

- Login dilakukan dengan token session, prelookup, TTL, lockout login, dan `requireAuth`.
- Endpoint write sensitif memanggil `requireAuth` dan role Admin/Petugas di backend.
- Request tanpa token ditolak sebelum LockService.
- Session dicek ulang terhadap user sheet dan role saat ini.

Celah:

- Role backend `normalizeRoleGas_` melakukan fallback unknown→`pencatat`, dan frontend `normalizeUserRole` melakukan hal sama. Unknown role tidak ditolak sebagai role invalid.
- Banyak direct fetch frontend tidak memakai timeout atau guard request aktif yang konsisten.
- Web App di-deploy sebagai “Siapa saja” dan pengamanan bergantung pada session token; ini normal untuk Apps Script, tetapi endpoint harus selalu memvalidasi data dan role server-side.

Integritas:

- Pembayaran memiliki idempotensi berdasarkan no transaksi dan cache/actionId pada revisi.
- Namun RIWAYAT/PEMBAYARAN/pelanggan/input meter ditulis terpisah tanpa transaction.
- Retry dapat mengirim ulang; server memeriksa no transaksi pada pembayaran, tetapi revisi/pembatalan juga memiliki penanda catatan/cache yang belum membuktikan seluruh partial-write recovery.
- Replace-master membutuhkan backup Drive, tetapi backup tidak membuat operasi spreadsheet menjadi atomik.

## 13. Hasil Pengujian Otomatis dan Kompatibilitas

### Pengujian otomatis

| Perintah/ran | Hasil |
|---|---|
| GitHub Actions CI run `51818742336` | Success |
| `bun install --frozen-lockfile` | Success |
| `bun audit --audit-level=high` | Success |
| `bun run lint` | Success |
| `bun run test` | `1` file, `130/130` tests passed |
| `bun run build` | Success; Vite `8.4.5`, `1910 modules transformed`, build selesai `456ms` |

Output build mencatat chunk PDF `429.78 kB`, Excel `927.54 kB`, serta core CSS/JS terpisah. Tidak ada laporan lokal `bun run lint/test/build` karena checkout lokal tidak tersedia.

### Kompatibilitas

- Target JavaScript Vite `['es2018','chrome69']` dan `modulePreload:false` merupakan baseline yang membantu.
- Android 9 Chrome69 berada mendekati batas fitur CSS modern.
- `@layer` dan `:has()` digunakan dalam CSS/Tailwind, sedangkan Android 9/Chrome lama tidak menjamin dukungan penuh `:has()`.
- Tidak ditemukan `color-mix()` pada sumber CSS yang diperiksa, tetapi Tailwind build final belum diperiksa browser.
- Bukti Android 9/14, PWA standalone, dan IndexedDB belum tersedia.

## 14. Daftar Temuan Baru dan Rekomendasi

| ID | Kategori | Tingkat Risiko | File dan Lokasi Kode | Bukti Teknis | Dampak | Status | Rekomendasi |
|---|---|---|---:|---|---|---|---|
| AMS-18-01 | Autentikasi/Role | Tinggi | `src/utils/auth.ts:146-151`; `Api.gs:3580-3584`; `Api.gs:1581-1595` | Role unknown/empty dinormalisasi ke `pencatat`; backend membandingkan normalized role saat cek akun tetapi tidak menolak role invalid. | Akun dengan role korup/invalid dapat tetap dianggap Pencatat atau hilangnya hak seharusnya sesuai kondisi. | Belum selesai | Hapus fallback privilese; role absent/unknown harus ditolak dan seluruh role enforcement fail-closed. |
| AMS-18-02 | Integritas data | Tinggi | `Api.gs:3065-3173` | Replace-master clear/write PELANGGAN dan INPUT METER dilakukan bertahap; tidak ada rollback/transaction. | Gagal setengah jalan dapat kehilangan atau mengosongkan master data. | Belum selesai | Implementasikan snapshot/restore atau transaction boundary Apps Script yang dapat rollback; hindari clear sebelum seluruh baris tervalidasi dan tulis atomik. |
| AMS-18-03 | Integritas pembayaran | Tinggi | `Code.gs:1310-1498`; `Code.gs:1548-1682` | Revisi dan batal menulis beberapa sheet dengan beberapa set operation tanpa rollback. | Partial refund, saldo ganda, atau sheet tidak konsisten. | Belum selesai | Gunakan idempotency key server, preflight, staging+commit/rollback, dan pengecekan saldo sebelum setiap write. |
| AMS-18-04 | Integritas dual-write | Tinggi | `Code.gs:1185-1237`; `Api.gs:2924-3034` | RIWAYAT, PEMBAYARAN, PELANGGAN, dan INPUT METER ditulis terpisah. | Riwayat dan pembayaran dapat divergen setelah timeout/kegagalan. | Belum selesai | Jadikan setiap transaksi memiliki satu sumber kebenaran atau commit atomik/repair reconciliation dengan audit. |
| AMS-18-05 | NW-05 / Lifecycle | Sedang | `src/components/modals/SyncModal.tsx:214-230,439-453,504-507,541,879` | Fetch memiliki timeout 30 detik tetapi tidak disimpan sebagai AbortController dan modal dapat ditutup. | Request/sync dapat terus berjalan setelah modal ditutup, menimbulkan update UI/session race. | Belum selesai | Simpan controller, batalkan saat unmount/close/session change, dan hentikan side-effect saat close. |
| AMS-18-06 | NW-06 / Request | Sedang | `src/App.tsx:2117,2182,2290,2356,2694,2902,2931,3048,3093,3138,6006` | Banyak fetch tanpa AbortController/timeout/single session guard. | Request menggantung, bisa memakai session lama, atau menyebabkan side-effect setelah logout. | Belum selesai | Centralisasikan fetch dengan timeout, auth guard, AbortController, dan validasi response. |
| AMS-18-07 | NW-11 / Offline | Sedang | `src/utils/offlineSync.ts:222-235,484-513,888-920,954-959` | `updateQueue` mengabaikan hasil `saveOfflineQueue`; retry/backoff dapat gagal disimpan. | Backoff hilang setelah reload/tab baru, retry menjadi tidak konsisten, atau antrean gagal bertahan saat storage penuh. | Belum selesai | Propagasi hasil save; jangan lanjutkan/hapus item bila write gagal; tampilkan alert storage penuh. |
| AMS-18-08 | NW-09 / NW-01 / Validator | Sedang | `vite.config.ts:39-113,152-164` | Validator tidak memeriksa `item.assets`, importedAssets, atau referensi CSS/HTML secara umum. | False negative untuk aset statis baru yang dibutuhkan cold-start. | Belum selesai | Tambahkan validasi `viteMetadata.importedAssets`, file referensi CSS/HTML/public, dan uji negatif false-positive/negative. |
| AMS-18-09 | PWA/NW-14 | Sedang | `public/sw.js:34-64,49-52,107-147`; `src/main.tsx:6-12` | Tidak ada pengirim SKIP_WAITING; cold-start pertama tanpa internet gagal sebelum SW terpasang. | Tab lama dan tab baru dapat mencampur shell lama/baru; pengguna pertama yang offline gagal membuka aplikasi. | Belum selesai | Terapkan update flow terkontrol dengan client confirmation/reload, percobaan SW-only, dan uji cold-start. |

## 15. Kesimpulan dan Keputusan Audit

**Keputusan akhir: C. GAGAL / PERLU PERBAIKAN**

Alasan: meskipun NW-09 terbukti efektif pada build CI, cache/lazy loading vendor, dan regression utama NW-02/NW-04/NW-08 menunjukkan kemajuan, masih ada risiko tinggi pada role normalization, replacement master, partial write revisi/pembatalan pembayaran, dan dual-write sheet.

Jumlah temuan:

- Tinggi: **4**
- Sedang: **5**
- Rendah: **0**

Pengujian berhasil: CI `bun audit`, lint, unit test `130/130`, dan production build pada SHA utama. Pengujian belum dapat dilakukan: browser/perangkat, Android 9/14, PWA standalone/cold-start, PDF/Excel runtime, live cache tab lama, serta Google Apps Script/Google Sheets aktual.
