# AUDIT INDEPENDEN #17 — PASCAIMPLEMENTASI WAVE 1A-R1

**AIR Management System (AMS) — `air-management-system` v2.0.0**
Tanggal audit: 25 Desember 2026
Repository: `ikimahcontoh-byte/AMS`
Branch acuan: `main`
Commit yang diperiksa: `2f644dd` (`docs(audit): add independent AMS audit 18`)
Mode: **STRICT READ-ONLY untuk kode aplikasi**

## 1. Identitas dan ringkasan eksekutif

Audit memeriksa source pada `main`, dokumen audit yang tersedia, hasil build produksi lokal, graf static import hasil build, konfigurasi precache, Service Worker, kode retry/session/role/tanggal, serta jalur mutasi master data dan pembayaran. Tidak ada source, konfigurasi aplikasi, GAS, data, atau deployment yang diubah. Satu-satunya perubahan repository untuk pekerjaan ini adalah laporan ini.

**Putusan: C. GAGAL / PERLU PERBAIKAN.** Perbaikan **NW-09 terbukti menyelesaikan masalah yang dilaporkan**: entry bundle tidak memiliki static dependency ke `vendor-pdf` atau `vendor-excel`; helper preload berada di shell, vendor tetap berada pada jalur lazy, dan seluruh 6 aset shell ditemukan pada hasil build. Namun, putusan tidak dapat menjadi LULUS karena terdapat risiko tinggi yang masih terbukti pada operasi replace-master, revisi/pembatalan pembayaran, dan dual-write sheet. Selain itu, sebagian validator dan pengelolaan retry masih memiliki celah, dan pengujian runtime yang diwajibkan belum dilakukan.

| Tingkat risiko | Jumlah temuan |
|---|---:|
| KRITIS | 0 |
| TINGGI | 3 |
| SEDANG | 5 |
| RENDAH | 1 |
| INFORMASI | 0 |

Jumlah ini menghitung temuan baru/terbuka yang dirinci pada Bagian 15; status NW-09 yang telah terverifikasi dicatat sebagai hasil positif, bukan temuan terbuka.

## 2. Ruang lingkup

- Perbaikan NW-09 pada `vite.config.ts`, hasil bundle, dependency graph rekursif, precache, dan lazy chunk PDF/Excel.
- Logika validator build: static imports, CSS, aset hasil build, dependency hilang/dikecualikan, hook `generateBundle`/`closeBundle`, siklus, dynamic import, dan keterbatasan pengujian negatif/positif.
- `public/sw.js`: versi cache, install/precache, strategi request, aktivasi, cleanup, `SKIP_WAITING`, `clients.claim()`, dan risiko tab lama/offline.
- Regresi NW-01/02/03/04/08; status NW-10–NW-14; T3-02/T4-01/T7-01.
- Batas perubahan Git, riwayat commit, hasil otomatis, dan batas pengujian runtime.

Audit ini bukan uji penetrasi, bukan inspeksi produksi, dan bukan persetujuan rilis.

## 3. Dokumen acuan

| Dokumen yang diminta | Hasil |
|---|---|
| `audit/11-LAPORAN-FINAL.md` | Ditemukan dan diperiksa |
| `audit/12-AUDIT-PASCAIMPLEMENTASI-WAVE-1.md` | Ditemukan dan diperiksa |
| `audit/13-RENCANA-WAVE-1.md` | **Tidak ditemukan dengan nama tersebut.** Dokumen terkait yang tersedia adalah `audit/13-RENCANA-IMPLEMENTASI-WAVE-1-TERPADU.md`; dokumen alternatif itu diperiksa, tanpa menganggapnya sebagai file yang diminta |
| `audit/14-IMPLEMENTASI-WAVE-1A.md` | Ditemukan dan diperiksa |
| `audit/15-AUDIT-PASCAIMPLEMENTASI-WAVE-1.md` | Ditemukan dan diperiksa |
| `audit/16-IMPLEMENTASI-WAVE-1A-R1.md` | Ditemukan dan diperiksa |
| `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md` | Ditemukan dan diperiksa |

Dokumen sebelumnya dipakai sebagai konteks dan klaim yang dapat diuji, bukan sebagai pengganti bukti kode/build. Audit #18 menyebut SHA `9bf22a1…` sebagai commit yang diperiksa, sedangkan `main` saat audit berada pada `2f644dd`. Riwayat yang tersedia hanya memuat source awal `9bf22a1` dan commit dokumentasi #18 `2f644dd`; commit implementasi Wave 1A/R1 yang terpisah tidak tersedia di riwayat ini. Karena itu atribusi perubahan lintas-wave tidak dapat diverifikasi dari commit implementasi tersendiri.

## 4. Metodologi dan batas pembuktian

