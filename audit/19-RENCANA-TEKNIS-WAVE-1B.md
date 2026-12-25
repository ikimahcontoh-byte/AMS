# Rencana Teknis Wave 1B — Integritas Master dan Transaksi

## 1. Identitas

| Item | Keterangan |
|---|---|
| Sistem | AIR Management System (AMS) v2.0.0 |
| Repository | `ikimahcontoh-byte/AMS` |
| Branch acuan | `main` |
| Commit source yang diperiksa | `9defd859dab865d8c51e6aa917c028a0728aea5f` |
| Tanggal | 25 Desember 2026 |
| Mode | Analisis dan perencanaan; tidak mengubah kode, konfigurasi, Sheets, Drive, atau deployment |
| Status rencana | Menunggu persetujuan pemilik repository sebelum implementasi |

Audit #18 mencatat source SHA `9bf22a172b1201f8575b09d0cfe615b6522028c6`. `main` yang diperiksa di rencana ini berada pada `9defd859...`; riwayat di antaranya menambahkan dokumen audit #17 dan merge dokumentasi, bukan perubahan kode aplikasi. Temuan transaksi dikonfirmasi kembali pada source `main` tersebut.

## 2. Referensi audit

Dokumen yang diminta ditemukan dan diperiksa:

- `audit/11-LAPORAN-FINAL.md`
- `audit/12-AUDIT-PASCAIMPLEMENTASI-WAVE-1.md`
- `audit/14-IMPLEMENTASI-WAVE-1A.md`
- `audit/16-IMPLEMENTASI-WAVE-1A-R1.md`
- `audit/17-AUDIT-PASCAIMPLEMENTASI-WAVE-1A-R1.md`
- `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md`

`audit/15-AUDIT-PASCAIMPLEMENTASI-WAVE-1A.md` tidak ditemukan pada `main` dan dicatat sebagai keterbatasan. Dokumen #17 dan #18 tetap memuat status serta hubungan temuan terhadap audit #15, tetapi rencana ini tidak menganggap telah membaca dokumen #15.

## 3. Ringkasan temuan

Tiga temuan berisiko tinggi berpusat pada mutasi bertahap yang melibatkan beberapa sheet atau Drive. Google Apps Script `ScriptLock` menserialkan request tulis yang melewati `doPost` dan beberapa menu sheet, tetapi bukan transaksi ACID. Lock tidak membatalkan write yang sudah terjadi saat eksekusi berhenti, tidak melindungi pembacaan cepat yang melewati lock, dan bukan rollback.

| Temuan | Bukti pada source | Dampak inti |
|---|---|---|
| T3-02 — replace-master non-atomik | `Api.gs`: `sinkronkanSemuaDataDariApp`; backup Drive dibuat, lalu SETTING, `DATA PELANGGAN`, dan `INPUT METER` ditulis/di-clear bertahap | Kegagalan di antara `clearContent()` dan `setValues()` dapat meninggalkan master kosong atau campuran data lama/baru. Backup tidak otomatis memulihkan sheet. |
| T4-01 — revisi/pembatalan non-atomik | `Code.gs`: `revisiPembayaranApi` dan `batalkanPembayaran`; pembayaran, saldo, meter, arsip, dan RIWAYAT diperbarui dalam write terpisah | Kegagalan dapat meninggalkan status dan saldo berbeda. Status RIWAYAT yang belum tersimpan memungkinkan retry pembatalan mengembalikan nominal lagi. |
| T7-01 — dual-write dapat berbeda | `Code.gs`: `prosesPembayaran`; `Api.gs`: `append-missing` pada `sinkronkanSemuaDataDariApp` | RIWAYAT dan PEMBAYARAN dapat berbeda setelah partial write; jalur retry tertentu membaca RIWAYAT yang sudah ada lalu tidak memperbaiki mirror PEMBAYARAN yang hilang. |

Data produksi tidak diperiksa dan tidak ada bukti bahwa divergensi benar-benar terjadi di spreadsheet aktif. Temuan membuktikan risiko dari urutan kode, bukan kondisi data live.

## 4. Analisis T3-02 — replace-master

### Jalur dan urutan aktual

Endpoint `syncAllData`/`syncDatabase` memanggil `sinkronkanSemuaDataDariApp` di `Api.gs` setelah autentikasi Admin. Jalur API berada di bawah `LockService.getScriptLock()` pada `doPost`. Mode `replace-master` meminta frasa konfirmasi, menolak daftar pelanggan kosong, memeriksa versi/periode bila dikirim, dan membuat salinan spreadsheet di Drive sebelum perubahan sheet.

