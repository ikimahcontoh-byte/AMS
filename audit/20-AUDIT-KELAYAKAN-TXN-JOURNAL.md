# Audit Kelayakan TXN_JOURNAL — AMS Wave 1B

## 1. Identitas pemeriksaan

| Item | Keterangan |
|---|---|
| Repository | `ikimahcontoh-byte/AMS` |
| Branch acuan | `main` |
| Commit source yang diperiksa | `614b5d7646bce98baf4a2dd9969a4cc153980a98` |
| Dokumen rencana | `audit/19-RENCANA-TEKNIS-WAVE-1B.md` |
| Temuan pembanding | `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md` |
| Tanggal | 25 Desember 2026 |
| Mode | **STRICT READ-ONLY untuk aplikasi, Sheets, Drive, dan deployment** |
| Hasil | Analisis statis source dan dokumen; laporan ini satu-satunya file baru |

Dokumen #19 menyebut SHA source `f78a42a6a1afa2d330482def0c03de60fc6a4546`. Branch `main` yang diperiksa saat audit berada pada SHA `614b5d7646bce98baf4a2dd9969a4cc153980a98`. Perbandingan menunjukkan file aplikasi yang disebut dalam dokumen #19 tetap identik dengan SHA `f78a42a...`; perubahan di antara keduanya adalah dokumen rencana/audit. Identitas acuan laporan ini tetap SHA `614b5d...`, yaitu commit `main` yang benar-benar diperiksa.

## 2. Ruang lingkup dan keterbatasan

Audit menilai apakah rancangan jurnal transaksi cocok dengan arsitektur GAS/Google Sheets yang tampak di repository, menguji koherensi usulan status/recovery secara konseptual, menelusuri entry point yang diminta, dan menetapkan batas rekonsiliasi read-only.

Tidak ada akses ke spreadsheet, Drive, deployment, data pelanggan, atau runtime Apps Script. Tidak ada fungsi aplikasi yang dijalankan, tidak ada perubahan eksternal, dan tidak ada klaim runtime/staging test. Kesimpulan mengenai kegagalan parsial berasal dari urutan operasi pada source, bukan bukti bahwa data produksi saat ini rusak. Kuota layanan Google dapat berubah dan harus diverifikasi ulang terhadap dokumentasi resmi serta akun/deployment sasaran sebelum implementasi.

## 3. Peta arsitektur penyimpanan saat ini

### Akses data dan sinkronisasi

- Kode GAS mengakses workbook terikat melalui `SpreadsheetApp.getActiveSpreadsheet()` dan mengambil sheet berdasarkan nama. Backup/arsip tertentu memakai `DriveApp` (`makeCopy`, pembacaan file backup, penghapusan/trashed foto). Tidak ditemukan koneksi database transaksional lain.
- `doPost` memvalidasi sesi lebih dahulu, kemudian memakai `LockService.getScriptLock().waitLock(25000)` untuk dispatcher API. Beberapa menu Google Sheets memperoleh ScriptLock sendiri dengan `tryLock` 10 detik; setup memakai 25 detik. Fungsi bisnis yang dipanggil menu/API tidak selalu memiliki lock internal.
- Sebagian endpoint baca (`getVersion`, `getPhoto`, `getAuditLogs`, `getAllData`, `getUsers`, `getArchivedReports`, `getTransactions`) dilayani sebelum lock utama. Karena itu ScriptLock bukan pengunci pembaca global.
- ScriptLock menserialkan pemanggil dalam proyek Apps Script yang sama bila semua jalur memakai lock tersebut. Ia bukan transaksi lintas sheet, tidak membatalkan write yang sudah terjadi, dan tidak melindungi edit manual, script/proyek lain, atau integrasi lain yang tidak mengambil lock yang sama. Write yang sudah dikirim dapat tetap berlaku bila eksekusi berikutnya timeout/terhenti.
- Pola data mencakup `getDataRange().getValues()` untuk membaca tabel, `setValue`/`setValues`, `appendRow`, `clearContent`, perubahan formula/status, kemudian `SpreadsheetApp.flush()` pada beberapa jalur. Tidak ada transaksi ACID atau commit lintas-sheet yang terlihat. `flush()` mengirim perubahan SpreadsheetApp yang tertunda; ia bukan rollback atau jaminan atomisitas lintas sheet.
- Write/read-back bukan pola seragam. Contohnya, `catatMeterPelanggan` memeriksa hasil kalkulasi baris tertentu, sedangkan pembayaran/revisi/pembatalan dan replace-master tidak melakukan verifikasi read-back penuh atas semua target setelah flush.
- API mengeluarkan `requestId = Utilities.getUuid()` per pemanggilan untuk korelasi `AUDIT_LOG`. ID itu bukan operation ID dari pemanggil dan berubah pada retry.
- `PropertiesService.getScriptProperties()` dipakai untuk data sesi dan versi data, bukan snapshot/riwayat transaksi. `CacheService` dipakai antara lain untuk cache sesi dan idempotensi revisi sementara; cache bukan bukti commit.
- `AUDIT_LOG` ditulis setelah operasi bisnis oleh `tulisAudit_`. Penulisan audit menangkap error, mengembalikan `false`, dan tidak membatalkan operasi bisnis. Sheet ini adalah log audit pasca-aksi, **bukan** write-ahead journal.
- `Setup.gs` membuat/memformat sheet bisnis, `USERS`, `AUDIT_LOG`, dan `PENGAJUAN_REVISI`; `Migrasi.gs` memigrasikan header/setting dan `AUDIT_LOG`. Tidak ada sheet atau skema `TXN_JOURNAL`, mekanisme lifecycle jurnal, atau handler pemulihan transaksi yang ditemukan. Backup Drive untuk operasi tertentu adalah salinan keselamatan, bukan recovery otomatis.
- Proteksi sheet yang digunakan di setup `AUDIT_LOG` bersifat `setWarningOnly(true)`. Proteksi ini memberi peringatan, bukan kontrol yang mencegah editor mengubah/menghapus isi atau sheet.

