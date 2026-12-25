# Rencana Teknis Wave 1B — Integritas Master dan Transaksi

## 1. Identitas

| Item | Keterangan |
|---|---|
| Sistem | AIR Management System (AMS) v2.0.0 |
| Repository | `ikimahcontoh-byte/AMS` |
| Branch acuan | `main` |
| Commit source yang diperiksa | `9defd859dab865d8c51e6aa917c028a0728aea5f` |
| Baseline Audit #18 | `9bf22a172b1201f8575b09d0cfe615b6522028c6` |
| Tanggal | 25 Desember 2026 |
| Mode | Analisis dan perencanaan; tidak mengubah kode, konfigurasi, Sheets, Drive, atau deployment |
| Status rencana | Menunggu persetujuan pemilik repository sebelum implementasi |

Audit #18 mencatat source SHA `9bf22a172b1201f8575b09d0cfe615b6522028c6`. Perbandingan commit Audit #18 dengan source rencana `9defd859dab865d8c51e6aa917c028a0728aea5f` menunjukkan `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, `src/utils/offlineSync.ts`, `src/utils/auth.ts`, dan `src/App.tsx` tidak berubah. Diff kedua commit hanya menambahkan dokumen audit #17 dan #18. Dengan demikian, baseline kode aplikasi pada tujuh file yang diminta setara; kesimpulan ini tidak mengasumsikan semua file repository identik. Commit terbaru `main` untuk revisi ini adalah `f78a42a6a1afa2d330482def0c03de60fc6a4546`; ketujuh file yang diperiksa juga tidak berbeda dari source rencana.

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

- Backup Drive adalah salinan pemulihan manual, bukan rollback otomatis; proses restore dari backup juga dapat gagal atau menghasilkan data tidak lengkap. Backup lama tidak boleh dibersihkan sebelum operasi/recovery selesai dan seluruh hasilnya terverifikasi.
- `clearContent()` yang berhasil tanpa `setValues()` berikutnya dapat menghilangkan isi aktif pada sheet. Kegagalan setelah penulisan pelanggan tetapi sebelum meter/settings selesai dapat menghasilkan kombinasi versi data.
- Validasi baris pelanggan/meters di memori mengurangi risiko input malformed sebelum mutasi, tetapi belum membuat mutasi antar-sheet atomik. `SETTING` dapat lebih dulu mencerminkan periode/tarif baru.
- Foto baru dapat tertinggal sebagai orphan jika eksekusi gagal setelah build; foto lama harus tetap tersedia sampai commit terverifikasi agar referensi master yang dipulihkan tetap berfungsi.
- Data pelanggan dan input meter harus diuji bersama agar SETTING, ID, saldo/tunggakan, status, pembacaan meter, formula, serta referensi terkait tetap konsisten. Jangan mengubah rumus atau aturan tagihan dalam Wave 1B.

### Rancangan mitigasi

1. Validasi dan normalisasi seluruh payload sebelum satu pun mutasi: ID unik/tidak kosong, tipe/rentang numerik finite, tunggakan bukan nilai invalid yang dikoersi menjadi nol, serta aturan relasi pelanggan-meter sesuai kontrak aplikasi yang sudah ada. Ketidakpastian kontrak harus diselesaikan sebelum implementasi, bukan diisi dengan asumsi.
2. Buat dan verifikasi backup sebelum mutasi; simpan referensi backup serta hash/count data lama pada jurnal transaksi. Pertahankan backup setidaknya selama masa retensi pemulihan yang disepakati.
3. Setelah salinan backup keselamatan tersedia dan terverifikasi, catat status `PREPARED` pada jurnal durable, baca ulang dan verifikasi seluruh record/snapshot sebelum mutasi data bisnis apa pun. Pembuatan backup keselamatan adalah prasyarat persiapan, bukan izin untuk mengubah master; upload foto baru atau perubahan Drive lain yang menjadi bagian hasil bisnis harus menunggu PREPARED terverifikasi. Kegagalan menulis PREPARED, kegagalan read-back, atau jurnal rusak/tidak lengkap berarti berhenti fail-closed tanpa mutasi bisnis. Jangan menghapus foto lama sebelum semua sheet berhasil ditulis dan dibaca kembali.
4. Tulis data ke sheet, lakukan `flush()`, baca kembali nilai/baris dan verifikasi ID, jumlah baris, nilai tunggakan/status serta invariant terkait. Verifikasi format/formula yang relevan secara terpisah dari nilai hasil formula.
5. Catat dan verifikasi setiap perubahan status jurnal. Jika status tidak dapat diperbarui atau dibaca ulang, hasil operasi dianggap tidak pasti: hentikan mutasi bisnis berikutnya dan jalankan recovery dari jurnal/snapshot yang dapat dipercaya. Catat `COMMITTED` hanya setelah verifikasi seluruh target. Bila ada error atau status tidak pasti sebelum COMMITTED, jangan otomatis melanjutkan penggantian master; prioritaskan restore snapshot lama dari backup dan jangan mengembalikan respons sukses.
6. Setelah commit saja, bersihkan foto lama yang tidak lagi direferensikan dengan daftar referensi yang telah diverifikasi. Kegagalan cleanup harus dilaporkan/dicatat sebagai pekerjaan tertunda, bukan membatalkan klaim data sheet yang sudah terverifikasi.
7. Tentukan batas ukuran snapshot dan kapasitas jurnal sebelum implementasi berdasarkan kuota Apps Script/Sheets dan bentuk data nyata yang diizinkan. Ukuran yang melebihi batas atau kapasitas yang habis harus ditolak sebelum PREPARED dan sebelum side effect bisnis; snapshot tidak boleh dipotong atau disimpan sebagian. Retensi, pengarsipan, dan pembersihan hanya boleh menghapus arsip/record terminal yang sudah diverifikasi, tidak pernah jurnal operasi aktif atau bukti recovery yang belum selesai. CacheService dan AUDIT_LOG bukan pengganti jurnal durable tanpa pembuktian eksplisit atas kapasitas, persistensi, dan recovery.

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