Kode menyiapkan sebagian `cRows` dan `mRows` di memori. Penyusunan meter dapat mengunggah foto ke Drive; kegagalan pada tahap build mencoba menghapus foto baru dan keluar sebelum sheet berubah. Namun validasi belum mencakup seluruh data secara fail-closed: `Number(c.tunggakan) || 0` dapat mengubah nilai invalid menjadi nol, dan `Number(c.meterAwal) || 0` juga memberi default nol. Setelah build, kode menulis SETTING dahulu, mengosongkan isi `DATA PELANGGAN` lalu menulis baris baru, kemudian mengosongkan dan menulis `INPUT METER`. Penghapusan foto lama dilakukan setelah penulisan meter; `flush()` dilakukan pada akhir.

### Risiko dan dampak

- Backup adalah salinan pemulihan manual, bukan rollback otomatis. Backup lama juga dibersihkan sebelum operasi data dimulai.
- `clearContent()` yang berhasil tanpa `setValues()` berikutnya dapat menghilangkan isi aktif pada sheet. Kegagalan setelah penulisan pelanggan tetapi sebelum meter/settings selesai dapat menghasilkan kombinasi versi data.
- Validasi baris pelanggan/meters di memori mengurangi risiko input malformed sebelum mutasi, tetapi belum membuat mutasi antar-sheet atomik. `SETTING` dapat lebih dulu mencerminkan periode/tarif baru.
- Foto baru dapat tertinggal sebagai orphan jika eksekusi gagal setelah build; foto lama harus tetap tersedia sampai commit terverifikasi agar referensi master yang dipulihkan tetap berfungsi.
- Data pelanggan dan input meter harus diuji bersama agar ID, saldo/tunggakan, status, pembacaan meter, formula, serta referensi foto tetap konsisten. Jangan mengubah rumus atau aturan tagihan dalam Wave 1B.

### Rancangan mitigasi

1. Validasi dan normalisasi seluruh payload sebelum satu pun mutasi: ID unik/tidak kosong, tipe/rentang numerik finite, tunggakan bukan nilai invalid yang dikoersi menjadi nol, serta aturan relasi pelanggan-meter sesuai kontrak aplikasi yang sudah ada. Ketidakpastian kontrak harus diselesaikan sebelum implementasi, bukan diisi dengan asumsi.
2. Buat dan verifikasi backup sebelum mutasi; simpan referensi backup serta hash/count data lama pada jurnal transaksi. Pertahankan backup setidaknya selama masa retensi pemulihan yang disepakati.
3. Catat status `PREPARED` secara durable sebelum menulis master. Jangan menghapus foto lama sebelum semua sheet berhasil ditulis dan dibaca kembali.
4. Tulis data ke sheet, lakukan `flush()`, baca kembali nilai/baris dan verifikasi ID, jumlah baris, nilai tunggakan/status serta invariant terkait. Verifikasi format/formula yang relevan secara terpisah dari nilai hasil formula.
5. Catat `COMMITTED` hanya setelah verifikasi seluruh target. Bila ada error atau status tidak pasti, tahan operasi lanjutan dan pulihkan snapshot lama dari backup; jangan mengembalikan respons sukses.
6. Setelah commit saja, bersihkan foto lama yang tidak lagi direferensikan dengan daftar referensi yang telah diverifikasi. Kegagalan cleanup harus dilaporkan/dicatat sebagai pekerjaan tertunda, bukan membatalkan klaim data sheet yang sudah terverifikasi.

Strategi ini menyediakan pemulihan terdeteksi dan terarah, bukan jaminan bahwa semua sheet berpindah pada satu saat atomik. Bila pemilik tidak menyetujui penyimpanan jurnal durable, operasi replace-master belum memenuhi kriteria pemulihan Wave 1B.

## 5. Analisis T4-01 — revisi dan pembatalan pembayaran

### Jalur revisi aktual

`revisePayment` diproses oleh `doPost` dengan autentikasi Admin dan ScriptLock. `revisiPembayaranApi` membaca RIWAYAT, mirror PEMBAYARAN bila tersedia, saldo pelanggan, serta status periode. Kode menulis PEMBAYARAN, DATA PELANGGAN, status INPUT METER, arsip periode tertutup, lalu RIWAYAT dan melakukan `flush()`. Cache `AIR_REVPAY_<actionId>` ditulis setelah write; catatan RIWAYAT juga dapat menyimpan `[id:<actionId>]`.

Cache bersifat sementara dan bukan bukti commit durable. Jika saldo sudah berubah tetapi RIWAYAT belum diperbarui, retry dapat menghitung delta dari nilai lama RIWAYAT terhadap saldo yang telah berubah. Hasilnya berpotensi mengulang efek revisi. Jurnal catatan yang ditulis terakhir juga tidak membantu bila salah satu write sebelumnya gagal.