### Batas operasi yang relevan

Google Sheets memiliki batas ukuran workbook (batas publik yang umum adalah 10 juta sel) dan batas isi sel; GAS juga memiliki batas durasi eksekusi, kuota layanan, dan batas ukuran/operasi PropertiesService. Batas GAS umum mencakup durasi maksimum per eksekusi sekitar enam menit, tetapi angka dan kuota bergantung layanan/jenis akun dan dapat berubah. Snapshot besar, scan jurnal penuh, banyak `setValue`, dan restore multi-sheet dapat gagal karena ukuran, waktu, atau kuota sebelum seluruh pekerjaan selesai. Semua batas aktual perlu dihitung dari data staging dan dokumentasi kuota saat implementasi; jangan mengandalkan batas teoretis sebagai kapasitas aman.

## 4. Hasil pemeriksaan TXN_JOURNAL

### Penilaian kelayakan

**Sheet `TXN_JOURNAL` layak secara bersyarat sebagai ledger operasional untuk mendeteksi intent, menyimpan status, dan mengarahkan recovery di dalam arsitektur GAS yang ada. Sheet tersebut tidak layak diperlakukan sebagai transaksi ACID atau jaminan durability mutlak.** Jika kriteria produk menuntut exactly-once/atomic commit dengan jaminan kehilangan acknowledged write = nol, tidak satu pun dari Sheet, PropertiesService, atau DriveApp saja dapat membuktikan kriteria itu; diperlukan storage transaksional eksternal dan perubahan arsitektur.

Sheet khusus memiliki kelebihan berupa penyimpanan persisten yang dapat dibaca/diinspeksi, kapasitas lebih sesuai untuk catatan terstruktur daripada PropertiesService, dan tetap berada dekat dengan workbook yang dimutasi. Namun satu row per operasi, snapshot JSON di satu sel, dan penulisan status tetap tunduk pada batas sel, quota, timeout, kesalahan edit/penghapusan, serta tidak adanya constraint unik atau transaksi atomik. Update row `PREPARED` dengan `setValues`, `flush()`, lalu read-back adalah pemeriksaan penting terhadap nilai yang terlihat; ia tidak membuktikan adanya commit atomik antara journal dan data bisnis, menjamin ketahanan pada setiap jenis gangguan layanan, atau menghilangkan kemungkinan status ambigu bila read-back/update terminal gagal.

`PREPARED` dapat berfungsi sebagai write-ahead record **hanya jika** semua data yang dibutuhkan untuk pemulihan (operation ID, fingerprint, before/after, daftar target, versi skema, dan referensi snapshot bila ada) lengkap, ditulis sebelum efek bisnis, di-flush, dibaca ulang, lalu divalidasi byte/field demi field di bawah lock. Jika write PREPARED, flush, read-back, integritas/checksum, atau kapasitas gagal, jalur bisnis harus berhenti. Meski demikian, read-back mengonfirmasi isi yang teramati, bukan garansi durability/atomicity yang tidak diberikan GAS/Sheets.

