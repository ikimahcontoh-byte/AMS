# Audit #68 — Inventory Fungsi Global, HTML Service, dan Trigger Evidence

Tanggal: 27 Desember 2026
Jenis: STRICT READ-ONLY repository inventory
PR: #16 — branch work/wave1b-hardening-review
Head awal: 6fc2a9426567ca04ec743024e9a1aeadc0a3d82c

## 1. Ruang lingkup dan batas bukti

Memeriksa tree repository recursive (tidak truncated), seluruh file .gs, index.html, dan StagingBootstrap.gs. File .gs:
- Api.gs
- Code.gs
- Migrasi.gs
- Setup.gs
- StagingBootstrap.gs
- StagingConfig.gs
- CanonicalFingerprintEnvelope.gs
- CanonicalFingerprintEnvelopeGasTests.gs

Hanya index.html ditemukan sebagai file HTML statis. Tidak ditemukan appsscript.json, manifest clasp, deklarasi trigger, atau HTML file terpisah. Ini tidak membuktikan tidak ada trigger terpasang di project Apps Script: installable triggers tersimpan pada konfigurasi project/akun dan tidak dapat disimpulkan dari tree Git.

Tidak ada fungsi dijalankan. Tidak ada resource Google, deployment, properties, cache, atau data yang diubah.

## 2. HTML Service / google.script.run

- Pencarian repository-wide menemukan google.script.run hanya di HTML string yang dibangun oleh StagingBootstrap.gs::jalankanBootstrapAdminPertamaStaging().
- Callback server yang dipanggil adalah buatAdminPertamaStaging(data).
- Callback mengambil ScriptLock, menjalankan assertStagingEnvironment_(), lalu menulis baris admin pertama ke USERS dan flush.
- Tidak ditemukan HTML Service template/file lain dalam tree repository.
- index.html adalah entrypoint frontend web biasa; bukan bukti adanya HTML Service server callback.
- Batas: pencarian statis tidak membuktikan tidak ada HTML yang disimpan di luar repository, library, atau dibuat dinamis oleh project GAS aktif.

## 3. Trigger dan entrypoint otomatis

| Nama | Jenis terlihat di source | Observasi |
|---|---|---|
| onOpen | Simple trigger | Membangun menu spreadsheet; menu callback dipetakan pada Audit #67 |
| onEdit(e) | Simple trigger | Mengambil ScriptLock, invalidasi cache/menaikkan data version berdasarkan perubahan |
| Installable triggers | Tidak dapat dipastikan | Tidak ada appsscript.json/manifest atau konfigurasi trigger di repository |

Trigger terpasang harus diverifikasi di Apps Script project staging secara terpisah. Jangan mengasumsikan onEdit/onOpen adalah satu-satunya trigger aktif.

## 4. Inventory entrypoint dan fungsi global dengan kemampuan mutasi

### 4.1 API Web App

- doGet(e): entrypoint HTTP GET; menjalankan validasi staging sebelum melayani request.
- doPost(e): entrypoint HTTP POST; menjalankan validasi staging sebelum dispatch; mayoritas mutasi dibungkus ScriptLock pada dispatcher.
- Fungsi API seperti loginUserApi, tambahUserBaru, updateUserApi, deleteUserApi, forceLogoutUserApi_, resetAllDataApi_, changeOwnPasswordApi_, addCustomerApi, deleteCustomerApi, updateCustomerApi, updateSettingsApi, submitRevisionRequestApi_, approveRevisionRequestApi_, rejectRevisionRequestApi_ memiliki operasi tulis, tetapi harus diperlakukan sebagai worker/caller-dependent, bukan dianggap aman sebagai entrypoint manual hanya karena doPost memiliki guard.
- Pemetaan route dan auth per action tetap harus dijaga; patch guard tidak boleh mengubah kontrak role/session atau perilaku API.

### 4.2 Emergency/admin maintenance

| Fungsi | Dampak source | Guard |
|---|---|---|
| resetPasswordAdminDarurat(username,password) | Update hash password pada USERS, invalidasi/revoke sesi dan audit | Tidak ada assert staging internal |
| jalankanResetAdminDarurat() | Wrapper editor/UI yang memanggil reset darurat | Tidak ada assert staging internal |
| resetAllDataApi_(data,session) | Reset operasional beberapa sheet dan admin state | Mengandalkan route doPost dan backup helper staging |
| resetTotalDenganKonfirmasi() | Menu reset operasional | Guard menu dan konfirmasi |
| setupSemuaSheet() | Setup/reset sepuluh sheet | Guard menu dan ScriptLock |