### Jalur pembatalan aktual

`cancelPayment` diproses oleh `doPost` dengan autentikasi Admin dan ScriptLock. Fungsi `batalkanPembayaran` lebih dahulu membaca status RIWAYAT. Bila RIWAYAT telah bertanda `DIBATALKAN`, retry menjawab `alreadyProcessed`; jika belum, ia memperbarui status PEMBAYARAN, menambahkan jumlah pembayaran ke saldo DATA PELANGGAN, memperbarui status INPUT METER, memperbarui arsip bila periode tertutup, lalu menandai RIWAYAT `DIBATALKAN` dan melakukan `flush()`.

Karena refund saldo berupa penambahan nilai saldo saat ini, kegagalan setelah penambahan tetapi sebelum status RIWAYAT tersimpan membuat retry tampak sebagai pembatalan baru dan berpotensi mengembalikan nominal untuk kedua kalinya. Tombol/menu pembatalan dari `Code.gs` memiliki jalur terpisah yang mengambil ScriptLock sendiri; seluruh entry point harus memakai kontrak lock/jurnal yang sama.

### Rancangan mitigasi

- Rekam operasi dan before/after image persis untuk RIWAYAT, PEMBAYARAN, saldo pelanggan, status meter, serta baris arsip yang benar-benar akan disentuh.
- Untuk pembatalan, hitung satu nilai saldo target absolut dari snapshot yang tervalidasi. Recovery menulis nilai target yang sama; tidak pernah mengulang operasi aritmetika `saldo saat ini + jumlah transaksi`.
- Untuk revisi, simpan nilai jumlah/sisa/status target dan delta hasil preflight pada jurnal. Retry dengan `actionId` yang sama serta payload identik mengembalikan status operasi yang sama; key sama dengan payload berbeda harus ditolak sebagai konflik.
- Persistenkan idempotensi revisi di jurnal, bukan hanya CacheService. Pembatalan satu transaksi hanya boleh memiliki satu operasi refund yang berhasil.
- Perbarui mirror, saldo, meter, dan arsip sesuai urutan yang ditentukan oleh satu recovery state machine. Jangan menganggap `flush()` atau penanda akhir RIWAYAT sendirian sebagai rollback.
- Jika state saat recovery tidak cocok dengan before-image maupun after-image (mis. ada edit manual paralel), hentikan otomatisasi, pertahankan bukti jurnal, dan minta pemeriksaan Admin. Jangan menimpa edit eksternal tanpa konfirmasi.

Perhitungan tagihan, nominal diterapkan, periode tertutup, alasan, dan hak akses Admin harus tetap mengikuti perilaku aplikasi sekarang. Wave 1B tidak mengubah formula tagihan atau aturan pembayaran.

## 6. Analisis T7-01 — konsistensi dual-write

### Sumber dan relasi data

Audit #11 menetapkan `RIWAYAT PEMBAYARAN` sebagai kandidat sumber kebenaran transaksi; API transaksi membaca RIWAYAT. Source yang diperiksa mengidentifikasi nomor transaksi pada kolom pertama sebagai penghubung antara RIWAYAT (baris hingga 12 kolom dalam jalur pembayaran) dan PEMBAYARAN (baris hingga 9 kolom). PEMBAYARAN adalah mirror/reporting dengan urutan dan cakupan kolom berbeda. Saldo pelanggan dan status meter adalah state operasional yang ikut diperbarui, bukan salinan identik seluruh event transaksi.

Pemisahan ini harus dipastikan terhadap consumer/report yang ada sebelum implementasi. Wave 1B menetapkan RIWAYAT sebagai sumber fakta transaksi untuk rekonsiliasi, tetapi tidak menghitung ulang saldo pelanggan dari seluruh RIWAYAT tanpa validasi aturan periode, tunggakan awal, koreksi, transaksi arsip, dan pemakaian pembayaran.

### Jalur tulis dan risiko

