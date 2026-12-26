# Audit #26 — Wave 1B Entry Point & Dependency Mapping
## 1. Executive Summary
**Penilaian akhir: NOT READY FOR IMPLEMENTATION.**
Audit statis ini memeriksa source repository `ikimahcontoh-byte/AMS` pada baseline `b1b8ce9bd55f293aa356e648f1c963eead21bc76`. Tidak ditemukan implementasi `TXN_JOURNAL`, lifecycle journal, pemeriksaan duplikasi `operationId`, fingerprint operasi, endpoint status/recovery operasi, atau mekanisme recovery transaksi. `requestId`, `noTransaksi`, `actionId`, dan ID item antrean yang sudah ada memiliki fungsi berbeda dan belum memenuhi kontrak operation identity Wave 1B.
Peta kode menunjukkan beberapa jalur yang dapat memutasi resource tanpa satu boundary bersama: API `doPost`, menu Google Sheets, fungsi Apps Script yang dapat dijalankan langsung, reset/setup/migrasi, rollover, serta edit spreadsheet manual atau project lain. Jalur API dan menu menggunakan ScriptLock di beberapa entry point, tetapi operasi bisnis menulis beberapa sheet dan/atau Drive secara bertahap. Lock bukan transaksi; hasil mutasi dapat ambigu bila eksekusi atau respons gagal di tengah.
Risiko utama yang terbukti dari urutan source:
- Replace-master membuat backup, lalu menulis `SETTING`, mengganti `DATA PELANGGAN`, mengganti `INPUT METER`, dan menghapus foto lama tanpa rollback/read-back komprehensif. Foto baru dapat terunggah sebelum sheet ditulis; helper upload menelan error dan mengembalikan string kosong. Cleanup backup lama dilakukan sebelum pergantian master.
- Revisi pembayaran memperbarui mirror/saldo/status/arsip dan RIWAYAT dalam langkah terpisah; cache dan catatan `actionId` bukan journal durable dan tidak mengikat payload dengan fingerprint.
- Pembatalan mengembalikan saldo dengan penjumlahan sebelum menandai RIWAYAT `DIBATALKAN`. Jika eksekusi berhenti setelah saldo bertambah tetapi sebelum penanda tersebut tertulis, retry dapat menambah saldo lagi.
- Backup dan foto Drive dipilih berdasarkan nama atau pencarian Drive, bukan ID folder staging yang dipin. Fallback cleanup dapat mencari dan men-trash file backup `BACKUP_AIR_` secara global.
- `reconcileCash`/`rekonsiliasiKas` bukan read-only; fungsi menulis transaksi dan/atau saldo serta dipanggil melalui API dan menu.
**Kesiapan terpisah:** desain memiliki keputusan D-01–D-18 tercatat di dokumen #24; kesiapan kode **belum** ada; isolasi staging **belum terverifikasi**; kesiapan pengujian **belum** ada. Kandidat allowlist di laporan ini hanya kandidat untuk perencanaan, bukan izin implementasi atau allowlist final. Tidak ada resource Google diakses, tidak ada Apps Script dijalankan, dan tidak ada test runtime/fault injection yang diklaim berhasil.
## 2. Baseline dan Metodologi
### 2.1 Baseline
| Item | Hasil |
|---|---|
| Repository | `ikimahcontoh-byte/AMS` |
| Branch sumber | `main` |
| SHA yang diwajibkan | `b1b8ce9bd55f293aa356e648f1c963eead21bc76` |
| HEAD `main` dan checkout lokal saat audit | Sama dengan SHA yang diwajibkan |
| Status worktree sebelum laporan | Bersih |
| Cabang dokumentasi | `docs/audit-26-wave-1b-entrypoint-mapping`, dibuat dari baseline terverifikasi |
Dokumen #19–#25 dibaca sebagai konteks desain dan keputusan; source pada SHA yang diwajibkan adalah bukti utama. Beberapa dokumen tersebut memuat SHA historis yang lebih lama dan keterangan historis terkait lokasi/status dokumen #21. Pada tree baseline audit ini, dokumen #21 tersedia; hal tersebut tidak mengubah fakta bahwa spesifikasi dokumen bukan bukti implementasi source.
### 2.2 Metode dan batasan
- Menelusuri call graph melalui source frontend (`src/App.tsx`, views/modals, `src/utils/offlineSync.ts`) dan backend GAS (`Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`), termasuk caller dan callee yang berpengaruh.
- Menelusuri sumber penulisan, pembacaan, lock, CacheService, PropertiesService, backup, foto Drive, reset/restore, setup/migrasi, trigger, serta test yang ada.
- Nomor baris yang dirujuk adalah nomor pada file di baseline; laporan dokumentasi ini tidak mengubah source tersebut.
- Fakta kode dibedakan dari inferensi risiko dan verifikasi runtime yang belum dilakukan.
- Tidak mengakses spreadsheet, Drive, Apps Script editor/deployment, akun Google, atau data pelanggan.
- Tidak menjalankan sinkronisasi, pembayaran, pembatalan, revisi, rekonsiliasi, reset, migrasi, cleanup, trigger, fault injection, atau runtime Apps Script.
- Test frontend tidak dijalankan dalam audit ini. Tidak ada klaim bahwa test, fault injection, hash vector, atau staging check berhasil.
## 3. Peta Arsitektur dan Entry Point
### 3.1 Gambaran jalur utama
```text
UI React
  ├─ SyncModal.handlePushToSheets ── fetch langsung ─┐
  ├─ DataPelangganView bulk import ─ App handler ── offline queue ─┤
  └─ PembayaranView / App payment handlers ───────── offline queue ┤
                                                                ↓
                                                      Apps Script doPost
                                                      ScriptLock waitLock
                                                                ↓
                                  sinkronkanSemuaDataDariApp / prosesPembayaran /
                                  revisiPembayaranApi / batalkanPembayaran /
                                  rekonsiliasiKas / handler mutasi lain
                                                                ↓
                                Google Sheets + Drive + cache/properties
Google Sheets UI / Apps Script editor ── menu/global functions ──┘
Spreadsheet onEdit ── cache/version maintenance
```
`Api.gs:31` mendefinisikan `doGet`; dispatcher POST utama ada di `Api.gs:71-535`. Endpoint baca seperti `getAllData` dan `getTransactions` dilayani sebelum lock utama (`Api.gs:135-205`); write dispatcher menunggu `LockService.getScriptLock().waitLock(25000)` (`Api.gs:207-210`). `Code.gs:onOpen` membangun menu (`Code.gs:18-45`). `Api.gs:onEdit` mencoba lock 3 detik, lalu menginvalidasi cache dan menaikkan versi (`Api.gs:4761-4769`).
### 3.2 Entry point terkait Wave 1B
| Entry point | Bukti/caller | Cakupan |
|---|---|---|
| API `doPost` | `Api.gs:71-535` | Memilih action, autentikasi/otorisasi, lock, pemanggilan fungsi bisnis, cache/version, audit, respons. |
| `syncAllData` / `syncDatabase` | `Api.gs:421-424` → `sinkronkanSemuaDataDariApp` (`Api.gs:2644+`) | Append-missing dan replace-master. |
| `processPayment` | `Api.gs:288-318` → `prosesPembayaran` (`Code.gs:1058-1270`) | Pembayaran API dan offline replay. |
| `revisePayment`, `cancelPayment` | `Api.gs:320-360` → `revisiPembayaranApi` / `batalkanPembayaran` (`Code.gs:1310-1716`) | Revisi dan pembatalan pembayaran. |
| Persetujuan pengajuan | `Api.gs:447-457`, `approveRevisionRequestApi_` (`Api.gs:3940-4034`) | Persetujuan admin menjalankan revisi/pembatalan/mutasi meter sebelum status pengajuan ditulis. |
| Sinkronisasi langsung UI | `SyncModal.tsx:311-480` | Fetch langsung, timeout 30 detik; bukan `sendOrQueueActionWithResult`. |
| Bulk import pelanggan | `DataPelangganView` → `App.tsx:3663-3815` | Append atau replace-master; menggunakan helper offline queue. |
| Pembayaran UI | `PembayaranView.tsx:230-260` → `App.tsx:4382-4578` | Membentuk noTransaksi, optimistic state, API/queue. |
| Revisi/cancel UI | `App.tsx:4941-5372` | Optimistic state, API/queue, local rollback guards. |
| Offline queue/replay | `offlineSync.ts:528-1000+` | Menyimpan payload lokal, mengirim ulang dan menghapus item atas `success === true`. |
| Menu Google Sheets | `Code.gs:onOpen` dan `dialog*` functions | Memanggil fungsi mutasi langsung dengan lock menu terpisah. |
| Setup/reset/migrasi | `Setup.gs`, `Migrasi.gs` | Menulis/menghapus struktur dan data melalui fungsi editor/menu; bukan melalui operation journal. |
| Edit spreadsheet | `Api.gs:onEdit` | Trigger untuk cache/version; edit yang memicu trigger sudah terjadi sebelum handler berjalan. |
| Backup/cleanup Drive | `Api.gs:2000-2130, 2644-3260`; `Setup.gs:100-180`; `Code.gs:504-553, 2622+` | Membuat salinan, menghapus file melalui `setTrashed`, dan membersihkan backup/foto. |
## 4. T3-02 Master Replacement — Call Graph
### 4.1 Jalur frontend
**Jalur sync modal**
```text
SyncModal.handlePushToSheets (311-480)
  → normalisasi customers, meterRecords, transactions, settings
  → payload action=syncAllData, mode=replace-master,
    confirmPhrase, expectedDataVersion opsional
  → fetch(targetUrl) langsung, AbortController 30 detik
  → validasi HTTP/JSON/success, update config/status UI
```
Modal hanya mengizinkan admin, menolak jika ada pending offline actions, dan meminta frasa `GANTI DATA MASTER` (`SyncModal.tsx:311-377`). Request ini tidak masuk antrean offline. Jika server telah melakukan sebagian/seluruh mutasi tetapi koneksi putus atau timeout, modal menerima error tanpa status operasi untuk mengetahui hasil sebenarnya. URL target diambil dari input/config aplikasi; `.env.example:1-2` hanya mendefinisikan `VITE_GAS_WEBAPP_URL=` kosong, bukan URL staging yang dipin.
**Jalur bulk import pelanggan**
```text
DataPelangganView bulk parser/konfirmasi
  → App.handleBulkAddCustomers (3663-3815)
  → optimistic replace lokal untuk customer + meter
  → payload syncAllData/replace-master, expectedDataVersion,
    transactions dari workingDraft
  → sendOrQueueActionWithResult
  → offline queue / API doPost → sinkronkanSemuaDataDariApp
```
`App.tsx:3663-3735` membuang ID kosong/duplikat di frontend, menormalisasi data masuk, dan membentuk ulang meter baru. `bulkOpId` lokal pada `App.tsx:3713` mengamankan rollback draft UI; ID itu tidak dikirim sebagai identitas server. Untuk `replaceAll`, `transactions` dari draft ikut payload (`App.tsx:3763-3781`), tetapi backend replace-master tidak menerapkan transaksi. Request dapat dienqueue oleh helper offline saat jaringan/token tidak tersedia atau saat request gagal ambigu (`offlineSync.ts:528-760`).
### 4.2 Jalur backend dan operasi berurutan
```text
doPost (Api.gs:207-210)
  → auth admin + action syncAllData/syncDatabase (421-424)
  → sinkronkanSemuaDataDariApp (2644-3200)
  → setelah fungsi bisnis success: clear cache, naikkan dataVersion,
    tulis AUDIT_LOG dengan requestId per invocation (Api.gs:485-524)
```
`sinkronkanSemuaDataDariApp` memvalidasi mode, frasa konfirmasi, data pelanggan tidak kosong untuk replace, `expectedDataVersion` jika disertakan, serta periode server (`Api.gs:2644-2725`). Pengecekan versi adalah stale-write guard, bukan identity/idempotency. Jika versi tidak disertakan, guard tersebut tidak berjalan.
Alur replace-master yang terbukti:
1. Salin spreadsheet aktif ke Drive sebagai `BACKUP_AIR_<timestamp>` dan samarkan sheet USERS (`Api.gs:2750-2785`; `bersihkanSheetUsersPadaBackup_` setelahnya).
2. Panggil `bersihkanBackupDriveLama_` **sebelum** mengubah master. Error cleanup ditangkap/log dan proses lanjut (`Api.gs:2786-2792`).
3. Bentuk data pelanggan dan meter di memori. Nilai angka memakai coercion/default seperti `Number(...) || 0`; hanya record yang memiliki `id` dipertahankan, dan backend tidak menegakkan seluruh validasi/keunikan pelanggan (`Api.gs:2727-2748, 2830-2960, 3065-3108`).
4. Saat membentuk baris meter, foto dataURL dapat diunggah ke Drive melalui `buildInputMeterSyncRow_` → `simpanFotoMeterKeDrive` (`Api.gs:2599-2642, 3090-3125`; `Code.gs:504-542`). Upload terjadi sebelum sheet ditulis. Helper foto menangkap error Drive/validasi dan mengembalikan `""`, sehingga kegagalan upload tidak selalu membatalkan replace; foto baru dapat hilang dari hasil sinkronisasi atau foto lama tetap dipakai.
5. Tulis pengaturan `SETTING` lebih dahulu (`Api.gs:3127-3138`).
6. Clear isi lalu tulis ulang `DATA PELANGGAN` (`Api.gs:3140-3150`).
7. Clear isi lalu tulis ulang `INPUT METER` (`Api.gs:3152-3161`).
8. Hapus foto lama yang tidak lagi dirujuk baris `INPUT METER` aktif (`Api.gs:3162-3190`), lalu `SpreadsheetApp.flush()` (`Api.gs:3194`).
**Sheets dan data:** cabang replace-master secara eksplisit tidak menimpa `RIWAYAT PEMBAYARAN` dan `PEMBAYARAN` (`Api.gs:3065-3067`); ia tidak menerapkan `transactions` yang mungkin dikirim UI. Backup adalah salinan spreadsheet penuh, sehingga isi sheet lain ikut tersalin ke backup. Sheet utama yang diganti adalah `SETTING`, `DATA PELANGGAN`, dan `INPUT METER`. Penghapusan foto lama hanya membandingkan referensi dari `INPUT METER` aktif; kode tidak membangun himpunan referensi dari `ARSIP METER`, sehingga foto yang masih direferensikan arsip berpotensi di-trash.
### 4.3 Backup, partial failure, respons, dan retry
Backup bukan rollback otomatis. Tidak ditemukan restore dari backup yang dijalankan saat kegagalan di antara setting/customer/meter/photo stages. Tidak ada read-back semua target/invariant sebelum fungsi menyatakan sukses. `flush()` mengirim perubahan tertunda; ia tidak membatalkan perubahan sebelumnya atau membuat multi-sheet write atomik.
Kondisi parsial yang mungkin dari urutan kode (inferensi, bukan laporan kerusakan produksi): backup selesai tetapi cleanup backup lama men-trash file lain; foto baru terunggah menjadi orphan; setting berubah tetapi pelanggan/meter belum; customer sheet kosong setelah clear tetapi gagal sebelum setValues; meter sheet belum ditulis setelah customer berhasil; sheet sudah berubah tetapi penghapusan foto/flush/response gagal; respons sukses hilang dan operasi dikirim ulang. `expectedDataVersion` hanya mengurangi sebagian retry stale ketika versi ikut dikirim.
`doPost` menangkap exception umum dan mengembalikan `retryable:true` tanpa `operationId`/status operasi (`Api.gs:515-524`). Cache/version/audit dilakukan setelah mutasi bisnis (`Api.gs:485-514`); kegagalan wrapper dapat membuat mutasi yang sudah berlangsung terlihat gagal. `SyncModal` langsung mengembalikan error bila tidak menerima respons success; jalur bulk dapat mengantre ulang request yang timeout/tidak mendapat respons. Backend belum menyediakan status transaksi untuk mengklasifikasikan hasil replace sebelumnya.
## 5. T4-01 Payment / Revision / Cancellation — Call Graph
### 5.1 Pembayaran baru melalui API
```text
PembayaranView.handleSubmit (sekitar 230-260)
  → bentuk noTransaksi TRX-<tanggal-waktu>-<random>
  → App.executeProcessPayment (4382-4578), optimistic state
  → sendOrQueueActionWithResult(action=processPayment, noTransaksi, ...)
  → doPost (Api.gs:288-318; ScriptLock waitLock)
  → prosesPembayaran (Code.gs:1058-1270)
```
Frontend membentuk `noTransaksi` sebelum kirim dan mempertahankannya pada payload antrean. Backend mencari `noTransaksi` yang sudah ada di `RIWAYAT PEMBAYARAN`; jika ditemukan, ia mengembalikan `alreadyProcessed`, tetapi tidak mencocokkan fingerprint payload lengkap (`Code.gs:1067-1095`). Retry existing dapat memperbarui saldo/status pelanggan jika saldo saat ini cocok dengan nilai sisa + nilai transaksi; ini bukan recovery menyeluruh atas semua mirror.
Urutan tulis baru: append ke `RIWAYAT PEMBAYARAN`, append ke `PEMBAYARAN` bila sheet ada, update saldo/status `DATA PELANGGAN`, update status `INPUT METER`, lalu flush (`Code.gs:1172-1257`). Tidak ada write-ahead journal atau read-back menyeluruh untuk semua target. `doPost` selanjutnya membersihkan cache, menaikkan versi dan menulis audit pasca-aksi (`Api.gs:485-514`).
### 5.2 Pembayaran menu Google Sheets
```text
Code.gs:dialogPembayaran (2304-2350)
  → prompt ID dan nominal
  → ScriptLock.tryLock(10000)
  → prosesPembayaran(..., requestedNoTransaksi="")
  → audit + clear cache + naikkan dataVersion
```
Menu tidak mengirim `requestedNoTransaksi`, sehingga `prosesPembayaran` menghasilkan ID baru ketika fungsi berjalan (`Code.gs:1172-1175`). Retry/klik ulang setelah respons hilang tidak terhubung ke payment attempt sebelumnya; setiap pemanggilan berpotensi menjadi transaksi baru. Menu mempunyai audit/cache/version wrapper sendiri; tidak identik dengan API semata-mata karena memanggil fungsi bisnis sama.
### 5.3 Pembayaran melalui offline queue
Frontend membuat `noTransaksi` sebelum queue (`PembayaranView.tsx:230-260`, `App.tsx:4502-4515`). `sendOrQueueActionWithResult` menyimpan payload dan ID lokal `q-<time>-<random>` (`offlineSync.ts:528-635`). ID queue bukan operation ID dan tidak dikirim sebagai business identity. `flushOfflineActions` menggunakan `navigator.locks` bila browser mendukungnya, dan replay mengirim payload yang sama dengan `offlineQueued:true` (`offlineSync.ts:758-806, 830-940`). On `success === true`, item antrean dihapus; tidak ada pemeriksaan status `COMMITTED` (`offlineSync.ts:930+`). Server tetap hanya memiliki pemeriksaan `noTransaksi` tanpa fingerprint.
Jika request online timeout atau jaringan putus setelah server memutasi data, helper dapat menyimpan payload yang sama ke antrean; untuk pembayaran API, `noTransaksi` tetap sama, sehingga pencarian ID mencegah sebagian duplikasi tetapi tidak membuktikan saldo, PEMBAYARAN, INPUT METER, dan RIWAYAT konsisten. Beberapa tab dapat mengantre item terpisah; lock antrean browser tidak mencakup jalur menu/SyncModal atau operasi backend lain.
### 5.4 Revisi pembayaran API dan jalur pengajuan
```text
App.executeRevisePayment (4941-5130)
  → optimistic update transaksi/customer/meter
  → buat actionId baru
  → sendOrQueueActionWithResult(action=revisePayment, actionId, noTransaksi, ...)
  → doPost (Api.gs:320-332)
  → revisiPembayaranApi (Code.gs:1310-1545)
```
`actionId` dibuat saat remote call; queue item yang sama mempertahankan payload ID tersebut, tetapi klik UI berikutnya menghasilkan actionId baru (`App.tsx:5047-5059`). Backend memeriksa CacheService key `AIR_REVPAY_<actionId>` dengan TTL 21.600 detik dan marker `[id:<actionId>]` di catatan RIWAYAT (`Code.gs:1327-1368, 1390-1404`). Key yang sama dianggap sudah diproses tanpa membandingkan payload baru dengan payload asal; cache bukan penyimpanan durable.
Urutan revisi memperbarui `PEMBAYARAN` mirror, saldo/status customer, status `INPUT METER`, arsip periode tertutup bila berlaku, catatan/nominal/metode di `RIWAYAT PEMBAYARAN`, flush, lalu CacheService (`Code.gs:1480-1545`). Kegagalan sebelum penanda RIWAYAT/cache atau respons dapat menyebabkan retry pada tahap yang telah berjalan; tidak ada fingerprint/recovery state untuk mengklasifikasi partial write.
Menu `dialogRevisiPembayaran` (`Code.gs:2352-2397`) meminta nomor transaksi dan alasan, lalu memanggil `batalkanPembayaran`; namanya tidak menunjukkan operasi aktual. Tidak ditemukan menu Sheets terpisah untuk revisi nominal pembayaran. Persetujuan `REVISI_BAYAR` dapat menjalankan `revisiPembayaranApi` dari API dengan `actionId=idAjuan` (`Api.gs:3940-4015`).
### 5.5 Pembatalan pembayaran API, menu, dan approval
**API:** `App.executeCancelPayment` optimistically membatalkan transaksi dan mengirim `action=cancelPayment`, `noTransaksi`, alasan dan flag periode; tidak mengirim `actionId` (`App.tsx:5190-5351`). `doPost` memanggil `batalkanPembayaran` di bawah ScriptLock (`Api.gs:350-360`).
**Menu:** `dialogRevisiPembayaran` memakai `tryLock(10000)`, lalu langsung menjalankan `batalkanPembayaran(noTx, alasan, "Admin Sheet", false)`, audit, cache invalidation, dan version update (`Code.gs:2352-2397`).
**Approval:** `approveRevisionRequestApi_` untuk `BATAL_BAYAR` memanggil `batalkanPembayaran` tanpa meneruskan `idAjuan` sebagai operation ID; status pengajuan baru ditulis `APPROVED` setelah mutasi bisnis berhasil (`Api.gs:3940-4034`). Frontend dapat mengantre persetujuan bila koneksi putus setelah pemanggilan; saat queued, UI juga menerapkan perubahan lokal (`App.tsx:5508-5555`). Pengulangan request approval baru dianggap sudah diproses setelah status PENGAJUAN_REVISI terminal.
Dalam `batalkanPembayaran`, server membaca RIWAYAT untuk menentukan `alreadyCancelled`, memperbarui mirror `PEMBAYARAN`, menambahkan nilai pembayaran ke saldo `DATA PELANGGAN`, mengubah status `INPUT METER`, mengubah arsip transaksi untuk periode tertutup bila perlu, kemudian terakhir menulis `DIBATALKAN` dan catatan ke `RIWAYAT PEMBAYARAN`, lalu flush (`Code.gs:1548-1700`). **Inferensi risiko yang langsung mengikuti urutan:** jika saldo/mirror berhasil ditulis tetapi eksekusi berhenti sebelum RIWAYAT menjadi `DIBATALKAN`, retry tidak melihat status selesai dan dapat menambahkan nilai pembayaran ke saldo lagi. Jika pembatalan sudah seluruhnya ditandai, retry mengembalikan `alreadyProcessed`; itu tidak memperbaiki partial state terdahulu.
### 5.6 Identitas transaksi dan status/retry yang tersedia
| Field/fitur | Implementasi source | Makna/batas |
|---|---|---|
| `requestId` | Dibuat server baru per pemanggilan di `Api.gs:222`, ditulis di AUDIT_LOG setelah operasi | Korelasi audit per request, bukan identity stabil lintas retry. |
| `noTransaksi` | ID pembayaran; dibentuk frontend untuk pembayaran API, dibentuk backend untuk menu | Identitas objek pembayaran; cancel/revise request tetap tidak terikat pada ID operasi. |
| `actionId` | UI revisi pembayaran/meter; approval revision memakai `idAjuan` | Cache/marker revisi tertentu, bukan operation ID generik; tidak tersedia pada cancel. |
| `queueItemId` | `offlineSync.ts:601` | ID item localStorage; tidak disertakan sebagai identity server. |
| `operationId` | Tidak ditemukan di jalur source Wave 1B | Belum ada. |
| `intentFingerprint` / `operationFingerprint` | Tidak ditemukan pada source | Belum ada; vektor #21 adalah kontrak dokumentasi, bukan hasil test. |
| Cache/properties | Cache revisi `AIR_REVPAY_*`; data version dan cache data/sesi | Bukan journal durable; data version adalah precondition/invalidasi, bukan identity. |
| Status operasi | `getTransactions`, `getVersion`, status objek pembayaran dan PENGAJUAN_REVISI | Tidak ada endpoint lookup status generik berdasarkan operationId. `getTransactions` membaca data bisnis, bukan lifecycle retry/recovery. |
## 6. T7-01 Entry Point dan Jalur Mutasi Alternatif
### 6.1 Jalur yang tidak melewati operation identity/journal
- Fungsi bisnis GAS didefinisikan sebagai fungsi global dan dapat dipanggil dari menu/editor. Pemanggilan langsung dari Apps Script editor tidak melewati dispatcher, autentikasi `doPost`, korelasi requestId, atau wrapper cache/version/audit.
- Menu `dialogPembayaran`, `dialogRevisiPembayaran`, `dialogInputMeter`, `dialogRevisiMeter`, dan `dialogBatalCatatMeter` memanggil fungsi bisnis langsung dengan ScriptLock menu, bukan dispatcher API.
- `resetTotalDenganKonfirmasi`, `resetAllDataApi_`, `setupSemuaSheet`/fungsi `setupSheet*`, dan `migrasiV2` merupakan jalur schema/data alternatif yang tidak menggunakan journal.
- `konfirmasiTutupPeriode` → `eksekusiTutupPeriode` mengarsipkan dan mengosongkan/memperbarui periode; API `rolloverPeriod` memanggil fungsi periode melalui dispatcher. Tindakan menu dan API berbeda wrapper-nya.
- `rekonsiliasiKas` mempunyai API (`reconcileCash`) dan menu; bukan pembacaan saja.
- `onEdit` mengamati perubahan setelah spreadsheet diedit, tetapi tidak mengurung edit manual dalam ScriptLock. Jika lock gagal, handler keluar tanpa invalidasi versi (`Api.gs:4761-4769`).
- Project Apps Script lain, integrasi eksternal, editor spreadsheet, serta writer yang tidak mengambil ScriptLock proyek ini tidak dapat dipaksa mengikuti lock ini.
- Restore JSON frontend (`App.tsx:5850-5950`) memulihkan state aplikasi/local storage; itu bukan restore Google Sheets/journal dan tidak menggantikan pemulihan server.
### 6.2 Setup, backup, restore, reset, dan trigger
`setupSemuaSheet()` memakai `tryLock(25000)` dan memanggil `setupSemuaSheetInternal_(false)` (`Setup.gs:30-98`). Fungsi setup tiap sheet dapat dijalankan langsung dari editor; `forceReset` memiliki jalur khusus yang menghapus sheet arsip dan foto arsip (`Setup.gs:30-70`). `resetTotalDenganKonfirmasi()` membuat copy Drive, lalu melakukan reset setelah konfirmasi (`Setup.gs:100-180`). API `resetAllData` membuat backup, membersihkan backup lama, lalu memanggil `resetSemuaDataOperasional_` (`Api.gs:2000-2130, 2528-2595`).
`migrasiV2DryRun()` hanya meneruskan `true` ke `migrasiV2` (`Migrasi.gs:23-27`). Pemeriksaan source menunjukkan cabang dry-run mencatat langkah yang direncanakan tanpa menjalankan backup/write pada cabang terkait; fungsi ini tidak dijalankan dalam audit. `migrasiV2(false)` membuat backup dan mengubah header/setting/data/versi tanpa operation journal (`Migrasi.gs:27+`).
`Code.gs:onOpen` menambahkan menu; menu bukan trigger transaksi terjadwal. `Api.gs:onEdit` relevan untuk cache/version saja. Tidak ada Apps Script project manifest atau deployment mapping yang dapat digunakan dari checkout untuk membuktikan trigger terpasang atau deployment staging aktif.
## 7. TXN_JOURNAL dan Lifecycle — Status Implementasi
| Elemen yang ditanyakan | Status berdasarkan source pada baseline |
|---|---|
| Pembuatan `TXN_JOURNAL` dan schema | **Belum ada.** Setup sheet yang ditemukan mencakup sheet bisnis, audit dan pengajuan; tidak ada journal. |
| Pengecekan operationId duplikat | **Belum ada.** `noTransaksi`/`actionId` checks bersifat khusus jalur dan bukan registry generik. |
| Validasi `operationFingerprint` terhadap operationId | **Belum ada.** |
| Pending lookup berdasarkan `intentFingerprint` | **Belum ada.** |
| PREPARED write + flush + read-back | **Belum ada** sebagai lifecycle journal. |
| APPLYING / VERIFYING | **Belum ada** sebagai status journal. |
| COMMITTED / RECOVERY_REQUIRED / RECOVERED / MANUAL_REVIEW | **Belum ada** sebagai status journal. |
| Pemeriksaan status tanpa mutasi berdasarkan operationId | **Belum ada.** Endpoint read transaksi tidak melakukan lookup journal. |
| Recovery idempotent dengan target absolut | **Belum ada.** |
| Proteksi journal dan validasi aksesnya | **Belum ada** karena sheet journal belum ada. Proteksi AUDIT_LOG tidak setara journal. |
| Retensi, kapasitas dan integritas journal | **Belum ada** implementasi/limit. |
| Audit log | Ada sebagai log pasca-aksi (`Api.gs:485-514`, `Code.gs:230+`); tidak ada PREPARED/WAL/recovery semantics. |
| CacheService | Ada untuk cache aplikasi dan marker revisi sementara (`Code.gs:1327-1368`); bukan bukti commit. |
| PropertiesService | Digunakan antara lain untuk dataVersion/session; tidak menyimpan operation ledger (`Api.gs:4231-4272`). |
Dokumen #19–#25 dan keputusan #24 menjelaskan kontrak desain saja. Source tidak menerapkan status journal meskipun istilah/vektor tercantum pada dokumen tersebut.
## 8. Lock, Concurrency, dan Idempotency
### 8.1 Lock yang terlihat
| Jalur | Mekanisme | Batas |
|---|---|---|
| Mutasi API | `getScriptLock().waitLock(25000)` (`Api.gs:207-210`) | Serialisasi hanya untuk jalur yang mengambil lock pada project yang sama. Timeout API dikembalikan sebagai retryable umum; tidak ada `nextAction` atau operationId. |
| Menu mutasi | Umumnya `tryLock(10000)`; menu pembayaran dan cancel di `Code.gs:2314-2364` | Mencegah overlap pemanggil menu/API yang patuh lock, tetapi tidak mengidentifikasi intent pending. |
| Setup/reset | `tryLock(25000)` (`Setup.gs:75-80, 118-125`) | Tidak melindungi fungsi setup/migrasi yang dipanggil langsung atau writer lain yang tidak memakai lock. |
| `onEdit` | `tryLock(3000)` (`Api.gs:4761-4769`) | Edit spreadsheet sudah terjadi sebelum handler; lock gagal berarti cache/version belum tentu diperbarui. |
| Foto cleanup | `tryLock(10000)` di `bersihkanFotoArsipLama_` (`Code.gs:2622+`) | Lock hanya pada project; Drive resource dan writer eksternal tidak dikoordinasikan. |
| Login mutation | Lock helper khusus di `Api.gs:1120+` | Login dilewatkan sebelum lock utama `doPost`; bukan transaksi pembayaran/master. |
Tidak ditemukan nested `getScriptLock` pada call path pembayaran/revisi/cancel/sync yang dipetakan melalui dispatcher/menu tersebut: entry point memegang lock dan fungsi bisnis terkait tidak mengambil lock yang sama secara internal. Fungsi lain, khususnya cleanup/setup/login, mempunyai boundary lock sendiri; semua caller tambahan harus diperiksa lagi sebelum desain common handler ditetapkan.
### 8.2 Multi-tab, queue, race, batas ACID
- `activeFlush` hanya process/module-local; browser `navigator.locks` melindungi replay lintas tab bila tersedia (`offlineSync.ts:758-777`). Fallback tidak memberikan lock lintas tab. Multi-tab UI requests selain flush tidak otomatis memakai Web Locks.
- ID antrean dibuat dengan waktu + `Math.random`, hanya lokal. Queue ID, Web Locks dan localStorage tidak mencegah request menu atau tab lain mengirim logical intent baru.
- ScriptLock hanya mencakup eksekusi Apps Script dari project sama yang memakai lock. Ia tidak mengunci spreadsheet secara global, tidak menahan edit manusia, dan tidak mencakup project/layanan lain.
- Sheets dan Drive ditulis melalui banyak panggilan; tidak ada rollback atomik lintas sheet/Drive. `SpreadsheetApp.flush()` bukan transaksi ACID. Satu lock dapat mengurangi interleaving yang kooperatif, tetapi tidak mengubah urutan partial write menjadi atomic commit.
- Mutasi aditif (terutama refund cancellation) sensitif pada replay setelah partial failure; cache/version invalidation bukan idempotency layer.
## 9. Sheets, Drive, Backup, dan Restore Side Effects
### 9.1 Spreadsheet binding dan staging
GAS memakai `SpreadsheetApp.getActiveSpreadsheet()` pada fungsi bisnis (`Api.gs:2644`, `Code.gs:1059`, `Setup.gs:31`). Source tidak mempin spreadsheet ID staging. Checkout tidak menyediakan `.clasp.json` atau `appsscript.json` yang memetakan project/deployment; `.env.example` memiliki URL Web App kosong. Karena itu binding spreadsheet, Script ID, deployment yang sedang melayani URL aplikasi, hak editor, dan pemisahan staging/production **tidak dapat dibuktikan dari repository**.
### 9.2 Foto meter dan Drive
- Root folder foto dipilih dengan `DriveApp.getFoldersByName(FOTO_ROOT_FOLDER_NAME)` dan memakai folder pertama; bila tidak ada, helper membuat folder bernama itu (`Code.gs:513-518`). Folder periode juga dipilih/ dibuat berdasarkan nama.
- Tidak ada folder ID staging yang dipin. Folder bernama sama dapat membuat target ambigu; konfigurasi/deployment produksi yang memakai project ini berpotensi mengakses Drive yang bukan staging.
- Hapus foto menggunakan file ID yang diambil dari referensi dan `setTrashed(true)` (`Code.gs:545-552`); error ditelan oleh catch. Penghapusan foto replace-master terjadi setelah sheet ditulis tetapi sebelum flush final.
- `bersihkanFotoArsipLama_` menelusuri semua sheet arsip, menemukan referensi foto lama dan dapat men-trash file; helper ini mutatif dan tidak boleh dipanggil sebagai pemeriksaan read-only (`Code.gs:2622+`).
### 9.3 Backup dan cleanup Drive
- Replace-master dan reset membuat `makeCopy` dari file spreadsheet aktif, lalu menyamarkan sheet USERS (`Api.gs:2750-2785, 2000-2130`; `Setup.gs:128-153`).
- Cleanup backup melihat parent folder spreadsheet dan mencari nama berawalan `BACKUP_AIR_`. Jika tidak berhasil memperoleh parent folder, ia menggunakan `DriveApp.searchFiles("title contains 'BACKUP_AIR_' and trashed = false")` global fallback, menyaring regex nama, lalu memanggil `setTrashed(true)` pada file yang melewati retensi (`Api.gs:3200-3260`).
- Jika parent folder berhasil ditemukan, pencarian tetap berbasis nama di setiap folder parent, bukan hubungan backup-ke-spreadsheet yang divalidasi dengan ID sumber. Karena itu fungsi cleanup berpotensi men-trash backup aplikasi lain dengan pola nama sama di folder yang dicari; fallback global lebih luas lagi.
- Cleanup dipanggil sebelum replace master selesai (`Api.gs:2786-2792`) dan juga pada reset (`Api.gs:2070+`). Kesalahan cleanup ditelan/log; tidak ada journal atau manifest untuk mengikat backup ke operationId.
- Tidak ada resource Drive yang dibuka/diubah dalam audit ini. Dampak aktual terhadap file hanya dapat dipastikan dari konfigurasi dan akun runtime, yang tidak diperiksa.
### 9.4 Setup, migrasi, reset dan restore
`Setup.gs` membuat/memformat sheet; reset total membuat backup lalu menghapus data operasional. Force-reset pada `setupSemuaSheetInternal_(true)` menghapus sheet arsip dan memanggil helper hapus foto (`Setup.gs:30-70`). Migrasi nyata membuat backup dan mengubah schema/data; tidak menggunakan journal (`Migrasi.gs:27+`). Rollover mengarsipkan beberapa sheet dan mengubah periode/INPUT METER (`Code.gs:1956+`, API route di `Api.gs:365-420`).
Tidak ditemukan alur restore Google Sheets otomatis dari backup `BACKUP_AIR_` yang menjadi bagian recovery transaksi. Fungsi restore JSON frontend memulihkan state aplikasi lokal (`App.tsx:5850-5950`), bukan menulis spreadsheet. Retensi backup/foto, folder ID, akses staging, recovery backup, serta proteksi journal belum dapat divalidasi runtime.
## 10. Test Coverage dan Runtime Gaps
### 10.1 Test yang tersedia
`package.json` mendefinisikan `bun run test` sebagai `vitest run`, `bun run lint` sebagai `tsc --noEmit`, dan CI menjalankan test/typecheck/build (`.github/workflows/ci.yml`). Test yang ditemukan berada di `src/utils/__tests__/coreLogic.test.ts`.
| Area test | Bukti yang tersedia | Cakupan nyata / batas |
|---|---|---|
| Offline queue | `coreLogic.test.ts:274-1080`, mis. QuotaExceeded `323+`, koneksi drop/queue `858+` | Menguji helper frontend dengan `localStorage`, `fetch`, `navigator` mock. Bukan Apps Script/Sheets runtime. |
| Optimistic payment/rollback | `1222-1623`, `1864-2535`, `3481-3687` | Menguji helper/state simulation, bukan fungsi `prosesPembayaran`, `revisiPembayaranApi`, atau `batalkanPembayaran` terhadap sheet. |
| Replace-master frontend rollback guards | `3688-3848`, `3949-3990` | Menguji signature/guard state lokal; bukan backend clear/write/backup/foto. |
| Bulk parser | `1151-1221` | Parser, pemisah, duplicate-ID behavior dan mapping data; bukan backend validator. |
| Reconciliation/report helpers | Helper tests di coreLogic | Tidak membuktikan efek `rekonsiliasiKas` di GAS. |
| TXN_JOURNAL lifecycle | Tidak ada test source | Tidak ada state machine/journal implementation. |
| Fingerprint vektor | `audit/21` §5.3-5.4 menyebut expected vectors | Kontrak dokumentasi berlabel belum dijalankan; tidak ada hasil GAS/browser byte-for-byte. |
### 10.2 Belum ada / belum dijalankan
- Tidak ditemukan test harness fungsi GAS, fake SpreadsheetApp/DriveApp integration yang mencakup mutasi backend, atau Apps Script runtime test.
- Belum ada uji staging terhadap spreadsheet/folder ID khusus yang terisolasi.
- Belum ada fault injection untuk kegagalan `setValues`, append mirror, flush, cache/version/audit, Drive copy/upload/trash, response loss, lock timeout, dan retry.
- Belum ada concurrent test lintas API/menu/tab untuk intent sama atau operationId sama/berbeda.
- Belum ada test read-back/invariant antar `RIWAYAT PEMBAYARAN`, `PEMBAYARAN`, `DATA PELANGGAN`, `INPUT METER`, arsip dan foto.
- Tidak ada test terhadap recovery PREPARED/APPLYING/VERIFYING, `RECOVERED`, `MANUAL_REVIEW`, retensi/kapasitas journal, atau proteksi akses.
- Tidak ada test yang dijalankan untuk audit ini. Semua butir di atas adalah gap, bukan hasil gagal atau berhasil.
## 11. Dependency Matrix
| File | Fungsi | Entry point atau caller | Callee/dependensi | Sheet/resource yang dibaca | Sheet/resource yang ditulis | Side effect | Lock | Workstream | Risiko | Apakah perubahan benar-benar diperlukan? |
|---|---|---|---|---|---|---|---|---|---|---|
| `src/components/modals/SyncModal.tsx` | `handlePushToSheets` | UI admin manual | fetch GAS, normalisasi payload | State lokal customers/meters/transactions/settings; URL config | Tidak menulis Sheets langsung | HTTP direct, abort timeout 30s, update config/status | Tidak ada Web Lock | T3-02/T7-01 | Respons hilang tidak dapat di-resolve; direct path bukan queue | Kandidat; bila UI perlu meneruskan operationId dan status. Bukan izin. |
| `src/components/views/DataPelangganView.tsx` | parser/konfirmasi bulk | UI import pelanggan | `onBulkAddCustomers` di App | File/text input dan props | Tidak menulis server langsung | Validasi/parser/UI | Tidak ada | T3-02 | Backend mungkin menerima payload lebih longgar daripada parser UI | Belum terbukti perlu; ubah hanya jika kontrak UI operation perlu diteruskan. |
| `src/components/views/PembayaranView.tsx` | submit payment | UI pembayaran | `onProcessPayment` App | State billing/customer | Tidak menulis server | Membentuk noTransaksi sebelum request | Tidak ada | T4-01 | noTransaksi business key bukan operation identity | Kandidat untuk identity durable per intent setelah desain final. |
| `src/App.tsx` | bulk, payment, revise, cancel, approval, restore JSON | View callbacks | offline helper, local draft/rollback, fetch/queue | State transaksi/customer/meter/queue | State/local storage; API payload | Optimistic changes dan rollback/pull | Guard per-tab; bukan lock backend | T3-02/T4-01/T7-01 | Ack ambigu dan state lokal dapat berbeda dari server; approval queued juga apply lokal | Kandidat utama; tepatkan payload, identity/status, rollback semantics. |
| `src/utils/offlineSync.ts` | send/enqueue/flush/replay | App mutation calls | fetch, localStorage/IndexedDB photo helpers, Web Locks | Queue/dead letters/photo local store | Queue/dead letters/local photos | Retry/backoff; item dihapus atas `success:true` | Web Locks bila tersedia; local `activeFlush` | T3-02/T4-01/T7-01 | No operation status; timeout bisa replay; fallback cross-tab tidak serialized | Kandidat utama untuk persist/replay identity dan terminal-state semantics. |
| `Api.gs` | `doPost` dispatcher | Web App POST | auth, functions, cache/version/audit | Session/properties/cache; Sheets via handlers | Business sheets via handlers; cache, properties/version, AUDIT_LOG | Request ID per attempt, response serialization | ScriptLock `waitLock(25000)` kecuali fast reads | Semua | Generic retryable setelah exception; no journal/status | Kandidat utama; perubahan hanya setelah common contract dan allowlist final. |
| `Api.gs` | `sinkronkanSemuaDataDariApp`/`syncDatabase` | dispatcher | Drive backup/photo helpers, formula capacity, data helpers | Active SS: SETTING, customer, INPUT, append-missing reads payment/history | Replace: SETTING, customer, INPUT; append: customer, INPUT, RIWAYAT, PEMBAYARAN; cache/version/audit wrapper | Drive copy, foto create/trash, flush | Inherits dispatcher lock; no internal operation lock | T3-02/T7-01 | Ordered partial write, backup cleanup, stale-version guard not identity | Kandidat utama T3-02; exact write-set and rollback design required. |
| `Api.gs` | `approveRevisionRequestApi_` | API approval | `revisiPembayaranApi`, `batalkanPembayaran`, meter/reset helpers | PENGAJUAN_REVISI, target business sheets/archives | Target business sheets first, approval row last | Maker-checker transition after business mutation | Inherits `doPost` lock | T4-01 | Partial business action and pending approval can be retried ambiguously | Kandidat; approval must share transaction identity/lifecycle. |
| `Api.gs` | `resetAllDataApi_` | API `resetAllData` | backup/redaction/cleanup/reset helpers | Active workbook/users and all operational sheets; Drive | All operational sheets | Full reset, Drive backup and cleanup | Inherits `doPost` lock | T7-01/exclusion | Destructive alternate path outside Wave 1B transaction flows | Exclude from implementation except explicit new approval. |
| `Api.gs` | `bersihkanBackupDriveLama_` | replace/reset | Drive parent search/global fallback | Spreadsheet parent folders or global Drive search | Drive file trash | Deletes backup candidates by name/date | Caller’s lock if any | T3-02/staging | Can affect another workbook/app backup in searched folders | Do not broaden; staging isolation requires separately approved work. |
| `Api.gs` | `getDataVersion_`, `naikkanDataVersion_`, cache helpers | API, onEdit, menu wrappers | PropertiesService/CacheService | Script properties/cache | Script properties/cache | Version increment/cache invalidation | Caller-dependent | T3-02/T4-01 | Not operation identity; error after mutation can confuse outcome | Preserve semantics; touch only if new lifecycle contract requires coordinated change. |
| `Api.gs` | `onEdit` | Spreadsheet edit trigger | cache/version helpers | Active spreadsheet event context | Cache/properties | Invalidates cache/increments version after edit | `tryLock(3000)` | T7-01 | Edit precedes lock; external edits bypass protection | Exclude unless explicit design approval addresses external writers. |
| `Code.gs` | `prosesPembayaran` | API, `dialogPembayaran`, approval/reconciliation callers | customer lookup, date/period helpers | Customer, RIWAYAT, SETTING for offline, INPUT METER | RIWAYAT, PEMBAYARAN, DATA PELANGGAN, INPUT METER | append + balance/status writes + flush | Inherits caller lock; no internal common lock | T4-01 | Multi-sheet partial write; existing-ID check lacks fingerprint | Kandidat utama T4-01; one shared journal handler required. |
| `Code.gs` | `revisiPembayaranApi` | API, approval handler | CacheService, closed-period/archive helper | RIWAYAT, PEMBAYARAN, customer, INPUT, archive, cache | Mirror, customer, INPUT, archive, RIWAYAT, cache | Non-atomic updates; cache TTL marker | Inherits caller lock | T4-01 | No payload binding; partial effects before marker | Kandidat utama T4-01; preserve business calculations while reordering behind journal. |
| `Code.gs` | `batalkanPembayaran` | API, menu, approval | closed-period/archive helper | RIWAYAT, PEMBAYARAN, customer, INPUT, archive | PEMBAYARAN, customer balance/status, INPUT, archive, RIWAYAT | Additive refund then terminal mark | Inherits caller lock | T4-01 | Double refund possible if partial failure before RIWAYAT marker | Kandidat utama T4-01; absolute after-state recovery required. |
| `Code.gs` | `dialogPembayaran`, `dialogRevisiPembayaran` | Spreadsheet menu | payment/cancel functions, audit/cache/version | Same business sheets as callees | Same writes plus AUDIT_LOG/cache/version | Direct mutation, UI alert | `tryLock(10000)` | T4-01 | Bypass API identity; menu payment ID generated after attempt begins | Kandidat utama for common entry handling or explicit exclusion after approval. |
| `Code.gs` | `rekonsiliasiKas` and dialog/API caller | menu / API `reconcileCash` | transaction, customer/meter helpers | Payment/history/customer/meter/settings | Payment/history and balance/status sheets (by branch) | Business adjustment and audit/cache/version in wrappers | Menu/API boundary lock | T7-01 | Not read-only despite “reconcile” name | Exclude from read-only audit; separate policy/implementation approval required. |
| `Code.gs` | `onOpen`, other `dialog*` mutators | Spreadsheet UI | global business functions | Relevant business sheets | Meter, customer, period, settings, etc. | Direct mutation from menu | Varies per dialog | T7-01 | Parallel/alternate paths must be enumerated, not assumed behind API | Candidate only where Wave 1B transaction is exposed; other dialogs excluded. |
| `Code.gs` | photo helpers / `bersihkanFotoArsipLama_` | meter/sync/cleanup | DriveApp, CacheService | Named Drive folders, files, archive sheets | Drive files trashed/created, cache | Upload, folder creation, deletion | Upload has no journal lock; cleanup takes own lock | T3-02/staging | Wrong folder selection, silent upload failure, archive refs may be trashed | Candidate only for operation-bound foto lifecycle; Drive isolation is blocker. |
| `Setup.gs` | `setupSemuaSheetInternal_`, reset/setup | menu/editor | `setupSheet*`, photo delete | Active spreadsheet and archive sheets | Headers/format/business sheets/archive deletion | Sheet schema/reset and possible Drive trash | wrapper lock only; helpers callable directly | T7-01 | Journal could be reset/deleted by setup/force-reset unless guarded | Conditional candidate only for journal preservation/schema; no current execution. |
| `Migrasi.gs` | `migrasiV2`, `migrasiV2DryRun` | Apps Script editor | backup, sheet header/settings helpers | RIWAYAT, settings, other sheets | Header/schema/settings/dataVersion/cache | Real migration mutates; dry-run branch statically differs | No shared operation lock observed | T7-01 | Direct migration bypasses API/journal; dry-run label must be call-graph verified | Conditional; only if journal schema migration is explicitly approved. |
| `src/utils/__tests__/coreLogic.test.ts` | Vitest helper suites | CI/developer | mock browser APIs and pure helpers | Mock local storage/state | Mock state only | Unit simulation | Test-local | All | Does not cover GAS/runtime/write ordering | New focused tests required for introduced frontend behavior; not evidence of backend coverage. |
| `.env.example`, Apps Script project metadata | configuration/mapping | deploy/build environment | none in checkout | URL is blank; no manifest mapping | none | None in audit | N/A | Staging | Cannot establish deployment/spreadsheet/folder isolation | Do not change for this documentation task; staging mapping is prerequisite evidence. |
## 12. Risiko dan Konflik Antarjalur
1. **Replace-master vs payment/revision/cancel:** API dispatcher locks cooperating requests, tetapi `SyncModal` direct fetch, menu, manual editor execution, and external writers differ. `App` blocks replace while local optimistic payments are active, but server-side conflict handling is only optional dataVersion and that version is updated after writes.
2. **Replace payload vs retained transaction history:** bulk frontend sends `workingDraft.transactions` even on replace; backend leaves server `RIWAYAT PEMBAYARAN`/`PEMBAYARAN` untouched. UI and server can therefore represent different inputs until a pull/sync.
3. **Payment retry vs menu retry:** API payment keeps noTransaksi across queue replay; menu payment omits requested ID and creates another one. Same function name does not produce same retry behavior.
4. **Revision cache vs durable operation identity:** cache TTL/marker detects some repeats but cannot detect same actionId with a different payload or recover incomplete mirror/saldo writes.
5. **Cancel/refund partial write:** additive balance update precedes RIWAYAT cancellation terminal marker; retry after partial completion can double-refund.
6. **Maker-checker approval ordering:** business mutator runs before PENGAJUAN_REVISI is marked approved; the request ID is used as revision actionId only on revise payment, not as cancel operation identity.
7. **Queue success vs terminal commit:** queue removes payload when response contains boolean `success:true`; no lifecycle status exists. Queued unknown-outcome requests may be replayed.
8. **Drive global/name-scoped cleanup:** backup cleanup can trash matching files outside an intended staging workbook; folder name selection can choose a non-staging folder; photos can be created in a same-named folder and old files trashed.
9. **Reconciliation semantics:** `rekonsiliasiKas` mutates transaction/payment state, so it must not be reused as the D-15 read-only audit/reconciliation path.
10. **Writer not cooperating with ScriptLock:** manual Sheets edits, direct editor invocations, other GAS projects or external integrations can alter data during or after a locked operation.
## 13. Kandidat Allowlist Implementasi
**Status: NON-FINAL / PLANNING ONLY.** Baris di bawah adalah file yang kemungkinan perlu dipertimbangkan bila seluruh blocker diselesaikan. Tidak satu pun merupakan izin perubahan. Final allowlist perlu diturunkan dari implementasi design yang disetujui, dependency proof lengkap, staging map, serta test plan.
| Path file | Bagian/fungsi yang mungkin perlu diubah | Alasan teknis | Workstream | Batas perubahan yang diizinkan (belum disetujui) | Dependensi yang harus dipertahankan | Risiko regresi | Test yang wajib tersedia |
|---|---|---|---|---|---|---|---|
| `Api.gs` | `doPost`, dispatch write actions, `sinkronkanSemuaDataDariApp`, `approveRevisionRequestApi_`, status/preflight boundary | Jalur API, lock, response, cache/version/audit, replace dan approval | T3-02/T4-01/T7-01 | Hanya routing operation identity/journal/status dan integration boundary; tidak mengubah auth semantics tanpa keputusan baru | Session/role enforcement, `expectedDataVersion`, existing response fields, audit correlation, dataVersion/cache behavior | Response/API compatibility; wrapper failure after side effect | Unit contract untuk setiap action/status; fake GAS integration; fault injection setiap tahap; lock/duplicate/conflict tests |
| `Code.gs` | `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, menu wrappers yang setara | Fungsi bisnis membuat multi-sheet writes/refund; menu adalah jalur alternatif | T4-01 | Terapkan same handler/write-set per bisnis; recovery menulis nilai absolut; pertahankan kalkulasi/validasi kecuali disetujui | Business rules saldo, period close, audit before/after, existing sheet columns and formulas | Billing/payment regression, partial refund, mirror drift | Payment/revise/cancel expected balances; failure injection per write; replay same/different fingerprint; API-vs-menu equivalence |
| `src/App.tsx` | bulk/payment/revise/cancel/approval callbacks | Client membuat payload identity, optimistic state, queue/rollback | T3-02/T4-01 | Teruskan identity tetap dan status; jangan mengubah unrelated state model | Session guards, optimistic rollback guards, approval workflow, permission checks | UI diverges; state rollback erases newer work | Multi-tab/browser tests, response-loss scenario, pending/terminal status UX, old-queue behavior |
| `src/utils/offlineSync.ts` | enqueue, persisted schema, flush/replay, queue removal | Queue adalah retry boundary; saat ini ID lokal dan boolean success | T3-02/T4-01/T7-01 | Persist/replay same operation ID/fingerprints/payload; remove only per approved terminal contract; legacy items fail closed | Owner isolation, FIFO/backoff, dead letters, photo refs, queue limits | Queue migration/loss, replay duplicates, dead-letter behavior | Restart/reload, old queue, timeout-after-server-commit, cross-tab with/without Web Locks, storage quota |
| `src/components/modals/SyncModal.tsx` | direct replace request | Direct API path tidak memakai offline helper dan tidak mengirim operation identity | T3-02 | Integrasi identity/status dengan batas UI; keputusan apakah tetap direct vs queue harus dipertahankan | Admin guard, pending queue block, exact confirmation, abort/session checks | User sees failure despite completed replace; duplicate action | Direct timeout/response loss; replace pending; no stale state overwrite |
| `src/components/views/PembayaranView.tsx` | payment intent creation | noTransaksi dibuat frontend, tetapi operation identity belum ada | T4-01 | Membuat/mempertahankan satu ID per intent sesuai kontrak final | Existing noTransaksi format/business semantics and validation | New payment accidentally deduped or ID changes on retry | Same-intent retry vs explicit new identical payment |
| `Setup.gs` | journal schema creation/protection and reset safeguards | Journal requires controlled sheet schema and protection from reset | T7-01 | Hanya provisioning/protection/preservation `TXN_JOURNAL`; no unrelated schema reset | Existing setup headers, user/admin permissions, reset confirmation | Setup/reset deletes journal/evidence | Setup repeat, force-reset protection, missing/duplicate journal sheet, access-control verification |
| `Migrasi.gs` | new journal schema migration if selected | Schema rollout may need one explicit versioned migration | T7-01 | Conditional only; no production migration assumed; dry-run must not side-effect | Existing migration backup and idempotent schema conventions | Migration partial state, running wrong deployment, backup side effect | Static dry-run checks plus isolated staging migration/failure test |
| `src/utils/__tests__/coreLogic.test.ts` | focused frontend queue/identity/status cases | Existing tests cover pure helper/mock flows but not new behavior | Test support | Tests only for new client behavior; no unrelated coverage chase | Existing Vitest/mocks and type patterns | False confidence if only mocks | Timeout/replay, queue persistence, id conflict/status and legacy item tests |
| New isolated GAS test harness (path not selected) | fake SpreadsheetApp/DriveApp or controlled staging integration | Backend effects and fault boundaries are not currently tested | T3-02/T4-01/T7-01 | Design/test artifact needs separate explicit path approval; never point at production | Must not call real staging until authorization and isolation verified | Test itself mutates real resources | Unit fault injection plus separately authorized staging safety/rollback tests |
## 14. File yang Harus Dikecualikan
Kecuali ada persetujuan baru dan perubahan allowlist eksplisit, jangan mengubah:
- `package.json`, lockfile, `.github/workflows/*`, build/test/lint configuration; tidak diperlukan untuk laporan ini.
- `Setup.gs`/`Migrasi.gs` untuk menjalankan reset, migration, atau mengubah sheet produksi; calon perubahan schema journal hanya setelah approval/staging gate.
- Formula/schema bisnis yang tidak menjadi dependency langsung operasi Wave 1B, termasuk report/dashboard formulas.
- Auth, session/token, password, role, login rate limit, dan permission logic di `Api.gs`.
- Foto Drive helper/cleanup, backup retention, folder IDs, Apps Script deployment, dan Google resource config sebelum staging isolation dibuktikan.
- `onEdit`, rollover, reset, kas rekonsiliasi, meter workflows, dan fungsi mutasi di luar T3-02/T4-01 kecuali audit implementasi yang disetujui membuktikan dependensi wajib.
- `audit/19` sampai `audit/25` dan source files lain; laporan ini adalah satu-satunya file yang boleh berubah pada cabang audit #26.
## 15. Blocker yang Masih Menghalangi Implementasi
| Blocker | Bukti baseline | Langkah verifikasi/penutupan |
|---|---|---|
| **Tidak ada TXN_JOURNAL atau lifecycle source** | Tidak ditemukan journal/status/operation lookup pada source `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, `src/`. | Rancang dan review kontrak status/record/transition; implementasi hanya setelah allowlist dan perubahan schema disetujui. |
| **Isolasi staging belum terbukti** | `getActiveSpreadsheet()`; Drive folder dipilih berdasarkan nama; cleanup fallback `DriveApp.searchFiles` global; tidak ada manifest/deployment mapping di checkout; URL env kosong. | Pemilik/operator harus membuktikan Spreadsheet ID, Script ID, deployment URL→project mapping, Drive folder IDs/permissions, dan isolasi backup/photo di akun staging tanpa menyentuh production. |
| **Read-only reconciliation belum tersedia** | `rekonsiliasiKas` menulis transaksi/mirror/saldo. | Rancang fungsi pemeriksaan baru yang tidak memanggil helper mutatif/cache/audit/version/Drive; buktikan dengan static call graph dan snapshot/hash before-after pada staging yang terisolasi, setelah otorisasi. |
| **Failure window kritis belum ditangani** | Replace-master bertahap; revision multi-sheet; cancel additive refund sebelum status terminal. | Implementasikan PREPARED/read-back dan absolute before/after recovery; fault injection pada setiap operasi Drive/Sheet/flush/response sebelum menyetujui release. |
| **Kontrak fingerprint belum dibuktikan runtime** | Vektor #21 dokumentasional; implementasi fingerprint belum ada. | Setujui canonical byte/schema versions; cocokkan GAS dan browser byte/digest pada seluruh vector, termasuk foto, tanggal, null/empty dan urutan array. |
| **API/menu/offline belum memakai identity bersama** | requestId per attempt, payment menu new ID, revision cache, cancel no actionId, queueItemId lokal. | Buat dependency-complete final allowlist dan test jalur API, menu, approval, offline retry serta dua tab dengan payload sama/berbeda. |
| **Test backend/fault injection tidak ada** | Test yang ditemukan mock frontend/pure helper; tidak ada harness GAS/staging. | Siapkan test harness yang tidak dapat menunjuk production; jalankan targeted tests dan staging fault tests yang disetujui. Laporkan hasil aktual. |
| **Journal protection/retensi/kapasitas belum dibuktikan** | Source belum memiliki journal; nilai kapasitas/retensi dan hak akses runtime tidak ada. | Tetapkan schema, owner/editor access, duplicate detection, capacity ceiling/alarm/retention, archive integrity, setup/reset safeguards; ukur dengan data staging representatif. |
| **External writers tidak terkunci** | ScriptLock berlaku pada project ini; manual spreadsheet edit/onEdit dan project lain berada di luar boundary. | Inventarisasi writer yang berwenang; putuskan kontrol/policy dan perilaku konflik `MANUAL_REVIEW`; validasi operasional dengan owner. |
## 16. Rekomendasi Tahap Berikutnya
1. **Jangan mulai implementasi atau menyentuh resource staging/production** berdasarkan laporan ini saja.
2. Pemilik/operator membuktikan dan mendokumentasikan mapping staging untuk Spreadsheet, Apps Script project/deployment, Web App URL, Drive photo folder, backup folder, akses editor dan batasan cleanup.
3. Selesaikan canonical fingerprint spec/vector dan response/status contract untuk semua entry points, termasuk direct SyncModal, offline legacy items, menu Sheets, approval maker-checker, serta retry setelah response hilang.
4. Finalisasi allowlist berdasarkan dependency matrix dan keputusan #24; tandai setiap file yang tidak dibutuhkan sebagai excluded. Audit #26 hanya menyajikan kandidat awal.
5. Rancang test harness/fault injection tanpa kredensial/resource produksi; kemudian, hanya dengan otorisasi terpisah, jalankan verifikasi staging terisolasi untuk concurrency, partial write, status retry, snapshot restore, Drive isolation dan read-only reconciliation.
6. Review manual hasil staging dan perubahan dengan pemilik sebelum memutuskan gate implementation. Tidak ada test/fault check yang dianggap lulus hanya karena skenarionya tertulis di dokumen.
## 17. Kesimpulan Kesiapan
| Dimensi | Status | Dasar |
|---|---|---|
| Kesiapan desain | **CONDITIONALLY READY** | Keputusan D-01–D-18 tercatat di #24 dan spesifikasi #19–#23 tersedia. Namun fingerprint/runtime compatibility, endpoint response contract, kapasitas/retensi, dan final allowlist masih perlu dibuktikan/diturunkan. |
| Kesiapan kode | **NOT READY** | Tidak ada `TXN_JOURNAL`, generic operation identity/fingerprints, lifecycle, recovery, atau status API. Jalur mutasi alternatif dan partial-write risks masih ada. |
| Kesiapan lingkungan staging | **NOT VERIFIED / NOT READY** | Checkout tidak memetakan spreadsheet/project/deployment/folder staging. Drive name selection dan global search/trash membuat isolasi harus dibuktikan sebelum implementasi/uji. |
| Kesiapan pengujian | **NOT READY** | Test tersedia hanya membantu frontend/helper/mocks; tidak ada GAS integration, staging evidence, fault injection, fingerprint cross-runtime vectors, atau recovery tests yang dijalankan. |
| Penilaian keseluruhan | **NOT READY FOR IMPLEMENTATION** | Blocker lingkungan, backend journal, recovery, final allowlist, dan pengujian masih terbuka. |
Kesimpulan ini menilai kesiapan implementasi, bukan keadaan aktual data produksi. Tidak ada operasi aplikasi atau resource Google dijalankan untuk audit ini. Kandidat allowlist tetap non-final dan bukan izin perubahan.