### Integritas, duplikasi, kapasitas, dan proteksi

- Sheet tidak menyediakan unique key untuk operation ID. Pengecekan unik harus dilakukan di bawah lock yang sama, seluruh duplikasi harus dianggap korup (bukan memilih row pertama), dan key harus terikat pada fingerprint payload. Key yang sama dengan payload berbeda adalah konflik.
- Scan seluruh journal per request akan semakin lambat. Perlu batas jumlah record aktif, indeks yang dapat diverifikasi, batas ukuran snapshot, strategi arsip/retensi, dan kapasitas cadangan untuk merekam status error/terminal. Jangan menghapus record aktif atau satu-satunya bukti recovery. Arsip pun harus tetap dapat ditelusuri dan integritasnya dapat diverifikasi.
- `TXN_JOURNAL` memerlukan persetujuan pemilik repository dan pemilik spreadsheet karena ini perubahan schema/operasi data. Proteksi hak akses, pemilik, editor, dan jalur setup harus ditentukan. Proteksi warning-only tidak cukup untuk mencegah perubahan manusia; proteksi restriktif juga tidak mencegah pemilik/skrip berotorisasi mengubah atau menghapusnya.
- Nama sheet hilang, header/schema berubah, row terpotong, JSON tidak parse, checksum/fingerprint mismatch, ID duplikat, atau data snapshot tidak lengkap harus dideteksi saat startup/preflight dan menghasilkan fail-closed/`MANUAL_REVIEW`, bukan membuat jurnal baru lalu menganggap operasi bersih.
- `Setup.gs`/`Migrasi.gs` tidak boleh membuat atau mereset jurnal secara implisit sebelum persetujuan. Setup ulang/reset dan pembersihan backup/jurnal harus memiliki aturan eksplisit; persetujuan sheet saja tidak membuktikan implementasi setup aman.

### Posisi alternatif storage

| Opsi | Kelebihan | Kekurangan dan risiko | Kesimpulan |
|---|---|---|---|
| **A. Sheet `TXN_JOURNAL` khusus** | Record persisten, mudah diaudit manusia, bisa menyimpan state dan metadata operasi; berada dalam sistem yang sama dan dapat diakses dengan SpreadsheetApp. Lock proyek bisa dipakai bersama untuk operasi pada project ini. | Tidak ada unique constraint, ACID lintas sheet, atau proteksi dari edit/penghapusan admin. Berbagi batas workbook/sel, kuota dan durasi GAS. Snapshot besar memperlambat scan dan restore. Read-back/flush bukan bukti atomic durability. | **Pilihan utama bersyarat** untuk status/indeks dan snapshot kecil yang dibatasi, bila owner menerima batasan. |
| **B. PropertiesService** | Sederhana untuk metadata kecil, key-value, dan konfigurasi tingkat script/user; API sudah dipakai aplikasi. | Batas nilai/store kecil (PropertiesService mempublikasikan limit ukuran per property dan total store; antara lain ukuran nilai sekitar 9 KB dan store sekitar 500 KB pada batas yang umum didokumentasikan). Tidak cocok untuk snapshot multi-sheet. Tidak ada compare-and-swap/transaksi; tetap perlu lock, read-back, dan penanganan quota. Data dapat salah dihapus/ditimpa dan indeks fragmentasi rentan. | **Tidak layak sebagai satu-satunya journal**. Masuk akal hanya untuk pointer kecil/metadata non-authoritative, bukan status commit atau before-image lengkap. |
| **C. File Drive sebagai journal** | Dapat menyimpan snapshot/record JSON lebih besar daripada satu sel; file per operasi/transisi dapat dibuat immutable dan diberi hash; backup file berada di Drive. | `DriveApp` file create/update dan SpreadsheetApp tetap bukan satu transaksi. Pencarian nama bukan unique; dua file untuk ID sama dapat terbentuk. Update file/manifest dan read-back dapat gagal/ambigu; butuh indeks, lock, izin, retensi, dan penanganan orphan. Restore Drive ke sheet tetap multi-step. Risiko file dihapus/akses berubah juga ada. | **Cocok sebagai blob snapshot immutable** jika ukuran melampaui journal sheet, bukan otomatis pengganti ledger status/indeks. |
| **D. Kombinasi Sheet ledger + Drive snapshot** | Ledger menyimpan ID unik secara terkoordinasi (di bawah ScriptLock), state, fingerprint, checksum, dan pointer; Drive menyimpan snapshot besar per operasi. Memisahkan metadata kecil dan payload besar. | Dua penyimpanan menambah urutan kegagalan: file dapat orphan, pointer dapat belum tersimpan, read-back salah satu gagal. Tidak ada commit atomik gabungan. Wajib upload & verifikasi snapshot dulu, tulis/read-back PREPARED berisi ID/hash/file reference berikutnya, baru mutasi bisnis. Semua error sebelum PREPARED berarti tidak ada mutasi bisnis; orphan snapshot dibersihkan terpisah dan aman. | **Opsi paling masuk akal bila snapshot besar**, tetapi lebih kompleks dan bukan atomic. Gunakan hanya jika pengukuran staging membuktikan perlu. |