- **Pembayaran normal:** `prosesPembayaran` memeriksa `noTransaksi` pada RIWAYAT, menambahkan RIWAYAT, menambahkan PEMBAYARAN bila sheet ada, mengubah saldo pelanggan dan status INPUT METER, lalu flush. Retry dengan ID yang telah ada dapat memperbaiki saldo pada kondisi tertentu tetapi kembali lebih awal; tidak membuktikan mirror PEMBAYARAN atau meter/arsip ikut pulih.
- **Offline queue:** `src/utils/offlineSync.ts` mengirim payload pembayaran dengan `offlineQueued: true`; ID transaksi berasal dari payload dan digunakan backend sebagai `requestedNoTransaksi`. Retry mengandalkan ID tersebut. Jalur server masuk ke `prosesPembayaran`, bukan atomic transaction terpisah. Stabilitas ID membantu deduplikasi, tetapi tidak memperbaiki partial write antar-sheet.
- **Sinkronisasi offline `append-missing`:** `Api.gs` membentuk baris RIWAYAT dan PEMBAYARAN terpisah, lalu melakukan write RIWAYAT, write PEMBAYARAN, pengurangan saldo, dan pembaruan meter. Saat retry, keberadaan ID di RIWAYAT menyebabkan transaksi dilewati; bila PEMBAYARAN gagal ditulis sebelumnya, jalur ini tidak otomatis menambahkan mirror yang hilang.
- **Revisi/pembatalan:** mengubah mirror dan/atau state pelanggan/meter/arsip serta RIWAYAT melalui write terpisah sebagaimana dijelaskan pada T4-01.
- **Identitas/duplikasi:** `noTransaksi` adalah key yang terlihat pada kedua sheet. Jalur normal mengembalikan `alreadyProcessed` hanya berdasarkan kecocokan ID RIWAYAT; perlu juga memeriksa fingerprint payload agar key yang dipakai ulang untuk data berbeda ditolak.

### Rancangan mitigasi dan rekonsiliasi

- Jadikan RIWAYAT fakta canonical untuk transaksi yang sudah committed; tentukan state pending/commit melalui jurnal. Perlakukan PEMBAYARAN, saldo, meter, serta arsip sebagai projection yang harus cocok dengan hasil operasi.
- Satu transaksi memakai ID stabil; satu action revisi memakai `actionId` stabil yang sudah dibuat frontend dan dipertahankan saat offline queue retry. Cancellation diidentifikasi sebagai satu tindakan unik terhadap `noTransaksi`. Hash payload mencegah key yang sama dipakai untuk nilai berbeda.
- Jalankan reconciliation baca-saja berdasarkan ID transaksi: cari hilang/duplikat, bandingkan kolom yang dipetakan, status/nominal dan tanggal, serta laporkan ketidaksesuaian dengan row/sheet dan status jurnal. Jangan melakukan write, deduksi saldo, penghapusan, atau repair otomatis saat mode read-only.
- Repair transaksi hanya lewat recovery handler yang memakai jurnal dan snapshot; jangan menyamakan sheet secara massal atau otomatis mengubah data live berdasarkan laporan baca-saja.

## 7. Desain terpadu

### Keputusan desain

Gunakan **jurnal transaksi durable + recovery idempoten + rekonsiliasi baca-saja**, sambil mempertahankan Google Sheets dan Apps Script sebagai arsitektur aplikasi. Tidak ada asumsi bahwa Sheets menyediakan transaksi ACID lintas sheet. `LockService` tetap digunakan untuk serialisasi, tetapi jurnal menjadi bukti intent/progress dan sumber pemulihan.

`AUDIT_LOG` yang ada memiliki kolom audit umum dan `tulisAudit_` menulis setelah aksi serta menangkap kegagalan tulis. Karena itu ia bukan write-ahead journal dan tidak boleh menjadi satu-satunya sumber status transaksi.

### Persetujuan penyimpanan jurnal

Rencana durable yang paling aman memerlukan struktur journal terpisah (mis. sheet `TXN_JOURNAL`) untuk menyimpan operation ID, jenis aksi, transaction ID, payload fingerprint, status/phase, snapshot before/after yang diperlukan, backup reference, timestamp/aktor, dan hasil recovery. Penambahan sheet adalah perubahan struktur Google Sheets. **Tidak boleh dibuat atau digunakan sebelum persetujuan eksplisit pemilik repository dan pemilik spreadsheet.**

Jika persetujuan struktur tidak diberikan, jangan mengganti jurnal dengan `AUDIT_LOG` atau menganggap CacheService/PropertiesService sebagai transaksi durable tanpa validasi kapasitas, persistensi, dan recovery. Wave 1B tidak boleh dinyatakan lulus untuk operasi yang memerlukan pemulihan otomatis sampai storage yang durable dan disetujui tersedia.

### Status transaksi yang diusulkan

