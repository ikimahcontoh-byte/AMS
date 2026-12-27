# T4-01 — Staging Resource Isolation & Journal Capacity Readiness #65

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft, Open, Unmerged  
**Mode:** Strict read-only source/configuration review; dokumentasi saja  
**Keputusan:** **NOT VERIFIED — T4 tetap BLOCKED; tidak ada resource staging yang diprovision atau disentuh.**

## 1. Ringkasan eksekutif

Review ini memetakan resource yang harus diisolasi sebelum journal T4 dapat diuji. Source repository memang memiliki guard staging khusus melalui `StagingConfig.gs`, tetapi identitas resource aktual dibaca dari Script Properties pada Apps Script project dan tidak disimpan sebagai ID konkret di repository.

Source dapat membuktikan *mekanisme validasi* dan nama property yang diwajibkan. Source tidak dapat membuktikan nilai aktual property, identitas deployment aktif, kepemilikan spreadsheet/folder, cakupan Script Properties/Cache pada deployment yang sedang berjalan, atau apakah semua resource tersebut benar-benar berada pada akun staging yang terpisah. Hal-hal itu memerlukan pemeriksaan read-only pada project/deployment dan Drive yang benar.

Karena belum ada bukti runtime tersebut, tidak boleh menyimpulkan bahwa staging resource sudah terisolasi hanya dari keberadaan file guard. Tidak ada pembuatan sheet/tab, header, folder, property, cache key, file Drive, deployment, atau perubahan data dalam pekerjaan ini.

## 2. Batas dan sumber yang diperiksa

Source branch `work/wave1b-hardening-review` yang ditinjau:
- `StagingConfig.gs` — konfigurasi dan guard spreadsheet/Drive staging.
- `StagingBootstrap.gs` — bootstrap Admin pertama, memanggil guard staging.
- `Api.gs` — API menggunakan `assertStagingEnvironment_()`; operasi spreadsheet memakai `SpreadsheetApp.getActiveSpreadsheet()`.
- `Code.gs` — menu/backend, folder foto bernama `FOTO METER AIR`, backup, pending transaction properties, cache.
- `Setup.gs` dan `Migrasi.gs` — setup/migrasi menggunakan spreadsheet aktif dan backup staging.
- `.env.example`, `src/App.tsx`, `vite.config.ts`, `.github/workflows/ci.yml`, `README.md`.
- ADR #64, readiness gate #58, archive/storage constraints #54, concurrency/recovery design #55.

Ini adalah pemeriksaan source/configuration statis melalui branch PR. Tidak ada akses langsung ke Apps Script project properties, deployment settings, Spreadsheet, Drive, Cloudflare environment variables, atau akun Google.

## 3. Resource inventory dan status bukti

| Resource | Source-proven behavior / expected identity | Runtime status | Gate |
|---|---|---|---|
| Apps Script project / deployment | `Api.gs` memanggil `assertStagingEnvironment_()` sebelum API; `StagingConfig.gs` membaca Script Properties. | ID project, deployment ID/version, URL `/exec`, execute-as identity, dan deployment aktif belum diverifikasi dari runtime. | **UNVERIFIED** |
| Spreadsheet utama | `AMS_EXPECTED_SPREADSHEET_ID`; guard membandingkannya dengan `getActiveSpreadsheet().getId()` dan mensyaratkan file spreadsheet berada langsung di root Drive staging. | Nilai ID property, ID spreadsheet aktif, nama/owner, isi synthetic-only, dan hubungan Drive aktual belum diverifikasi. | **UNVERIFIED** |
| Drive root | `AMS_DRIVE_ROOT_FOLDER_ID`. | Nilai ID, owner, sharing, parent path, dan apakah root benar-benar terpisah dari production belum diverifikasi. | **UNVERIFIED** |
| Folder foto | `AMS_PHOTO_FOLDER_ID`; harus menjadi anak langsung root; folder foto harus berbeda dari backup/snapshot. | ID aktual, isi, owner, sharing, serta relasi parent aktual belum diverifikasi. | **UNVERIFIED** |
| Folder backup | `AMS_BACKUP_FOLDER_ID`; harus menjadi anak langsung root; backup dibuat melalui `createStagingBackupCopy_()`. | ID aktual, isi, retensi, akses, dan pemisahan dari production belum diverifikasi. | **UNVERIFIED** |
| Folder snapshot | `AMS_SNAPSHOT_FOLDER_ID`; wajib ada dan menjadi anak langsung root, berbeda dari foto/backup. | ID aktual, penggunaan operasional, isi, akses, dan kebijakan retensi belum diverifikasi. | **UNVERIFIED** |
| Script Properties | Config staging, session keys, pending T4 markers, dan data version menggunakan `PropertiesService.getScriptProperties()`. | Project scope dan nilai aktual hanya dapat diverifikasi pada Apps Script project yang tepat. Tidak ada export runtime. | **UNVERIFIED** |
| Script Cache | `CacheService.getScriptCache()` dipakai untuk session/rate-limit/role/activity/photo hints. | Cache scope mengikuti script project; project/deployment identity belum diverifikasi. Cache tidak boleh menjadi journal otoritatif. | **UNVERIFIED** |
| T4 journal worksheet | ADR #64 hanya merekomendasikan worksheet khusus untuk evaluasi staging. Belum ada tab/header/schema yang dipilih atau dibuat. | Belum ada resource journal yang disetujui/dibuktikan. | **NOT PROVISIONED** |
| Frontend GAS URL | `.env.example` berisi `VITE_GAS_WEBAPP_URL=` kosong; App fallback memakai `import.meta.env.VITE_GAS_WEBAPP_URL`. URL dapat disimpan pada setting lokal aplikasi. | Nilai Cloudflare build environment, localStorage pada browser/Codespaces, dan URL deployment yang sedang dipakai tidak diverifikasi di sini. | **UNVERIFIED** |
| Cloudflare Pages | README menjelaskan hosting frontend dan update otomatis dari GitHub; tidak ada bukti environment variable/production binding dalam source yang diperiksa. | Project, branch binding, deployment URL, build vars, dan domain aktif belum diverifikasi. | **UNVERIFIED** |