1. Memeriksa source dan laporan pada checkout lokal bersih dari `main`, SHA `2f644dd`.
2. Memasang dependency dengan `npx bun install --frozen-lockfile`; instalasi memakai `bun.lock` dan tidak mengubah file tracked.
3. Menjalankan type-check, Vitest, audit dependency, pemeriksaan sintaks empat file `.gs`, dan production build dengan output di `/tmp/ams-audit17-dist`.
4. Memeriksa `CORE_SHELL_ASSETS`, keberadaan file hasil build, daftar critical/optional precache, dan menelusuri static import/export JS hasil build secara rekursif dari entry chunk. Dynamic import diperiksa terpisah dari kode pemanggil serta relasi chunk hasil build.
5. Menginspeksi validator dan jalur risiko data pada source; tidak menjalankan operasi terhadap GAS, Sheets, Drive, browser, atau perangkat nyata.

`bun` tidak tersedia sebagai perintah sistem; validasi dijalankan melalui `npx bun` versi 1.5.0. Pemeriksaan ESLint tidak dapat dijalankan: `package.json` tidak memiliki script/dependency ESLint. Tidak ada pengujian runtime nyata.

## 5. Verifikasi NW-09 — prioritas utama

**Status: TERBUKTI selesai pada hasil build yang diaudit.** `vite.config.ts` kini menggunakan `rolldownOptions.output.codeSplitting.groups`; grup `vite-preload` memiliki prioritas 100 dan grup vendor PDF/Excel terpisah (lihat `vite.config.ts:122–154`).

Production build menghasilkan entry `/assets/index-AnmzSE1k.js`. Penelusuran static import/export dari artefak aktual menemukan graf berikut:

```text
index-AnmzSE1k.js
 ├── rolldown-runtime-C_36Fl_j.js
 ├── vendor-react-DyPGOVhL.js
 │    └── vendor-icons-BbWux-0t.js
 ├── vendor-icons-BbWux-0t.js
 └── vite-preload-BIL1PvWf.js
```

Seluruh dependency pada graf tersebut ada di `CORE_SHELL_ASSETS` dan ada di disk hasil build. Tidak ditemukan static dependency yang hilang, `vendor-pdf` atau `vendor-excel` pada graf static entry, maupun siklus pada graf hasil build ini. Ini berbeda dari laporan #16 yang menyebut siklus `vendor-react` ↔ `vendor-icons`; build audit saat ini tidak mereproduksi siklus itu.

Chunk PDF dan Excel tidak masuk shell. Dalam artefak ini, `vendor-pdf-CRRVqzqe.js` diimpor oleh `index.es-co1dKVMe.js` dan `pdfGenerator-BZXsxYC9.js`; `vendor-excel-DCjFH7Xz.js` diimpor oleh `sheetGenerator-B-bvmD5H.js`. Kode pemanggil menggunakan dynamic import: `LaporanView.tsx:232,250,281`, `ReportPrintModal.tsx:50`, dan `App.tsx:5821`. Ini membuktikan pemisahan chunk/lazy path pada kode dan hasil build, bukan keberhasilan ekspor PDF/Excel runtime.

Seluruh file critical `/init.js`, optional manifest/icon, dan 6 aset core shell ada di output build. Shell CSS adalah `/assets/index-DFMmIV6I.css`; hasil pemeriksaan file CSS tersebut tidak menemukan referensi `url(...)` lokal yang terlewat. Ini tidak membuktikan semua aset dapat diunduh dari hosting produksi.

## 6. Verifikasi validator build

### Yang dibuktikan kode dan build

- `vite.config.ts:36–119` memulai dari seluruh entry chunk; dependency `item.imports` ditelusuri rekursif dengan `visited`, sehingga siklus tidak menyebabkan loop tak berujung.
- `dynamicImports` sengaja tidak diikuti agar chunk lazy tidak dimasukkan ke shell.
- Setiap static dependency lokal yang tidak ada di `bundle` ditolak; nama yang dikecualikan (`vendor-pdf`, `vendor-excel`, dll.) juga menggagalkan build alih-alih diabaikan.
- CSS dari `viteMetadata.importedCss` diperiksa terhadap bundle, pola eksklusi, dan dimasukkan ke shell.
- `closeBundle()` memeriksa `sw.js`, placeholder, keberadaan file dependency pada `outDir`, dan konsistensi daftar aset yang akan diinjeksi.
- Build aktual berhasil dan memverifikasi file output pada `closeBundle()`. Pengujian build ini merupakan bukti positif untuk graf saat ini.

### Batas cakupan dan klaim #16

Validator **tidak** menelusuri `item.assets`/`viteMetadata.importedAssets`, referensi `url(...)` dalam CSS, atau semua aset yang dirujuk dari HTML/public asset. Karena itu ia dapat lolos bila suatu dependency cold-start baru diperkenalkan melalui jalur tersebut tanpa tercakup metadata CSS yang diperiksa. Pada build aktual tidak ditemukan URL lokal CSS dan aset precache terdaftar ada; celah cakupan validator tetap ada.