PropertiesService dan Drive belum terbukti menjadi pilihan yang lebih aman hanya karena berbeda dari Sheets. Di luar opsi tersebut, database dengan transaksi/constraint (mis. layanan database transaksional) lebih cocok untuk jaminan ACID, tetapi bukan perubahan minimal dan berada di luar arsitektur/ruang Wave 1B sekarang.

## 5. Analisis recovery dan failure mode

Prinsip umum: recovery hanya boleh menulis nilai target absolut dari journal tepercaya, tidak mengulang delta/refund aditif. Bandingkan setiap target saat ini dengan before-image dan after-image yang tervalidasi. Nilai yang cocok dengan neither (atau konflik edit eksternal) tidak boleh ditimpa otomatis. Status recovery harus idempoten, dan tidak boleh membuat operation ID baru.

| Simulasi | Respons aman |
|---|---|
| `PREPARED` terverifikasi, proses berhenti sebelum side effect | Bandingkan target dengan before-image. Jika semuanya masih before dan tidak ada efek bisnis eksternal, hentikan operasi sebagai gagal/`RECOVERED` tanpa mutasi bisnis. Jangan menjalankan apply otomatis hanya karena status PREPARED tertinggal. Jika ada target berubah, perlu klasifikasi; konflik menjadi `MANUAL_REVIEW`. |
| Penulisan bisnis gagal sebagian | Hentikan semua write berikutnya. Dengan journal/snapshot lengkap dan data cocok hanya pada before/after yang diperkirakan, pulihkan ke before-state (khusus replace-master seluruh SETTING, DATA PELANGGAN, INPUT METER dan referensi terkait), lalu read-back seluruh invariant. Jika snapshot rusak, target tak cocok, atau restore gagal: `MANUAL_REVIEW`. Foto lama tidak boleh dihapus sebelum commit; foto baru yang sudah terunggah perlu dicatat sebagai orphan/cleanup tertunda, tidak dihapus sebelum referensi diperiksa. |
| Update status `APPLYING` atau `VERIFYING` gagal | Hasil status menjadi tidak pasti. Baca ulang journal di bawah lock dan validasi integritas. Jika journal tidak bisa dipercaya/dibaca, jangan menulis data bisnis; `MANUAL_REVIEW`. Jika record tepercaya, klasifikasikan semua target by before/after dan lakukan recovery yang disetujui. Kegagalan update status tidak mengizinkan tahap bisnis berikutnya. |
| `COMMITTED` gagal ditulis atau diverifikasi | Jangan mengembalikan sukses. Jika seluruh target after-state terverifikasi dan journal tetap tepercaya, boleh mencoba hanya memperbarui/memverifikasi terminal status tanpa mengulang efek bisnis. Jika terminal write/read-back tetap gagal, laporkan status tidak pasti/`MANUAL_REVIEW`; jangan mengirim operasi baru atau menggandakan transaksi/refund. |
| Snapshot lama rusak/tidak lengkap | **Tidak aman untuk restore otomatis.** Jangan menebak nilai hilang, memakai backup lain tanpa validasi, atau memulihkan sebagian lalu menyatakan selesai. Bekukan operasi terkait, pertahankan file/record yang tersedia, dan `MANUAL_REVIEW`. |
| Journal tidak dapat dibaca | Fail-closed: jangan memulai operasi baru yang bertentangan, jangan memperbaiki/menulis ke bisnis, jangan menghapus/mereset jurnal. Pulihkan keterbacaan secara manual dari bukti/backup dan audit. Tidak ada otomatisasi aman tanpa sumber intent/snapshot yang dapat dipercaya. |
| Dua operasi berjalan bersamaan | Semua entry point harus mengambil ScriptLock yang sama, mengecek duplicate operation ID/fingerprint dan membaca ulang state bisnis di bawah lock sebelum PREPARED. ID sama/payload sama mengembalikan status operasi terdahulu; ID sama/payload berbeda konflik. Operasi berbeda atas saldo/entitas yang sama diserialkan. Lock timeout berarti tanpa side effect baru. Edit eksternal tetap dapat menyebabkan konflik/manual. |
| Recovery dijalankan berulang kali | Untuk setiap tahapan, tulis target absolut dan verifikasi; terminal `COMMITTED`/`RECOVERED` tidak diproses ulang. Refund tidak boleh `saldo + jumlah` kedua kali; pembersihan foto harus berdasarkan referensi terverifikasi dan dapat diulang tanpa menghapus file yang masih dipakai. `MANUAL_REVIEW` bersifat sticky sampai keputusan manual tercatat. |