Tidak ada spreadsheet ID, folder ID, deployment ID, atau URL staging aktual yang dapat dinyatakan tervalidasi dari source ini.

## 4. Source findings penting

### 4.1 Guard staging tersedia, tetapi nilai konfigurasi bersifat eksternal

`StagingConfig.gs` mendefinisikan property wajib:
- `AMS_ENVIRONMENT=STAGING`
- `AMS_ENVIRONMENT_ID=AMS-STAGING-WAVE1B`
- `AMS_EXPECTED_SPREADSHEET_ID`
- `AMS_DRIVE_ROOT_FOLDER_ID`
- `AMS_PHOTO_FOLDER_ID`
- `AMS_BACKUP_FOLDER_ID`
- `AMS_SNAPSHOT_FOLDER_ID`

`getStagingConfig_()` membaca semua nilai melalui `PropertiesService.getScriptProperties()`, menolak nilai kosong, dan memastikan `AMS_ENVIRONMENT` tepat `STAGING`.

`assertStagingEnvironment_()` membandingkan ID spreadsheet aktif dengan `AMS_EXPECTED_SPREADSHEET_ID`, memeriksa tiga folder sebagai anak langsung root, memastikan folder foto/backup/snapshot berbeda, dan memastikan file spreadsheet berada langsung di root tersebut.

**Batas penting:** `AMS_ENVIRONMENT_ID` adalah label konfigurasi, bukan bukti independen bahwa project/deployment/resource dimiliki akun staging. Spreadsheet/folder ID aktual berasal dari Script Properties. Guard membuktikan kesesuaian terhadap nilai property yang dikonfigurasi, bukan bahwa nilai property itu sendiri telah dibandingkan dengan daftar ID staging tepercaya yang diverifikasi terpisah. Karena itu verifikasi manual/read-only terhadap project dan resource aktual tetap wajib.

### 4.2 Folder foto legacy tidak boleh dianggap sebagai identitas resource

`Code.gs` masih mendefinisikan `FOTO_ROOT_FOLDER_NAME = "FOTO METER AIR"`. Namun jalur operasi yang direview juga memakai helper staging seperti `isFileWithinStagingPhotoTree_()` dan `getStagingPhotoFolder_()`, yang mengambil folder melalui ID Script Properties. Nama folder saja tidak unik dan tidak cukup untuk membuktikan isolasi. Jangan menggunakan pencarian berdasarkan nama untuk menetapkan folder staging secara otomatis.

### 4.3 Backup harus tetap berada di folder yang dikonfigurasi

`createStagingBackupCopy_()` membuat salinan spreadsheet aktif ke folder yang diperoleh melalui `getStagingBackupFolder_()`. Fungsi ini memanggil validasi staging. Ini merupakan kontrol source-level yang baik, tetapi backup existing, folder destination, owner, dan sharing aktual belum diperiksa.

### 4.4 Script Properties dan Cache adalah scope project, bukan scope per branch

Branch GitHub tidak membuat Apps Script project atau property store baru. Deployments dari satu Apps Script project berbagi project-level Script Properties/Script Cache. Karena itu pemisahan Git branch, Cloudflare preview URL, atau label `AMS_ENVIRONMENT_ID` saja tidak membuktikan pemisahan storage backend. Harus diverifikasi bahwa deployment staging menunjuk ke Apps Script project yang terpisah dari production dan memiliki property values/resource IDs staging.