Negatif/positif yang dijabarkan pada laporan #16 (static vendor PDF, transitive vendor Excel, CSS hilang, ghost import, cycle/external/dynamic PDF) **tidak tersedia sebagai test source atau runner di repository**. Source validator memang memiliki logika yang mendukung sebagian skenario tersebut, tetapi audit ini tidak mengklaim bahwa pengujian terisolasi yang dilaporkan #16 berhasil diulang. Kegagalan `closeBundle()` untuk file hilang didukung oleh pemeriksaan kode, bukan simulasi negatif terpisah.

`generateBundle` membentuk graf/daftar, sedangkan `closeBundle` membaca file build dan menyuntikkan daftar ke SW. Build berjalan sukses dengan susunan ini; tidak ditemukan ketidakkonsistenan urutan hook pada output aktual. Validator hanya menyatakan kesesuaian artefak lokal saat build, bukan kesesuaian deploy, cache browser, atau offline cold-start.

## 7. Verifikasi Service Worker

`public/sw.js:1–148` menggunakan `air-pages-v5` dan `air-assets-v5`.

- **Install/precache:** `cache.addAll(CRITICAL_PRECACHE_ASSETS + CORE_SHELL_ASSETS)` wajib berhasil; `cache.add('/')` juga menjadi bagian promise install. Kegagalan aset kritis atau root menolak instalasi worker baru. Aset optional ditambahkan dengan catch yang mengabaikan kegagalan, sehingga aplikasi dapat terpasang tanpa ikon/manifest tertentu.
- **Navigasi:** network-first; bila fetch gagal, fallback ke URL cache atau `/`. Ini membantu cold-start offline setelah install dan cache root berhasil. Kunjungan/instalasi pertama saat offline tidak dapat mengunduh app shell dan tidak dijamin terbuka.
- **Aset:** cache-first untuk hashed `/assets/*` dan aset pada `PRECACHE_ASSETS`, dengan network fallback; chunk lazy baru tersimpan setelah berhasil diminta ketika online. PDF/Excel offline tidak dijamin bila chunk tersebut belum pernah di-cache.
- **GAS:** `script.google.com` dan `script.googleusercontent.com` dilewati, sehingga fetch/operasi backend tidak tersedia offline hanya karena SW aktif.
- **Upgrade/cleanup:** activation menghapus semua cache dengan prefix `air-` selain cache v5, lalu menjalankan `clients.claim()`. Ini menghapus cache versi lama yang mungkin masih dibutuhkan oleh dokumen/chunk lama pada situasi transisi tertentu.
- **`SKIP_WAITING`:** hanya dipanggil melalui pesan `{type: 'SKIP_WAITING'}`. Tidak ditemukan pemanggil dari frontend pada source yang diperiksa; worker baru menunggu lifecycle normal. `clients.claim()` tetap mengambil kendali atas client yang belum dikendalikan.

Risiko lifecycle dan cold-start di atas adalah analisis statis. Tanpa browser runtime, tidak disimpulkan bahwa cache v4→v5, dua tab, atau offline cold-start aman ataupun gagal pada perangkat tertentu. Tidak ada dasar untuk menyatakan PWA siap offline hanya dari kode/build.

## 8. Regresi Wave 1A