Safe auto-restore hanya terbatas pada journal lengkap/utuh, snapshot before-image terverifikasi, target yang masih cocok dengan before/after yang diharapkan, tidak ada edit pihak luar, dan restore serta read-back semua invariant berhasil. Selain kondisi tersebut, hasilnya wajib `MANUAL_REVIEW`.

## 6. Analisis identitas operasi dan entry point

| Jalur | Identitas saat ini | Penilaian untuk retry/re-entry |
|---|---|---|
| **replace-master** (`SyncModal.tsx`/`App.tsx` → `syncAllData` → `sinkronkanSemuaDataDariApp`) | Payload berisi mode, frasa konfirmasi, data dan kadang `expectedDataVersion`; tidak membawa operation ID. `doPost` membuat requestId audit baru tiap request. | Tidak stabil sebagai identitas operasi. Klik ulang setelah timeout bisa menjalankan operasi baru. Versi data membantu mencegah stale write, bukan deduplikasi atau resume transaksi yang sama. |
| **Pembayaran API normal** (`processPayment`) | Frontend membuat `noTransaksi` dari tanggal/waktu + random ID sebelum kirim. Payload antrian menyimpan nomor ini; offline retry mengirim payload yang sama dengan `offlineQueued: true`. | `noTransaksi` cukup stabil untuk retry pada item queue yang sama. Namun server hanya mencari ID di RIWAYAT dan tidak membandingkan fingerprint lengkap payload; pemakaian ID sama dengan payload berbeda tidak selalu ditolak. |
| **Pembayaran menu Google Sheets** (`dialogPembayaran`) | Memanggil `prosesPembayaran` tanpa `requestedNoTransaksi`; server membuat nomor baru dari timestamp + UUID saat eksekusi. | Tidak stabil saat klik ulang; setelah write berhasil tetapi dialog/response hilang, klik berikutnya bisa membuat transaksi dan saldo baru. Harus punya operation ID yang dibuat/persisten sebelum mutasi dan mekanisme resume/block pending. |
| **Revisi pembayaran API** (`revisePayment`) | Frontend membuat `actionId` acak saat `executeRevisePayment`; payload queue dapat menyimpan ID untuk retry item tersebut. Backend memakai CacheService TTL 6 jam dan penanda `[id:...]` di CATATAN RIWAYAT. | Lebih baik untuk retry antrean yang sama, tetapi klik ulang UI membangkitkan ID lain. Cache hit mengembalikan sukses tanpa cek fingerprint; persistent note hanya menandai key, bukan payload target. Tidak cukup untuk konflik key/payload atau partial-write recovery. |
| **Pembatalan pembayaran API** (`cancelPayment`) | Request membawa `noTransaksi`, alasan dan izin periode; tidak ada `actionId`. Backend mengenali pembatalan hanya setelah metode RIWAYAT menjadi `DIBATALKAN`. | ID transaksi mengidentifikasi objek, bukan request cancel. Pengulangan setelah status batal lengkap idempoten, tetapi partial write sebelum penanda RIWAYAT memungkinkan refund saldo berulang. |
| **Menu revisi/pembatalan pembayaran** (`dialogRevisiPembayaran`) | Menu yang ada saat ini meminta no transaksi dan alasan, lalu secara langsung memanggil `batalkanPembayaran`; tidak membuat identitas operasi. Tidak ditemukan jalur menu Sheets terpisah untuk revisi nominal. | Klik ulang menggunakan objek sama tetapi tidak memiliki state/recovery key; aman hanya bila status pembatalan sudah tertulis sempurna. Harus diarahkan ke handler jurnal bersama, bukan fungsi mutasi langsung. |
| **Input meter API** (`saveMeter`) | Menggunakan ID pelanggan dan meter baru; tidak ada operation ID. Identitas actor diambil dari session. | Retry nilai sama mendapat respons `alreadyProcessed` bila meter sudah tersimpan, sehingga mencegah sebagian duplikasi sederhana. Itu bukan jurnal operasi dan tidak membuktikan seluruh saldo/status/foto terkait selesai. Nilai berbeda setelah timeout akan ditolak sebagai sudah diinput; perlu status/pemeriksaan tertunda. |
| **Input meter menu** (`dialogInputMeter`) | Mengunci ScriptLock lalu memanggil `catatMeterPelanggan` tanpa operation ID. | Nilai meter sama dapat dikenali sebagai already processed, tetapi klik ulang tidak dapat dibedakan dari operasi baru/ulang dan tidak menuntaskan recovery state parsial. |
| **Retry offline** (`offlineSync.ts`) | Antrian mempertahankan payload dan item id; pembayaran membawa `noTransaksi` yang dibuat sebelum enqueue. | Identitas pembayaran stabil selama item queue yang sama bertahan. Untuk cancel/revise, retry item mempertahankan payload `actionId` jika ada, tetapi actionId cancel tidak dikirim dan klik ulang membuat logical action baru. Keberhasilan server yang ambigu tidak boleh membuat item baru. |