Reset password darurat harus diprioritaskan sebagai bypass editor sensitif. Jangan menjalankannya sebagai bagian audit atau test.

### 4.3 Setup workers

Setup.gs mendeklarasikan fungsi global:
- setupSemuaSheetInternal_
- setupSemuaSheet
- resetTotalDenganKonfirmasi
- setupSheetSetting
- setupSheetDataPelanggan
- setupSheetInputMeter
- setupSheetPembayaran
- setupSheetRiwayatPembayaran
- setupSheetLaporan
- ensureLaporanRowCapacity_
- setupSheetDashboard
- setupSheetUsers
- setupSheetAuditLog
- setupSheetPengajuanRevisi
- getOrCreateSheet

Sepuluh fungsi setup utama dipanggil oleh setupSemuaSheetInternal_ dengan Spreadsheet aktif eksplisit yang diperoleh dari setup worker. Namun sebagian helper menerima ss opsional atau fallback melalui getOrCreateSheet. Bila dipanggil langsung dari editor tanpa ss, helper dapat memakai active spreadsheet. Beberapa setup helper menjalankan clear/create/format/write; forceReset juga dapat mengubah sheet yang sudah berisi data.

Kandidat boundary:
- setupSemuaSheet tetap menjadi satu-satunya menu setup penuh yang dapat dipakai manual setelah validasi.
- Semua setup worker harus menerima Spreadsheet eksplisit dan menolak null/undefined; jangan fallback ke active spreadsheet di worker.
- Fungsi yang dimaksudkan sebagai entrypoint editor harus memvalidasi staging sebelum memanggil worker.
- Jangan hanya rename fungsi menjadi suffix underscore: underscore bukan kontrol akses yang cukup untuk editor.

### 4.4 Mutator Code.gs

Fungsi domain global yang dipetakan pada Audit #67:
- catatMeterPelanggan
- revisiMeterPelanggan
- batalCatatMeter
- prosesPembayaran
- revisiPembayaranApi
- batalkanPembayaran
- rekonsiliasiKas
- eksekusiTutupPeriode

Wrapper menu terkait:
- dialogInputMeter
- dialogRevisiMeter
- dialogBatalCatatMeter
- dialogPembayaran
- dialogRevisiPembayaran
- dialogRekonsiliasiKas
- konfirmasiTutupPeriode
- dialogBersihkanFotoArsipLama

Mutator mengambil Spreadsheet aktif dan menulis sheet/Drive. Caller menu/API memiliki guard di wrapper/dispatcher, tetapi mutator global dapat dipanggil langsung dari editor. Jangan memasang ScriptLock baru pada worker sebelum lock ownership dipastikan.

Fungsi operasional tambahan yang harus masuk inventaris:
- sinkronkanSemuaData(): menu wrapper; melakukan flush/UI success, sementara sinkronisasi inti perlu diperiksa pada call graph berikutnya.
- resetSemuaDataOperasional_(ss): helper yang dapat menghapus sheet operasional; saat ss kosong fallback ke active spreadsheet.
- bersihkanFotoArsipLama_(retentionMonths): menghapus file Drive dan memperbarui LINK FOTO; wrapper menu perlu guard, helper sendiri perlu boundary target.
- pulihkanFormulaTunggakanLalu(sheetInput), pulihkanFormulaTarif_(sheetInput), clearStaticCellsKeepFormulas_(...): helper tulis yang menerima target sheet; bukan menu entrypoint, tetapi jangan menerima target kosong/active fallback.
- tulisAudit_(entry), ensureAuditLogSheet_(ss): append/create/format AUDIT_LOG; dipanggil dari banyak jalur, sehingga guard menu di dalam helper tidak sesuai. Target spreadsheet eksplisit dan policy error harus dipertahankan.
- ensureRiwayatExtendedHeaders_(sheetRiwayat), ensureReconciliationPaymentRow(...), sinkronkanStatusPelanggan(...), pastikanKalkulasiBarisMeter_(...): helper tulis yang perlu caller-owned resource context.
- arsipkanPeriode(ss,periodeText): helper menulis/arsip sheet; dipanggil oleh tutup periode.
- sinkronkanBarisArsipTransaksi_(...): helper mutasi archive payment; bagian lifecycle transaksi T4, tidak boleh diubah dalam patch guard ini kecuali perlu boundary resource yang sempit.