### 4.5 Frontend URL mempunyai beberapa sumber konfigurasi

`.env.example` mengosongkan `VITE_GAS_WEBAPP_URL`. `src/App.tsx` menggunakan nilai build-time tersebut sebagai fallback, sementara setting URL juga dapat disimpan di browser. Maka:
- file `.env.example` bukan bukti URL yang dipakai runtime;
- URL dari localStorage browser/Codespaces dapat berbeda dari URL build Cloudflare;
- ping sukses sebelumnya hanya membuktikan endpoint yang diuji merespons pada saat itu, bukan bahwa semua browser/build/deployment mengarah ke backend staging yang sama;
- setiap pengujian T4 harus merekam URL endpoint yang dipakai dan hasil ping identity, tanpa menuliskan token atau rahasia.

### 4.6 Satu sumber penting belum tercakup di daftar perubahan PR #16

Repository root memiliki `StagingConfig.gs` dan `StagingBootstrap.gs`, tetapi keduanya tidak tercantum dalam daftar 43 file yang berubah pada PR #16. Keduanya merupakan source baseline yang dibaca untuk audit ini, bukan perubahan yang diperkenalkan oleh PR #16. Pastikan file-file tersebut benar-benar ada dan identik pada Apps Script project staging yang akan diuji; keberadaannya di branch GitHub tidak membuktikan telah disalin/deploy ke project GAS.

## 5. Journal capacity readiness — belum dapat dinilai secara kuantitatif

ADR #64 memilih worksheet khusus hanya sebagai kandidat evaluasi staging. Belum ada volume operasi, ukuran payload, retention window, jumlah target, atau benchmark yang tervalidasi. Karena itu kapasitas belum boleh dinyatakan cukup.

Sebelum membuat tab journal, kumpulkan angka berikut pada dataset sintetis dan lingkungan disposable:
1. Ukuran byte UTF-8 maksimum accepted intent, prepared plan, target manifest, dan transition evidence.
2. Rata-rata dan persentil tinggi jumlah transisi/event per operasi.
3. Volume operasi harian dan puncak bersamaan yang realistis untuk uji.
4. Retention window untuk retry offline, dukungan operasional, dan investigasi.
5. Pertumbuhan baris/cell per hari dan proyeksi 30/90/365 hari.
6. Waktu lookup exact operationId, duplicate detection, append/update, flush, dan readback pada ukuran dataset yang meningkat.
7. Durasi coordinator di bawah shared ScriptLock serta dampak lock contention.
8. Batas waktu eksekusi, quota Sheets/Apps Script, ukuran spreadsheet, dan batas payload yang berlaku pada tanggal implementasi.
9. Prosedur backup/export, restore, dan bukti bahwa restore lama tidak memicu replay ulang.
10. Perilaku saat tab hilang/berganti nama, ID duplikat, baris duplikat, data rusak, read/write timeout, dan quota exception.

Kapasitas harus diuji sampai ambang beban yang disepakati dengan headroom yang terdokumentasi. Jangan menetapkan retention berdasarkan tebakan. Jangan pernah menghapus record nonterminal atau MANUAL_REVIEW secara otomatis.

## 6. Checklist verifikasi read-only sebelum staging journal provisioning

Tidak ada item berikut yang dianggap selesai oleh review source ini.

### A. Apps Script identity
- [ ] Catat Script ID/project identity staging dan cocokkan dengan pemilik/akun staging.
- [ ] Catat deployment ID, deployment version, Web App URL, execute-as identity, access policy, dan project yang menjadi sumber deployment.
- [ ] Pastikan project/deployment berbeda dari production; jangan hanya mengandalkan nama project.
- [ ] Pastikan source staging yang terpasang memuat `StagingConfig.gs` dan versi yang sama dengan branch yang diaudit.
- [ ] Catat hash/versi file GAS yang benar-benar terpasang; jangan deploy selama audit ini.

### B. Script Properties dan Cache
- [ ] Baca nama property yang diperlukan dan nilai non-secret secara read-only pada project staging.
- [ ] Verifikasi `AMS_ENVIRONMENT` dan `AMS_ENVIRONMENT_ID`.
- [ ] Bandingkan spreadsheet/root/photo/backup/snapshot IDs dengan resource staging yang diverifikasi terpisah.
- [ ] Pastikan tidak ada ID production atau property duplikat/legacy yang mengarahkan ke production.
- [ ] Jangan mengekspor atau menampilkan token sesi, password hash, credential, atau nilai sensitif.
- [ ] Pastikan Script Properties/Cache project yang dipakai staging tidak berbagi project dengan production.