- Klasifikasikan setiap ID dalam laporan baca-saja: (1) RIWAYAT dan PEMBAYARAN cocok; (2) RIWAYAT ada, PEMBAYARAN hilang; (3) PEMBAYARAN ada, RIWAYAT hilang; (4) ID sama tetapi nominal/status/tanggal berbeda; (5) ID duplikat di salah satu atau kedua sheet; (6) asal atau kebenaran transaksi tidak dapat dibuktikan. Tampilkan klasifikasi, sheet/baris, dan bukti yang tersedia tanpa mengubah data.
- Rekonsiliasi awal hanya baca-saja. Jangan membuat RIWAYAT otomatis dari PEMBAYARAN, jangan mengubah saldo otomatis, dan jangan menghapus transaksi historis. Kategori yang asal/kebenarannya tidak dapat dibuktikan harus masuk pemeriksaan manual; setiap repair memerlukan keputusan dan jalur jurnal/recovery yang disetujui.
- Bedakan transaksi baru yang memiliki jurnal dan status lifecycle terverifikasi dari transaksi historis yang tidak memiliki jurnal. Ketiadaan jurnal historis bukan bukti bahwa transaksi tidak sah atau belum committed.
- Jadikan RIWAYAT fakta canonical untuk transaksi yang sudah committed; tentukan state pending/commit melalui jurnal. Perlakukan PEMBAYARAN, saldo, meter, serta arsip sebagai projection yang harus cocok dengan hasil operasi.
- Semua entry point menggunakan kontrak identitas yang sama: API pembayaran normal, offline queue, API revisi, API pembatalan, menu revisi Google Sheets, menu pembatalan Google Sheets, dan recovery handler. Satu operasi logis memakai identitas stabil yang sama sepanjang retry; key sama dengan payload berbeda ditolak sebagai konflik. Menu GAS tidak boleh membuat identitas baru pada setiap pengulangan. Satu `noTransaksi` hanya boleh memiliki satu pembatalan/refund berhasil.
- Semua entry point harus memanggil handler jurnal dan recovery bersama, bukan memiliki jalur write/retry sendiri. Kebutuhan perubahan frontend tidak diasumsikan: saat implementasi kelak disetujui, periksa apakah source yang ada sudah mempertahankan identity dan menangani hasil status; ubah frontend hanya jika pemeriksaan dan tes membuktikan perlu serta allowlist disetujui.
- Jalankan reconciliation baca-saja berdasarkan ID transaksi: cari hilang/duplikat, bandingkan kolom yang dipetakan, status/nominal dan tanggal, serta laporkan ketidaksesuaian dengan row/sheet dan status jurnal. Jangan melakukan write, deduksi saldo, penghapusan, atau repair otomatis saat mode read-only.
- Repair transaksi hanya lewat recovery handler yang memakai jurnal dan snapshot; jangan menyamakan sheet secara massal atau otomatis mengubah data live berdasarkan laporan baca-saja.

## 7. Desain terpadu

### Keputusan desain

Gunakan **jurnal transaksi durable + recovery idempoten + rekonsiliasi baca-saja**, sambil mempertahankan Google Sheets dan Apps Script sebagai arsitektur aplikasi. Tidak ada asumsi bahwa Sheets menyediakan transaksi ACID lintas sheet. `LockService` tetap digunakan untuk serialisasi, tetapi jurnal menjadi bukti intent/progress dan sumber pemulihan.

`AUDIT_LOG` yang ada memiliki kolom audit umum dan `tulisAudit_` menulis setelah aksi serta menangkap kegagalan tulis. Karena itu ia bukan write-ahead journal dan tidak boleh menjadi satu-satunya sumber status transaksi.

### Persetujuan penyimpanan jurnal

