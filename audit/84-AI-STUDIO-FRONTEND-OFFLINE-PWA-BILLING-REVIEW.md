# Audit #84 — Deep Review Frontend AI Studio: Offline Queue, Session, PWA, Billing, Android

- **Tanggal:** 28 Desember 2026
- **Mode:** STRICT READ-ONLY, source-level comparative review
- **Kandidat:** ZIP AI Studio terbaru, 27 Desember 2026
- **Pembanding utama:** `ikimahcontoh-byte/AMS` branch `main` (baseline setelah PR #10) dan PR #16 head
- **Perubahan:** hanya dokumen audit. Tidak ada file aplikasi, GAS aktif, Google Sheets, Drive, deployment, atau konfigurasi produksi yang diubah.

## 1. Putusan

ZIP AI Studio berisi sejumlah peningkatan frontend yang layak dipertimbangkan, terutama:
- penyelarasan event session antar-tab;
- serialisasi enqueue offline dengan Web Locks;
- penguatan service worker untuk offline fallback dan precache core shell;
- pengelolaan update PWA yang menunggu persetujuan pengguna;
- peningkatan penanganan IndexedDB.

Namun ditemukan **satu risiko HIGH pada antrean offline**: lock yang digunakan untuk enqueue berbeda dari lock yang digunakan untuk flush, sementara operasi update/remove queue tidak mengambil lock yang sama. Dua tab dapat menulis snapshot queue yang saling menimpa dan berpotensi menghilangkan item baru. Ini harus diperbaiki sebelum mengambil perubahan offline queue ZIP.

Putusan area:
- Offline queue: **PARTIAL — HIGH concurrency risk**.
- Session persistence: **sebagian besar sudah ada di baseline AMS; ZIP menambah sinkronisasi login/akun antar-tab, tetapi perlu uji token refresh dan TTL backend**.
- PWA: **improvement kandidat yang baik**, tetapi belum diuji build/Android dan belum membuktikan semua lazy view tersedia offline setelah instalasi baru.
- Billing: **formula utama InputMeterView tetap sama**; tidak ada dasar untuk mengubah kalkulasi tagihan dari audit ini.
- Android 9: **belum ada hasil perangkat baru**. Source CSS memiliki fitur modern yang tidak kompatibel dengan Chrome 69, tetapi CSS tersebut juga sudah ada pada baseline; target browser nyata sebelumnya adalah Chrome 138 pada Android 9, bukan Chrome 69.

## 2. Fingerprint file frontend terpilih

Git blob SHA-1 ZIP dihitung langsung dari file hasil ekstraksi. Hash baseline AMS diambil dari GitHub.

| File | ZIP AI Studio | AMS main | Hasil |
|---|---|---|---|
| `src/App.tsx` | `f5e155accf0454aba339e9cdeb4fa664bcea8e1a` | `a8e03004f78e5f37a55dff9559f9c980dc1f7a28` | Berbeda |
| `src/utils/offlineSync.ts` | `9ab7e7d5f9986688bdaa3aa058182e58e1bf62c5` | `c85f6a34375431b7a806f8d924bddf22ea2e15b9` | Berbeda |
| `src/utils/auth.ts` | `b5e89223835692adf0c53a83672f9b059cb88fd5` | sama | Identik |
| `src/utils/offlinePhotoStore.ts` | `3cd9c4f12b03cfc596e4579f7e2c1c7c1def2702` | `ab7dc9a09112bb46cc5944a9c245ec7c0a4c94a6` | Berbeda |
| `src/main.tsx` | `8c0c68ab89e79afc21c904cdedef7df815592c5d` | `f32355990f45dea6c0d0fddb217a7ba68ce3e261` | Berbeda |
| `public/sw.js` | `7f4638c2e4c1bb383a874a3648c5b3a6bd61c586` | `dd1278a1d2c38c190d0d610f7bd215c68d860dfb` | Berbeda |
| `public/init.js` | `4c9f7d1eefb649e6ba893e6e86bd4dd2e256cd77` | sama | Identik |
| `src/index.css` | `36b3b55937d9ad35f3ad98cd66e558cd836f43ea` | sama | Identik |
| `vite.config.ts` | `9cf07662e2c0b7e6006c74b6c9c532e8b619e1b2` | `ad9e34c8af7fd4ad2f4cc93cf0d9d7129be8a406` | Berbeda |
| `src/components/views/InputMeterView.tsx` | `60e0fb062abd7fa5575c9903f23cfb6e8ae19fbf` | `ac88f5ad8f2dd58095365cd709fd7e33be40ca53` | Berbeda |
| `src/components/modals/SyncModal.tsx` | `1fd2fde46091d7899fb08e2c1ed04f4dac9d4a62` | `91cc202b13c2be1f43709091dd51952acaf62703` | Berbeda |
| `src/utils/periodReports.ts` | `20e68c5231c6109b3866900882075a6cc2759c88` | sama | Identik |
| `src/components/views/SettingView.tsx` | `489a309b71d54d911ad6e996bf2faabf640d69bd` | `c759bd2ae2366e1115b87bfea060387c1f62d1e8` | Berbeda |
| `public/manifest.webmanifest` | `5a47ffe45ec5f8a51c47a3d8ed4f2f1b05352085` | sama | Identik |

PR #16 tidak mengubah App.tsx, offlineSync.ts, auth.ts, main.tsx, sw.js, index.css, InputMeterView, SyncModal, atau SettingView dibanding main; perubahan PR #16 frontend yang tercatat adalah canonical fingerprint TypeScript/test files. Dengan demikian, perbedaan frontend pada ZIP merupakan kandidat perubahan baru di luar PR #16, bukan kelanjutan langsung dari PR #16.

## 3. Offline queue — HIGH concurrency risk

### 3.1 Perubahan yang baik
ZIP menambahkan:
- `OFFLINE_STORAGE_LOCK_NAME = 'air-offline-storage'`;
- `withOfflineStorageLock()` untuk serialisasi proses enqueue;
- pengecekan ulang kapasitas antrean setelah lock diperoleh;
- penggunaan Web Locks untuk mencegah tab lain mengubah queue bersamaan saat enqueue;
- penanganan foto dan quota yang lebih hati-hati;
- event storage untuk memperbarui jumlah antrean antar-tab.

Ini lebih baik daripada baseline yang membaca queue, mengubah array, lalu menyimpannya tanpa lock enqueue.

### 3.2 Celah lock yang ditemukan
Lock enqueue menggunakan nama `air-offline-storage`. Flush menggunakan nama berbeda, `air-offline-flush`, pada `flushOfflineActions()`.

Fungsi `updateQueue()` yang menghapus item sukses atau memperbarui retry metadata:
- memanggil `loadOfflineQueue()`;
- memodifikasi snapshot hasil baca;
- memanggil `saveOfflineQueue()`;
- **tidak** menggunakan `withOfflineStorageLock()`.

Karena itu lock enqueue dan lock flush tidak saling eksklusif. Skenario kehilangan data:
1. Queue berisi item A.
2. Tab 1 selesai mengirim A dan `updateQueue()` membaca queue [A], menghitung hasil [].
3. Tab 2 menambahkan B di bawah lock `air-offline-storage`, lalu menyimpan [A, B].
4. Tab 1 menyimpan hasil snapshot [] dari `updateQueue()`.
5. Item B ikut hilang dari localStorage.

Urutan ini adalah race yang mungkin terjadi karena dua operasi memakai lock berbeda dan `updateQueue()` tidak ikut lock penyimpanan yang sama. Event storage tidak mencegah lost update.

**Severity: HIGH — potensi kehilangan aksi offline.**

### 3.3 Perbaikan yang direkomendasikan
Semua operasi read-modify-write terhadap `air_system_offline_queue_v1` harus melewati satu mekanisme lock yang sama, termasuk:
- enqueue;
- remove setelah sync sukses;
- update attempts/nextRetryAt;
- pemindahan ke dead-letter;
- clear queue / remove by owner;
- migrasi atau repair queue.

Lock tidak boleh dipegang selama network request berlangsung. Pola yang aman: network call di luar lock; setelah hasil diterima, masuk lock singkat, baca queue terbaru, ubah berdasarkan ID item, simpan hasil. Untuk browser tanpa Web Locks, diperlukan fallback yang benar-benar menghindari lost update atau documented degraded mode yang tidak mengklaim multi-tab safety.

### 3.4 Batas lain
- Queue masih disimpan di localStorage dan dibatasi 200 item; foto besar disimpan di IndexedDB.
- Item queue memiliki local queue ID, createdAt, payload, owner username, attempts, nextRetryAt.
- Tidak semua mutasi mendapat stable server operation ID/actionId. Action ID ada pada beberapa jalur seperti saveMeter/reviseMeter/revisePayment, tetapi bukan bukti idempotensi universal untuk seluruh jenis mutasi.
- Queue offline tetap bergantung pada integritas localStorage. Browser storage eviction, clear data, atau profile loss dapat menghilangkan queue.
- Retry non-JSON/permanent 4xx memiliki batas percobaan dan dead-letter. Perilaku ini harus diuji bersama backend response taxonomy.
- Web Locks tidak tersedia pada setiap browser/embedded webview. Fallback saat ini menjalankan fungsi tanpa lock.

## 4. Session dan multi-tab

### 4.1 Perubahan ZIP
ZIP menambahkan penanganan event `storage` untuk `STORAGE_KEY_CURRENT_USER`:
- mendeteksi sesi yang kedaluwarsa;
- membersihkan state saat logout antar-tab;
- memindahkan state ke akun baru ketika username berbeda;
- memperbarui currentUser saat tab lain memperbarui sesi dengan username yang sama.

### 4.2 Perbedaan dari baseline
Penyimpanan session envelope ke localStorage, TTL client 24 jam, pembacaan session saat startup, dan penghapusan sessionStorage setelah migrasi **sudah ada di baseline AMS main**. File `auth.ts` ZIP juga identik byte-for-byte dengan baseline. Jadi session persistence bukan fitur baru ZIP; tambahan utama adalah sinkronisasi perubahan akun/session antar-tab.

### 4.3 Risiko tersisa
1. Token bearer masih disimpan di localStorage sebagai bagian dari session envelope. Ini inherited behavior dari baseline, bukan regresi ZIP; tetap perlu diperlakukan sebagai risiko keamanan browser/XSS.
2. TTL client 24 jam tidak otomatis berarti token server masih valid. Perbedaan TTL CacheService/PropertiesService backend yang telah dicatat sebelumnya tetap harus diselaraskan; user dapat melihat UI seolah masih login tetapi request backend ditolak.
3. Pada cabang username sama, handler ZIP memanggil `setCurrentUser(parsedSession.user)` tanpa menaikkan `sessionEpochRef`. Jika token berubah untuk username yang sama saat request/flush sedang berlangsung, operasi lama dapat masih berjalan menggunakan token yang ditangkap sebelumnya. Ini terutama berdampak pada retry/auth flow dan perlu diuji.
4. Event storage hanya berjalan antar browsing context pada origin/profile yang sama; tidak menyinkronkan antar perangkat atau profile browser.

**Status: IMPROVEMENT CANDIDATE, NEEDS TEST.** Pertahankan session behavior yang sudah ada dan uji login/logout, same-user token rotation, account switching, cold relaunch, server-expired token, serta dua tab.

## 5. PWA dan service worker

### 5.1 Perbaikan positif
ZIP menambahkan:
- cache version naik dari `air-pages-v5/air-assets-v5` ke `v6`;
- `/offline.html` masuk critical precache;
- navigasi network-first dengan fallback ke cached request/root, lalu `offline.html`;
- Vite plugin untuk menemukan static import graph dari entry chunk dan menyuntikkan daftar asset core ke service worker;
- pemeriksaan build agar static dependency lokal entrypoint tidak hilang dari precache;
- `navigator.storage.persist()` sebagai permintaan persistensi storage;
- UI update available dan mekanisme apply update yang menunggu tindakan pengguna.

### 5.2 Update lifecycle
`main.tsx` mengumumkan update saat worker baru menunggu. `SKIP_WAITING` hanya dikirim setelah event UI `ams-sw-apply-update`; setelah `controllerchange`, halaman reload. Ini lebih terkendali daripada auto skipWaiting saat install.

### 5.3 Batas offline
Vite plugin secara eksplisit hanya menelusuri static imports, bukan dynamic imports. Banyak halaman dimuat melalui React.lazy. Asset lazy chunk yang belum pernah diminta belum tentu sudah berada di cache ketika perangkat pertama kali offline. Jadi:
- shell awal dapat tersedia offline;
- halaman/fitur lazy yang pernah dibuka dapat tersedia karena hashed asset disimpan saat fetch;
- **tidak ada bukti bahwa semua halaman tersedia offline setelah instalasi baru tanpa pernah dibuka sebelumnya**.

Ini bukan selalu bug: lazy loading sengaja menjaga ukuran precache. Namun, dokumentasi dan UX harus membedakan offline shell dari offline-complete application.

### 5.4 Risiko update/cold start
- Install service worker bergantung pada berhasilnya `cache.addAll(criticalAssets)` yang sekarang mencakup `/init.js`, `/offline.html`, dan CORE_SHELL_ASSETS hasil build. Jika satu asset critical tidak ada atau gagal diambil, event install dapat gagal.
- Plugin build yang menghasilkan CORE_SHELL_ASSETS belum diverifikasi dengan build produksi nyata pada audit ini.
- Cache activation menghapus cache lama dengan prefix `air-`; ini wajar untuk versi baru, tetapi harus diuji pada tab lama, update tertunda, offline, dan reload setelah controllerchange.
- `navigator.storage.persist()` hanya permintaan ke browser; bukan jaminan browser memberikan persistent storage.

**Status: GOOD CANDIDATE, NOT RUNTIME VERIFIED.**

## 6. Penyimpanan foto offline / IndexedDB

ZIP mengubah `offlinePhotoStore.ts` dan menambahkan penutupan koneksi DB pada beberapa jalur request error, serta mempertahankan database:
- DB: `air_system_offline_media_v1`;
- object store: `meter_photos`;
- ref: `idb:<key>`.

Database dan store tetap kompatibel secara nama/versi dengan baseline. Tidak ditemukan perubahan skema DB pada source yang diperiksa.

Kandidat perbaikan ini layak, tetapi perlu tes:
- IndexedDB blocked/denied/quota;
- request error vs transaction abort;
- penyimpanan foto berhasil tetapi queue save gagal;
- queue/dead-letter menghapus ref;
- cleanup orphan ketika tab lain sedang enqueue;
- fallback data URL saat IndexedDB tidak tersedia;
- browser process kill ketika foto sudah tersimpan tetapi antrean belum tersimpan.

**Status: COMPATIBLE BY DB NAME/VERSION; RUNTIME/FAILURE PATHS NOT VERIFIED.**

## 7. Kalkulasi tagihan

Pada `InputMeterView.tsx`, rumus utama ZIP tetap:
- `pemakaian = max(0, meterKini - meterLalu)`;
- tarif menggunakan tarif meter yang sudah tercatat bila valid/frozen, selain itu tarif default;
- tunggakan lalu menggunakan snapshot meter bila sudah tercatat, selain itu tunggakan pelanggan;
- `biayaAir = pemakaian * tarif`;
- `totalTagihan = biayaAir + tunggakanLalu`.

Potongan rumus ini sama dengan baseline main yang diperiksa. `src/utils/periodReports.ts` juga identik byte-for-byte dengan baseline. ZIP mengubah `InputMeterView.tsx` dan beberapa area App/SyncModal, tetapi pemeriksaan ini belum menunjukkan alasan untuk mengubah formula tagihan.

**Keputusan: jangan ubah formula bisnis.** Lakukan diff lanjutan hanya pada jalur normalisasi/import/sinkronisasi dan pastikan nilai `biayaAir`, `totalTagihan`, `terbayar`, `sisaTagihan`, dan tunggakan pelanggan tetap konsisten. Seluruh regression test finansial harus dijalankan sebelum integrasi.

## 8. Android 9 / CSS / browser target

`src/index.css` ZIP identik byte-for-byte dengan baseline AMS. Source memuat:
- 2 blok `@layer`;
- 6 selector `:has()` (digunakan pada aturan print report);
- 2 deklarasi `backdrop-filter`.

Catatan kompatibilitas:
- CSS Cascade Layers (`@layer`) dan selector `:has()` tidak didukung Chrome 69.
- Vite target `chrome69` memengaruhi transpile JavaScript, bukan otomatis mentranspilasi fitur CSS.
- Namun perangkat Android 9 yang sebelumnya diuji memakai Chrome 138.0.7204.179; Chrome 138 mendukung fitur-fitur ini. Jadi temuan Chrome 69 adalah mismatch target build/compatibility declaration, bukan bukti kegagalan pada Chrome 138 Android 9.
- Karena CSS ini identik dengan baseline, ZIP tidak memperkenalkan regresi CSS baru di sini.

**Status: inherited compatibility debt.** Jangan mengubah CSS hanya dari audit statis. Uji cetak/PDF, layout modal, safe area, keyboard, scroll, dan tampilan landscape pada perangkat Android 9 nyata.

## 9. CI dan validasi build

ZIP workflow `.github/workflows/ci.yml` sebelumnya diperiksa dan hanya memicu PR untuk branch `main`; perubahan trigger PR staging yang telah disetujui untuk AMS tidak ikut dipertahankan. Integrasi workflow ZIP harus mempertahankan filter PR untuk `staging/wave1b-transaction-safety` tanpa mengubah trigger push/job yang telah disepakati.

Pemeriksaan runtime audit ini:
- Node.js tersedia, tetapi Bun tidak tersedia.
- `node_modules` tidak tersedia di folder ekstraksi.
- `bun install`, `tsc`, Vitest, Vite build, Playwright E2E tidak dijalankan.
- Tidak ada hasil CI independen yang dapat diklaim untuk source ZIP.

Klaim `139/139` tests dan build pass di dokumen AI Studio tetap **CLAIM IN ZIP — NOT INDEPENDENTLY REPRODUCED**.

## 10. Matriks rekomendasi integrasi

| Komponen | Rekomendasi | Gate wajib |
|---|---|---|
| `src/App.tsx` | Review selektif, jangan replace utuh | Audit diff lintas perubahan state, session, pembayaran, import, restore |
| `src/utils/offlineSync.ts` | Jangan integrasikan sebelum fix lock | Satu lock untuk seluruh queue read-modify-write; race tests multi-tab |
| `src/utils/offlinePhotoStore.ts` | Kandidat integrasi | IndexedDB failure tests + orphan cleanup race tests |
| `src/main.tsx` | Kandidat integrasi | Build production + SW update/cold relaunch tests |
| `public/sw.js` | Kandidat integrasi | Precache build artifact + offline fallback + update lifecycle |
| `vite.config.ts` | Kandidat integrasi | Build reproduksi, static/dynamic chunk tests, PR staging CI |
| `src/components/views/InputMeterView.tsx` | Review UI saja dahulu | Pastikan rumus dan submit payload tidak berubah secara tak sengaja |
| `src/utils/auth.ts` | Tidak perlu diambil dari ZIP; identik | Pertahankan baseline |
| `src/index.css` | Tidak perlu diambil dari ZIP; identik | Android 9 Chrome 138 physical-device test |
| `src/utils/periodReports.ts` | Tidak perlu diambil dari ZIP; identik | Pertahankan baseline |
| `.github/workflows/ci.yml` | Integrasi sangat selektif | Pertahankan PR trigger staging yang disetujui |

## 11. Tes minimum sebelum integrasi

### Offline queue
1. Dua tab enqueue bersamaan.
2. Tab A flush item A sementara tab B enqueue item B.
3. Tab A remove A setelah success, tab B update retry metadata.
4. Dua tab memindahkan item ke dead-letter.
5. Close tab/process kill sebelum dan sesudah save queue.
6. Browser tanpa Web Locks.
7. Sesi berubah saat flush berlangsung.
8. Same username dengan token baru saat flush lama berlangsung.

### Session
1. Cold relaunch standalone PWA.
2. Login tab kedua, akun sama dan akun berbeda.
3. Logout tab lain.
4. Token server expired sebelum TTL client.
5. Same-user token rotation.
6. Storage blocked/quota dan malformed session envelope.

### PWA / Android
1. Install dari Chrome dan launch standalone.
2. Cold relaunch online/offline.
3. Fresh install offline setelah shell precache.
4. Buka tiap lazy view online, lalu offline.
5. Update tersedia saat beberapa tab aktif.
6. Apply update setelah queue kosong dan saat queue masih pending.
7. Android 9 Chrome 138: camera/gallery, keyboard, print/PDF, scroll/modal, portrait/landscape.
8. Android 14 Chrome current: regresi yang sama.

### Billing / data
1. Input meter pertama kali dan revisi meter.
2. Tarif default berubah setelah meter tercatat.
3. Pelanggan dengan tunggakan lama.
4. Pembayaran parsial/pelunasan.
5. Import/replace master dan restore backup.
6. Perbandingan nilai frontend, API GAS, sheet, PDF, Excel, dan laporan periode.

## 12. Batas audit

- Fingerprint selected frontend files: DONE.
- Source review offline queue/session/PWA/photo/billing/CSS: DONE untuk area yang tercantum.
- Bun install / TypeScript / Vitest / Vite build: NOT RUN.
- Browser E2E / Playwright: NOT RUN.
- Android 9 / Android 14 physical device: NOT RUN.
- GAS runtime / Google Sheets / Drive: NOT RUN.
- Production or staging service mutation: NOT PERFORMED.

**Verdict:** Ambil PWA lifecycle, offline fallback, dan perbaikan session antar-tab sebagai kandidat; pertahankan rumus tagihan dan file yang identik dengan baseline. Jangan integrasikan `offlineSync.ts` sebelum semua mutasi queue memakai satu lock yang sama. Integrasi tetap selektif dan harus diuji di staging/perangkat nyata.
