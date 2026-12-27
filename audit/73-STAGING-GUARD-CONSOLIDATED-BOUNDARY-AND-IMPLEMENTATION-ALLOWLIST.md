# Audit #73 — Consolidated Staging Guard Boundary & Conditional Implementation Allowlist

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**PR:** #16 — Draft / Open / Unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Head yang diperiksa:** `7dc46a57cd81827f649d500ce9a6f3c0392ffea5`  
**Mode:** STRICT READ-ONLY consolidation atas Audit #66–#72 dan source terkait  
**Verdict:** **BLOCKED untuk patch source dan runtime test mutatif.** Peta risiko dan kandidat allowlist sudah dapat ditetapkan, tetapi belum ada bukti identitas project GAS, deployment, spreadsheet, Drive, dan trigger staging yang cukup.

---

## 1. Ringkasan keputusan

Audit #66–#72 menunjukkan pola konsisten: guard staging saat ini terutama berada pada HTTP dispatcher dan wrapper menu, sedangkan sejumlah fungsi global yang melakukan mutasi dapat dipanggil langsung dari Apps Script editor atau caller lain. Beberapa helper menerima Spreadsheet eksplisit tanpa memvalidasi ID target; beberapa lainnya mengambil active spreadsheet. Fungsi yang menerima objek `session` juga tidak otomatis membuktikan bahwa sesi tersebut berasal dari server-side session store.

Temuan utama yang harus ditangani sebagai satu boundary, bukan patch satu baris:

1. **Target spreadsheet:** `assertStagingEnvironment_()` hanya memvalidasi active spreadsheet. Belum ada validator untuk objek Spreadsheet eksplisit yang diterima helper.
2. **Setup/reset:** sepuluh `setupSheet*` global dan helper setup dapat dijalankan langsung; `forceReset=true` dapat menghapus/membangun ulang sheet.
3. **Emergency reset:** `resetPasswordAdminDarurat()` menulis USERS, revoke session/cache, dan audit tanpa staging assertion internal.
4. **Domain mutators:** meter, status pelanggan, cash reconciliation, close period, dan Drive archive cleanup mengandalkan caller guard.
5. **API workers:** sejumlah helper mutatif mengandalkan autentikasi doPost dan menerima data/session object; pemanggilan langsung dapat melewati validasi route.
6. **Drive side effects:** validasi spreadsheet saja tidak cukup untuk mengizinkan penghapusan foto/arsip; target Drive harus dibuktikan berada pada tree staging.
7. **Lock ownership:** beberapa wrapper sudah memegang ScriptLock; `bersihkanFotoArsipLama_` memiliki lock sendiri. Penambahan lock secara blanket berisiko reentrancy/timeout.
8. **Trigger/deployment:** repository tidak dapat membuktikan daftar installable triggers atau source yang benar-benar terpasang pada project GAS aktif.

Tidak ada bukti bahwa bypass tersebut pernah dijalankan. Ini adalah kemampuan yang terlihat dari source, bukan laporan insiden.

## 2. Matriks boundary terkonsolidasi