Rencana durable yang paling aman memerlukan struktur journal terpisah (mis. sheet `TXN_JOURNAL`) untuk menyimpan operation ID, jenis aksi, transaction ID, payload fingerprint, status/phase, snapshot before/after yang diperlukan, backup reference, timestamp/aktor, dan hasil recovery. Penambahan sheet adalah perubahan struktur Google Sheets. **Tidak boleh dibuat atau digunakan sebelum persetujuan eksplisit pemilik repository dan pemilik spreadsheet.**

Jika persetujuan struktur tidak diberikan, jangan mengganti jurnal dengan `AUDIT_LOG` atau menganggap CacheService/PropertiesService sebagai transaksi durable tanpa pembuktian kapasitas, persistensi, read-back, retensi, dan recovery. Jika jurnal gagal ditulis, gagal dibaca ulang, rusak/tidak lengkap, kapasitas habis, atau ukuran snapshot melewati batas yang telah ditetapkan, hentikan operasi sebelum mutasi bisnis. Semua update status jurnal harus diverifikasi; kegagalan update/read-back menghentikan write bisnis berikutnya dan memicu recovery atau `MANUAL_REVIEW`. Tetapkan batas snapshot, kapasitas cadangan untuk status terminal, retensi, serta prosedur arsip sebelum implementasi; jangan hapus jurnal/backup yang masih aktif atau dibutuhkan recovery. Wave 1B tidak boleh dinyatakan lulus untuk operasi yang memerlukan pemulihan otomatis sampai storage durable yang disetujui tersedia.

### Status transaksi yang diusulkan

1. `PREPARED`: seluruh input tervalidasi; identitas, fingerprint, snapshot/before-after image, dan rencana write berhasil ditulis serta dibaca ulang dari jurnal durable. Belum ada side effect bisnis. Tidak boleh ada mutasi bisnis sebelum PREPARED berhasil ditulis dan diverifikasi.
2. `APPLYING`: perubahan diterapkan melalui handler bersama. Setiap tahap dan update status jurnal harus terverifikasi; kegagalan atau status yang tidak pasti menghentikan write berikutnya.
3. `VERIFYING`: flush dan read-back memeriksa seluruh target serta semua invariant transaksi. Belum boleh mengembalikan respons sukses.
4. `COMMITTED`: semua perubahan baru berhasil dan seluruh invariant telah diverifikasi, serta status terminal jurnal terverifikasi. Ini satu-satunya hasil sukses.
5. `RECOVERY_REQUIRED`: kegagalan/hasil ambigu memerlukan recovery terkontrol. Bukan sukses; jangan mulai operasi baru yang bertentangan.
6. `RECOVERED`: operasi gagal, snapshot lama berhasil dipulihkan, dan seluruh data lama/invariant telah diverifikasi. Bukan keberhasilan operasi yang diminta; respons menyatakan gagal-dipulihkan dan tidak boleh menerapkan ulang efek pada retry dengan key sama.
7. `MANUAL_REVIEW`: recovery dihentikan karena konflik, jurnal tidak dapat dipercaya, atau pemulihan gagal. Bukan keberhasilan transaksi; pertahankan bukti dan backup sampai pemeriksaan serta penyelesaian eksplisit.

Respons API harus mengembalikan identitas operasi dan status akhir yang eksplisit. Hanya `COMMITTED` boleh menghasilkan respons sukses. `RECOVERED` harus berupa respons gagal terminal, `retryable: false` untuk key yang sama, serta menjelaskan bahwa data lama telah dipulihkan; upaya bisnis baru memerlukan keputusan eksplisit dan identitas operasi baru setelah pemeriksaan. `MANUAL_REVIEW` adalah respons gagal non-retryable otomatis yang memuat referensi operasi dan memerlukan tindakan manual. Untuk `APPLYING`, `VERIFYING`, atau `RECOVERY_REQUIRED`, jangan mengembalikan pesan sukses; gunakan respons pending/retryable yang mempertahankan operation key sama dan arahkan retry hanya ke handler recovery/status, bukan membuat operasi baru. Request duplikat dengan key/payload sama mengembalikan status jurnal tersebut; key sama dengan payload berbeda selalu konflik.

Tidak perlu menambah kolom status ke sheet bisnis untuk menampilkan status staging. Jurnal adalah koordinasi internal; ketidaksesuaian sementara yang terlihat dari pembaca sheet tetap harus terdeteksi dan dilaporkan.

### Lock, write-ahead record, dan idempotensi

