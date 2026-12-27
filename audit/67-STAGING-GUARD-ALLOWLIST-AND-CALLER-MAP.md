# Audit #67 — Staging Guard: Allowlist dan Peta Caller

Tanggal: 27 Desember 2026  
Jenis: STRICT READ-ONLY source mapping  
Target: PR #16, branch work/wave1b-hardening-review  
Head: b7dc2ed19a0b6761d7862619f3396fbe3462c9c6

## 1. Status dan batas pemeriksaan

PR #16 saat pemeriksaan tetap OPEN / DRAFT / UNMERGED. Enam file source diperiksa dari head PR: Api.gs, Code.gs, Setup.gs, Migrasi.gs, StagingConfig.gs, StagingBootstrap.gs. Tidak ada file aplikasi yang diubah, fungsi Apps Script dijalankan, atau Spreadsheet/Drive/Properties/Cache/deployment disentuh.

Pemeriksaan adalah pemetaan statis deklarasi, callsite, dan menu. Bukan bukti runtime, bukan inventaris trigger terpasang, dan bukan bukti source branch sama dengan deployment GAS aktif.

## 2. Temuan inti

### F67-01 — Helper tutup periode tidak memiliki guard internal (HIGH)

- Code.gs::konfirmasiTutupPeriode() memanggil requireStagingMenuAction_(), memperoleh ScriptLock, lalu memanggil eksekusiTutupPeriode().
- Api.gs::doPost menjalankan assertStagingEnvironment_() sebelum dispatch; action rolloverPeriod juga memanggil eksekusiTutupPeriode(expectedPeriod,newPeriod,true).
- Namun Code.gs::eksekusiTutupPeriode(expectedPeriod,requestedPeriod,fromApi) sendiri langsung mengambil active spreadsheet dan melakukan operasi tutup periode. Argumen fromApi bukan validasi staging.
- Fungsi global dapat dipilih/dijalankan langsung dari Apps Script editor, melewati guard wrapper.
- Jangan menambahkan lock di helper: caller menu dan API sudah memegang ScriptLock. Guard internal harus lock-free.

### F67-02 — Seluruh setup helpers berpotensi fallback ke active spreadsheet (HIGH)

- Setup.gs::setupSemuaSheet() memiliki guard menu dan ScriptLock; memanggil setupSemuaSheetInternal_(false), yang menjalankan sepuluh setup helper.
- Code.gs::bukaAtauSetupSheetUsers() memiliki guard menu dan memanggil setupSheetUsers(ss) jika USERS belum ada.
- Code.gs::ensureAuditLogSheet_(ss) memanggil setupSheetAuditLog(targetSs,false) bila AUDIT_LOG belum ada.
- setupSheetUsers, setupSheetAuditLog, setupSheetPengajuanRevisi menerima ss opsional. Jika kosong, mereka memakai SpreadsheetApp.getActiveSpreadsheet(). Saat sheet belum berisi data (atau forceReset), fungsi menjalankan sheet.clear(); beberapa juga membuat/menambah kolom.
- Cakupan lebih luas dari tiga fungsi tersebut: Setup.gs::getOrCreateSheet(ss,name) juga fallback ke active spreadsheet. Setup helpers lain yang memanggilnya dengan ss kosong dapat menyentuh active spreadsheet bila dijalankan langsung.
- Helper setup global non-underscore dapat dipilih dari dropdown Run. setupSemuaSheetInternal_ dan getOrCreateSheet juga global; suffix underscore bukan access control.
- Menambahkan requireStagingMenuAction_ ke helper akan salah untuk pemanggilan internal/API dan konteks non-UI. Boundary harus membedakan entrypoint editor dan worker internal.

### F67-03 — Mutator domain bergantung pada guard caller (MEDIUM-HIGH)

| Mutator | Definisi | Caller yang terkonfirmasi | Guard pada caller |
|---|---:|---|---|
| catatMeterPelanggan | Code.gs ~583 | API saveMeter; menu dialogInputMeter | doPost; menu guard |
| revisiMeterPelanggan | Code.gs ~752 | API reviseMeter; menu dialogRevisiMeter; approval executor Api.gs ~4056 | doPost; menu guard; approval via doPost |
| batalCatatMeter | Code.gs ~981 | API resetMeter; menu dialogBatalCatatMeter; approval executor Api.gs ~4067 | doPost; menu guard; approval via doPost |
| prosesPembayaran | Code.gs ~1069 | API processPayment; menu dialogPembayaran | doPost; menu guard |
| revisiPembayaranApi | Code.gs ~1495 | API revisePayment; approval executor Api.gs ~4069 | doPost |
| batalkanPembayaran | Code.gs ~1739 | API cancelPayment; menu dialogRevisiPembayaran; approval executor Api.gs ~4080 | doPost; menu guard |
| rekonsiliasiKas | Code.gs ~1901 | API reconcileCash; menu dialogRekonsiliasiKas | doPost; menu guard |