1. `PREPARED`: semua input tervalidasi, before/after image dan kunci idempotensi disimpan; belum ada side effect bisnis.
2. `APPLYING`: setiap tahap write dicatat dan dapat dibandingkan terhadap before/after image. Semua operasi recovery menulis nilai absolut, bukan menambahkan delta berulang.
3. `VERIFYING`: flush dan read-back memeriksa target sheet, transaksi, saldo/status dan referensi yang terdampak.
4. `COMMITTED`: semua invariant terpenuhi; respons sukses hanya boleh dikembalikan sesudah status ini tercatat.
5. `RECOVERY_REQUIRED` / `MANUAL_REVIEW`: write gagal, hasil ambigu, atau data aktual tidak cocok dengan kedua snapshot. Request duplikat tidak memulai ulang efek; recovery terkontrol atau pemeriksaan Admin diperlukan.

Tidak perlu menambah kolom status ke sheet bisnis untuk menampilkan status staging. Jurnal adalah koordinasi internal; ketidaksesuaian sementara yang terlihat dari pembaca sheet tetap harus terdeteksi dan dilaporkan.

### Lock, write-ahead record, dan idempotensi

- Pertahankan ScriptLock global untuk jalur mutasi `doPost` dan jalur menu GAS. Petakan setiap entry point; jangan menambah nested lock sebelum perilakunya diuji. Pembacaan cepat yang bypass lock tidak boleh dipakai sebagai bukti atomicity.
- Ambil lock sebelum preflight yang bergantung pada saldo/row, lalu validasi state ulang di bawah lock sebelum `PREPARED`.
- Tulis jurnal durable `PREPARED` sebelum write bisnis. Lock mencegah dua request aplikasi saling menyisipkan mutasi, sementara journal memungkinkan kelanjutan setelah eksekusi terputus.
- Pembayaran: gunakan `noTransaksi` yang sama sepanjang retry offline; cek fingerprint pelanggan, nominal, metode, periode/tanggal sesuai kontrak. Key sama/different payload adalah konflik.
- Revisi: gunakan `actionId` persisten untuk satu revisi logis; idempotensi tidak boleh bergantung pada cache 6 jam saja.
- Pembatalan: satu `noTransaksi` hanya dapat di-refund satu kali. Simpan nilai saldo target dan status target pada jurnal, bukan instruksi refund aditif.
- `write-then-verify` wajib untuk setiap sheet dan Drive side effect yang relevan. Read-back membuktikan kecocokan nilai yang teramati, bukan transaksi atomik lintas sheet.

## 8. Strategi pemulihan

1. **Deteksi:** setiap endpoint penulisan memeriksa jurnal tertunda terkait sebelum memulai aksi baru. Recovery tidak mengabaikan status `APPLYING`/`RECOVERY_REQUIRED`.
2. **Klasifikasi:** bandingkan data aktual terhadap snapshot before/after per target. Bila cocok dengan before, tahap belum diterapkan; bila cocok dengan after, tahap sudah diterapkan; bila cocok dengan keduanya tidak dapat dipastikan, jangan menebak.
3. **Pemulihan otomatis terbatas:** untuk state yang cocok dan tidak ada konflik, lanjutkan penulisan nilai after secara idempoten, verifikasi ulang seluruh invariant, lalu commit. Untuk operasi replace-master yang gagal, pilihan default adalah restore snapshot lama dari Drive dan verifikasi sheet, bukan menyatakan sukses dengan hasil parsial.
4. **Konflik/manual:** bila row berubah di luar nilai yang diharapkan, hentikan aksi terkait, jangan overwrite, simpan error dan bukti, tampilkan transaction ID, serta minta keputusan Admin.
5. **Kegagalan recovery:** tandai `MANUAL_REVIEW`; jangan menghapus jurnal/backup. Laporkan dengan jelas bahwa pemulihan belum selesai.
6. **Rekonsiliasi:** laporan baca-saja dapat dijalankan kapan pun untuk menemukan pasangan RIWAYAT/PEMBAYARAN yang hilang, duplikat ID, atau beda nilai/status. Perbaikan dilakukan terpisah melalui recovery yang disetujui, bukan oleh pemeriksaan.
7. **Audit:** catat intent, actor, request key, transisi status, hasil verifikasi, backup reference, dan tindakan recovery. `AUDIT_LOG` tetap menjadi catatan audit; jurnal operasional tidak menggantikannya.

## 9. File allowlist Wave 1B

Daftar ini untuk implementasi setelah rencana disetujui. PR rencana ini sendiri hanya boleh mengubah dokumen pada bagian 10.

### Wajib