- Pertahankan ScriptLock global untuk API pembayaran normal, offline queue, API revisi/pembatalan, menu revisi/pembatalan Google Sheets, dan recovery handler. Semua entry point harus melewati handler jurnal/recovery yang sama. Petakan lock yang sudah ada agar tidak ada nested lock yang tidak teruji; pembacaan cepat yang bypass lock tidak boleh dipakai sebagai bukti atomicity.
- Ambil lock sebelum preflight yang bergantung pada saldo/row, lalu validasi state ulang di bawah lock sebelum `PREPARED`.
- Tulis dan baca ulang jurnal durable `PREPARED` sebelum write bisnis. Jika write, read-back, integritas record, atau kapasitas jurnal gagal, berhenti tanpa side effect bisnis. Lock mencegah dua request aplikasi saling menyisipkan mutasi, sementara journal memungkinkan recovery setelah eksekusi terputus.
- Pembayaran: gunakan `noTransaksi` yang sama sepanjang retry offline; cek fingerprint pelanggan, nominal, metode, periode/tanggal sesuai kontrak. Key sama/different payload adalah konflik.
- Revisi/pembatalan API dan menu: satu operasi logis memakai identitas stabil yang tidak berubah ketika menu/endpoint diulang. Menu GAS tidak boleh membuat operation ID baru pada setiap klik ulang; identitas dan fingerprint payload harus dipertahankan atau dipetakan ke record jurnal, termasuk untuk menemukan operasi tertunda/terminal setelah interupsi. Identitas baru hanya untuk tindakan baru yang secara eksplisit dimulai setelah hasil tindakan sebelumnya diketahui.
- Pembatalan: satu `noTransaksi` hanya dapat di-refund satu kali lintas seluruh entry point. Simpan nilai saldo target dan status target pada jurnal, bukan instruksi refund aditif.
- Recovery handler memakai operation ID asal dan tidak membuat operasi bisnis/identitas pengganti. `actionId`/key sama dengan payload berbeda ditolak, bukan dianggap retry baru.
- `write-then-verify` wajib untuk setiap sheet dan Drive side effect yang relevan. Read-back membuktikan kecocokan nilai yang teramati, bukan transaksi atomik lintas sheet.

## 8. Strategi pemulihan

1. **Deteksi:** setiap entry point penulisan memeriksa jurnal tertunda terkait sebelum memulai aksi baru. Recovery tidak mengabaikan `APPLYING`, `VERIFYING`, atau `RECOVERY_REQUIRED`; jika jurnal tidak terbaca/tepercaya, berhenti fail-closed.
2. **Klasifikasi:** bandingkan data aktual terhadap snapshot before/after per target. Bila cocok dengan before, tahap belum diterapkan; bila cocok dengan after, tahap sudah diterapkan; bila cocok dengan keduanya tidak dapat dipastikan, jangan menebak.
3. **Replace-master T3-02:** jika gagal sebelum `COMMITTED`, prioritaskan restore snapshot lama; jangan otomatis melanjutkan penggantian master ketika hasil tidak pasti. Restore mencakup SETTING, DATA PELANGGAN, INPUT METER, dan seluruh referensi terkait yang terdampak. Setelah restore lakukan read-back, verifikasi seluruh invariant lama, termasuk relasi master dan referensi foto. Backup Drive bukan rollback otomatis dan restore dapat gagal.
4. **Recovery terbatas:** selain replace-master, hanya lakukan recovery otomatis sesuai matrix yang telah disetujui, berdasarkan jurnal tepercaya dan tanpa konflik. Semua penulisan recovery menggunakan nilai absolut; verifikasi kembali seluruh invariant sebelum mencatat status terminal.
5. **Konflik/manual:** bila data aktual tidak cocok dengan before/after yang diharapkan, jurnal rusak/tidak lengkap/tidak dapat dibaca, atau restore gagal, hentikan recovery dan masuk `MANUAL_REVIEW`. Jangan overwrite perubahan eksternal; simpan bukti, tampilkan operation ID, dan minta pemeriksaan Admin.
6. **Retensi:** jangan menghapus backup atau jurnal selama recovery belum selesai. Arsip/pembersihan record hanya dilakukan untuk operasi terminal yang telah diverifikasi, sesuai retensi dan kapasitas yang disetujui.
7. **Rekonsiliasi:** laporan baca-saja dapat dijalankan kapan pun untuk mengklasifikasikan pasangan RIWAYAT/PEMBAYARAN yang hilang, duplikat ID, beda nilai/status/tanggal, dan provenance yang tidak terbukti. Jangan repair dari proses rekonsiliasi.
8. **Audit:** catat intent, actor, request key, transisi status, hasil verifikasi, backup reference, dan tindakan recovery. `AUDIT_LOG` tetap menjadi catatan audit; jurnal operasional tidak menggantikannya.

## 9. File allowlist Wave 1B

Daftar ini untuk implementasi setelah rencana disetujui. PR rencana ini sendiri hanya boleh mengubah dokumen pada bagian 10.

### Wajib