### Kontrak identitas yang disarankan

Operation ID harus dibuat sekali sebelum side effect, disimpan durable bersama fingerprint payload dan status, dan diteruskan tanpa perubahan oleh API, offline retry, menu, dan recovery. ID sama + fingerprint sama berarti kembali ke operasi/status yang sama; ID sama + fingerprint berbeda berarti conflict. Pembatalan/refund memakai key bisnis `noTransaksi` yang dibatasi untuk satu refund, dengan operation ID yang juga mengikat alasan/aktor/target.

Menu Sheets membutuhkan UI/flow yang dapat menemukan operasi tertunda berdasarkan operation ID/fingerprint tersimpan. Untuk mencegah klik ulang menjadi transaksi baru, jika ada operasi tertunda pada entitas/fingerprint terkait, menu harus menawarkan resume/status atau berhenti; hanya setelah operasi lama terminal dan operator secara eksplisit memilih “operasi baru” boleh dibuat key baru. Mengandalkan hanya gabungan pelanggan+nominal tidak cukup karena transaksi sah yang berbeda dapat memiliki data identik. Penciptaan key di dalam setiap pemanggilan menu tanpa pencarian pending tidak menyelesaikan duplikasi.

`noTransaksi`, `actionId`, fingerprint, dan status perlu konsisten di semua entry point; fingerprint harus meliputi parameter yang relevan (aksi, target, nilai/nominal, periode, metode, serta atribut bisnis), bukan actor/timestamp yang boleh berubah pada retry. Pengecekan wajib dilakukan di bawah lock sebelum PREPARED.

## 7. Analisis rekonsiliasi read-only

Source saat ini menyediakan `rekonsiliasiKas`/menu “Rekonsiliasi Kas Otomatis”, tetapi itu **bukan** rekonsiliasi read-only: fungsi tersebut menambahkan baris penyesuaian ke `RIWAYAT PEMBAYARAN`, memastikan mirror pada `PEMBAYARAN`, dan melakukan flush. API `reconcileCash` juga tercantum sebagai write action, sehingga dapat menaikkan data version/membersihkan cache dan menulis audit. Jangan menjalankan menu/API/fungsi tersebut untuk audit jurnal atau membandingkan transaksi.

Rekonsiliasi yang benar-benar read-only harus dibuat/dioperasikan sebagai pembaca murni terpisah:

1. Baca nilai/display/formula yang diperlukan dari `RIWAYAT PEMBAYARAN`, `PEMBAYARAN`, journal (jika kelak ada), serta metadata key/row. Buat indeks dan klasifikasi di memori saja: cocok; hanya RIWAYAT; hanya PEMBAYARAN; ID sama tetapi nilai/status/tanggal berbeda; ID duplikat; provenance/keabsahan tidak terbukti.
2. Keluaran hanya laporan/response yang tidak ditulis ke sheet, PropertiesService, CacheService, atau Drive. Jangan memanggil helper `ensure...`, fungsi repair/recovery, sync, pembayaran, cancel, reconcileCash, `tulisAudit_`, `clearAllDataCache_`, `naikkanDataVersion_`, ataupun fungsi yang melakukan sinkronisasi otomatis.
3. Jangan membaca foto melalui helper yang mungkin menyentuh cache/Drive; untuk pemeriksaan transaksi cukup laporkan nilai referensi foto yang tersimpan bila perlu, tanpa mengubah, memindah, menghapus, atau membuat file. Tidak ada pemanggilan `hapusFotoMeterDrive_`, `DriveApp` mutatif, `setTrashed`, atau cleanup selama rekonsiliasi.
4. Hindari wrapper API yang memasukkan aksi ke `writeActions`/`auditActions`. Gunakan endpoint/menu report baru yang hanya melakukan read; jangan memakai “rekonsiliasi kas” yang ada. Jangan mengubah saldo pelanggan, INPUT METER, RIWAYAT, PEMBAYARAN, versi cache, atau status journal.
5. Untuk bukti uji di staging, hitung checksum/snapshot nilai/formula serta row count seluruh sheet terdampak sebelum dan sesudah, dan inventaris ID/referensi foto. Harus identik. Ini prosedur tes staging, bukan tes yang dijalankan pada audit ini.