| File | Fungsi aktual | Perubahan yang diperlukan | Risiko regresi | Pengujian wajib |
|---|---|---|---|---|
| `Api.gs` | Endpoint GAS, lock dan dispatch API, replace-master serta append-missing sinkronisasi | Preflight replace-master fail-closed, tahapan journal/recovery, write/read-back, serta repair projection append-missing berdasarkan ID transaksi tanpa menduplikasi RIWAYAT. Semua hasil partial harus eksplisit. | Perubahan sync berpengaruh pada sinkronisasi admin, offline queue, versi cache data, master/periode, foto dan laporan. Risiko menghapus/menggandakan transaksi atau mengubah master. | Skenario 1–3, 8–12; uji kedua mode sinkronisasi dan response/error contract di staging. |
| `Code.gs` | `prosesPembayaran`, revisi/pembatalan, arsip, menu sheet, audit log | Integrasi normal/offline payment, revise, cancel dengan kontrak journal, key/fingerprint, nilai target absolut, recovery dan verifikasi; selaraskan entry point menu dengan lock/handler yang sama. Pertahankan aturan bisnis. | Refund ganda, saldo salah, status/arsip berbeda, callback menu gagal, atau audit gagal. Kegagalan tidak boleh berubah menjadi sukses palsu. | Skenario 4–9 dan 11–12; injeksi kegagalan tiap write dan verifikasi audit/status. |

### Opsional atau bersyarat

| File | Kondisi perubahan | Risiko dan pengujian |
|---|---|---|
| `Setup.gs` | **Hanya jika** pemilik menyetujui sheet `TXN_JOURNAL` dan setup harus dapat membuat/menjaga sheet tersebut. Ini perubahan struktur Sheets dan tidak boleh dilakukan sebelum persetujuan. | Setup ulang tidak boleh menghapus/mereset journal; uji create, rerun setup, header/kolom, proteksi akses dan retensi di staging. |
| `src/utils/offlineSync.ts` | Jangan diubah bila payload queue yang ada mempertahankan `noTransaksi`/`actionId` stabil dan menangani respons retryable. Ubah hanya bila tes membuktikan key berubah/hilang atau status recovery tidak dapat dipertahankan di queue. | Risiko queue hilang, replay dengan ID berbeda, dead-letter keliru, atau regresi urutan FIFO; uji queue berulang, reload, offline/online dan kegagalan simpan. |
| `tests/gas/*` atau harness staging | Pilih/ditambahkan hanya bila diperlukan untuk otomasi fault injection. Repository saat ini hanya menunjukkan `src/utils/__tests__/coreLogic.test.ts`, bukan test harness GAS. | Jangan menganggap test TypeScript melindungi backend GAS; setiap harness harus menargetkan staging dan tidak punya kredensial/target produksi. |

`src/utils/appsScriptCode.ts` membaca root `Code.gs`/`Api.gs` dengan `?raw`; tidak perlu diedit untuk mendistribusikan perubahan pada file tersebut. File tersebut hanya masuk allowlist bila kontrak loader berubah, yang bukan bagian rencana saat ini.

## 10. File terlarang

Dalam Wave 1B, jangan mengubah `src/App.tsx`, `src/utils/appsScriptCode.ts`, `src/utils/offlineSync.ts` (kecuali kondisi terukur pada bagian 9), `src/types/index.ts`, `Setup.gs` (sebelum persetujuan struktur), `Migrasi.gs`, `package.json`, `bun.lock`, `vite.config.ts`, workflow CI, konfigurasi autentikasi, frontend/PWA, formula/struktur sheet bisnis, atau konfigurasi/deployment GAS.

File-file tersebut tidak dibutuhkan untuk patch minimal saat ini; perubahan di dalamnya memperluas kontrak UI, instalasi, autentikasi, perhitungan, atau deployment. Untuk PR dokumentasi ini, **semua file selain `audit/19-RENCANA-TEKNIS-WAVE-1B.md` terlarang**.

## 11. Skenario pengujian

Semua skenario wajib memakai spreadsheet staging terisolasi, akun/data uji, dan salinan backup staging. Tidak boleh menguji melalui spreadsheet atau Drive produksi. Fault injection dilakukan pada wrapper/test hook staging yang deterministik; jangan sengaja merusak data live.