| File | Fungsi aktual | Perubahan yang diperlukan | Risiko regresi | Pengujian wajib |
|---|---|---|---|---|
| `Api.gs` | Endpoint GAS, lock dan dispatch API, replace-master serta append-missing sinkronisasi | Preflight replace-master fail-closed, tahapan journal/recovery, write/read-back, serta repair projection append-missing berdasarkan ID transaksi tanpa menduplikasi RIWAYAT. Semua hasil partial harus eksplisit. Selaraskan API/recovery pada handler identitas yang sama. | Perubahan sync berpengaruh pada sinkronisasi admin, offline queue, versi cache data, master/periode, foto dan laporan. Risiko menghapus/menggandakan transaksi atau mengubah master. | Skenario 1–3, 8–16; uji kedua mode sinkronisasi, seluruh entry point dan response/error contract di staging. |
| `Code.gs` | `prosesPembayaran`, revisi/pembatalan, arsip, menu sheet, audit log | Integrasi normal/offline payment, revise, cancel dengan kontrak journal, key/fingerprint, nilai target absolut, recovery dan verifikasi; selaraskan entry point menu dengan handler yang sama. Pertahankan aturan bisnis. | Refund ganda, saldo salah, status/arsip berbeda, callback menu gagal, atau audit gagal. Kegagalan tidak boleh berubah menjadi sukses palsu. | Skenario 4–9 dan 11–16; injeksi kegagalan tiap write dan verifikasi audit/status. |

### Opsional atau bersyarat

| File | Kondisi perubahan | Risiko dan pengujian |
|---|---|---|
| `Setup.gs` | **Hanya jika** pemilik menyetujui sheet `TXN_JOURNAL` dan setup harus dapat membuat/menjaga sheet tersebut. Ini perubahan struktur Sheets dan tidak boleh dilakukan sebelum persetujuan. | Setup ulang tidak boleh menghapus/mereset journal; uji create, rerun setup, header/kolom, proteksi akses dan retensi di staging. |
| `src/utils/offlineSync.ts` | Jangan diubah bila payload queue yang ada mempertahankan `noTransaksi`/`actionId` stabil dan menangani respons retryable. Ubah hanya bila tes membuktikan key berubah/hilang atau status recovery tidak dapat dipertahankan di queue. | Risiko queue hilang, replay dengan ID berbeda, dead-letter keliru, atau regresi urutan FIFO; uji queue berulang, reload, offline/online dan kegagalan simpan. |
| `src/App.tsx`, `src/utils/auth.ts` | Tidak diasumsikan perlu diubah. Saat implementasi kelak disetujui, periksa apakah UI/auth sudah membawa identitas operasi stabil untuk API revisi/pembatalan dan retry. Perubahan hanya jika pemeriksaan source/test membuktikan perlu, dengan allowlist implementasi yang disetujui. | Risiko perubahan kontrak API/UI, akses, dan retry; uji tiap entry point dan role tanpa melemahkan autentikasi. |
| `tests/gas/*` atau harness staging | Pilih/ditambahkan hanya bila diperlukan untuk otomasi fault injection. Repository saat ini hanya menunjukkan `src/utils/__tests__/coreLogic.test.ts`, bukan test harness GAS. | Jangan menganggap test TypeScript melindungi backend GAS; setiap harness harus menargetkan staging dan tidak punya kredensial/target produksi. |

`src/utils/appsScriptCode.ts` membaca root `Code.gs`/`Api.gs` dengan `?raw`; tidak perlu diedit untuk mendistribusikan perubahan pada file tersebut. File tersebut hanya masuk allowlist bila kontrak loader berubah, yang bukan bagian rencana saat ini.

## 10. File terlarang

Dalam Wave 1B, jangan mengubah `src/utils/appsScriptCode.ts`, `src/types/index.ts`, `Setup.gs` (sebelum persetujuan struktur), `Migrasi.gs`, `package.json`, `bun.lock`, `vite.config.ts`, workflow CI, konfigurasi autentikasi, frontend/PWA, formula/struktur sheet bisnis, atau konfigurasi/deployment GAS, kecuali file kondisional yang secara khusus disetujui di allowlist implementasi. `src/App.tsx`, `src/utils/auth.ts`, dan `src/utils/offlineSync.ts` bukan perubahan yang diasumsikan; hanya dapat masuk allowlist implementasi bila pemeriksaan source saat itu membuktikan kebutuhan identitas/retry/status dan pemilik menyetujui perluasan.

File-file tersebut tidak dibutuhkan untuk patch minimal saat ini; perubahan di dalamnya memperluas kontrak UI, instalasi, autentikasi, perhitungan, atau deployment. Untuk PR dokumentasi ini, **semua file selain `audit/19-RENCANA-TEKNIS-WAVE-1B.md` terlarang**.

## 11. Skenario pengujian

Semua skenario wajib memakai spreadsheet staging terisolasi, akun/data uji, dan salinan backup staging. Tidak boleh menguji melalui spreadsheet atau Drive produksi. Fault injection dilakukan pada wrapper/test hook staging yang deterministik; jangan sengaja merusak data live.