Lock pembaca dapat dipakai untuk menghindari membaca di tengah operasi Apps Script yang patuh pada lock, tetapi tidak memberi snapshot konsisten terhadap editor/proyek eksternal. Bila data berubah selama pembacaan atau versi berubah, batalkan laporan dan ulangi pembacaan; jangan “memperbaiki” hasil dengan write.

## 8. Risiko dan temuan

| ID | Risiko | Tingkat | Bukti / konsekuensi |
|---|---|---|---|
| J-01 | Tidak ada journal/recovery transaksi saat ini | Tinggi | Kegagalan setelah sebagian write tidak memiliki state machine terpusat atau restore otomatis. Backup Drive bukan rollback. |
| J-02 | Status durability PREPARED tidak dapat disamakan dengan ACID | Tinggi | `setValues`/flush/read-back tidak mengunci transaksi lintas-sheet dan tidak menghilangkan status ambigu saat timeout/layanan gagal. |
| J-03 | Write satu transaksi tersebar dan tidak seragam diverifikasi | Tinggi | Pembayaran menulis RIWAYAT, PEMBAYARAN, DATA PELANGGAN, INPUT METER; revisi/cancel juga arsip. Partial failure dapat divergen atau mengulang refund. |
| J-04 | Identitas menu dan aksi cancel tidak stabil/durable | Tinggi | Menu pembayaran membuat ID baru per run; cancel tidak memiliki actionId; revise memakai actionId baru per aksi UI. |
| J-05 | Kapasitas/retensi journal belum ditentukan | Tinggi sebelum implementasi | Workbook, cell, durasi, PropertiesService, Drive quotas serta snapshot belum diukur. Retensi/pembersihan backup saat ini bukan kebijakan retensi journal. |
| J-06 | Journal sheet dapat diubah/dihapus | Tinggi | Tidak ada kontrol/schema journal; perlindungan audit yang ada hanya warning-only. Hilangnya bukti mengharuskan review manual. |
| J-07 | Jalur read-only mudah salah pilih | Sedang-tinggi | “Rekonsiliasi Kas Otomatis” benar-benar menulis adjustment/mirror; label dapat disalahartikan sebagai laporan baca-saja. |
| J-08 | Retry API generik dapat ambigu | Sedang-tinggi | `doPost` mengembalikan error internal `retryable: true`; requestId audit baru tiap request, sementara beberapa jalur dapat sudah menulis data sebelum error. |
| J-09 | Eksekusi eksternal tak dikoordinasikan ScriptLock | Sedang-tinggi | Pembacaan cepat bypass lock dan edit manual/script lain tidak diserialkan. Recovery harus mendeteksi konflik dan berhenti. |

Temuan Audit #18 tentang replace-master bertahap, revisi/pembatalan multi-sheet, dan dual-write riwayat/pembayaran terkonfirmasi oleh pembacaan source pada main. Dokumen #19 sudah mengidentifikasi batas ACID dan perlunya approval journal; audit ini menambahkan penilaian bahwa storage sheet adalah solusi operasional bersyarat, bukan durability guarantee, serta menegaskan gap operation ID pada menu/cancel/payment repeat.

## 9. Rekomendasi akhir