| Area | Entry point / worker | Guard saat ini dari source | Gap yang tersisa | Prioritas |
|---|---|---|---|---|
| HTTP | `doGet`, `doPost` | `assertStagingEnvironment_()`; doPost juga validasi token/role sesuai route | Tidak melindungi pemanggilan langsung worker di luar dispatcher | Baseline |
| Menu operasional | Dialog input/revisi/batal meter, pembayaran, cash, tutup periode, cleanup foto | Wrapper menu memakai `requireStagingMenuAction_()` | Guard wrapper tidak otomatis diwarisi helper | Baseline |
| Setup | `setupSemuaSheet()`, `resetTotalDenganKonfirmasi()` | Guard menu; lock; konfirmasi/backup untuk total reset | Sepuluh helper global dapat dipanggil langsung; `forceReset`; fallback active spreadsheet; explicit target tidak divalidasi | HIGH |
| Emergency reset | `resetPasswordAdminDarurat()` | Validasi input dan lock | Tidak ada staging assertion sebelum mutasi USERS/session/cache/audit | HIGH |
| Tutup periode | `eksekusiTutupPeriode()` | Caller menu/API tervalidasi | Helper global sendiri tidak memvalidasi target; direct-run bypass | HIGH |
| Domain meter | `catatMeterPelanggan()`, `revisiMeterPelanggan()`, `batalCatatMeter()` | API/menu caller tervalidasi | Helper langsung dapat melewati staging/auth caller; active spreadsheet | HIGH |
| Status pelanggan | `setUserOffline()`, `sinkronkanStatusPelanggan(ss,...)` | Caller-specific | Tidak ada target assertion internal; helper menerima target eksplisit / active spreadsheet | HIGH |
| Cash | `rekonsiliasiKas()` | API/menu caller tervalidasi | Direct-run bypass | HIGH |
| Drive archive | `bersihkanFotoArsipLama_()` | Memiliki lock | Active spreadsheet dan Drive side effect; guard staging internal belum ada | HIGH |
| Reset operasional | `resetSemuaDataOperasional_(ss)` | API reset caller memeriksa admin/password/pending-T4 dan membuat backup staging | Fallback active spreadsheet; target explicit belum divalidasi di helper | MEDIUM-HIGH |
| API workers | User/customer/settings/revision-request/sync helpers | Umumnya dipanggil melalui doPost | Direct invocation bypasses route; plain session object bukan bukti autentikasi | HIGH |
| Photo upload | `simpanFotoMeterKeDrive()` | Folder diperoleh melalui `getStagingPhotoFolder_()` | Tidak memvalidasi spreadsheet caller; runtime folder isolation belum terbukti | Partial control |
| Migration | `migrasiV2()` | Assertion internal | Tetap bergantung pada konfigurasi project runtime yang benar | Guarded source |
| Trigger | `onOpen`, `onEdit` | onEdit lock/cache/version behavior | Installable triggers/owners tidak diketahui; tidak ada manifest di repo | Evidence gap |

### Catatan helper setup

Sepuluh helper yang perlu masuk cakupan adalah:

- `setupSheetSetting`
- `setupSheetDataPelanggan`
- `setupSheetInputMeter`
- `setupSheetPembayaran`
- `setupSheetRiwayatPembayaran`
- `setupSheetLaporan`
- `setupSheetDashboard`
- `setupSheetUsers`
- `setupSheetAuditLog`
- `setupSheetPengajuanRevisi`

`getOrCreateSheet` juga memiliki fallback active spreadsheet. Suffix underscore bukan kontrol akses Apps Script; jangan menganggap rename menjadi helper underscore menyelesaikan direct execution.

### API worker yang perlu dipertahankan dalam call graph

- `tambahUserBaru`, `updateUserApi`, `deleteUserApi`
- `addCustomerApi`, `deleteCustomerApi`, `updateCustomerApi`
- `updateSettingsApi`
- `submitRevisionRequestApi_`, `approveRevisionRequestApi_`, `rejectRevisionRequestApi_`
- `resetAllDataApi_`
- `sinkronkanSemuaDataDariApp`, `syncDatabase`

Daftar ini adalah kandidat review boundary, bukan instruksi untuk menambah autentikasi berbeda pada tiap worker. Kontrak role dan session per action harus dipertahankan dari dispatcher.

## 3. Root cause arsitektural

### 3.1 Active spreadsheet bukan target identity universal

`assertStagingEnvironment_()` membaca Script Properties, memeriksa active spreadsheet, lalu memeriksa folder Drive staging dan parent spreadsheet. Ini cukup sebagai pemeriksaan lingkungan untuk jalur yang benar-benar menggunakan active spreadsheet. Namun helper seperti `sinkronkanStatusPelanggan(ss,...)` dan setup/reset worker dapat menerima objek Spreadsheet eksplisit.

**Desain yang diperlukan:** satu validator lock-free/read-only yang menerima objek target aktual, menolak null/invalid object, mengambil ID target, membandingkannya dengan `AMS_EXPECTED_SPREADSHEET_ID`, dan memastikan file target berada dalam root staging yang dikonfigurasi. Jangan memvalidasi active spreadsheet lalu menganggap objek lain aman. Untuk helper yang memang hanya boleh memakai active spreadsheet, lebih aman menolak target eksplisit yang tidak sama daripada fallback diam-diam.

### 3.2 Staging guard bukan autentikasi pengguna

Staging assertion membuktikan batas environment/resource berdasarkan konfigurasi project; ia tidak membuktikan bahwa caller API memiliki role tertentu. Sebaliknya, objek `session` yang diteruskan sebagai argumen juga bukan bukti sesi valid.