| # | Skenario | Hasil yang wajib diamati |
|---|---|---|
| 1 | Replace-master berhasil | Master lama diganti dengan tepat; SETTING, pelanggan, meter, formula/status dan foto sesuai payload; semua read-back lolos; journal committed; pembayaran/riwayat tidak berubah. |
| 2 | Validasi master gagal sebelum mutasi | Payload dengan nilai tunggakan invalid/non-finite atau ID duplikat ditolak sebelum perubahan. Snapshot, setting, pelanggan, meter dan referensi foto lama tetap identik. |
| 3 | Kegagalan setelah setiap tahap penulisan | Inject kegagalan setelah backup/journal, setiap update SETTING, clear/write pelanggan, clear/write meter, archive/mirror/balance/riwayat serta flush/read-back. Tiap eksekusi berakhir pada state lengkap lama atau lengkap baru setelah recovery; tak ada respons sukses parsial. |
| 4 | Pembatalan pembayaran berhasil | Satu pembatalan menghasilkan satu status batal, satu pengembalian saldo, status meter/arsip yang tepat, mirror yang cocok dan journal committed. |
| 5 | Pembatalan diulang dengan request sama | Respons idempotent; saldo tidak berubah pada retry kedua/berikutnya, tidak ada row transaksi tambahan dan tidak ada refund kedua. |
| 6 | Revisi pembayaran berhasil | Nominal/metode/sisa/status, saldo pelanggan, meter, arsip, RIWAYAT/PEMBAYARAN konsisten; `actionId` tersimpan/committed. |
| 7 | Revisi gagal di tengah proses | Inject kegagalan di setiap tahap; retry dengan `actionId` sama menyelesaikan/menolak state yang sama tanpa menerapkan delta dua kali. Key sama dengan payload berbeda mendapat conflict. |
| 8 | Dua request transaksi bersamaan | Dua pembayaran berbeda untuk pelanggan yang sama diserialkan dan menggunakan saldo terbaru; cancel/revise bersamaan dengan aksi sama tidak menggandakan efek. Batas timeout lock menghasilkan respons retryable tanpa side effect baru. |
| 9 | Sinkronisasi offline berulang | Kirim item queue yang sama berulang kali dengan `noTransaksi` stabil; tepat satu fakta RIWAYAT, satu mirror, satu perubahan saldo/meter. Queue tidak dihapus sebelum hasil server committed. |
| 10 | RIWAYAT dan PEMBAYARAN tidak sinkron | Buat kasus staging: missing mirror, missing history, duplicate ID dan beda nilai/status. Reconciliation baca-saja melaporkan semua mismatch dengan ID/baris; tidak ada sel yang berubah. |
| 11 | Recovery transaksi tertunda | Simulasikan penghentian setelah tiap status journal dan write. Handler mendeteksi pending, melanjutkan atau restore secara deterministik, mencatat hasil, dan menolak side effect kedua. State konflik masuk manual review. |
| 12 | Rekonsiliasi tanpa mengubah data | Hash/snapshot sebelum dan sesudah rekonsiliasi identik untuk seluruh sheet; hasil hanya laporan; tidak ada perbaikan otomatis atau perubahan Drive. |

Selain skenario di atas, jalankan regresi pada pembayaran nominal/perhitungan tagihan, role/auth, periode tertutup, menu sheet, foto meter, arsip, versi data/cache, serta queue offline. Verifikasi aktual di staging Apps Script diperlukan; unit test frontend saja bukan bukti integritas backend.

## 12. Kriteria penerimaan

Wave 1B hanya lulus bila seluruh kriteria berikut terpenuhi pada staging dan hasilnya dapat diulang:

1. Fault injection pada setiap boundary write tidak menyebabkan kehilangan permanen data lama atau menghasilkan sukses dengan hanya sebagian data baru. Operasi gagal selalu terdeteksi; recovery mengembalikan state lengkap lama atau menyelesaikan state baru dan memverifikasi read-back.
2. Tidak ada skenario retry/pengiriman bersamaan yang menerapkan refund lebih dari sekali untuk `noTransaksi` yang sama.
3. Satu logical payment menghasilkan paling banyak satu ID canonical dan satu mirror pembayaran. Key yang sama dengan payload berbeda ditolak.
4. Semua pasangan RIWAYAT–PEMBAYARAN dapat diperiksa berdasarkan ID transaksi; mismatch/duplikat terdeteksi dan laporan rekonsiliasi tidak menulis data.
5. Retry pembayaran, offline sync, revisi dan pembatalan dengan key yang sama bersifat idempotent, termasuk setelah cache dihapus/kedaluwarsa dan setelah interupsi.
6. Jurnal yang tertunda dapat dideteksi dan dipulihkan; konflik tidak disembunyikan atau di-overwrite, serta kegagalan recovery masuk status manual review.
7. Offline queue tidak kehilangan item, tidak mengubah ID pada retry, tidak mengirim sukses palsu, dan tetap mempertahankan urutan retry/error sesuai kontraknya.
8. Tidak ada perubahan pada rumus, nominal diterapkan, perhitungan tagihan, tarif, periode, atau hasil saldo yang diinginkan selain koreksi idempotensi/pemulihan dari state parsial.
9. Login, validasi token/session, otorisasi Admin/Petugas, dan audit actor tidak berubah atau melemah.
10. Tidak ada perubahan schema Sheets tanpa persetujuan pemilik. Jika `TXN_JOURNAL` disetujui, setup, retensi, akses dan recovery sheet diuji di staging sebelum dipakai.
11. Skenario uji 1–12 lulus dengan data uji; tidak ada operasi tulis/deployment ke produksi.
12. PR implementasi terpisah memiliki allowlist yang disetujui, bukti staging, serta tidak mengubah file terlarang.