| # | Skenario | Hasil yang wajib diamati |
|---|---|---|
| 1 | Replace-master berhasil | Master lama diganti dengan tepat; SETTING, pelanggan, meter, formula/status dan foto sesuai payload; semua read-back lolos; journal committed; pembayaran/riwayat tidak berubah. |
| 2 | Validasi master gagal sebelum mutasi | Payload dengan nilai tunggakan invalid/non-finite atau ID duplikat ditolak sebelum perubahan. Snapshot, setting, pelanggan, meter dan referensi foto lama tetap identik. |
| 3 | Kegagalan tulis/read-back jurnal dan tiap tahap | Simulasikan gagal menulis PREPARED, gagal read-back, jurnal korup/tidak lengkap, kapasitas habis, snapshot melebihi batas, dan gagal memperbarui/membaca ulang status. Pastikan tidak ada mutasi bisnis sebelum PREPARED terverifikasi; juga inject kegagalan setelah update SETTING, clear/write pelanggan, clear/write meter, archive/mirror/balance/riwayat serta flush/read-back. Tidak ada sukses parsial. |
| 4 | Pembatalan pembayaran berhasil | Satu pembatalan menghasilkan satu status batal, satu pengembalian saldo, status meter/arsip yang tepat, mirror yang cocok dan journal committed. |
| 5 | Pembatalan diulang dengan request sama | Respons idempotent; saldo tidak berubah pada retry kedua/berikutnya, tidak ada row transaksi tambahan dan tidak ada refund kedua. |
| 6 | Revisi pembayaran berhasil | Nominal/metode/sisa/status, saldo pelanggan, meter, arsip, RIWAYAT/PEMBAYARAN konsisten; `actionId` tersimpan/committed. |
| 7 | Revisi gagal di tengah proses | Inject kegagalan di setiap tahap; retry dengan `actionId` sama menyelesaikan/menolak state yang sama tanpa menerapkan delta dua kali. Key sama dengan payload berbeda mendapat conflict. |
| 8 | Dua request transaksi bersamaan | Dua pembayaran berbeda untuk pelanggan yang sama diserialkan dan menggunakan saldo terbaru; cancel/revise bersamaan dengan aksi sama tidak menggandakan efek. Batas timeout lock menghasilkan respons retryable tanpa side effect baru. |
| 9 | Sinkronisasi offline berulang | Kirim item queue yang sama berulang kali dengan `noTransaksi` stabil; tepat satu fakta RIWAYAT, satu mirror, satu perubahan saldo/meter. Queue tidak dihapus sebelum hasil server committed. |
| 10 | RIWAYAT dan PEMBAYARAN tidak sinkron | Buat keenam klasifikasi staging: cocok; RIWAYAT tanpa PEMBAYARAN; PEMBAYARAN tanpa RIWAYAT; ID sama dengan nominal/status/tanggal berbeda; ID duplikat; provenance/kebenaran tidak terbukti. Rekonsiliasi baca-saja melaporkan mismatch dan bukti/baris; tidak ada sel/saldo berubah, transaksi dihapus, atau RIWAYAT dibuat otomatis. |
| 11 | Recovery transaksi tertunda | Simulasikan penghentian setelah tiap status journal dan write. Handler mendeteksi pending, memulihkan melalui handler yang sama, menolak side effect kedua, dan membuktikan hasil terminal yang tepat (`COMMITTED`, `RECOVERED`, atau `MANUAL_REVIEW`). Konflik masuk manual review. |
| 12 | Rekonsiliasi tanpa mengubah data | Hash/snapshot sebelum dan sesudah rekonsiliasi identik untuk seluruh sheet; hasil hanya laporan; tidak ada perbaikan otomatis atau perubahan Drive. |
| 13 | Identitas seluruh entry point | Ulangi API pembayaran, offline queue, API revisi/pembatalan, menu revisi/pembatalan, dan recovery dengan key/payload sama maupun key sama/payload berbeda. Retry mempertahankan key; menu mengaitkan pengulangan dengan identity/payload jurnal sebelumnya dan tidak membuat key baru; identity baru hanya untuk tindakan baru yang eksplisit setelah hasil diketahui. Semua memakai handler bersama; key/payload mismatch konflik dan satu transaksi hanya dibatalkan/refund sekali. |
| 14 | Status akhir dan respons/retry | Pastikan `COMMITTED` saja sukses; `RECOVERED` menyatakan gagal-dipulihkan tanpa replay dengan key sama; `MANUAL_REVIEW` gagal non-retryable otomatis; `APPLYING`, `VERIFYING`, `RECOVERY_REQUIRED` tidak pernah mengembalikan sukses dan mempertahankan identity yang sama. |
| 15 | Restore replace-master sebelum commit | Gagalkan tiap tahap sebelum COMMITTED lalu pulihkan SETTING, DATA PELANGGAN, INPUT METER, dan referensi terkait dari snapshot lama. Read-back dan semua invariant lama wajib lolos; uji restore gagal/konflik berakhir MANUAL_REVIEW dengan jurnal dan backup tetap ada. |
| 16 | Retensi, arsip, dan kapasitas | Verifikasi batas snapshot/jurnal, kapasitas cadangan untuk update status terminal, arsip dan retensi. Kapasitas penuh/ukuran melampaui batas menolak sebelum side effect; pembersihan tidak menyentuh operasi aktif atau recovery belum selesai. |