**Desain yang diperlukan:** pertahankan validasi token server-side pada dispatcher. Jika worker perlu dipanggil dari beberapa jalur, berikan kontrak internal yang hanya dibentuk setelah dispatcher memvalidasi token/role, atau satukan mutasi pada boundary terkontrol. Jangan mempercayai `session.role` atau username dari objek caller. Jangan mengubah role matrix dalam pekerjaan staging-guard ini.

### 3.3 Guard tidak boleh menambah lock secara membabi buta

- Wrapper menu setup dan sebagian operasi sudah memegang ScriptLock.
- doPost mengelola lock untuk mayoritas mutasi.
- `bersihkanFotoArsipLama_` memiliki lock sendiri.
- Bootstrap callback memiliki lock sendiri.

Validator target harus **lock-free**. Lock tetap dimiliki oleh boundary yang sudah menjadi owner. Sebelum mengubah lock, dokumentasikan seluruh caller dan urutan lock.

### 3.4 Drive merupakan boundary terpisah

Penghapusan foto/arsip perlu memastikan:
- spreadsheet target adalah staging yang diharapkan;
- folder foto/arsip adalah folder staging yang diharapkan;
- setiap file yang akan dihapus benar-benar berada pada subtree foto staging;
- tidak ada fallback global berdasarkan nama folder atau pencarian file yang dapat menjangkau production.

Jangan menganggap lolos validasi spreadsheet cukup untuk menghapus file Drive.

## 4. Conditional implementation allowlist — bukan izin eksekusi

Daftar berikut adalah batas maksimum kandidat patch jika runtime evidence gate pada Bagian 5 terpenuhi dan pengguna memberi persetujuan implementasi tersendiri. **Dokumen ini sendiri tidak mengizinkan perubahan source.**

### Phase A — target validator

**File:** `StagingConfig.gs`

**Diizinkan secara kondisional:**
- Menambahkan validator target Spreadsheet eksplisit yang read-only, lock-free, fail-closed.
- Memakai konfigurasi yang sudah ada; tidak menambah/mengubah Script Properties atau resource ID.
- Menolak target yang ID-nya tidak sama dengan `AMS_EXPECTED_SPREADSHEET_ID`.
- Memeriksa lokasi file target terhadap root staging yang telah dikonfigurasi.
- Memisahkan validasi active target dari validasi Drive tree jika diperlukan, tanpa mengubah kontrak ping/API.

**Tidak diizinkan:** provisioning folder, mengubah property, membuat backup, memindahkan file, menulis sheet, atau mengubah konfigurasi production.

### Phase B — setup dan reset boundary

**File:** `Setup.gs`

**Kandidat fungsi:** sepuluh `setupSheet*`, `getOrCreateSheet`, `setupSemuaSheetInternal_`, `resetTotalDenganKonfirmasi`.

**Diizinkan secara kondisional:**
- Memastikan setiap helper mutatif menerima target Spreadsheet eksplisit dan memvalidasi target aktual sebelum operasi pertama.
- Menghapus fallback active spreadsheet dari worker yang seharusnya selalu menerima target.
- Menolak `forceReset=true` pada pemanggilan helper individual; destructive reset tetap hanya melalui orchestrator guarded yang ada.
- Memastikan orchestrator meneruskan satu target yang sudah divalidasi ke seluruh worker.
- Mempertahankan nama sheet, header, urutan kolom, formula, proteksi, format bisnis, dan perilaku setup yang sudah ada.

**Syarat:** call graph semua sepuluh helper, `ensureAuditLogSheet_`, `bukaAtauSetupSheetUsers`, dan `resetTotalDenganKonfirmasi` harus diuji untuk memastikan tidak ada worker yang memerlukan fallback. Jangan menambah nested lock.

### Phase C — emergency/admin reset dan reset operasional

**File:** `Api.gs`, dan `Code.gs` hanya untuk helper reset operasional yang ditetapkan.

**Kandidat fungsi:**
- `resetPasswordAdminDarurat`
- `jalankanResetAdminDarurat` (hanya jika diputuskan untuk mempertahankan atau menghapus runner)
- `resetSemuaDataOperasional_`

**Diizinkan secara kondisional:**
- Menjalankan staging target validation sebelum USERS/session/cache/audit mutation.
- Memvalidasi Spreadsheet target eksplisit pada helper reset operasional dan menghapus fallback untuk destructive use.
- Mempertahankan password policy, revoke semantics, audit fields, backup-before-reset, dan pending-T4 safety gate.
- Menghapus empty runner hanya jika ada persetujuan terpisah; bukan prasyarat guard.