Semua mutator di atas global dan secara teknis dapat dijalankan langsung dari editor. Daftar caller adalah callsite statis yang ditemukan, bukan bukti tidak ada pemanggil dinamis/eksternal. Jangan menambahkan LockService ke mutator tanpa memetakan seluruh caller.

### F67-04 — Jalur editor sensitif lain

- Migrasi.gs::migrasiV2(dryRun) menjalankan assertStagingEnvironment_() internal; migrasiV2DryRun() meneruskan true.
- Setup.gs::resetTotalDenganKonfirmasi() dan setupSemuaSheet() memiliki guard menu.
- Api.gs::resetAllDataApi_() dipanggil melalui dispatcher API yang sudah melewati guard awal; backup memakai createStagingBackupCopy_(), yang memvalidasi staging lagi.
- Api.gs::resetPasswordAdminDarurat() (sekitar baris 4850) adalah fungsi global editor yang membaca/mengubah USERS, password, session, cache, dan audit tanpa assertStagingEnvironment_(). jalankanResetAdminDarurat() juga global dan meneruskan nilai kosong. Ini bypass editor sensitif yang perlu ditutup.
- StagingBootstrap.gs::jalankanBootstrapAdminPertamaStaging() memvalidasi sebelum dialog. Callback publik buatAdminPertamaStaging(data) mengambil ScriptLock lalu memvalidasi staging sebelum menulis USERS.
- StagingConfig.gs::assertStagingEnvironment_() tidak mengambil LockService dan tidak menulis resource. Ia membaca Script Properties, Spreadsheet aktif, dan metadata Drive. Validasi Drive dapat gagal karena izin/quota/akses.
- requireStagingMenuAction_() menampilkan UI alert saat gagal; hanya cocok untuk menu/UI, bukan API, trigger, atau helper domain.
- onOpen() hanya membangun menu. onEdit(e) mengambil ScriptLock dan membersihkan cache/menaikkan versi; tidak termasuk mutasi data sheet yang menjadi fokus audit ini.

## 3. Menu dan entrypoint

Menu onOpen() di Code.gs menghubungkan:
- dialogInputMeter, dialogRevisiMeter, dialogBatalCatatMeter
- dialogPembayaran, dialogRevisiPembayaran, dialogRekonsiliasiKas
- konfirmasiTutupPeriode, sinkronkanSemuaData, dialogBersihkanFotoArsipLama
- bukaAtauSetupSheetUsers, setupSemuaSheet, resetTotalDenganKonfirmasi
- jalankanDiagnostikKonsistensiTransaksi
- showStagingConfigStatus_, jalankanBootstrapAdminPertamaStaging

Wrapper menu untuk mutasi operasional utama yang dipetakan memiliki requireStagingMenuAction_(). Daftar ini adalah callback langsung onOpen, bukan inventaris lengkap trigger terpasang.

API:
- doGet dan doPost menjalankan assert staging.
- doPost memakai ScriptLock untuk mayoritas mutasi; beberapa read-only fast paths dan reconcileTransactions berjalan sebelum lock.
- rolloverPeriod memanggil helper periode yang tidak memiliki guard internal.
- API meter/payment memanggil mutator domain yang tidak memiliki guard internal.

## 4. LockService dan desain guard

1. Pertahankan assertStagingEnvironment_() lock-free; jangan mengambil lock di dalam guard/helper.
2. Jangan memasukkan requireStagingMenuAction_() ke fungsi domain karena helper itu menampilkan UI alert.
3. Jangan menambah ScriptLock ke eksekusiTutupPeriode atau mutator domain; menu dan doPost sudah mengunci pada lapisan caller.
4. Setup wrapper saat ini memegang ScriptLock. Validasi harus dilakukan sebelum lock atau memakai assert lock-free.
5. Helper setup harus menerima Spreadsheet eksplisit dan menolak target kosong, atau dipisahkan menjadi editor entrypoint yang memvalidasi lalu memanggil worker.
6. Suffix underscore bukan boundary keamanan di Apps Script.

## 5. Rekomendasi patch sempit (belum diimplementasikan)

