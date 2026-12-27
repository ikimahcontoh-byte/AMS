# Audit #70 — Global Entry-Point & Direct-Execution Surface Review

Tanggal: 27 Desember 2026  
Branch: `work/wave1b-hardening-review` | PR #16 (Draft; tidak merge/deploy)  
Jenis: source-only static review.

## Kesimpulan

**HIGH — setup individual merupakan global execution surface tanpa staging assertion internal.** `setupSemuaSheet()` memiliki `requireStagingMenuAction_()` dan lock, tetapi fungsi global seperti `setupSheetSetting`, `setupSheetDataPelanggan`, `setupSheetInputMeter`, `setupSheetPembayaran`, `setupSheetRiwayatPembayaran`, `setupSheetLaporan`, `setupSheetDashboard`, `setupSheetUsers`, `setupSheetAuditLog`, `setupSheetPengajuanRevisi`, dan `getOrCreateSheet` tidak menunjukkan guard internal. Masing-masing dapat membuat, menghapus, mengosongkan, atau menata sheet jika dipanggil langsung.

**HIGH — reset password darurat tidak memiliki staging assertion internal.** `Api.gs::resetPasswordAdminDarurat(username,password)` memutasi USERS, session, dan audit; `jalankanResetAdminDarurat()` hanya wrapper yang memanggil fungsi itu dengan input kosong dan bukan pengaman bagi pemanggilan langsung.