### Phase D — non-payment domain mutators

**File:** `Code.gs`

**Kandidat fungsi:**
- `setUserOffline`
- `sinkronkanStatusPelanggan`
- `catatMeterPelanggan`
- `revisiMeterPelanggan`
- `batalCatatMeter`
- `rekonsiliasiKas`
- `eksekusiTutupPeriode`
- `bersihkanFotoArsipLama_`

**Diizinkan secara kondisional:**
- Validasi target staging pada fungsi yang benar-benar melakukan mutasi.
- Untuk helper yang menerima Spreadsheet, validasi objek target itu sendiri.
- Untuk fungsi yang memakai active spreadsheet, ambil dan validasi target sekali di awal sebelum read/write.
- Untuk Drive cleanup, validasi spreadsheet dan Drive file/folder ownership.
- Pertahankan seluruh caller menu/API dan lock ownership; jangan menambahkan lock baru.

**Gate khusus:** `eksekusiTutupPeriode` harus tetap dapat dipanggil dari menu dan API tanpa nested lock. `bersihkanFotoArsipLama_` harus mempertahankan lock internalnya.

### Phase E — API worker invocation provenance

**File:** `Api.gs`

**Kandidat fungsi:** daftar API workers pada Bagian 2.

**Diizinkan secara kondisional:**
- Menetapkan pola internal yang memastikan worker hanya menerima konteks pemanggilan setelah token dan role divalidasi server-side.
- Mengganti ketergantungan pada session object caller-supplied jika diperlukan, dengan perubahan terbatas dan backward-compatible pada route yang dipetakan.
- Menambahkan staging target validation pada boundary mutasi yang belum terlindungi.

**Gate:** phase ini memerlukan audit route/action-to-role lengkap dan test semua role/action. Jangan mengubah format request/response, role policy, auth/session storage, atau offline queue sebagai bagian patch kecil ini. Jika kontrak worker tidak dapat diamankan tanpa refactor auth, keluarkan Phase E dari patch dan buat keputusan desain terpisah.

## 5. Exclusions yang tegas

Tidak termasuk allowlist:

- `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, seluruh helper T4 journal/recovery, dan payment lifecycle.
- T3-02 replace-master selain yang sudah ada pada PR; tidak memperluas algoritme rollback.
- Schema Google Sheets, header/kolom, urutan sheet, dan struktur arsip.
- Kalkulasi tagihan, tarif, saldo, tunggakan, pembulatan, atau formula.
- Auth/session redesign, password hashing, login rate-limit, dan role normalization.
- Offline queue, IndexedDB, retry identity, canonical fingerprint integration.
- Frontend React, PWA, Cloudflare, domain production.
- Migrasi data, provisioning resource, Script Properties, Cache, Drive folder creation/move/delete.
- Trigger creation/deletion, Apps Script deployment, production GAS/Sheets/Drive.
- File lain yang tidak tercantum di allowlist final yang disetujui.

**T4 tetap BLOCKED dan dikecualikan.** Payment functions tidak boleh tersentuh hanya karena tabel domain mutators memuat beberapa operasi transaksi.

## 6. Runtime evidence gate — wajib sebelum patch atau mutative test

Sebelum implementasi dan terutama sebelum uji mutatif, pemilik harus mengumpulkan bukti dari project Apps Script staging yang sebenarnya:

1. **Project identity:** Apps Script project ID dan akun/owner yang mengelolanya.
2. **Deployment parity:** deployment ID, deployed version, serta bukti source aktif cocok dengan branch/commit yang hendak diuji. Branch Git saja tidak cukup.
3. **Spreadsheet identity:** ID spreadsheet staging aktual cocok dengan `AMS_EXPECTED_SPREADSHEET_ID`; pastikan bukan production.
4. **Drive isolation:** ID root/photo/backup/snapshot aktual, parent relationship, sharing/ownership, dan bukti tidak menunjuk folder production.
5. **Script Properties:** nilai environment dan ID diperiksa secara read-only; jangan menyalin nilai sensitif ke repo atau chat publik.
6. **Triggers:** daftar installable triggers, handler, owner, dan project; repository tidak dapat membuktikan konfigurasi ini.
7. **Disposable test target:** siapkan salinan staging yang terisolasi untuk menguji helper setup/reset dan failure paths tanpa data operasional penting.
8. **Recovery plan:** backup yang diverifikasi dan prosedur restore yang telah diuji sebelum menjalankan force-reset atau operasi Drive delete.
9. **Allowlist final:** konfirmasi file/fungsi yang benar-benar akan diedit, satu per satu, setelah bukti di atas tersedia.

Jika salah satu identitas resource tidak dapat diverifikasi, berhenti. Jangan menjalankan fungsi untuk “mencoba” apakah staging guard bekerja.

## 7. Test/acceptance matrix untuk tahap berikutnya

| Test | Cara validasi yang diperlukan | Kriteria lulus |
|---|---|---|
| Wrong spreadsheet ID | Unit/stub test validator dan disposable GAS project | Ditolak sebelum operasi sheet pertama |
| Missing/invalid staging properties | Isolated GAS project | Fail closed; tidak ada write |
| Explicit non-staging Spreadsheet argument | Disposable spreadsheet terpisah | Ditolak; target tidak berubah |
| Setup helper tanpa target | Static/runtime test | Ditolak tanpa fallback active spreadsheet |
| Individual helper `forceReset=true` | Disposable fixture dengan sentinel values | Ditolak; sentinel tetap identik |
| Guarded normal setup | Disposable staging fixture | Perilaku setup tetap sesuai baseline |
| Emergency password reset on wrong target | Isolated project/target | Ditolak sebelum USERS/cache/session mutation |
| Domain mutator direct-run wrong target | Per-function disposable fixtures | Ditolak sebelum sheet/Drive mutation |
| Menu/API existing caller | Integration tests | Kontrak, role, response, dan lock behavior tetap |
| Close-period caller | API + menu test | Tidak ada nested lock; target tetap staging |
| Drive archive cleanup | Disposable Drive tree | Hanya file dalam staging photo subtree yang dapat dihapus |
| Trigger inventory | Actual GAS Triggers UI | Semua trigger/owner tercatat; tidak ada target production |
| Source/deployment parity | GAS project/version evidence | Source yang diuji cocok dengan commit yang disetujui |

Static parse atau Vitest tidak menggantikan pengujian Apps Script runtime dan resource boundary. Jangan menulis hasil PASS sebelum test benar-benar dijalankan.

## 8. Bukti dan batas audit

Konsolidasi menggunakan:
- `audit/66-STAGING-GUARD-COVERAGE-AND-DIRECT-RUN-BYPASS-REVIEW.md`
- `audit/67-STAGING-GUARD-ALLOWLIST-AND-CALLER-MAP.md`
- `audit/68-GLOBAL-WRITERS-HTMLSERVICE-TRIGGER-INVENTORY.md`
- `audit/69-WRITER-HELPER-CALLER-AND-RESOURCE-BOUNDARY-MAP.md`
- `audit/70-GLOBAL-ENTRYPOINT-AND-DIRECT-EXECUTION-SURFACE-REVIEW.md`
- `audit/71-SETUP-AND-EMERGENCY-RESET-BOUNDARY-CLOSURE.md`
- `audit/72-GLOBAL-DOMAIN-MUTATOR-DIRECT-EXECUTION-REVIEW.md`
- `StagingConfig.gs`, `Setup.gs`, `Code.gs`, `Api.gs`, `Migrasi.gs`, `StagingBootstrap.gs` pada branch yang disebut di header.

Batas bukti:
- Source statis saja; tidak ada Apps Script runtime test.
- Tidak ada akses ke Script Properties, Cache, Spreadsheet, Drive, deployment, atau trigger UI.
- Tidak ada bukti project GAS aktif menggunakan source branch ini.
- Tidak ada direct-run reproduction.
- Tidak ada fault injection atau disposable resource test.
- Tidak ada source implementation dalam audit ini.

## 9. Final disposition

**HIGH:** global setup/reset, emergency admin reset, domain mutators, dan beberapa API workers dapat melewati caller-level staging/auth guard ketika dipanggil langsung.  
**HIGH:** target Spreadsheet eksplisit belum memiliki validator yang memastikan ID-nya sama dengan staging target.  
**HIGH:** Drive cleanup memerlukan validasi resource boundary terpisah.  
**UNKNOWN:** installable triggers dan deployment/source parity.  
**BLOCKED:** implementasi dan runtime mutatif sampai runtime evidence gate dipenuhi dan allowlist final disetujui.

PR #16 harus tetap **Draft / Open / Unmerged**. Dokumen ini tidak memberi izin merge, deploy, menjalankan fungsi GAS, atau mengubah resource staging/production.