Selain skenario di atas, jalankan regresi pada pembayaran nominal/perhitungan tagihan, role/auth, periode tertutup, menu sheet, foto meter, arsip, versi data/cache, serta queue offline. Verifikasi aktual di staging Apps Script diperlukan; unit test frontend saja bukan bukti integritas backend.

## 12. Kriteria penerimaan

Wave 1B hanya lulus bila seluruh kriteria berikut terpenuhi pada staging dan hasilnya dapat diulang:

1. Tidak ada mutasi bisnis sebelum PREPARED ditulis dan dibaca ulang dengan benar. Kegagalan tulis/read-back, journal korup/tidak lengkap, kapasitas habis, atau snapshot over-limit fail-closed tanpa side effect.
2. Semua perubahan status jurnal terverifikasi; jika update/read-back status gagal, write bisnis berikutnya berhenti dan recovery berjalan hanya dari jurnal tepercaya.
3. Restore replace-master yang gagal sebelum COMMITTED memprioritaskan snapshot lama untuk SETTING, DATA PELANGGAN, INPUT METER, dan referensi terkait; read-back membuktikan seluruh invariant. Konflik atau restore gagal masuk MANUAL_REVIEW, dan backup/jurnal tidak dihapus sebelum recovery tuntas.
4. Retensi/pengarsipan memiliki batas dan prosedur yang diuji; tidak menghapus record aktif/yang dibutuhkan recovery. CacheService dan AUDIT_LOG bukan pengganti jurnal durable tanpa pembuktian.
5. Tidak ada skenario retry/pengiriman bersamaan yang menerapkan refund lebih dari sekali untuk `noTransaksi` yang sama.
6. Satu logical payment menghasilkan paling banyak satu ID canonical dan satu mirror pembayaran. Key yang sama dengan payload berbeda ditolak.
7. Semua pasangan RIWAYAT–PEMBAYARAN dapat diperiksa dalam enam klasifikasi di bagian 6; mismatch/duplikat/provenance tidak terbukti dilaporkan dan rekonsiliasi tidak menulis, mengubah saldo, membuat RIWAYAT, atau menghapus transaksi.
8. Semua entry point memakai identity stabil dan handler jurnal/recovery yang sama. Retry dan menu GAS tidak menghasilkan key baru; revisi/cancel dan recovery mempertahankan identity asal.
9. Hanya COMMITTED yang sukses. RECOVERED dan MANUAL_REVIEW adalah hasil gagal yang eksplisit; APPLYING, VERIFYING, dan RECOVERY_REQUIRED tidak pernah dikembalikan sebagai sukses. Retry mengikuti kontrak status dan tidak membuat operasi baru.
10. Retry pembayaran, offline sync, revisi dan pembatalan dengan key yang sama idempoten, termasuk setelah cache dihapus/kedaluwarsa dan setelah interupsi.
11. Offline queue tidak kehilangan item, tidak mengubah ID pada retry, tidak mengirim sukses palsu, dan tetap mempertahankan urutan retry/error sesuai kontraknya.
12. Tidak ada perubahan pada rumus, nominal diterapkan, perhitungan tagihan, tarif, periode, atau hasil saldo yang diinginkan selain koreksi idempotensi/pemulihan dari state parsial.
13. Login, validasi token/session, otorisasi Admin/Petugas, dan audit actor tidak berubah atau melemah.
14. Tidak ada perubahan schema Sheets tanpa persetujuan pemilik. Jika `TXN_JOURNAL` disetujui, setup, retensi, akses dan recovery sheet diuji di staging sebelum dipakai.
15. Skenario uji 1–16 lulus dengan data uji; tidak ada operasi tulis/deployment ke produksi.
16. PR implementasi terpisah memiliki allowlist yang disetujui, bukti staging, serta tidak mengubah file terlarang.

## 13. Risiko dan keterbatasan

- Sheets tidak menjamin ACID lintas sheet. Jurnal, lock, dan recovery membatasi dampak serta memungkinkan pemulihan; mereka tidak menghilangkan jendela observasi state parsial bagi pembaca yang tidak mengambil lock.
- Jurnal baru memerlukan persetujuan struktur eksplisit pemilik. Tanpanya tidak ada store durable yang telah dibuktikan memadai untuk snapshot multi-step; CacheService dan AUDIT_LOG bukan pengganti jurnal. Kegagalan read-back/status, kerusakan, retensi yang salah, kapasitas habis, atau snapshot over-limit menambah risiko status tidak pasti dan harus fail-closed.
- Backup Drive berisi salinan data pelanggan dan tunduk pada akses/retensi. Hak akses, penyamaran USERS, backup lama, dan kebijakan foto perlu diuji pada staging.
- Restore sendiri adalah rangkaian operasi yang dapat gagal. Recovery harus memverifikasi hasil dan menyimpan status manual review bila restore tidak tuntas.
- Edit langsung oleh pengguna, script lain, atau integrasi di luar jalur lock dapat membuat before/after image konflik. Recovery otomatis harus fail-closed.
- Google Apps Script/Sheets produksi tidak diakses dalam audit ini; tidak ada operasi tulis ke Sheets/Drive, uji deployment, maupun verifikasi data pelanggan aktual.
- Tidak ada test harness backend GAS yang teridentifikasi di repository. CI lint/test/build yang ada tidak membuktikan partial-write recovery Apps Script.
- Audit #15 tidak tersedia. Kesimpulan historis memakai isi dokumen yang tersedia dan referensi silang audit #17/#18.