### C. Spreadsheet dan Drive
- [ ] Verifikasi spreadsheet aktif ID, owner, parent root, dan sharing.
- [ ] Verifikasi root folder ID, owner, parent, dan sharing.
- [ ] Verifikasi photo/backup/snapshot folder IDs, masing-masing anak langsung root dan saling berbeda.
- [ ] Pastikan data dalam spreadsheet staging hanya sintetis; tidak ada data pelanggan/produksi.
- [ ] Periksa isi folder backup/snapshot/foto dan pastikan tidak berisi file production.
- [ ] Verifikasi akses editor/viewer dan identitas eksekusi script; minimalkan akses normal user.
- [ ] Pastikan folder backup dan snapshot memiliki prosedur retensi/restore yang teruji.

### D. Frontend / Cloudflare
- [ ] Verifikasi project Cloudflare Pages staging, branch binding, preview/deployment URL, dan build environment variable.
- [ ] Verifikasi URL GAS yang tersimpan di browser/Codespaces dan URL yang dibundel pada build staging.
- [ ] Ping endpoint staging dan catat `environment` + `environmentId`; jangan mengirim mutasi.
- [ ] Pastikan production domain dan production GAS URL tidak menjadi fallback pada build atau browser staging.

### E. Journal candidate
- [ ] Setelah A–D disetujui, tentukan spreadsheet staging disposable khusus journal atau tab di spreadsheet staging yang secara eksplisit disetujui.
- [ ] Tentukan tab/schema, protection, owner, uniqueness strategy, backup, retention, restore, dan operator repair.
- [ ] Ukur kapasitas/latency dengan synthetic data.
- [ ] Jalankan #57 fault-injection suite di resource disposable setelah izin provisioning dan mutasi staging diberikan secara terpisah.

## 7. Risiko dan keputusan yang tetap terbuka

| ID | Risiko / keputusan | Status |
|---|---|---|
| R-65-01 | Script ID dan deployment aktif belum diverifikasi. | BLOCKER |
| R-65-02 | Nilai aktual spreadsheet dan Drive IDs pada Script Properties belum diverifikasi. | BLOCKER |
| R-65-03 | Pemisahan Script Properties/Cache project staging dari production belum diverifikasi. | BLOCKER |
| R-65-04 | Cloudflare build URL dan browser-persisted GAS URL belum dibuktikan mengarah ke deployment staging yang sama. | BLOCKER |
| R-65-05 | Isi spreadsheet/folder staging belum dibuktikan synthetic-only. | BLOCKER |
| R-65-06 | File StagingConfig/Bootstrap di project GAS runtime belum dibandingkan dengan branch source. | BLOCKER |
| R-65-07 | Kapasitas, retensi, pertumbuhan, latency, dan lock contention journal belum diukur. | BLOCKER |
| R-65-08 | Tidak ada journal worksheet/schema yang dipilih atau provisioning yang disetujui. | BLOCKER |
| R-65-09 | Backup/restore dan operator manual-review workflow belum diuji. | BLOCKER |

## 8. Batas tindakan pada pekerjaan ini

Tidak dilakukan:
- membuat atau mengubah Spreadsheet, tab, header, formula, protection, atau data;
- membuat/mengubah/menghapus Drive folder atau file;
- membaca/menulis Script Properties atau Cache pada project runtime;
- membuat journal, operation ID, atau data transaksi;
- mengubah Apps Script source/runtime/deployment;
- mengubah Cloudflare Pages settings, environment variables, DNS, atau deployment;
- mengubah frontend, offline queue, schema, billing, auth/session, atau production resource;
- menjalankan GAS runtime, fault injection, staging mutation, browser/Android test, Vitest, typecheck, atau build.

## 9. Verdict dan langkah berikutnya

**VERDICT: NOT VERIFIED — T4-01 tetap BLOCKED.**

Source-level staging guard tersedia dan memiliki kontrol yang masuk akal untuk membatasi spreadsheet aktif serta folder Drive. Namun nilai resource aktual dan identitas project/deployment belum dibuktikan. Repository source tidak dapat menggantikan pemeriksaan read-only pada Apps Script, Drive, dan Cloudflare.

Langkah aman berikutnya adalah memperoleh bukti read-only untuk checklist A–D dan mengisi inventory ID dengan nilai yang telah diverifikasi (ID hanya disimpan dalam artefak terbatas bila diperlukan; jangan masukkan token/secret). Setelah itu, ajukan keputusan provisioning journal terpisah. Tidak ada izin provisioning atau mutasi runtime yang diasumsikan dari persetujuan melanjutkan pekerjaan dokumentasi ini.

PR #16 harus tetap **Draft, Open, Unmerged**. Tidak ada deployment atau production operation yang diizinkan oleh dokumen ini.