### 4.5 Migrasi dan staging bootstrap

- migrasiV2(dryRun) memvalidasi staging internal sebelum proses migrasi; migrasiV2DryRun() memanggil migrasiV2(true).
- jalankanBootstrapAdminPertamaStaging() memvalidasi staging sebelum menampilkan HTML Service dialog.
- buatAdminPertamaStaging(data) memvalidasi staging setelah mengambil ScriptLock, sebelum menulis USERS.
- StagingConfig.gs::assertStagingEnvironment_() saat ini lock-free dan tidak melakukan write; jangan tambahkan lock ke fungsi ini.

## 5. Temuan baru dan klasifikasi

| ID | Temuan | Prioritas |
|---|---|---|
| F68-01 | Repository tidak menyediakan manifest/trigger inventory; trigger terpasang tidak dapat diverifikasi dari Git | Evidence gap / gate |
| F68-02 | HTML Service callback yang terlihat hanya bootstrap admin staging; callback sudah assert staging di bawah lock | Tidak ada bypass tambahan terkonfirmasi |
| F68-03 | resetPasswordAdminDarurat dan jalankanResetAdminDarurat adalah editor-callable sensitive bypass | HIGH |
| F68-04 | Setup workers dan helper fallback dapat diarahkan ke active spreadsheet jika dijalankan tanpa ss | HIGH |
| F68-05 | Beberapa helper Code.gs melakukan write/Drive delete dan mengandalkan caller; boundary perlu target/context eksplisit | MEDIUM-HIGH |
| F68-06 | Mutator utama dan eksekusi tutup periode masih editor-callable tanpa internal staging assertion | HIGH (sesuai #66/#67) |

## 6. Allowlist patch yang direkomendasikan setelah gate evidence

### File inti
1. Code.gs — guard lock-free pada entrypoint mutasi global yang memang perlu tetap bisa dijalankan, serta perbaikan target/context helper; jangan ubah bisnis/keuangan.
2. Setup.gs — pemisahan editor entrypoint dan worker; hapus fallback active spreadsheet dari worker; jangan ubah schema/header/reset semantics.
3. Api.gs — guard resetPasswordAdminDarurat dan wrapper editor; jangan ubah auth/session algoritma atau API action contract.

### File tidak diubah tanpa bukti spesifik
- StagingConfig.gs: assert saat ini lock-free/read-only.
- Migrasi.gs: sudah assert internal.
- StagingBootstrap.gs: entrypoint dan callback sudah assert.
- Frontend/HTML statis: tidak ditemukan kebutuhan patch.
- CanonicalFingerprintEnvelope*.gs: tidak terkait staging guard.
- Tidak termasuk spreadsheet schema, journal sheet, Script Properties/Cache, Drive resources, GAS deployment, Cloudflare, production.

## 7. Syarat sebelum patch source

1. Verifikasi project GAS yang benar-benar digunakan staging: project ID, deployment ID/version, owner, active spreadsheet ID, root/photo/backup/snapshot folder IDs, Script Properties, endpoint yang digunakan frontend.
2. Periksa halaman Triggers pada project GAS staging dan catat seluruh installable trigger, handler, event source, event type, owner, serta deployment/environment yang dituju.
3. Periksa HTML Service files/libraries di project aktif dan semua google.script.run callback yang mungkin tidak ada di repository.
4. Konfirmasi apakah fungsi global mutator pernah dipanggil manual oleh operator atau trigger eksternal.
5. Lengkapi call graph per helper tulis dan pastikan spreadsheet target tidak berubah antar caller.
6. Finalisasi allowlist per fungsi; baru implementasi guard lock-free.
7. Jalankan negative tests pada disposable staging dan buktikan tidak ada side effect saat guard gagal; jangan menguji dengan production.

## 8. Kesimpulan

Pemetaan repository menambah satu HIGH yang perlu ditutup: emergency password reset dapat dijalankan langsung dari editor tanpa validasi staging. Setup workers dan beberapa helper operasional juga berpotensi fallback ke active spreadsheet. Repository tidak menyimpan bukti installable triggers atau seluruh HTML Service project, sehingga gate runtime inventory masih terbuka.

**Patch belum boleh dibuat berdasarkan source inventory ini saja.** Langkah berikutnya harus memperoleh bukti konfigurasi project GAS staging dan melengkapi caller map; jangan mengasumsikan tidak ada trigger eksternal. Tidak ada perubahan kode aplikasi maupun resource Google dalam audit ini.