## 13. Risiko dan keterbatasan

- Sheets tidak menjamin ACID lintas sheet. Jurnal, lock, dan recovery membatasi dampak serta memungkinkan pemulihan; mereka tidak menghilangkan jendela observasi state parsial bagi pembaca yang tidak mengambil lock.
- Jurnal baru memerlukan persetujuan struktur. Tanpanya tidak ada store durable yang telah dibuktikan memadai untuk snapshot multi-step; CacheService bukan pengganti jurnal.
- Backup Drive berisi salinan data pelanggan dan tunduk pada akses/retensi. Hak akses, penyamaran USERS, backup lama, dan kebijakan foto perlu diuji pada staging.
- Restore sendiri adalah rangkaian operasi yang dapat gagal. Recovery harus memverifikasi hasil dan menyimpan status manual review bila restore tidak tuntas.
- Edit langsung oleh pengguna, script lain, atau integrasi di luar jalur lock dapat membuat before/after image konflik. Recovery otomatis harus fail-closed.
- Google Apps Script/Sheets produksi tidak diakses dalam audit ini; tidak ada operasi tulis ke Sheets/Drive, uji deployment, maupun verifikasi data pelanggan aktual.
- Tidak ada test harness backend GAS yang teridentifikasi di repository. CI lint/test/build yang ada tidak membuktikan partial-write recovery Apps Script.
- Audit #15 tidak tersedia. Kesimpulan historis memakai isi dokumen yang tersedia dan referensi silang audit #17/#18.

## 14. Urutan implementasi

1. Pemilik meninjau rencana dan menyetujui secara eksplisit mekanisme journal durable serta, bila dipilih, penambahan `TXN_JOURNAL`; tanpa persetujuan ini jangan mulai coding atau mengubah schema.
2. Buat staging spreadsheet/Drive terisolasi dan inventarisasi header, formula, proteksi, foto, aturan tagihan dan semua consumer RIWAYAT/PEMBAYARAN. Cocokkan kontrak source dengan struktur staging; jangan menyalin data sensitif produksi ke test.
3. Definisikan format journal, fingerprint, status lifecycle, recovery matrix, retensi dan pembatasan akses. Tulis fault-injection test untuk API/menu dan recovery sebelum mengaktifkan jalur penulisan baru.
4. Implementasikan helper journal/recovery bersama dan integrasi lock di `Code.gs`/`Api.gs`; pertahankan kontrak request/response dan aturan bisnis. Pisahkan PR implementasi dari PR rencana ini.
5. Tuntaskan T4-01 dan T7-01 untuk pembayaran normal, offline retry, revisi, pembatalan, arsip dan append-missing. Jalankan pengujian concurrency/idempotensi sebelum mengubah replace-master.
6. Tuntaskan T3-02: validasi lengkap, backup, journal, replace, read-back, recovery dan lifecycle foto. Uji operasi replace hanya di staging.
7. Jalankan skenario 1–12, regresi autentikasi/perhitungan/queue, pemeriksaan file allowlist, code review, dan validasi CI. Perbaiki temuan sebelum rilis.
8. Lakukan dry-run reconciliation baca-saja pada staging; setelah bukti diterima, pemilik memutuskan waktu dan prosedur operasional terpisah. Rencana ini tidak mengotorisasi operasi produksi atau deployment.

## 15. Rekomendasi akhir

Lanjutkan Wave 1B sebagai patch backend terbatas pada `Api.gs` dan `Code.gs`, dengan journal durable, recovery state machine, idempotensi berbasis key stabil, dan rekonsiliasi baca-saja. Jangan mengklaim atomicity ACID; terima hanya operasi yang dapat membuktikan state lengkap, mendeteksi partial write dan memulihkan atau menghentikannya dengan jelas.

Persetujuan pemilik atas penyimpanan journal dan kemungkinan sheet baru adalah **gate sebelum implementasi**. Pertahankan `RIWAYAT PEMBAYARAN` sebagai sumber fakta transaksi hanya setelah consumer/report diverifikasi; PEMBAYARAN dan saldo/meter diperlakukan sebagai projection yang direkonsiliasi, bukan dihitung ulang secara spekulatif. Wave 1B belum dimulai dan seluruh operasi produksi tetap menunggu persetujuan pemilik.