**HIGH — worker domain mutatif dapat dipanggil di luar dispatcher API.** `doPost` memiliki staging guard, tetapi guard tersebut tidak otomatis melindungi direct call ke `catatMeterPelanggan`, `revisiMeterPelanggan`, `batalCatatMeter`, `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, atau `rekonsiliasiKas`. Fungsi-fungsi ini harus diperlakukan sebagai worker yang hanya aman bila dipanggil dari boundary terverifikasi.

**MEDIUM — `onEdit(e)` tidak menunjukkan staging assertion.** Source menunjukkan ScriptLock, cache invalidation, dan data-version update. Trigger installable yang benar-benar terpasang dan pemiliknya tidak dapat diketahui dari repo.

## Inventory entry point

| Fungsi / kelompok | Guard source | Efek / catatan |
|---|---|---|
| `doGet(e)`, `doPost(e)` | `assertStagingEnvironment_()` | API request guarded. Tidak melindungi direct call worker. |
| `onOpen()` | Tidak ada mutasi; membangun menu | Simple trigger. Menu action harus guard sendiri. |
| `onEdit(e)` | Tidak terlihat assert | Cache/data-version side effect; trigger runtime belum diverifikasi. |
| `setupSemuaSheet()` | `requireStagingMenuAction_()` + ScriptLock | Wrapper setup guarded. |
| `resetTotalDenganKonfirmasi()` | `requireStagingMenuAction_()` | Wrapper reset total guarded. |
| `setupSheetSetting`, `setupSheetDataPelanggan`, `setupSheetInputMeter`, `setupSheetPembayaran`, `setupSheetRiwayatPembayaran`, `setupSheetLaporan`, `setupSheetDashboard`, `setupSheetUsers`, `setupSheetAuditLog`, `setupSheetPengajuanRevisi`, `getOrCreateSheet` | Tidak terlihat assert internal | Global setup workers; dapat create/clear/write/format sheet. |
| `bukaAtauSetupSheetUsers()` | `requireStagingMenuAction_()` | Guarded wrapper. |
| `konfirmasiTutupPeriode()` | `requireStagingMenuAction_()` | Guarded menu wrapper. |
| `eksekusiTutupPeriode(...)` | Tidak terlihat assert internal | Worker dipanggil menu/API; direct execution harus dianggap bypass potensial. |
| Dialog meter/payment/rekonsiliasi, `sinkronkanSemuaData()`, `dialogBersihkanFotoArsipLama()` | Wrapper yang diperiksa memanggil `requireStagingMenuAction_()` | Guard pada wrapper, bukan otomatis pada worker domain. |
| `resetPasswordAdminDarurat(username,password)` | Tidak terlihat assert | HIGH; direct global mutator. |
| `jalankanResetAdminDarurat()` | Tidak terlihat assert | Memanggil reset dengan input kosong; bukan proteksi fungsi utama. |
| `migrasiV2(dryRun)` | `assertStagingEnvironment_()` | Guard internal teridentifikasi. |
| `migrasiV2DryRun()` | Delegasi ke `migrasiV2(true)` | Mewarisi guard callee. |
| `jalankanBootstrapAdminPertamaStaging()` | `assertStagingEnvironment_()` | Guard internal. |
| `buatAdminPertamaStaging(data)` | ScriptLock lalu `assertStagingEnvironment_()` | Callback HTML Service guarded. |
| `jalankanCekKonfigurasiStaging()` / `showStagingConfigStatus_()` | Jalur status konfigurasi | Source perlu dijaga agar tidak memaparkan nilai rahasia. |

## Pembedaan penting

- Guard pada menu wrapper tidak mengamankan fungsi setup individual.
- Guard pada `doPost` tidak mengamankan direct call ke worker domain.
- Akhiran underscore adalah konvensi helper/private untuk HTML Service, bukan kontrol akses.
- Fungsi yang menerima objek Spreadsheet/Sheet eksplisit tetap dapat menerima objek dari resource yang salah.
- Jangan menambah ScriptLock di semua worker: beberapa dipanggil dari caller yang mungkin sudah memegang ScriptLock; nested lock dapat menimbulkan deadlock/timeout.

## Rekomendasi boundary minimal — belum diterapkan

1. Setup individual: jadikan helper internal bila kompatibel atau tambahkan staging assertion pada fungsi global yang memang harus tetap callable. Telusuri seluruh caller terlebih dahulu.
2. Reset password darurat: staging assertion harus menjadi langkah pertama sebelum akses USERS/session/cache/audit. Jangan ubah algoritma hash atau alur autentikasi.
3. Mutator domain: tetapkan boundary server-side yang memvalidasi target Spreadsheet dan lock ownership; jangan ubah semantics T4/payment.
4. onEdit: periksa daftar Triggers pada project staging dan pemilik trigger. Baru putuskan guard yang tidak mengganggu simple/installable trigger.
5. Audit writer: selesaikan mismatch `tulisAudit_` yang selalu memilih active spreadsheet.

## Candidate allowlist berikutnya (belum disetujui)

- `Setup.gs`: fungsi setup global yang terbukti direct-execution surface.
- `Api.gs`: reset password darurat; evaluasi onEdit setelah trigger evidence.
- `Code.gs`: boundary tutup periode dan worker mutator hanya bila desain final membuktikan perlu.
- `StagingConfig.gs`: belum ada perubahan yang dibenarkan source evidence.

Eksklusi: Migrasi.gs dan StagingBootstrap.gs (guard sudah terlihat); T4 payment semantics/journal; canonical envelope; spreadsheet schema; billing; offline queue/IndexedDB.

## Evidence gap

Repository tidak membuktikan trigger installable aktif, owner trigger, Apps Script project/deployment/version staging, atau bahwa source branch sama dengan deployment GAS. Belum ada GAS runtime, direct-run negative test, disposable staging Sheet/Drive test, atau Android test.

Jangan kirim token, password, deployment URL privat, atau ID resource sensitif ke chat/PR. Bukti trigger/deployment dapat diberikan dengan identifier disamarkan, cukup untuk membuktikan project dan resource staging yang dimaksud.

**Status: DOCS-ONLY COMPLETE; SOURCE PATCH BLOCKED BY RUNTIME EVIDENCE GATE.** Tidak ada source aplikasi, trigger, deployment, Spreadsheet, Drive, Properties, atau Cache yang diubah.