## 14. Urutan implementasi

1. Pemilik meninjau rencana dan menyetujui secara eksplisit mekanisme jurnal durable serta, bila dipilih, penambahan `TXN_JOURNAL`; tanpa persetujuan ini jangan mulai coding atau mengubah schema. Persetujuan TXN_JOURNAL belum diberikan oleh dokumen rencana ini.
2. Sebelum implementasi yang disetujui, bandingkan ulang source dan petakan seluruh API/menu/recovery entry point; tentukan apakah frontend perlu perubahan hanya berdasarkan bukti source dan uji. Perubahan frontend memerlukan allowlist yang diperluas dan disetujui.
3. Buat staging spreadsheet/Drive terisolasi dan inventarisasi header, formula, proteksi, foto, aturan tagihan dan semua consumer RIWAYAT/PEMBAYARAN. Cocokkan kontrak source dengan struktur staging; jangan menyalin data sensitif produksi ke test.
4. Definisikan format jurnal, fingerprint, status lifecycle, batas snapshot, kapasitas, retensi/arsip, akses, serta recovery matrix. Buktikan prosedur tulis-baca PREPARED dan semua update status. Tulis fault-injection test untuk API/menu dan recovery sebelum mengaktifkan jalur penulisan baru.
5. Implementasikan helper jurnal/recovery bersama dan integrasi lock di `Code.gs`/`Api.gs`; seluruh entry point harus memanggil handler sama serta mempertahankan identity dan payload pada retry. Pertahankan kontrak bisnis dan respons status; pisahkan PR implementasi.
6. Tuntaskan T4-01 dan T7-01 untuk pembayaran normal, offline retry, revisi, pembatalan, arsip dan append-missing; selesaikan rekonsiliasi historis secara baca-saja dan klasifikasi manual. Jalankan pengujian concurrency/idempotensi sebelum mengubah replace-master.
7. Tuntaskan T3-02: validasi lengkap, backup, PREPARED verified, replace, read-back, restore snapshot lama sebelum COMMITTED, verifikasi seluruh invariant dan lifecycle foto. Uji operasi replace/restore hanya di staging.
8. Jalankan skenario 1–16, regresi autentikasi/perhitungan/queue, pemeriksaan file allowlist, code review, dan validasi CI. Perbaiki temuan sebelum rilis.
9. Lakukan dry-run reconciliation baca-saja pada staging; setelah bukti diterima, pemilik memutuskan waktu dan prosedur operasional terpisah. Rencana ini tidak mengotorisasi operasi produksi atau deployment.

## 15. Rekomendasi akhir

Rencana Wave 1B mengusulkan patch backend utama pada `Api.gs` dan `Code.gs`, dengan jurnal durable yang disetujui, write-ahead PREPARED terverifikasi, recovery state machine, identity stabil bersama seluruh entry point, dan rekonsiliasi historis baca-saja. Perubahan frontend tidak diasumsikan dan hanya dapat ditentukan dari pemeriksaan source saat implementasi kelak disetujui. Jangan mengklaim atomicity ACID; terima hanya operasi yang membuktikan state lengkap atau restore terverifikasi.

Untuk replace-master yang gagal sebelum COMMITTED, prioritaskan pemulihan snapshot lama; jika restore gagal, konflik ditemukan, atau jurnal tidak dapat dipercaya, hasil akhirnya MANUAL_REVIEW tanpa menghapus backup/jurnal. COMMITTED adalah satu-satunya status sukses; RECOVERED dan MANUAL_REVIEW bukan keberhasilan transaksi. Persetujuan eksplisit pemilik atas penyimpanan jurnal dan kemungkinan sheet `TXN_JOURNAL` tetap merupakan gate dan belum diberikan. Pertahankan `RIWAYAT PEMBAYARAN` sebagai sumber fakta hanya setelah consumer/report diverifikasi; PEMBAYARAN dan saldo/meter adalah projection yang direkonsiliasi, bukan dihitung ulang secara spekulatif. Audit #15 tetap tidak ditemukan. Dokumen ini bukan izin implementasi: Wave 1B belum dimulai, belum ada runtime/staging test yang dilakukan, dan operasi produksi/deployment tetap tidak diizinkan.