| ID | Status | Bukti pada kode/build saat audit |
|---|---|---|
| NW-01 — precache dependency aplikasi | **SELESAI** | Graf static entry aktual tercakup enam aset core; semua file ada di output. Cakupan validator untuk aset non-chunk tetap menjadi catatan Bagian 6. |
| NW-02 — retry jaringan/HTTP | **SELESAI SEBAGIAN** | Klasifikasi status, timeout, backoff, FIFO dan dead-letter ada pada `offlineSync.ts`; namun `updateQueue()` mengabaikan hasil `saveOfflineQueue()` (lihat temuan #17-02/NW-11). |
| NW-03 — validasi role | **SELESAI** untuk patch Wave 1A | `Api.gs:292–319` memakai allowlist `admin`/`petugas`; `updateUserApi` dan `deleteUserApi` menggunakan `normalizeRoleGas_`. Masalah normalisasi role tidak dikenal di seluruh sistem dicatat sebagai NW-12, bukan regresi khusus perubahan NW-03. |
| NW-04 — tanggal/periode | **SELESAI SEBAGIAN** | Prevalidasi tanggal batch dan perbandingan periode fail-closed ada di `Api.gs:2700–2747, 2977–3005`; parser tidak memvalidasi rentang jam/menit/detik (NW-13). |
| NW-08 — cache version | **SELESAI SEBAGIAN** | Nama cache dinaikkan ke v5. Retensi cache lama, tab lama, aktivasi dan cold-start belum dibuktikan runtime. |

## 9. Validator serta cakupan file berubah

Pemeriksaan Git pada awal audit: `main` cocok dengan `origin/main`, tidak ada perubahan staged/unstaged/untracked; `git diff` kosong. Riwayat `main`: `2f644dd` (laporan #18), `9bf22a1` (source awal + dokumen #11–#16), `6ac50c2` (initial commit). Dengan riwayat ini:

- Tidak ada commit Wave 1A-R1 terpisah untuk membandingkan patch `vite.config.ts` terhadap versi sebelum implementasi.
- Klaim laporan #16 bahwa hanya `vite.config.ts` diubah pada patch R1 tidak dapat diverifikasi dari diff commit Wave 1A-R1 yang tidak tersedia.
- Snapshot saat ini tidak menunjukkan perubahan source selain baseline di atas.
- Setelah validasi otomatis, tracked worktree tetap bersih. `node_modules` dari instalasi dependency dan `/tmp/ams-audit17-dist` adalah artefak validasi sementara; tidak dimasukkan ke Git.

Branch laporan dan perubahan dokumentasi #17 diperiksa kembali sebelum commit; aturan PR membatasi perubahan ke file laporan ini saja.

## 10. NW-10 sampai NW-14

| ID | Status | Bukti dan batas |
|---|---|---|
| NW-10 — urutan pemeriksaan `sessionChangedOnHttp` | **SELESAI SEBAGIAN** | `offlineSync.ts:843–852` mengambil nilai perubahan sesi setelah HTTP response, tetapi sebelum `await readJsonSafely(res)`. Jika konteks berubah selama pembacaan body, hasil pengecekan dapat kedaluwarsa sebelum dispatch `auth-expired`. Tidak diuji dengan race runtime. |
| NW-11 — persistensi retry / kegagalan `saveOfflineQueue` | **BELUM SELESAI** | `saveOfflineQueue()` mengembalikan boolean (`offlineSync.ts:222–236`), tetapi `updateQueue()` memanggil `saveOfflineQueue(latest)` tanpa memeriksa hasil (`:494–513`). Kegagalan penyimpanan membuat perubahan attempts/backoff atau penghapusan item tidak persisten; akibat aktual bergantung pada state localStorage dan tidak diuji saat quota penuh. |
| NW-12 — validasi role/session pada Api.gs dan Code.gs | **BELUM SELESAI** | `normalizeRoleGas_()` (`Api.gs:3580–3585`) mengubah role kosong/tidak dikenal menjadi `pencatat`; `requireAuth` membandingkan role melalui normalizer (`Api.gs:1564–1600`). Role salah bentuk dapat diperlakukan sebagai role valid `pencatat`, bukan ditolak sebagai role invalid. Risiko dan dampaknya perlu dikonfirmasi terhadap kebijakan akses; ini bukan bukti akses Admin. |
| NW-13 — validasi tanggal/waktu | **SELESAI SEBAGIAN** | `parseValidTanggalMonthKey_()` (`Api.gs:3393–3410`) memvalidasi kalender year/month/day tetapi regex hanya membatasi waktu ke dua digit, tidak memeriksa rentang. Contoh `2026-12-25 25:99:99` lolos untuk month key; potensi waktu transaksi salah tersimpan. |
| NW-14 — transisi cache/service worker | **BELUM DAPAT DIBUKTIKAN** | Kode v5 menghapus cache `air-*` lama dan memanggil `clients.claim()` (`public/sw.js:55–65`). Efek pada tab lama, cache chunk lama, cold-start setelah relaunch, dan update v4→v5 memerlukan browser runtime yang tidak dilakukan. |

## 11. Batas perubahan file dan riwayat Git

`git status --short --branch` pada checkout awal menunjukkan `main...origin/main` tanpa file berubah; `git diff` dan staged diff kosong. Tidak ada file aplikasi, konfigurasi, sheet, GAS, atau audit terdahulu yang diubah selama pemeriksaan. File baru untuk pekerjaan ini hanya `audit/17-AUDIT-PASCAIMPLEMENTASI-WAVE-1A-R1.md`. `node_modules` dan output build berada pada artefak yang dikecualikan/tidak dilacak dan tidak masuk PR.

Keterbatasan: tidak ada commit implementasi Wave 1A/R1 tersendiri dalam riwayat `main`; audit tidak mengklaim membuktikan batas patch historis Wave 1A-R1 melalui diff commit.

## 12. Hasil pengujian otomatis

| Pemeriksaan | Perintah | Hasil aktual |
|---|---|---|
| Dependency install | `npx bun install --frozen-lockfile` (Bun 1.5.0) | Berhasil; 174 paket dipasang |
| Dependency audit | `npx bun audit --audit-level=high` | Berhasil; tidak ditemukan vulnerability pada 224 paket (1 di bawah ambang `high`) |
| TypeScript | `npx bun run lint` (`tsc --noEmit`) | Lulus, exit 0; script tidak menampilkan durasi |
| ESLint | Tidak tersedia di `package.json` | Tidak dijalankan: tidak ada script/dependency ESLint |
| Vitest | `npx bun run test` | Lulus: 1 file, **130/130** tes; 1.15s |
| Production build | `npx bun run build -- --outDir /tmp/ams-audit17-dist` | Lulus; Vite 8.4.5, 1,910 modul, 1.09s |
| Static graph & precache | Pemeriksaan independen artefak hasil build | 6/6 aset core, 1/1 critical, 6/6 optional ada; tidak ada missing static import; PDF/Excel tidak di graf static entry; tidak ada local CSS `url(...)` yang ditemukan |
| Sintaks Google Apps Script | `node --check < Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs` | 4/4 lulus |

Build mengeluarkan peringatan `outDir` sementara berada di luar project root dan tidak dikosongkan otomatis, serta peringatan chunk >500 kB untuk `vendor-excel` (927.54 kB). Output diarahkan ke folder sementara agar source/build tracked tidak tertimpa. Tidak ada kegagalan tes. Tes validator negatif/positif dari laporan #16 tidak tersedia sebagai test suite committed dan tidak direproduksi secara terisolasi pada audit ini.

## 13. Keterbatasan pengujian runtime

Semua pengujian berikut **belum dilakukan**:

1. Browser cold-start ketika offline.
2. Instalasi PWA dan pembukaan setelah cold relaunch.
3. Upgrade Service Worker v4 ke v5.
4. Perilaku dua tab saat upgrade/aktivasi dan ketika tab lama masih membuka chunk lama.
5. Ekspor PDF online/offline end-to-end.
6. Ekspor Excel online/offline end-to-end.
7. Perangkat Android 9 Pie.
8. Perangkat Android 14.
9. Integrasi Google Apps Script live/staging.
10. Integrasi Google Sheets dan Google Drive.
11. IndexedDB nyata dan pemulihan setelah browser/app ditutup.
12. Offline queue saat jaringan putus/HTTP error dan saat penyimpanan penuh.
13. Login serta pemulihan sesi setelah aplikasi ditutup/relaunch.

Pemeriksaan build, unit test, dan inspeksi statis tidak menggantikan skenario tersebut. Tidak ada klaim perangkat nyata atau integrasi live telah dilakukan.

## 14. Risiko transaksi dan integritas data

- **T3-02 — replace-master, TINGGI:** `Api.gs:2644–2751, 3065–3150` membuat backup dan membangun sebagian baris sebelum mutasi, tetapi kemudian menulis SETTING, mengosongkan `DATA PELANGGAN`, menulis ulang, lalu mengosongkan/menulis `INPUT METER`. Kegagalan setelah `clearContent()` atau di antara sheet dapat meninggalkan data parsial. Koersi `Number(c.tunggakan) || 0` juga mengubah nilai invalid menjadi saldo nol. Backup Drive membantu pemulihan manual tetapi bukan rollback atomik. Risiko kehilangan/ketidakkonsistenan data tetap terbukti dari urutan kode.
- **T4-01 — revisi/pembatalan pembayaran, TINGGI:** `Code.gs:1310–1545, 1548–1705` memutasi beberapa sheet sebelum status akhir RIWAYAT/flush. Pada pembatalan, mirror `PEMBAYARAN` dapat ditandai batal dan saldo pelanggan dikembalikan sebelum status RIWAYAT disimpan; kegagalan di antaranya diikuti retry dapat mengembalikan nominal kembali. Pada revisi, kegagalan di antara perubahan payment/balance/meter/riwayat dapat menghasilkan keadaan parsial. Tidak ada transaksi multi-sheet atomik atau rollback yang dibuktikan.
- **T7-01 — dual-write, TINGGI:** `Code.gs:1185–1237` menulis `RIWAYAT PEMBAYARAN`, kemudian `PEMBAYARAN`, kemudian pelanggan/meter; `Api.gs` jalur append sinkronisasi juga menulis RIWAYAT dan PEMBAYARAN terpisah. Kegagalan di antara operasi berpotensi meninggalkan sheet mirror tidak sinkron. Idempotensi yang tersedia tidak membuktikan rekonsiliasi otomatis atas seluruh partial write. Tidak ada akses produksi untuk membuktikan apakah divergensi terjadi pada data nyata.

Semua temuan ini hanya diperiksa dan didokumentasikan. Tidak ada operasi tulis terhadap Sheets/Drive dan tidak ada perbaikan dilakukan.

## 15. Daftar temuan

### #17-01 — Backoff antrean tidak menjamin persistensi state retry

- **Tingkat risiko:** SEDANG
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `src/utils/offlineSync.ts:222–236, 494–513, 843–923`
- **Bukti teknis:** `saveOfflineQueue()` dapat mengembalikan `false`; `updateQueue()` mengabaikan hasil tersebut. Perubahan `attempts`, `nextRetryAt`, atau penghapusan antrean dapat gagal disimpan, sementara alur pemanggil tetap lanjut.
- **Dampak:** Jendela backoff dapat hilang setelah retry/reload, atau item yang sudah terkirim tetap ada di queue dan dikirim ulang. Kemungkinan duplikasi bergantung pada idempotensi action/server.
- **Skenario kegagalan:** Local storage penuh/ditolak saat `updateQueue()` menyimpan hasil retry atau menghapus aksi yang sukses.
- **Rekomendasi:** Propagasikan kegagalan simpan dari `updateQueue()`; jangan melaporkan transisi antrean berhasil bila persistensi gagal, dan tampilkan jalur pemulihan yang jelas.
- **Prioritas:** P1 — sebelum mengandalkan sinkronisasi offline operasional.
- **Hubungan sebelumnya:** NW-11; batasan yang juga diidentifikasi audit #18.

### #17-02 — Pemeriksaan sesi HTTP dapat kedaluwarsa sebelum parsing body selesai

- **Tingkat risiko:** SEDANG
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `src/utils/offlineSync.ts:843–852`
- **Bukti teknis:** `sessionChangedOnHttp` dihitung setelah fetch HTTP, sebelum `await readJsonSafely(res)`. Keputusan memancarkan `auth-expired` memakai snapshot itu setelah await.
- **Dampak:** Perubahan akun yang terjadi selama pembacaan body dapat membuat event sesi kedaluwarsa berasal dari request sesi sebelumnya.
- **Skenario kegagalan:** Respons 401/403 lambat; konteks akun berubah selama `response.json()`; handler masih memakai status sesi yang dihitung sebelumnya.
- **Rekomendasi:** Hitung ulang sesi tepat sebelum dispatch side-effect setelah pembacaan body dan verifikasi semua jalur async terkait.
- **Prioritas:** P2 — hardening session boundary.
- **Hubungan sebelumnya:** NW-10; rekomendasi audit #15.

### #17-03 — Role tidak dikenal dinormalisasi sebagai role sah `pencatat`

- **Tingkat risiko:** SEDANG
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `Api.gs:1564–1600, 3580–3585`; `src/utils/auth.ts:146–151`
- **Bukti teknis:** Normalizer mengembalikan `pencatat` untuk input kosong/tidak dikenal; `requireAuth` membandingkan role setelah normalisasi. Ini bukan penolakan eksplisit terhadap nilai role korup.
- **Dampak:** Role tidak valid dapat diperlakukan sebagai identitas role valid dengan akses pencatat, alih-alih fail-closed menolak sesi; lingkup akses yang terdampak tergantung endpoint.
- **Skenario kegagalan:** Nilai role salah bentuk di sumber sesi dan row user sama-sama dinormalisasi menjadi pencatat.
- **Rekomendasi:** Pisahkan normalisasi tampilan dari validasi otorisasi; tolak sesi/role yang tidak termasuk allowlist server-side.
- **Prioritas:** P1 — tinjau sebelum rilis yang mengandalkan RBAC ketat.
- **Hubungan sebelumnya:** NW-12 dan AMS-18-01 pada audit #18; tidak membatalkan keberhasilan patch target NW-03.

### #17-04 — Validator tidak memeriksa semua jalur aset non-chunk

- **Tingkat risiko:** SEDANG
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `vite.config.ts:36–119`
- **Bukti teknis:** Validator mengecek `item.imports` dan `viteMetadata.importedCss`, tetapi tidak menelusuri imported assets atau URL lokal di CSS/HTML secara umum. Build aktual tidak memiliki local CSS `url(...)` dan semua aset yang terdaftar ada; celah ini adalah batas validator, bukan bukti aset saat ini hilang.
- **Dampak:** Perubahan masa depan yang menambahkan aset penting untuk cold-start melalui jalur tak tercakup dapat lolos build tetapi tidak tersedia offline.
- **Skenario kegagalan:** Entry CSS memakai `url(/assets/font.woff2)` yang tidak masuk `CORE_SHELL_ASSETS`, atau asset dependency baru tidak diekspos sebagai imported CSS metadata.
- **Rekomendasi:** Tambahkan validasi referensi aset hasil build untuk CSS/HTML dan metadata aset, dengan negative test terotomasi.
- **Prioritas:** P2 — sebelum perubahan shell berikutnya.
- **Hubungan sebelumnya:** AMS-18-08 dan catatan validator audit #18.

### #17-05 — Transisi SW v4→v5 dan retensi cache tab lama belum tervalidasi

- **Tingkat risiko:** SEDANG
- **Status pembuktian:** BELUM TERBUKTI
- **File/lokasi:** `public/sw.js:1–47, 49–65, 107–147`
- **Bukti teknis:** Source menetapkan v5, install memakai `addAll` untuk shell penting, activation menghapus semua cache `air-*` versi lain dan menjalankan `clients.claim()`. Tidak ada pemanggil frontend `SKIP_WAITING` yang ditemukan. Efek lifecycle/tab lama tidak dapat ditentukan hanya dari build.
- **Dampak:** Install baru dapat gagal bila satu aset critical/root tidak tersedia; saat transisi cache, halaman lama dapat kehilangan aset yang diperlukan. Perilaku aktual tergantung urutan browser/client dan belum diuji.
- **Skenario kegagalan:** Cache baru gagal install atau client lama meminta hashed chunk yang cache lamanya telah dihapus ketika jaringan offline.
- **Rekomendasi:** Jalankan skenario browser dua tab v4→v5 dan cold relaunch/offline; pertimbangkan retensi cache lama yang aman untuk client aktif sebelum cleanup.
- **Prioritas:** P1 — validasi runtime sebelum klaim kesiapan offline.
- **Hubungan sebelumnya:** NW-08, NW-14, AMS-18-09; audit #16 menyatakan cache version v5 tetapi tidak menguji runtime.

### #17-06 — Parser tanggal transaksi tidak memvalidasi rentang waktu

- **Tingkat risiko:** RENDAH
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `Api.gs:3393–3410`
- **Bukti teknis:** Regex menerima `HH:mm:ss` dua digit tetapi hanya kalender tanggal yang diperiksa. Jam 25, menit 99, atau detik 99 tidak ditolak.
- **Dampak:** Timestamp tidak valid dapat diterima selama month key tanggalnya sah.
- **Skenario kegagalan:** Data sync mengirim tanggal `2026-12-25 25:99:99`; validator tetap menghasilkan `2026-12`.
- **Rekomendasi:** Bila komponen waktu ada, validasi jam 0–23 dan menit/detik 0–59; tambahkan kasus batas unit test.
- **Prioritas:** P3 — perbaikan validasi tanggal.
- **Hubungan sebelumnya:** NW-13 dan temuan sejenis pada audit #15/#18.

### #17-07 — Replace-master dapat meninggalkan master parsial setelah mutasi dimulai

- **Tingkat risiko:** TINGGI
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `Api.gs:2644–2751, 3065–3150`
- **Bukti teknis:** Backup dibuat, tetapi SETTING ditulis sebelum seluruh sheet master diganti; `clearContent()` mendahului `setValues()` pada pelanggan dan input meter. Tidak ada rollback transaksional antar operasi. Nilai tunggakan invalid juga dikoersi menjadi nol lewat `Number(...) || 0`.
- **Dampak:** Error setelah clear/write pertama dapat meninggalkan master kosong/sebagian atau setting tidak konsisten dengan tabel.
- **Skenario kegagalan:** `clearContent()` berhasil lalu `setValues()`/penulisan sheet berikutnya gagal; backup ada tetapi aplikasi tidak memulihkan otomatis.
- **Rekomendasi:** Validasi semua data sebelum mutasi dan rancang commit/rollback atau strategi write-then-trim yang mempertahankan data aktif sampai penggantian siap; periksa nilai numerik secara fail-closed.
- **Prioritas:** P1 — selesaikan sebelum operasi replace-master dipakai.
- **Hubungan sebelumnya:** T3-02 pada audit #11, #12, #14, #15, dan #18.

### #17-08 — Revisi/pembatalan pembayaran bukan operasi atomik multi-sheet

- **Tingkat risiko:** TINGGI
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `Code.gs:1310–1545, 1548–1705`
- **Bukti teknis:** Revisi mengubah mirror pembayaran, saldo pelanggan, status meter/arsip, lalu RIWAYAT; pembatalan mengubah mirror dan saldo sebelum penanda final RIWAYAT/flush. Tidak ada snapshot rollback atau marker transaksi yang menjamin pemulihan semua partial write.
- **Dampak:** Status transaksi, nilai saldo, arsip, dan riwayat dapat berbeda. Retry pembatalan setelah refund saldo sukses tetapi sebelum RIWAYAT tersimpan berpotensi mengulang refund.
- **Skenario kegagalan:** Eksekusi GAS terhenti atau Sheets gagal setelah salah satu `setValue(s)` tetapi sebelum seluruh perubahan selesai.
- **Rekomendasi:** Gunakan idempotensi/state transaksi yang mencakup seluruh langkah dan strategi kompensasi/rekonsiliasi; uji kegagalan pada setiap batas tulis di staging.
- **Prioritas:** P1 — sebelum operasi koreksi transaksi digunakan secara rutin.
- **Hubungan sebelumnya:** T4-01 pada audit #11, #12, #14, #15, dan #18.

### #17-09 — Dual-write RIWAYAT dan PEMBAYARAN dapat divergen

- **Tingkat risiko:** TINGGI
- **Status pembuktian:** TERBUKTI
- **File/lokasi:** `Code.gs:1185–1237`; jalur sinkronisasi `Api.gs:2925–3035`
- **Bukti teknis:** Baris transaksi ditulis berurutan pada RIWAYAT dan PEMBAYARAN serta diikuti mutasi saldo/meter; tidak ada commit atomik lintas sheet atau rekonsiliasi otomatis yang membuktikan kedua salinan selalu sama. Idempotensi transaksi dapat membantu retry tetapi tidak membuktikan semua mirror/partial write dipulihkan.
- **Dampak:** Pelaporan dan sumber data yang membaca sheet berbeda dapat menyajikan status/nominal yang tidak konsisten; sinkronisasi ulang dapat menambah/meninggalkan data parsial.
- **Skenario kegagalan:** Append RIWAYAT sukses tetapi penulisan PEMBAYARAN atau saldo pelanggan gagal.
- **Rekomendasi:** Tentukan single source of truth dan sediakan pemeriksaan rekonsiliasi baca-saja; implementasikan perbaikan terarah hanya dengan prosedur persetujuan dan audit.
- **Prioritas:** P1 — rencanakan bersama mitigasi T4-01.
- **Hubungan sebelumnya:** T7-01 pada audit #11, #12, #14, #15, dan #18.

## 16. Analisis tingkat risiko

- **KRITIS (0):** Tidak ditemukan bukti yang memenuhi kategori kritis pada ruang lingkup audit ini. Ini bukan pernyataan bebas risiko.
- **TINGGI (3):** T3-02/T4-01/T7-01 menyentuh kehilangan data, perubahan saldo parsial, dan ketidakkonsistenan transaksi pada operasi keuangan/master.
- **SEDANG (5):** Celah persistensi retry, pemeriksaan sesi yang dapat kedaluwarsa, normalisasi role tidak dikenal, cakupan validator non-chunk, serta siklus cache/runtime offline yang belum diuji.
- **RENDAH (1):** Timestamp dapat memiliki rentang waktu yang invalid walau tanggal kalender sah.
- **INFORMASI (0):** Perbedaan SHA/dokumen dan keterbatasan riwayat dicatat di bagian metodologi/riwayat sebagai batas audit, bukan temuan risiko terpisah.

## 17. Rekomendasi prioritas

1. **P1 — Integritas data:** mitigasi T3-02, T4-01, dan T7-01 melalui desain teruji, simulasi kegagalan pada tiap write, serta rekonsiliasi sebelum penggunaan operasional skala penuh.
2. **P1 — Runtime PWA:** uji install, cold-start offline setelah relaunch, cache v4→v5 dengan dua tab, Android 9 dan Android 14; jangan simpulkan aman hanya dari build.
3. **P1 — RBAC dan offline queue:** tolak role unknown secara eksplisit; propagasikan kegagalan simpan queue dan uji quota/full-storage serta perubahan sesi saat response body dibaca.
4. **P2 — Validator:** cakup URL aset CSS/HTML/imported assets dan commit negative/positive tests yang dapat dijalankan ulang.
5. **P3 — Tanggal:** validasi komponen waktu ketika tersedia, dengan kasus invalid/batas.

Tidak ada rekomendasi di atas yang diterapkan dalam audit ini.

## 18. Putusan akhir

**C. GAGAL / PERLU PERBAIKAN.**

NW-09 lulus verifikasi source dan artefak build yang dijalankan: entry chunk tidak menarik `vendor-pdf`/`vendor-excel` secara statis, `vite-preload` berada di shell, 6/6 aset shell ada, dan tidak ada missing static import pada graf yang ditelusuri. Namun keputusan audit mempertimbangkan pula batas validator, retry/session/role, transisi Service Worker yang belum diuji, dan terutama tiga risiko tinggi integritas transaksi/master yang masih terbukti. Build dan 130 unit test lulus tidak menghapus risiko tersebut.

Audit ini **tidak menyatakan AMS siap rilis**. Browser cold-start, PWA install/relaunch, upgrade dua tab, Android 9/14, PDF/Excel runtime, GAS, Sheets/Drive, IndexedDB, offline queue perangkat, serta login/pemulihan sesi belum diuji. Persetujuan dan merge PR dokumentasi tetap menjadi keputusan manual pemilik repository.