1. **TXN_JOURNAL layak?** Layak bersyarat sebagai journal operasional berbasis state dan recovery terbatas; tidak layak bila dimaksudkan menjamin ACID/zero-loss/exactly-once. PREPARED + read-back adalah kontrol fail-closed yang berguna, tetapi bukan batas commit transaksional yang disediakan Google.
2. **Perlu sheet baru?** Jika Wave 1B diteruskan dalam arsitektur saat ini, sebuah ledger `TXN_JOURNAL` terpisah lebih tepat daripada menggunakan `AUDIT_LOG`. **Jangan membuatnya** sebelum persetujuan eksplisit pemilik repository dan pemilik spreadsheet. Rencana ini sendiri tidak memberi izin perubahan sheet.
3. **Alternatif lebih aman?** Untuk metadata/status kecil, sheet journal lebih sesuai daripada PropertiesService. Bila before-image besar, kombinasi sheet ledger + file snapshot Drive immutable dapat mengatasi batas ukuran sel, dengan prosedur dua tahap dan orphan handling. Untuk jaminan transaksi yang lebih kuat, gunakan storage database transaksional di luar pilihan yang tetap berada di GAS/Sheets; ini memerlukan desain/approval terpisah.
4. **Risiko yang tidak bisa dihilangkan:** Tidak ada atomic commit lintas Sheets/Drive, perlindungan dari writer eksternal/manual tanpa kerja sama, kuota/runtime/layanan/timeout, perubahan/penghapusan oleh owner, ketidakpastian setelah write diterima namun acknowledgment hilang, dan kemungkinan recovery sendiri gagal. Dalam kondisi tersebut `MANUAL_REVIEW` adalah hasil yang benar, bukan sukses palsu.
5. **Status rekonsiliasi:** Harus berupa report murni baca-saja. Fungsi `rekonsiliasiKas` bukan pilihan yang aman untuk audit ini.

## 10. Prasyarat sebelum implementasi Wave 1B

- Persetujuan tertulis atas pilihan store, penambahan sheet bila dipilih, perlindungan akses, retensi/arsip, prosedur backup, serta risiko durability yang diterima.
- Inventaris struktur staging yang bersih dan terisolasi: header/formula/proteksi, nilai/ID duplikat, arsip, foto, konsumen transaksi dan aturan saldo; tidak menggunakan data sensitif produksi untuk fault injection.
- Spesifikasi schema dan versioning journal; operation ID, payload fingerprint/checksum, actor, source, business keys, before/after images, status transitions, progress marker per write, snapshot reference, timestamps dan hasil recovery.
- Pengukuran payload maksimum dan frekuensi transaksi; tentukan batas hard snapshot/record/journal dan ruang cadangan status terminal sebelum PREPARED. Tetapkan retensi/arsip, audit akses, alarm kapasitas dan prosedur fail-closed.
- Bukti staging bahwa PREPARED serta setiap perubahan status dapat ditulis, di-flush, di-read-back dan divalidasi; uji journal hilang/rusak/duplikat/kapasitas penuh, timeout, snapshot tidak lengkap, dan status ambigu.
- Satu handler transaksi/recovery dan kontrak lock yang digunakan API, offline, menu, dan recovery. Hindari nested lock; semua preflight state-dependent diulang di bawah lock.
- Operation ID stabil untuk replace-master, menu pembayaran, cancel/revise, meter, dan retry offline; key sama/payload berbeda harus conflict; mencegah tindakan menu baru ketika operasi lama masih pending.
- Recovery matrix per tindakan dengan restore nilai absolut, konflik eksternal → `MANUAL_REVIEW`, terminal state idempoten, dan tidak ada auto retry transaksi dari respons ambigu.
- Rekonsiliasi historis read-only dengan klasifikasi/mapping eksplisit, membuktikan tidak ada perubahan nilai/formula/baris/saldo/foto/versi cache pada staging.
- Fault-injection untuk semua titik write/flush/read-back/status, konkurensi, retry setelah kehilangan respons, penghapusan cache, recovery berulang, rollback/restore foto, dan regresi perhitungan/autorisasi/offline queue. Unit test frontend saja tidak membuktikan perilaku GAS.
- Persetujuan allowlist implementasi dan pengujian dilakukan hanya di staging. Deployment, perubahan spreadsheet/Drive produksi, serta perubahan rumus tetap di luar audit ini.

## 11. Daftar file yang diperiksa

- `audit/19-RENCANA-TEKNIS-WAVE-1B.md`
- `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md`
- `Api.gs`
- `Code.gs`
- `Setup.gs`
- `Migrasi.gs`
- `src/App.tsx`
- `src/components/modals/SyncModal.tsx`
- `src/components/views/PembayaranView.tsx`
- `src/utils/offlineSync.ts`

## 12. Batas verifikasi dan status perubahan

Ini adalah pemeriksaan source code statis. Tidak ada runtime test GAS, spreadsheet staging/produksi, test Drive, atau deployment yang dijalankan. Status Git dan validasi laporan dicatat pada handoff pemeriksaan; tidak ada commit atau push.