- R1 Periode: tambahkan assert lock-free pada awal eksekusiTutupPeriode, sebelum mengambil active spreadsheet/menulis.
- R2 Setup: pisahkan entrypoint editor dari worker internal. Entry point global yang bisa dijalankan manual harus memvalidasi staging; worker menerima Spreadsheet eksplisit dan menolak argumen kosong. Pertahankan caller dari setupSemuaSheetInternal_, ensureAuditLogSheet_, dan bukaAtauSetupSheetUsers. Terapkan pada seluruh helper yang dapat fallback melalui getOrCreateSheet, bukan hanya tiga helper awal.
- R3 Mutator: jangan langsung menambahkan assert ke semua fungsi sebelum caller/trigger eksternal diperiksa. Pilihan paling konservatif adalah guard lock-free di awal mutator dengan pengujian lengkap atas API, menu, approval dan pemanggilan internal; tidak ada lock baru.
- R4 Emergency reset: tambahkan validasi staging internal sebelum membaca/mengubah USERS dan periksa fungsi pemicu editor.
- R5 Editor-callable setup helpers: tetapkan allowlist fungsi yang memang boleh dijalankan manual; helper tidak boleh clear/create/format active spreadsheet hanya karena ss tidak diberikan.

## 6. Kandidat file allowlist

| File | Alasan | Batas perubahan jika disetujui |
|---|---|---|
| Code.gs | Helper periode, menu wrappers, mutator, reset operasional, setup callers | Guard/context boundary saja; tanpa perubahan logika bisnis, formula, schema, kalkulasi, transaksi, atau UI selain error guard |
| Setup.gs | Setup helpers, fallback active spreadsheet, setup worker | Pisahkan entrypoint/worker dan wajibkan target Spreadsheet eksplisit; jangan ubah header/schema/format spec/reset semantics |
| Api.gs | Emergency password reset dan API callsites | Guard entrypoint reset darurat atau plumbing minimum; jangan ubah auth/session/route semantics |
| StagingConfig.gs | Sumber assert staging | Tidak diubah kecuali ditemukan bug spesifik; saat ini assert lock-free |
| Migrasi.gs | Sudah memiliki assert internal | Tidak diubah kecuali bukti baru menunjukkan bypass |
| StagingBootstrap.gs | Entry point dan callback sudah memvalidasi | Tidak diubah kecuali runtime menunjukkan bypass |

Tidak termasuk: frontend, schema spreadsheet, journal tab, Properties/Cache, Drive folder, GAS deployment, Cloudflare, production.

## 7. Test plan wajib

### Static/call graph
- Enumerasi semua deklarasi global dan referensi untuk setup helpers, mutator, helper periode, emergency reset.
- Cari caller di Api.gs, Code.gs, Setup.gs, Migrasi.gs, StagingBootstrap.gs, HTML Service, trigger declarations dan manifest bila tersedia.
- Pastikan internal caller meneruskan Spreadsheet/context yang sama.
- Pastikan tidak ada requireStagingMenuAction_ di jalur API/helper.
- Pastikan tidak ada nested ScriptLock baru.

### Negative guard tests pada disposable staging
- Missing/malformed Script Properties, spreadsheet mismatch, folder ID mismatch/duplicate/not-child → fail closed sebelum mutasi.
- Panggilan editor langsung ke helper periode/setup/mutator/emergency reset diblokir sebelum side effect.
- Menu/API resmi tetap bekerja pada staging terverifikasi.
- Setup helper dengan Spreadsheet eksplisit hanya menyentuh target yang diberikan.
- Tidak ada deadlock pada API/menu/helper yang sudah memegang ScriptLock.
- Validasi Drive gagal karena izin/quota → tidak ada mutasi lanjutan.
- Catat before/after hash dan row counts untuk USERS, AUDIT_LOG, PENGAJUAN_REVISI, DATA PELANGGAN, INPUT METER, PEMBAYARAN, RIWAYAT PEMBAYARAN, SETTING.

### Runtime gates
Tidak ada runtime test dalam audit ini. Sebelum test, buktikan identitas resource staging dan deployed GAS project/source; branch atau Cloudflare preview tidak mengisolasi Script Properties/Cache. Gunakan spreadsheet/Drive disposable, bukan production. Setelah patch lakukan negative/fault tests, API/browser test, lalu Android test setelah API staging lulus.

## 8. Keputusan

**Guard patch belum siap diimplementasikan.** Scope lebih luas dari tiga setup helper awal: seluruh setup helpers berpotensi memakai active spreadsheet fallback; emergency password reset adalah bypass editor sensitif; mutator domain memerlukan boundary tanpa nested lock.

Langkah aman berikutnya: lengkapi inventory seluruh fungsi global yang menulis resource dan konfirmasi trigger/HTML-Service endpoints yang benar-benar terpasang. Setelah itu tetapkan allowlist final per fungsi, baru implementasikan patch terbatas. Tidak ada provisioning journal T4 atau perubahan resource yang dilakukan.

## 9. Batas bukti

Semua temuan source-level pada head SHA di atas. Nomor baris perkiraan; nama fungsi menjadi locator utama. Tidak ada Apps Script runtime, staging Spreadsheet/Drive, fault injection, browser, Android, Vitest, typecheck, build, atau deployment yang dijalankan. Tidak ada klaim source branch sama dengan GAS deployment aktif.
