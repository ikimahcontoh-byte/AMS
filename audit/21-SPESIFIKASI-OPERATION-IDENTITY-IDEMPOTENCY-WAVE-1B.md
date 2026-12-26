# Spesifikasi Operation Identity & Idempotency — AMS Wave 1B

## 1. Identitas dan dasar pemeriksaan

| Item | Nilai |
|---|---|
| Repository | `ikimahcontoh-byte/AMS` |
| Branch acuan | `main` |
| SHA source baseline | `614b5d7646bce98baf4a2dd9969a4cc153980a98` |
| Branch dokumen ini | `docs/operation-identity-idempotency-wave-1b` |
| Dokumen acuan | `audit/19-RENCANA-TEKNIS-WAVE-1B.md`, `audit/20-AUDIT-KELAYAKAN-TXN-JOURNAL.md`, `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md` |
| Mode | Pemeriksaan source statis; file aplikasi/konfigurasi tidak diubah; Sheets, Drive, dan deployment eksternal tidak diakses |
| Hasil | Spesifikasi desain; **bukan izin implementasi** |

SHA #19 yang disebut rencana terdahulu tidak dijadikan baseline operasi. `main` saat pemeriksaan berada pada commit `496d743fd0cbce88e297b39440569cb0bc84d159`, yakni merge PR #4 yang menambahkan audit #20. Perbandingan `614b5d7..main` menunjukkan satu-satunya perubahan adalah file dokumentasi audit #20; source aplikasi `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, dan seluruh `src/` identik dengan SHA baseline yang diminta. Baseline source yang dianalisis dengan demikian tepat SHA #3, dan audit #20 yang lengkap tersedia di repository.

Pemeriksaan statis memverifikasi ulang alur saat ini terhadap source. Risiko partial write adalah kemungkinan dari urutan source, bukan klaim bahwa kerusakan sudah terjadi pada data produksi. Tidak dilakukan runtime/staging test, akses Sheets/Drive, atau pemeriksaan deployment.

## 2. Ruang lingkup dan dasar keputusan

Dokumen ini menetapkan rekomendasi kontrak identitas, fingerprint, status, respons, retry, dan recovery untuk replace-master, pembayaran, revisi, pembatalan, input meter, menu Sheets, dan offline queue. `TXN_JOURNAL` belum ada pada source. Struktur journal atau perubahan schema Google Sheets memerlukan persetujuan terpisah pemilik repository dan pemilik spreadsheet. Tidak ada perubahan kontrak API aktif dalam dokumen ini.

Konvensi bukti:

- **Terbukti source**: perilaku terlihat pada fungsi/file yang disebut.
- **Rekomendasi**: kontrak sasaran yang diusulkan, bukan perilaku yang sudah tersedia.
- **Keputusan pemilik**: pilihan produk/operasi yang harus disetujui sebelum implementasi.
- **Belum terbukti**: memerlukan uji runtime/staging; dokumen tidak mengklaim hasilnya.

## 3. Peta entry point dan temuan source aktual

### 3.1 Dispatcher, lock, audit ID, dan journal

`Api.gs:doPost` mengambil ScriptLock dengan `waitLock(25000)` untuk jalur write dan membuat `requestId = Utilities.getUuid()` di setiap pemanggilan (`Api.gs:207-223`). `requestId` dikirim ke `tulisAudit_` setelah fungsi bisnis berhasil (`Api.gs:485-535`); ia tidak berasal dari klien dan berganti tiap retry. Respons error internal di `doPost` menyatakan `retryable: true`, meskipun exception dapat muncul setelah sebagian write.

Write API `saveMeter`, `processPayment`, `revisePayment`, `cancelPayment`, dan `syncAllData`/`syncDatabase` diarahkan dari `doPost` ke fungsi bisnis di `Code.gs`/`Api.gs`. `doPost` menyerialkan request API yang melalui dispatcher, tetapi sejumlah endpoint baca dilayani sebelum lock. Menu Sheets mengambil lock tersendiri dengan `tryLock(10000)` lalu memanggil fungsi bisnis secara langsung. Belum ada pemeriksaan `TXN_JOURNAL`, operation ID generik, fingerprint, atau recovery handler pada source (`Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`).

Audit #20 membuktikan `AUDIT_LOG` adalah audit pasca-aksi, bukan write-ahead journal; CacheService untuk revisi bersifat sementara; PropertiesService bukan journal transaksi; dan `flush()` bukan commit/rollback ACID. Sumber rujukan desain ini tetap memiliki keterbatasan tersebut.

### 3.2 Peta jalur

| Jalur | Jalur aktual dan payload/identitas yang terverifikasi | Perilaku identitas, retry, duplikasi, dan risiko partial |
|---|---|---|
| **1. Replace-master / sinkronisasi semua data** | UI sinkronisasi `SyncModal.tsx` mengirim `action`, `mode`, pelanggan, meter, transaksi, setting, versi data, timestamp; `App.tsx` membentuk `syncAllData` payload `replace-master` atau `append-missing` (`SyncModal.tsx:418-435`, `App.tsx:3763-3780`). API `doPost` mengirimnya ke `sinkronkanSemuaDataDariApp` (`Api.gs:421-424`; fungsi `Api.gs:2644+`). `expectedDataVersion` dan `confirmPhrase` bukan identity. | Tidak ada operation ID. Timestamp dikirim hanya dari SyncModal, bukan key operasi. Request retry/klik ulang menjadi eksekusi baru; versi data mencegah stale write, bukan deduplikasi. Replace membuat backup Drive, membentuk sebagian baris di memori, lalu menulis SETTING, clear/write DATA PELANGGAN, clear/write INPUT METER (`Api.gs:2644-...`). Tidak ada rollback/read-back komprehensif. Riwayat pembayaran tidak ditimpa pada replace mode. Gagal di antara tahapan berpotensi meninggalkan master parsial; efek foto Drive juga perlu direkonsiliasi. |
| **2. Pembayaran melalui API** | `PembayaranView.tsx` membuat `noTransaksi` berbasis tanggal/waktu dan random UUID 8 karakter atau `Math.random` sebelum `onProcessPayment` (`PembayaranView.tsx:230-260`). `App.tsx` mengirim `processPayment` beserta `noTransaksi`, pelanggan, jumlah, metode, keterangan, periode dan metadata (`App.tsx:4501-...`). `Api.gs:doPost` memanggil `prosesPembayaran` (`Api.gs:288-318`). | `noTransaksi` bertahan pada payload offline item yang sama dan server mencari key itu di RIWAYAT. Tetapi server tidak membandingkan fingerprint. ID yang sudah ada mengembalikan `alreadyProcessed` berdasarkan ID saja, serta dapat memperbarui saldo pada kondisi tertentu; tidak menjamin mirror PEMBAYARAN/meter/arsip. Nominal yang diterapkan dapat berbeda dari jumlah diterima karena dibatasi tunggakan. Write RIWAYAT, PEMBAYARAN, saldo pelanggan, dan status meter dilakukan terpisah sebelum `flush()` (`Code.gs:1058-1258`); partial write dapat meninggalkan keadaan berbeda. |
| **3. Pembayaran melalui menu Google Sheets** | `Code.gs:dialogPembayaran` meminta ID pelanggan dan nominal, memperoleh ScriptLock, kemudian memanggil `prosesPembayaran(..., requestedNoTransaksi="", ...)` (`Code.gs:2304-2350`). `prosesPembayaran` membuat `TRX-...-UUID` pada server saat eksekusi (`Code.gs:1172-1175`). | Tidak ada operation ID/persistensi sebelum mutasi. Klik ulang setelah timeout/respons hilang membuat `noTransaksi` baru dan dapat membuat transaksi/refund saldo ulang. ScriptLock mencegah dua eksekusi menu serentak hanya selama lock hidup, bukan mendeteksi intent yang tertunda. Write pembayaran multi-sheet sama dengan API. |
| **4. Revisi pembayaran** | API `revisePayment` memanggil `revisiPembayaranApi(data, session)` (`Api.gs:320-332`; `Code.gs:1310-1545`). UI `App.tsx:executeRevisePayment` membuat `actionId` acak saat remote call, lalu mengirim target transaksi, nominal baru, metode, kasir, keterangan, alasan dan izin periode (`App.tsx:4941-...`, `5047-...`). Permintaan approval juga memanggil fungsi backend dengan ID pengajuan sebagai `actionId` (`Api.gs:3996-4002`). | Queue retry atas item yang sama mempertahankan actionId, tetapi pengulangan aksi UI menghasilkan ID baru. Cache `AIR_REVPAY_<actionId>` 6 jam dan penanda `[id:...]` di CATATAN tidak menyimpan fingerprint; cache hit mengembalikan sukses tanpa membandingkan payload. Revisi menulis mirror, saldo, status meter/arsip, lalu RIWAYAT dan cache (`Code.gs:1310-1545`), sehingga partial update dapat menerapkan delta ulang. Tidak ditemukan menu Sheets terpisah untuk revisi nominal pembayaran. |
| **5. Pembatalan pembayaran** | API `cancelPayment` mengirim noTransaksi, alasan, izin periode; tidak mengirim actionId (`App.tsx:5190-...`, `5272-...`; `Api.gs:350-360`). Menu `dialogRevisiPembayaran` (nama aktual menyesatkan; fungsinya pembatalan) meminta noTransaksi/alasan dan memanggil `batalkanPembayaran` langsung (`Code.gs:2352-...`). | `noTransaksi` mengidentifikasi pembayaran yang dibatalkan, bukan permintaan refund. Server menganggap selesai jika RIWAYAT sudah `DIBATALKAN`, namun saldo ditambah sebelum status RIWAYAT ditulis (`Code.gs:1548-1700`). Kegagalan setelah penambahan saldo tetapi sebelum penanda RIWAYAT memungkinkan retry menambah saldo lagi. Menu/API tidak berbagi identity aksi. |
| **6. Input meter melalui API** | `App.tsx` mengirim `saveMeter` berisi customer ID, meter kini, periode, foto, dan flag lonjakan (`App.tsx:4260-...`). API mengecek periode lalu memanggil `catatMeterPelanggan` (`Api.gs:268-287`). | Tidak ada operation ID/actionId. Fungsi mengembalikan `alreadyProcessed` jika nilai meter yang tersimpan sama; meter berbeda ditolak sebagai sudah dicatat. Ini hanya cek state meter, bukan identity intent/fingerprint, dan tidak membuktikan saldo/tagihan/foto seluruhnya selesai. Meter, tarif/tunggakan, kalkulasi, status pelanggan, dan foto Drive ditulis dalam beberapa tahap (`Code.gs:572-738`); error dapat menyisakan efek parsial. |
| **7. Input meter melalui menu Google Sheets** | `Code.gs:dialogInputMeter` meminta customer/meter, mengambil ScriptLock, lalu memanggil `catatMeterPelanggan` (`Code.gs:2150-2200`). | Tidak ada operation ID atau penyimpanan intent. Nilai sama dapat dijawab sudah tercatat, nilai lain ditolak; operasi parsial yang menyentuh bagian lain tidak punya recovery key. Klik ulang tidak dibedakan dari operasi baru. |
| **8. Retry offline** | `src/utils/offlineSync.ts` menyimpan `OfflineActionItem` (`id`, `createdAt`, `payload`, owner, attempts, nextRetryAt) ke localStorage. ID queue `q-...` dibuat saat enqueue; bukan operation ID. `stamp()` menambahkan konteks/periode/tanggal client (`offlineSync.ts:...`). Retry mengirim payload item yang sama dengan `offlineQueued: true` (`offlineSync.ts:...`, 831-840). Pembayaran membawa noTransaksi dari awal; revisi menyimpan actionId dalam payload; pembatalan tidak punya actionId. | ID queue bertahan selama item tersimpan, namun cache server tidak dipakai untuk identity. Timeout/HTTP ambigu ditahan dan diberi backoff; respons JSON `success:true` saat ini menyebabkan item dihapus (`offlineSync.ts:...` sekitar 930-950), tanpa memeriksa lifecycle journal karena status itu belum ada. Respons terminal `success:false` dipindah ke dead-letter setelah persistensi berhasil. Kegagalan simpan queue/dead-letter berusaha mempertahankan item, tetapi pembaruan retry dapat gagal. |
| **9. Recovery transaksi** | Tidak ditemukan fungsi/status/API/menu `TXN_JOURNAL`, operationId generik, atau handler recovery di `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, `src/`. | Belum tersedia. Recovery yang dirancang harus mengambil operation ID asal, bukan mengulang fungsi transaksi mentah atau membuat identity baru. Tanpa journal/snapshot tepercaya, recovery otomatis tidak dapat dibuktikan aman. |

**Lokasi referensi tambahan:** `Api.gs:207-223, 2644-..., 2924-...`; `Code.gs:572-738, 1058-1258, 1310-1700, 2150-2378`; `src/App.tsx:3763-3780, 4260-..., 4501-..., 4941-5055, 5190-5280`; `src/components/views/PembayaranView.tsx:230-260`; `src/components/modals/SyncModal.tsx:418-435`; `src/utils/offlineSync.ts:120-130, 494-..., 528-..., 600-..., 830-...`. Lokasi dan fungsi di atas adalah bukti source, bukan kontrak target.

## 4. Kontrak operation ID

### 4.1 Definisi dan format yang direkomendasikan

Operation ID (`operationId`) adalah identitas permanen **satu intent bisnis**, unik di dalam satu aplikasi/deployment AMS yang memakai satu journal. Bentuk yang direkomendasikan:

`ams1:<operation-kind>:<UUID-v4>`

Contoh konseptual: `ams1:payment:550e8400-e29b-41d4-a716-446655440000`. Prefix menunjukkan versi kontrak/jenis untuk diagnosa, UUID adalah komponen unik. Validasi format dan panjang harus ditetapkan seragam di klien GAS dan browser. Ruang lingkup unik minimum adalah seluruh tabel journal pada deployment AMS; operation ID tidak boleh didaur ulang setelah terminal/arsip.

UUID v4 disarankan untuk uniqueness, bukan sebagai penyimpan payload atau jaminan deduplikasi tersendiri. Pembuatnya adalah pihak pemulai yang mampu menyimpannya durable sebelum side effect (frontend/API client atau handler menu dengan journal); semua komponen berikutnya hanya meneruskan ID tersebut. Untuk Google Sheets menu, backend membuat UUID hanya setelah pencarian operasi pending dan sebelum menulis PREPARED; journal PREPARED menjadi penyimpanan durable pertama. Tidak ada side effect bisnis sebelum PREPARED terverifikasi.

### 4.2 Perbedaan identity

| Nilai | Peran yang disarankan | Bukan |
|---|---|---|
| `operationId` | Identitas satu intent lintas API, offline retry, menu, status, dan recovery. Satu nilai stabil sampai terminal. | Bukan request/attempt ID atau business object ID. |
| `noTransaksi` | ID objek pembayaran pada RIWAYAT/PEMBAYARAN; identitas bisnis pembayaran yang sudah diterima/ditetapkan. Dihasilkan satu kali sebelum operasi pembayaran dan menjadi business key setelah ada. | Bukan identity request cancel/revise dan bukan fingerprint. |
| `actionId` | Nama legacy bagi key revisi meter/pembayaran. Hanya dapat menjadi alias `operationId` bila format, persistence, semantics, fingerprint binding, dan lifetime dipastikan; source kini tidak memenuhi kontrak itu. | Bukan identity khusus “action” yang bisa diganti pada tiap klik; tidak otomatis durable karena tersimpan di cache/catatan. |
| Business key | Menentukan entitas/rentang bisnis yang ditargetkan dan konflik operasi bersamaan. | Bukan unik untuk setiap intent. Pelanggan+nominal saja tidak cukup. |
| `intentFingerprint` | Hash canonical intent bisnis sebelum `noTransaksi` tersedia; dipakai untuk menemukan intent pembayaran pending. Memiliki `intentFingerprintVersion` sendiri. | Bukan identitas operasi atau bukti payload lengkap. Tidak memasukkan `noTransaksi`. |
| `operationFingerprint` | Hash canonical payload efek bisnis lengkap setelah identitas bisnis lengkap tersedia; memverifikasi penggunaan ulang `operationId`. Memiliki `operationFingerprintVersion` sendiri. | Bukan `operationId`; tidak boleh berubah selama retry dengan ID yang sama. |
| `requestId` audit | Korelasi satu HTTP/API invocation di AUDIT_LOG; boleh baru pada setiap retry. | Bukan operation ID, tidak boleh digunakan untuk deduplikasi/recovery. |
| Queue `item.id` | ID lokal antrean untuk mengelola item dan backoff. | Bukan identity server; item baru untuk operasi sama dapat memiliki ID queue berbeda. |

### 4.3 Aturan binding dan lifecycle

1. Identitas dibuat sekali saat intent baru dimulai dan sebelum side effect bisnis. Untuk pembayaran, persistensikan `operationId`, `noTransaksi`, kedua fingerprint beserta versinya, payload yang diperlukan, dan status `PREPARED` ke journal durable; baca ulang dan validasi sebelum write bisnis.
2. Retry, timeout, respons hilang, reload, antrean offline, perubahan cache, dan recovery meneruskan `operationId`, `noTransaksi`, kedua fingerprint/versi, dan payload bisnis asal yang sama. Jangan membuat ID atau fingerprint baru untuk menyelesaikan operasi pending.
3. Journal lookup dilakukan di bawah lock. Tepat satu record aktif/terminal per ID; record duplikat, row tidak lengkap, atau fingerprint rusak berarti fail-closed/`MANUAL_REVIEW`.
4. `operationId` sama + `operationFingerprint` dan versinya sama mengembalikan status operasi itu atau menjalankan recovery yang diizinkan; tidak mengeksekusi efek bisnis dari awal. `intentFingerprint` dipakai untuk pending lookup sebelum `noTransaksi` tersedia, bukan untuk menggantikan verifikasi payload final.
5. `operationId` sama + `operationFingerprint` berbeda (atau versinya tidak dapat dibandingkan secara aman) mengembalikan conflict/fail-closed tanpa write bisnis; jangan menimpa fingerprint tersimpan.
6. Operasi terminal tidak di-apply ulang. `COMMITTED` hanya mengembalikan hasil tersimpan; `RECOVERED` dan `MANUAL_REVIEW` menolak retry otomatis pada ID itu.
7. Untuk bisnis baru pada objek sama setelah intent sebelumnya terminal, operator/client harus menyatakan intent baru secara eksplisit dan memperoleh ID baru. Pembatalan untuk satu pembayaran hanya boleh memiliki satu refund berhasil; revisi berikutnya adalah operasi baru yang menargetkan transaksi yang sama setelah status revisi sebelumnya diketahui.
8. Jika operation ID hilang/tidak valid, jangan membuat pengganti otomatis pada server untuk retry yang tak dapat dikorelasikan. Tolak tanpa mutasi; lakukan status lookup/manual recovery menggunakan referensi yang ada.

## 5. Spesifikasi fingerprint

`intentFingerprint` dan `operationFingerprint` adalah nilai berbeda dengan tujuan, cakupan, dan versi skema masing-masing. Keduanya hanya mencakup representasi **efek bisnis yang dimaksudkan**, bukan seluruh JSON transport. Untuk pembayaran baru, `intentFingerprint` dihitung sebelum `noTransaksi` tersedia dan tidak memasukkan `noTransaksi`; `operationFingerprint` dihitung setelah nomor itu dipesan dan mengikat seluruh payload bisnis final. Simpan pasangan versi/nilai secara terpisah. Jenis operasi, lingkup tenant/deployment, target bisnis, dan field efek dinormalisasi sesuai skema masing-masing, lalu diserialisasi deterministik dan di-hash.

### 5.1 Field per jenis operasi

Kecuali untuk pembayaran baru yang secara eksplisit mendefinisikan kedua fingerprint, field pada baris operasi berikut adalah cakupan `operationFingerprint` dengan `operationFingerprintVersion`.

| Jenis | Wajib masuk fingerprint |
|---|---|
| **Replace-master** | `operation-kind`, mode `replace-master`, `operationFingerprintVersion`, workbook/deployment scope; settings yang benar-benar akan diubah; seluruh pelanggan dan record meter yang akan mengganti master dengan field hasil normalisasi, termasuk urutan baris jika urutan akan dipertahankan oleh apply. Referensi foto memakai digest konten atau identity immutable yang terverifikasi, bukan URL sementara/local ID. `transactions` tidak dimasukkan bila jalur replace memang tidak menerapkannya; kontrak harus menolak/abaikan eksplisit, bukan diam-diam mengubah cakupan. |
| **Pembayaran baru** | **`intentFingerprint`:** skema/jenis `payment.create`, lingkup deployment, customer ID canonical, jumlah pembayaran yang diterima, metode, periode, tanggal bisnis relevan yang dibekukan pada intent, dan keterangan bisnis yang disimpan. Tidak memasukkan `noTransaksi`. **`operationFingerprint`:** skema/jenis dan seluruh field efek bisnis yang disepakati untuk operasi pembayaran lengkap, termasuk `noTransaksi` yang sudah dipesan serta field intent di atas dan field bisnis final lain yang akan diterapkan (termasuk hasil kalkulasi yang dibekukan dalam rencana bila relevan). Metadata snapshot, progress, dan transport tidak ikut kecuali menjadi efek bisnis. Masing-masing mempunyai versi skema terpisah. Keduanya mengecualikan `operationId`, `requestId`, `actionId`, queue ID, retry count, server timestamp, dan metadata transport. |
| **Revisi pembayaran** | Jenis `payment.revise`, target `noTransaksi`, nominal baru, metode baru canonical, keterangan bisnis baru, alasan canonical, periode/allow-closed-period semantics bila mempengaruhi kelayakan, `operationFingerprintVersion`. Identitas actor tersimpan di audit metadata, bukan fingerprint kecuali kebijakan bisnis memutuskan actor adalah bagian intent. |
| **Pembatalan/refund** | Jenis `payment.cancel`, target `noTransaksi`, alasan canonical, status/periode override yang mempengaruhi izin, `operationFingerprintVersion`. Target transaksi adalah identitas objek; operation ID tetap terpisah. Actor dicatat di metadata audit. |
| **Input meter baru** | Jenis `meter.record`, customer ID canonical, meter kini, periode/siklus pembacaan, referensi foto sebagai digest konten atau `null`, `operationFingerprintVersion`. Flag konfirmasi lonjakan adalah bukti otorisasi/precondition, bukan hasil bisnis; simpan terpisah dan jangan sampai perubahan checkbox membuat retry beridentitas sama dianggap payload berbeda. |
| **Retry offline** | Muat ulang fingerprint asal beserta versi asal tanpa membentuk ulang; untuk pembayaran pertahankan kedua pasangan fingerprint/versi. `offlineQueued`, `attempts`, `nextRetryAt`, token, queue ID, dan perubahan transport tidak masuk. Tanggal/nominal/periode bisnis yang ditetapkan saat enqueue harus dibekukan pada payload intent. |
| **Recovery/status** | Tidak membentuk fingerprint baru. Referensikan `operationId` asal dan validasi `operationFingerprint`/versinya terhadap record asal; untuk pending lookup pembayaran, gunakan juga `intentFingerprint`/versinya yang tersimpan. Recovery plan/progress merupakan metadata lifecycle terpisah. |

### 5.2 Normalisasi dan perbedaan nilai

- Gunakan allowlist field berdasarkan versi skema fingerprint yang bersangkutan; abaikan urutan property JSON dan field transport yang tidak memiliki efek bisnis. Objek diurutkan berdasarkan nama key sebelum serialisasi canonical.
- ID pelanggan dan noTransaksi dinormalisasi dengan trim dan aturan case yang disepakati. Source saat ini kerap uppercase untuk pencarian pelanggan tetapi mempertahankan ID asli di sel; kontrak target harus menetapkan canonical form tanpa mengubah business value historis secara diam-diam.
- Rupiah: integer non-negatif/positif sesuai validasi aksi, direpresentasikan sebagai integer basis-10 tanpa pemisah ribuan/desimal locale. Nilai invalid/non-finite/pecahan harus ditolak, bukan dikoersi ke nol.
- Meter: angka finite dalam rentang domain aplikasi, direpresentasikan dengan format desimal invariant yang disepakati (hindari representasi locale dan floating-point yang berbeda). `0` adalah nilai angka yang sah, tidak sama dengan `null` atau string kosong.
- Tanggal/periode: konversi ke format canonical bisnis yang menyertakan zona/semantik yang ditetapkan (mis. periode `YYYY-MM`; timestamp bisnis dinormalisasi ke Asia/Jakarta lalu format ISO yang fixed). Jangan memasukkan server timestamp/attempt time. Retry tidak boleh mengganti tanggal yang sudah dibekukan saat enqueue.
- Bedakan `null`, field tidak ada, string kosong, angka nol, dan nilai invalid. `null`/absent hanya boleh disatukan jika schema secara eksplisit mendefinisikan keduanya identik; empty string jangan otomatis menjadi 0. Field invalid menyebabkan penolakan sebelum fingerprint/PREPARED.
- Array diperlakukan sesuai semantics: jika urutan mempengaruhi hasil/baris, urutan adalah bagian fingerprint. Bila kelak dipilih order-insensitive, normalisasikan/sort dengan key unik yang sama untuk apply dan fingerprint, lalu validasi duplikat. Jangan mengurutkan hash saja tanpa mengurutkan input apply.
- Foto: data URL dan reference offline IndexedDB berbeda bentuk untuk payload yang sama. Fingerprint tidak boleh bergantung pada ref lokal yang berubah; hitung digest konten canonical saat enqueue atau simpan identity content digest stabil. Jika versi payload lama tidak memiliki digest foto, perlakukan sebagai legacy dan jangan menganggap konten foto ekuivalen tanpa verifikasi.
- Keterangan/alasan yang disimpan sebagai efek transaksi masuk setelah trimming dan normalisasi Unicode yang disepakati; actor label, request ID, whitespace transport, urutan properti JSON dan flag jaringan tidak boleh membuat retry berubah fingerprint. `operationId` sama harus tetap terikat pada `operationFingerprint` dan versinya yang sama.

### 5.3 Algoritma dan kompatibilitas lintas GAS/browser

Rekomendasi: canonicalization berversi yang eksplisit + SHA-256 pada UTF-8 canonical byte sequence. Hindari hash atas `JSON.stringify()` mentah, karena urutan key/angka/tanggal/reference foto dapat berbeda. Jangan menetapkan implementasi atau encoding hasil hash sebelum membuktikan kompatibilitas GAS dan browser. GAS memiliki API `Utilities.computeDigest`, tetapi detail canonical byte encoding, konversi byte signed/unsigned, dan base64url perlu dibuktikan dengan test vectors yang sama pada GAS dan TypeScript; tidak ada runtime proof dalam tugas ini.

Sebelum implementasi, pemilik harus menyetujui test vectors yang mencakup object key order berubah, nilai 0/null/empty/invalid, tanggal/angka lintas locale, foto dataURL vs offline ref, dan payload versi lama. Lakukan perhitungan di dua lingkungan staging, bandingkan canonical byte sequence dan digest byte-for-byte. Perubahan aturan canonicalization memerlukan versi skema fingerprint terkait yang baru; jangan membandingkan digest dari versi berbeda seolah-olah skemanya sama atau mengubah interpretasi versi lama secara in-place.

### 5.4 TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN

Matriks berikut adalah kontrak dokumentasional, bukan bukti test runtime. Setiap baris berlabel **TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN**.

| # | Label | Kondisi | Hasil yang diharapkan |
|---|---|---|---|
| 1 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Intent bisnis sama, tetapi urutan properti JSON berbeda. | Setelah normalisasi/canonicalization dengan versi skema yang sama, `intentFingerprint` sama. |
| 2 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Intent pembayaran dihitung sebelum `noTransaksi` tersedia. | `intentFingerprint` tetap dapat dihitung dari field bisnis intent dan tidak bergantung pada `noTransaksi`. |
| 3 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Intent pembayaran sama, tetapi `noTransaksi` yang dipesan berbeda. | `intentFingerprint` sama; `operationFingerprint` berbeda karena `noTransaksi` adalah bagian payload operasi lengkap. |
| 4 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | `operationId`, `operationFingerprint`, dan versinya sama dengan record yang ada. | Kembalikan status/hasil operasi existing; jangan jalankan mutasi bisnis lagi. |
| 5 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | `operationId` sama tetapi `operationFingerprint` berbeda. | Tolak sebagai `IDEMPOTENCY_CONFLICT`, non-retryable, tanpa mutasi dan tanpa mengganti fingerprint tersimpan. |
| 6 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Operasi pembayaran dengan intent identik masih pending lalu intent identik diajukan lagi dari menu Sheets. | Temukan satu operasi pending; jangan membuat `operationId` atau `noTransaksi` baru; kembalikan referensi untuk status/recovery. |
| 7 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Operasi lama `COMMITTED`; operator secara eksplisit memulai pembayaran baru yang identik. | Intent baru diperbolehkan dengan `operationId` baru dan `noTransaksi` baru; kesamaan pelanggan/nominal tidak mencegah intent baru. |
| 8 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Pending lookup menemukan dua kandidat yang cocok atau bukti journal tidak tepercaya. | Hentikan tanpa memilih otomatis; tandai/arahkan ke `MANUAL_REVIEW`; jangan membuat identitas atau mutasi baru. |
| 9 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Retry offline setelah restart browser. | Queue meneruskan `operationId`, `noTransaksi`, kedua fingerprint beserta versi, dan payload bisnis yang sama; tidak membentuk identitas/fingerprint baru. |
| 10 | TEST VECTOR / EXPECTED CONTRACT — BELUM DIJALANKAN | Fingerprint tersimpan dan fingerprint pembanding memiliki versi skema berbeda. | Jangan bandingkan digest seolah-olah skemanya sama; gunakan verifikasi versi yang eksplisit atau hentikan fail-closed untuk pemeriksaan/manual review. |

## 6. Kontrak per entry point

Semua aturan pada tabel adalah rancangan. Kolom current source pada §3 tetap deskripsi perilaku yang terbukti sekarang.

| Entry point | Pencipta & penyimpanan ID | Business key & fingerprint | Retry, klik ulang, pending/conflict/terminal | Hubungan journal |
|---|---|---|---|---|
| **Replace-master** | UI membentuk identity sekali untuk intent replace; simpan di draft durable bersama payload. Jika menu/klien tidak bisa persist, backend harus membuat hanya setelah lookup pending dan menulis PREPARED verified sebelum apply. | Scope workbook + kind replace; `operationFingerprint` mengikat seluruh settings/customers/meters yang diterapkan (bukan gabungan pelanggan-nominal). | Retry memakai ID dan `operationFingerprint` yang sama. Klik ulang pending → status/recovery; payload berbeda untuk ID sama → conflict. Pending replace mengunci replace lain pada scope workbook. COMMITTED tidak diulang; RECOVERED/MANUAL_REVIEW tidak auto-retry. | Jurnal menyimpan snapshot/refs, target sheets SETTING/DATA PELANGGAN/INPUT METER, before/after dan verify. Backup yang sudah ada bukan journal atau commit. |
| **Pembayaran API online** | Client menormalisasi intent dan menghitung `intentFingerprint`/versi terlebih dahulu. Server resolver/begin-intent di bawah `ScriptLock` mencari pending sebelum membuat `operationId` atau `noTransaksi`. Hanya intent baru eksplisit yang membentuk keduanya sekali dan menyiapkan operasi. | Definisi dan field kedua fingerprint sama dengan §5.1. Business key pembayaran adalah `noTransaksi`; scope pelanggan/periode menjadi constraint konflik, bukan pengganti identity. | Retry resolver yang responsnya hilang setelah `PREPARED` harus menemukan operasi existing. Pending cocok tidak membuat ID/nomor baru; payload berbeda untuk ID sama menghasilkan conflict. | Journal mengatur RIWAYAT, PEMBAYARAN mirror, saldo pelanggan, status meter, progress dan recovery. |
| **Pembayaran API replay offline** | Client boleh membentuk identitas lokal hanya saat benar-benar offline. Sebelum enqueue, simpan `operationId`, `noTransaksi`, kedua fingerprint/versi, dan payload bisnis asli yang telah dibekukan secara durable dan konsisten. | Gunakan definisi dan pasangan fingerprint/versi asal yang sama dengan §5.1; queue `item.id` tetap identitas antrean lokal. | Replay mengikuti resolver di §6.3. Tidak mengganti/merge `operationId` queue secara diam-diam; pending-match dengan ID berbeda menahan queue dan tidak menjalankan mutasi. | Menggunakan journal dan lifecycle yang sama dengan API online; tidak ada jalur apply terpisah. |
| **Pembayaran menu Sheets** | Ikuti urutan wajib §6.1: validasi/normalisasi intent dan hitung `intentFingerprint`; cari pending di bawah lock sebelum membuat `operationId` atau `noTransaksi`. Hanya jika tidak ada kandidat dan operator eksplisit memulai intent baru, buat ID dan pesan nomor sekali, hitung `operationFingerprint`, lalu simpan keduanya beserta versinya di `PREPARED` yang di-read-back. | Gunakan definisi dan field kedua fingerprint yang sama dengan §5.1. Pending lookup membandingkan intent penuh (customer canonical, jumlah diterima, metode, periode/tanggal bisnis, keterangan), bukan customer+nominal saja; `noTransaksi` hanya ada di `operationFingerprint`. | Tepat satu pending match → jangan buat ID/nomor baru, kembalikan referensi untuk status/recovery. Lebih dari satu kandidat atau data tak tepercaya → `MANUAL_REVIEW`, tanpa pilihan otomatis. Setelah operasi terminal, pembayaran baru identik hanya setelah operator eksplisit memulai intent baru dengan ID baru. | Sama dengan pembayaran API; kedua entrypoint harus memanggil handler journal bersama. |
| **Revisi pembayaran** | Client membuat identity sekali per revisi intent dan menyimpannya dalam durable draft/queue. `actionId` hanya dapat diteruskan sebagai alias setelah kontrak disetujui. | Business key target `noTransaksi`; satu revisi aktif per transaksi. `operationFingerprint` termasuk nilai/metode/alasan/target revision dan versinya. | Retry/klik ulang saat pending → status/recovery untuk ID dan `operationFingerprint` lama. Revisi baru hanya setelah revisi lama terminal dan operator memulai perubahan baru. Payload berbeda untuk ID sama conflict. Terminal tidak mengulang delta saldo. | Snapshot nilai sebelum/sesudah untuk RIWAYAT, PEMBAYARAN, pelanggan, meter, arsip; progress dan read-back. |
| **Pembatalan pembayaran** | Client/menu memperoleh operation ID sebelum write; jangan menganggap noTransaksi cukup. Satu cancel/refund successful maksimum per noTransaksi. | Business key unik refund: target `noTransaksi` dengan constraint “maksimum satu pembatalan berhasil”. `operationFingerprint` termasuk alasan/izin periode dan versinya. | Pending cancel memblokir cancel baru dan semua jalur menu/API mengarah status/recovery. Klik ulang setelah COMMITTED mengembalikan hasil existing, bukan menambah saldo. Cancel ulang dengan alasan berbeda tidak membuat refund kedua; payload berbeda untuk operationId sama conflict. | Simpan saldo target absolut (bukan instruksi `saldo + jumlah`) dan perubahan status/mirror/arsip untuk recovery idempoten. |
| **Input meter API** | Client membuat dan menyimpan ID bersama target payload sebelum request/enqueue. | Business key customer + periode/siklus meter; `operationFingerprint` mencakup customer, meterKini, period, photo digest, dan versinya. | Retry dengan ID/`operationFingerprint` sama mencari status. Pending pada customer/siklus memblokir input berbeda sampai status diketahui. Input periode/siklus baru merupakan intent baru. Jangan menganggap `alreadyProcessed` berdasarkan angka saja sebagai proof seluruh operasi selesai. | Snapshot nilai meter/tagihan/status/pelanggan dan foto ref; efek Drive ditelusuri dalam lifecycle. |
| **Input meter menu Sheets** | Lookup pending berdasarkan customer + periode/siklus sebelum ID baru; tampilkan operation/status dan recovery yang diizinkan. Jika tidak pending, buat ID lalu PREPARED. | Business key customer + periode/siklus (bukan angka meter saja). `operationFingerprint` sama seperti API, foto `null` bila tidak ada. | Klik ulang pending tidak membuat ID baru. Klik ulang setelah terminal harus meminta intent baru secara jelas; nilai berbeda pada key sama saat pending conflict/block. | Handler identik dengan API; jangan nested-lock dengan `catatMeterPelanggan` wrapper baru. |
| **Retry offline** | `operationId`, `noTransaksi` bila pembayaran, kedua fingerprint/versi, dan payload schema disimpan bersama secara durable saat enqueue; queue `item.id` tetap hanya local queue identity. | Business key dan fingerprint operasi asal tidak berubah; stempel `offlineQueued` dan retry metadata bukan bisnis. | Restart/cache expiry/respons hilang tetap mengirim semua identitas/fingerprint/payload asal. Pending tidak dihapus dari queue; lakukan poll/status/recovery dengan ID sama. Hapus queue hanya setelah status terminal dipahami: COMMITTED dapat dihapus; RECOVERED/MANUAL_REVIEW dipindah ke catatan terminal/dead-letter yang durable dan dapat diperiksa, bukan di-resubmit otomatis. | Queue mengirim ke handler jurnal yang sama; tidak boleh ada jalur apply offline berbeda. |
| **Status lookup dan recovery** | Tidak membuat ID atau fingerprint baru; dipanggil dengan `operationId` asal dari journal. | Cari record berdasarkan `operationId`; validasi `operationFingerprint` dan versinya terhadap record asal. Untuk pending lookup sebelum nomor tersedia, gunakan `intentFingerprint` dan versinya yang tersimpan. | Mismatch atau versi tidak dapat dibandingkan secara aman → conflict/fail-closed. Status pending hanya pemeriksaan atau recovery yang diizinkan dengan identitas dan payload asal. `COMMITTED`, `RECOVERED`, `MANUAL_REVIEW` tidak memicu apply otomatis. | Baca/write progress journal di bawah lock; verifikasi seluruh invariant. Tidak membuat fingerprint baru atau mengulang operasi bisnis secara buta. |

### 6.1 Pending lookup dari menu

Menu Google Sheets perlu berperilaku fail-closed sebelum membuat identitas baru. Urutan pembayaran baru berikut wajib dan tidak boleh ditukar:

1. Validasi input dan normalisasi field intent pembayaran.
2. Hitung `intentFingerprint` menggunakan `intentFingerprintVersion`; `noTransaksi` belum diperlukan dan tidak dimasukkan.
3. Ambil lock bersama, validasi journal, lalu lakukan pending lookup di bawah lock sebelum membuat `operationId` atau `noTransaksi`.
4. Jika tepat satu intent pending cocok, jangan membuat `operationId` atau `noTransaksi` baru. Kembalikan referensi operasi itu untuk pemeriksaan status/recovery yang diizinkan.
5. Jika lebih dari satu kandidat cocok atau data journal/lookup tidak dapat dipercaya, hentikan proses dan arahkan ke `MANUAL_REVIEW`; jangan memilih kandidat otomatis.
6. Hanya jika tidak ada intent pending yang cocok dan operator secara eksplisit memulai intent baru: bentuk `operationId` satu kali, pesan `noTransaksi` satu kali, hitung `operationFingerprint` dari payload bisnis lengkap dengan `operationFingerprintVersion`, lalu simpan kedua fingerprint beserta versi masing-masing dan payload lengkap ke `PREPARED`. Lakukan read-back dan validasi sebelum side effect bisnis.
7. Retry/status/recovery menggunakan `operationId`, `noTransaksi`, kedua fingerprint/versi, dan payload bisnis yang sama. Setelah operasi terminal, pembayaran identik yang memang baru hanya boleh dilakukan setelah operator secara eksplisit memulai intent baru dengan `operationId` baru.

Untuk cancel/revise/meter, gunakan target object/cycle key untuk mencari operasi aktif, bukan hanya nilai payload. Pending pada target memblokir aksi bertentangan walaupun nominal/alasan/meter berbeda. Semua pemeriksaan bergantung-state dan penulisan `PREPARED` dilakukan di bawah lock sesuai kontrak lifecycle.

Sesuai keputusan D-07 di #24, pembayaran identik yang sah hanya boleh dibuat sebagai operasi baru setelah status terminal operasi sebelumnya dipastikan dan operator secara eksplisit memulai intent pembayaran baru dengan `operationId` baru. Kesamaan customer, nominal, periode, atau fingerprint bukan dasar untuk menganggap intent itu duplikat secara permanen. Jika operasi sebelumnya masih pending atau statusnya belum dapat dipastikan, jangan membuat operasi baru; lanjutkan pemeriksaan status/recovery operasi existing.

### 6.2 Resolver pembayaran API online

API online wajib menyelesaikan intent melalui resolver/begin-intent sebelum mutasi bisnis:

1. Client melakukan normalisasi intent pembayaran.
2. Client menghitung `intentFingerprint` dan `intentFingerprintVersion` tanpa `noTransaksi`.
3. Client meminta server menjalankan resolver/begin-intent di bawah `ScriptLock`.
4. Server mencari seluruh kandidat pending yang cocok berdasarkan intent fingerprint beserta versinya dan scope bisnis yang relevan.
5. Tepat satu kandidat: kembalikan referensi operasi existing untuk pemeriksaan status/recovery; jangan membuat `operationId` atau `noTransaksi` baru.
6. Lebih dari satu kandidat atau journal tidak tepercaya: hentikan proses dan arahkan ke `MANUAL_REVIEW`; jangan memilih kandidat otomatis.
7. Tidak ada kandidat: lanjut hanya jika operator secara eksplisit memulai intent baru. Bentuk `operationId` dan pesan `noTransaksi` masing-masing satu kali, hitung `operationFingerprint`/versinya dari payload bisnis lengkap, simpan kedua fingerprint beserta versi masing-masing di `PREPARED`, lalu lakukan read-back dan validasi sebelum side effect bisnis.

Jika respons resolver hilang setelah `PREPARED` tersimpan, pemanggilan ulang harus menemukan dan mengembalikan referensi operasi yang sudah ada, bukan membuat identitas baru. Pending-match dan konflik adalah kondisi/hasil respons; keduanya tidak menambahkan status lifecycle.

### 6.3 Replay pembayaran API offline

Saat client benar-benar offline dan server tidak dapat dihubungi, client boleh membentuk identitas lokal. Sebelum menyatakan enqueue berhasil, simpan secara durable dan konsisten `operationId`, `noTransaksi`, `intentFingerprint`/versinya, `operationFingerprint`/versinya, dan payload bisnis asli yang telah dibekukan. Kegagalan penyimpanan berarti item tidak boleh dilaporkan telah diantrekan.

Pada replay, server menjalankan pending lookup di bawah lock sebelum mutasi:

1. Jika ditemukan pending yang cocok dan `operationId` sama, validasi juga `operationFingerprint`/versinya terhadap record existing. Jika cocok, gunakan operasi itu untuk status/recovery yang diizinkan; jangan mengulang mutasi. Jika berbeda, hentikan sebagai conflict tanpa mutasi.
2. Jika intent cocok tetapi `operationId` berbeda, jangan merge identitas, mengganti `operationId` queue secara diam-diam, atau menjalankan mutasi. Tahan queue item dan kembalikan referensi pending untuk pemeriksaan.
3. Jika lebih dari satu kandidat cocok atau journal tidak tepercaya, hentikan dan arahkan ke `MANUAL_REVIEW`.
4. Jika tidak ada kandidat, validasi identitas serta kedua fingerprint/versi asal terhadap payload bisnis yang dibekukan, lalu gunakan `operationId` dan `noTransaksi` asal untuk membuat/read-back `PREPARED` dan melanjutkan melalui lifecycle yang sama. Jangan membentuk identitas pengganti.

Pending-match dengan ID berbeda dan konflik identitas adalah kondisi/label respons, bukan status lifecycle baru. Status journal yang digunakan tetap hanya status yang ditetapkan pada §7 dan spesifikasi lifecycle #22.

## 7. Status lifecycle dan respons API konseptual

Status usulan #19 dipertahankan. `PENDING` di bawah adalah label respons agregat, bukan status journal tambahan.

| Status journal | Makna/aksi server | Respons konseptual | Retry |
|---|---|---|---|
| `PREPARED` | Identity, `operationFingerprint`/versinya dan, untuk pembayaran, `intentFingerprint`/versinya, snapshot/rencana sudah ditulis dan dibaca ulang; belum ada side effect bisnis. Hanya status/recovery handler boleh memutuskan langkah yang diizinkan; jangan memulai request bisnis baru. | `success:false`, `status:"pending"`, `operationStatus:"PREPARED"`, `retryable:true`, `nextAction:"STATUS_OR_RECOVERY"` | Same ID and original fingerprint/version pair(s) only. Tidak boleh create/apply ulang secara naif. |
| `APPLYING` | Tahapan write berjalan/terputus; klasifikasi state dibutuhkan. | Pending, `retryable:true`, `nextAction:"STATUS_OR_RECOVERY"` | Recovery/status saja. |
| `VERIFYING` | Write mungkin selesai, read-back belum terminal. | Pending/ambigu, bukan sukses; `retryable:true`, `nextAction:"STATUS_OR_RECOVERY"` | Verifikasi/recovery saja. |
| `RECOVERY_REQUIRED` | Keadaan tidak pasti memerlukan recovery terkontrol. | `success:false`, `status:"pending"`, `retryable:true`, operation ref dan `nextAction:"RECOVERY"` | Handler recovery saja; same ID and original `operationFingerprint`/version (and payment intent pair). |
| `COMMITTED` | Semua efek dan invariant diverifikasi; status journal terminal diverifikasi. | Satu-satunya sukses: `success:true`, `status:"committed"`, `operationStatus:"COMMITTED"`, `retryable:false`, ID dan hasil tersimpan. | Kembalikan hasil lama; jangan execute ulang. |
| `RECOVERED` | Efek operasi gagal, before-state dipulihkan dan diverifikasi. | `success:false`, `status:"recovered"`, `operationStatus:"RECOVERED"`, `code:"OPERATION_RECOVERED"`, `retryable:false`, `restored:true` | Terminal untuk ID itu; bisnis baru butuh intent/ID baru setelah pemeriksaan. |
| `MANUAL_REVIEW` | Konflik, journal/snapshot tak tepercaya, restore gagal atau edit eksternal. | `success:false`, `status:"manual_review"`, `operationStatus:"MANUAL_REVIEW"`, `code:"MANUAL_REVIEW_REQUIRED"`, `retryable:false`, `operationId`/ref. | Tidak ada retry otomatis; sticky sampai keputusan manual terotorisasi dicatat. |
| ID sama, `operationFingerprint` berbeda | Identity replay dengan payload tidak cocok. | `success:false`, `status:"conflict"`, `code:"IDEMPOTENCY_CONFLICT"`, `retryable:false`; jangan menyatakan status operasi lain sebagai hasil payload ini. | Tidak dapat di-retry dengan ID tersebut. |
| Lock timeout | Tidak memperoleh lock; belum membuat/mengubah journal atau bisnis. | `success:false`, `status:"error"`, `code:"LOCK_TIMEOUT"`, `retryable:true`, `operationId` jika sudah ada. | Coba status/submit lagi dengan ID sama; tanpa ID, jangan mulai intent kedua bila pemanggilan sebelumnya ambigu. |
| Journal invalid/unavailable | Tidak dapat membuktikan state/identity. | `success:false`, `status:"manual_review"` atau fail-closed error sesuai bukti, tidak pernah success-shaped; `retryable:false` otomatis. | Manual recovery. |

Contoh konseptual sukses:

```json
{
  "success": true,
  "status": "committed",
  "operationStatus": "COMMITTED",
  "operationId": "ams1:payment:550e8400-e29b-41d4-a716-446655440000",
  "intentFingerprintVersion": 1,
  "operationFingerprintVersion": 1,
  "retryable": false,
  "result": { "noTransaksi": "TRX-...", "jumlahBayar": 25000 }
}
```

Contoh pending atau gagal recovery:

```json
{
  "success": false,
  "status": "pending",
  "operationStatus": "RECOVERY_REQUIRED",
  "operationId": "ams1:payment:550e8400-e29b-41d4-a716-446655440000",
  "retryable": true,
  "nextAction": "RECOVERY"
}
```

```json
{
  "success": false,
  "status": "recovered",
  "operationStatus": "RECOVERED",
  "operationId": "ams1:payment:550e8400-e29b-41d4-a716-446655440000",
  "code": "OPERATION_RECOVERED",
  "restored": true,
  "retryable": false
}
```

Struktur ini adalah **rekomendasi kontrak masa depan** dan bukan deskripsi atau perubahan API aktual. Respons timeout/non-JSON/proxy, `success:true` tanpa COMMITTED eksplisit, atau status yang tidak dikenal adalah ambigu dan tidak boleh diperlakukan sebagai sukses.

## 8. Offline queue dan kompatibilitas

### Terbukti saat ini

- `OfflineActionItem` menyimpan queue `id`, `createdAt`, `payload`, owner, attempts dan nextRetryAt. Queue diserialisasi ke localStorage (`src/utils/offlineSync.ts:120-130, 494-...`); `id` dibuat saat enqueue dan payload disimpan.
- Retry mempertahankan `item.payload`, menambahkan `offlineQueued:true` dan token. Timeout/HTTP retryable/non-JSON umumnya backoff dan item tidak dihapus. Respons `data.success === true` menghapus item. Respons `success:false` dengan `retryable` atau bentuk ambigu menghentikan flush; penolakan permanen dipindah ke dead-letter jika penyimpanan berhasil.
- Server `doPost` saat ini mengembalikan sukses berbasis boolean, bukan lifecycle status. Queue tidak dapat memvalidasi COMMITTED/RECOVERED/MANUAL_REVIEW.
- `actionId` revise terbawa di payload queue untuk item yang sama; cancel tidak memiliki actionId. `noTransaksi` pembayaran berasal dari UI sebelum enqueue. Retry queue tidak menjamin klik ulang UI membentuk item/identity yang sama.

### Kontrak yang direkomendasikan

1. Persist operationId, `noTransaksi` when applicable, both fingerprint version/value pairs, original business payload, schema versions, and queue item metadata together before presenting enqueue as durable. For a save failure, do not report queued.
2. Restart browser, expiration of transient server cache, and timeout after server commit must not alter identity/fingerprint. The server journal—not CacheService, HTTP response, or local cache—is authoritative for operation status.
3. Keep a queue record while status is pending/ambiguous. Poll status or invoke permitted recovery with the original operationId. Never enqueue a replacement transaction because a retry timed out.
4. Remove ordinary queue work only after explicitly observing `COMMITTED`. `RECOVERED` and `MANUAL_REVIEW` are terminal failures for automatic retry, but retain a durable outcome/dead-letter reference and payload for operator visibility; do not silently discard unresolved evidence.
5. Queue handlers must not label unknown status as success. Backward compatibility requires recognizing the legacy boolean response only for explicitly legacy requests; new identity-bearing requests require the lifecycle contract.
6. Legacy queue items without operationId cannot be safely assigned a new ID during retry: the original request might already have committed. Freeze automatic business replay; obtain status by a stable legacy business ID where possible, then require explicit manual adjudication if status cannot be proven. Do not drop the item until that result is terminal and recorded.
7. Legacy `noTransaksi` may be a useful lookup key for payment but is not proof of payload equivalence; compare available historical fields read-only. Legacy revise/cancel/meter items without stable identity may require `MANUAL_REVIEW` rather than inference.
8. Dead-letter and offline photo storage must preserve identity/payload linkage. A dead-letter is not permission to re-submit as a new operation. Storage failure while writing dead-letter must leave the queue item intact; this behavior must be checked under staging fault injection.
9. A queue action whose server operation is already `COMMITTED` but whose notification/UI update failed should be reconciled by status lookup and then cleared/marked committed without re-applying side effects. If queue is missing after restart, do not infer that server did not commit.

Do not change IndexedDB, localStorage queue schema, frontend, or retry source under this documentation task. Migration semantics and queue versioning are implementation prerequisites.

## 9. Keamanan, concurrency, dan lock

- Every mutating entry point—API, offline replay, Sheets menus, and recovery—must call one identity/journal handler and use the same `ScriptLock`. Within lock, validate operation ID, scan/index all matching records, compare fingerprint, re-read business state, verify conflicts, then persist/read-back PREPARED. No business side effect before PREPARED verification.
- Duplicate ID rows or a journal index mismatch are corruption/conflict. Never select the first duplicate and proceed.
- Two simultaneous requests with same ID/`operationFingerprint`: serialize; first can create PREPARED; second returns its state or performs permitted status/recovery. It must not apply twice. Same ID/different `operationFingerprint` is conflict. For a payment pending lookup before `noTransaksi`, compare `intentFingerprint` and its version instead.
- Two distinct operations targeting the same transaction/customer-period must be serialized and checked against latest state under lock. Reject or defer conflicting revisions/cancellations/meters while a prior operation is pending. Business keys are constraints on concurrency, not substitute identities.
- Two tabs may generate separate identities for the same user intent. Server pending lookup by business key + intent fingerprint must detect ambiguity and block a second active operation; client-side disabling is only a UX aid, not the correctness boundary.
- Menu and API must not acquire ScriptLock twice. Refactor eventual shared handler ownership so outer entry point acquires once or handler takes one lock; calling a lock-taking function while already holding the same ScriptLock risks nested-lock wait/deadlock. Existing menu methods already lock before calling business methods; API locks in `doPost`.
- Lock timeout means no mutation and no new business identity. Return explicit `LOCK_TIMEOUT` and preserve existing identity for later status/retry. A timeout after an earlier request started is ambiguous; lookup its identity before new submission.
- `ScriptLock` serializes cooperating executions in the same Apps Script project only. It does not provide ACID, rollback, atomic cross-sheet commit, durable acknowledgement, a consistent global read snapshot, or protection from manual sheet edits, external scripts/projects, Drive writers, or service changes. Some read endpoints bypass the lock; external edits can race. Detect when current state matches neither journal before-image nor expected after-image and route to `MANUAL_REVIEW`; never overwrite by assumption.
- Store actor, source entrypoint, requestId, timestamps, lock/recovery attempts, and audit metadata separately from fingerprint. Keep authorization server-side; possession of operationId is not authorization.

## 10. Test matrix (staging only; not executed)

Each case requires an isolated staging spreadsheet and deterministic fault injection. Capture journal state, all touched sheet rows/values/formulas, balances, mirror records, meter state, and photo references before/after. No test below was run for this document.

| # | Initial state | Action | Expected journal/status | Expected API/UX result | Proof of no duplicate side effect |
|---|---|---|---|---|---|
| 1 | No record for ID; valid payload | Submit twice, same operationId/fingerprint | One record; ends `COMMITTED` | Both return same committed result | One transaction row/refund/write-set only; balance changes once. |
| 2 | ID committed/prepared with `operationFingerprint` A | Submit same ID with payload B | Existing record unchanged; conflict | `IDEMPOTENCY_CONFLICT`, non-retryable | No new rows or business cells change. |
| 3 | No business write; PREPARED verified | Inject timeout immediately after PREPARED; retry same ID | `PREPARED`, then status/recovery classification; terminal `RECOVERED` if safely abandoned | First result ambiguous/pending; retry never creates ID | Business snapshot remains identical; no new transaction/refund. |
| 4 | PREPARED; several target sheets untouched | Inject timeout after first/partial write | `APPLYING`/`RECOVERY_REQUIRED` then `RECOVERED` or `MANUAL_REVIEW` per comparisons | Never success until COMMITTED; retry is recovery-only | Restore exact before-image or stop for manual; no repeated additive delta/append. |
| 5 | Server completed all writes and journal COMMITTED; response dropped | Client retries same ID | Remains `COMMITTED` | Status lookup returns stored committed result | Counts and balances unchanged by retry; no duplicate rows. |
| 6 | Sheets payment menu has same payment intent pending | Operator clicks payment menu again | Same pending record; no new record until resolved | Show operation ID/status/recovery; block create | No second noTransaksi or cash/balance effect. |
| 7 | Cancellation pending for target transaction | Click cancellation again from menu | Same cancel operation pending/terminal | Status/recovery result, no new refund identity | Customer balance increases at most once; one cancelled status. |
| 8 | Payment already has a successful refund | Submit cancel through API, menu, and another tab | One `COMMITTED` cancellation; later request conflict/already-terminal result per contract | No second success-shaped refund; retryable false after terminal | Exact saldo target remains unchanged after repeats; one refund record/effect. |
| 9 | Two tabs share one intent and send same ID/`operationFingerprint` concurrently | Submit simultaneously | One PREPARED and one lookup response; one terminal record | Same operation status/result | One apply sequence under lock; no duplicate append/refund. |
| 10 | Offline item with ID/fingerprint pairs durable; browser restarted | Flush queue after restart | Journal same ID and fingerprint/version pairs | COMMITTED clears/marks; pending stays queued | One server operation and one business write set. |
| 11 | Operation COMMITTED; CacheService entry expired/absent | Retry same request after cache expiry | Journal still COMMITTED | Stored result returned | No dependence on cache; no second write. |
| 12 | Operation in recoverable partial state | Invoke recovery repeatedly | One terminal `RECOVERED` or `MANUAL_REVIEW` | Later calls return terminal result | Absolute restore is idempotent; no additional refund or row. |
| 13 | New write request lacks operationId | Submit payload | No journal/business write | Explicit identity-required error; no success | Before/after business snapshot identical. |
| 14 | Legacy offline payload lacks operationId and may already have reached server | Replay from old queue | No invented new identity; status lookup or `MANUAL_REVIEW` | Hold item pending/manual; never blindly replay | No duplicate transaction even if original committed. |
| 15 | Menu target has a pending operation with exact intent fingerprint | Invoke menu again | Existing pending record found before ID creation | Show pending ref; offer status/recovery only | Journal row count and business values unchanged. |
| 16 | Operation `RECOVERED` after verified restore | Retry same ID/`operationFingerprint` | Remains `RECOVERED` | Failure terminal, `retryable:false` | Before-state remains restored; operation not re-applied. |
| 17 | Operation `MANUAL_REVIEW` due external edit/journal inconsistency | Retry same ID | Remains `MANUAL_REVIEW` | Non-retryable automatic response, manual reference | No automatic overwrite or additional side effect. |
| 18 | Semantically same payload represented with reordered JSON keys, localized dates/numbers or different photo transport ref | Retry with same ID | Canonical fingerprint matches only if semantics/content digest match; otherwise conflict/fail closed | Same status for equivalent normalized input; conflict for true difference | No duplicate apply; compare canonical bytes and digest across browser/GAS vectors. |

Required staging evidence: operation ID/fingerprint match, status transitions read-back, API response, row/cell counts and exact target value comparisons. Test 4 and 12 must inject failures at each write, `flush`, journal update/read-back and recovery transition, not just a single representative point.

## 11. Keputusan desain dan kategori

### 11.1 Terbukti dari source

- Baseline source adalah SHA `614b5d7`; source aplikasi di `main` identik dengan baseline. Audit #20 tersedia lengkap.
- `requestId` audit dibuat per request; bukan identity transaksi. Tidak ada `TXN_JOURNAL`, operationId generik, fingerprint, atau recovery handler.
- Pembayaran API mempertahankan `noTransaksi` untuk retry queue item yang sama, tetapi tidak membandingkan fingerprint; menu Sheets membuat noTransaksi baru per invocation.
- Revisi API menerima actionId, tetapi ID baru dibuat saat aksi UI dan backend memakai cache 6 jam/penanda catatan tanpa binding fingerprint. Cancel memiliki noTransaksi objek tetapi tidak memiliki actionId; menu Sheets memanggil fungsi cancel langsung.
- Meter memiliki deduplikasi parsial atas nilai yang sudah tercatat, bukan journal identity.
- Offline queue mempertahankan payload per item dan membackoff request ambigu, tetapi saat ini menghapus item untuk `success:true` tanpa status terminal journal.
- Replace-master, payment, revise, cancel, dan meter menyentuh beberapa target bertahap; tidak ada bukti transaksi ACID atau full read-back/recovery.
- API dan menu memakai lock yang berbeda di boundary; endpoint baca tertentu tidak mengambil lock. ScriptLock tidak mencakup edit eksternal.

### 11.2 Rekomendasi final

1. Gunakan UUID v4-prefixed, durable operationId, beda dari `noTransaksi`, `actionId`, `requestId`, dan queue item ID.
2. Simpan operationId + `intentFingerprint`/versi dan `operationFingerprint`/versi (bila keduanya berlaku) + business keys + original payload/snapshot + status dan progress di journal durable yang disetujui; hash SHA-256 hanya setelah canonicalization vectors browser/GAS lolos.
3. Ikat fingerprint ke semua input yang menghasilkan efek; kecualikan transport, retry, actor audit, requestId, timestamp eksekusi. Tolak invalid input, jangan mengubahnya menjadi nol/default sebelum fingerprint.
4. Semua API, menu, offline retry dan recovery memakai handler/lock bersama. PREPARED harus ditulis, di-flush, dibaca ulang dan diverifikasi sebelum side effect bisnis. COMMITTED hanya setelah seluruh target/invariant read-back.
5. Same ID/same `operationFingerprint` memetakan ke operasi/status yang sama; same ID/different `operationFingerprint` selalu conflict; pending lookup pembayaran sebelum `noTransaksi` memakai `intentFingerprint`; operasi pending hanya status/recovery; terminal tidak di-apply ulang.
6. Business key membatasi operasi bertabrakan, tetapi tidak menggantikan identity. Cancel mempunyai satu refund per noTransaksi; meter memakai customer+periode/siklus; pembayaran baru menggunakan noTransaksi unik; replace-master memakai scope workbook.
7. Menu menemukan pending sebelum membuat identity, dan meminta konfirmasi eksplisit untuk transaksi baru setelah operasi lama terminal. Jangan memakai customer+nominal sebagai key unik.
8. Queue offline menyimpan identity/fingerprint/payload durable dan hanya menghapus setelah hasil terminal dipastikan. Legacy payload tanpa ID tidak boleh diberi ID baru lalu replay otomatis.
9. `TXN_JOURNAL` layak hanya secara bersyarat sebagai ledger operasional; bukan storage ACID/durability guarantee. Jangan membuat/mengubah sheet sebelum approval dan ukur kapasitas/retensi.

### 11.3 Status keputusan pemilik dan rincian teknis tersisa

Keputusan pemilik D-01 sampai D-18 telah disetujui dan dicatat di #24, termasuk keputusan yang ditetapkan sebagai default aman. Ringkasannya:

- **D-01–D-02:** `TXN_JOURNAL` dan schema berkolom terstruktur.
- **D-03–D-04:** operationId dan pemisahan `intentFingerprint`/`operationFingerprint`, masing-masing dengan versi sendiri.
- **D-05–D-08:** semantik retry/nextAction, concurrency, pembayaran identik yang sah, dan pemisahan semua ID.
- **D-09:** SHA-256 atas canonical UTF-8 berversi.
- **D-10–D-13:** snapshot, batas recovery, penanganan PREPARED lama, kapasitas/retensi.
- **D-14–D-16:** perlindungan journal, rekonsiliasi read-only, dan lock fail-closed.
- **D-17–D-18:** perlakuan legacy offline queue dan pemetaan entry point/dependensi sebelum allowlist final.

Persetujuan keputusan tersebut bukan bukti implementasi, bukan hasil runtime/staging, dan bukan izin mulai implementasi. Rincian teknis atau buktinya yang masih tersisa:

1. Canonical byte sequence final dan test vector SHA-256 yang menghasilkan digest identik di GAS/browser.
2. Pemetaan serta isolasi lingkungan staging yang dapat dibuktikan.
3. Kapasitas journal, batas snapshot, kuota, retensi numerik, dan alarm operasional.
4. Pemisahan penyimpanan snapshot di Sheet dan Drive, termasuk aturan ukuran, pointer, checksum, dan staging-only.
5. Kontrak wire response/API serta kompatibilitas UI dan offline queue.
6. Runbook `MANUAL_REVIEW` dan otorisasi recovery.
7. Pemetaan entry point/dependensi dan allowlist implementasi final per file.

### 11.4 Belum terbukti tanpa runtime test

- Durability aktual `PREPARED`/status journal setelah timeout/quota/layanan Apps Script, serta batas kapasitas, ukuran sel, latency dan durasi GAS pada volume riil.
- Kecocokan canonicalization/hash byte-for-byte di Apps Script dan browser.
- Perilaku retry, menu modal, dua tab/perangkat, queue restart/cache expiry dan penyimpanan penuh end-to-end.
- Recovery/restore sheet, mirror, status pelanggan/meter, arsip dan foto di staging, termasuk semua titik kegagalan.
- Seberapa sering edit eksternal dan competing script terjadi; ScriptLock tidak melindungi penulis tersebut.
- Dampak kontrak status baru terhadap UI dan integrasi yang berjalan.

## 12. Risiko dan keterbatasan

- Exactly-once/atomic commit lintas Sheets/Drive tidak dapat dijanjikan oleh ScriptLock, `flush()`, read-back, atau sheet journal; respons hilang setelah commit tetap ambigu sampai status diverifikasi.
- Edit manual/proyek lain dapat memodifikasi state di luar lock; kondisi bukan before-image maupun after-image memerlukan `MANUAL_REVIEW`.
- Journal dapat penuh, rusak, dihapus, diedit, atau gagal dibaca/ditulis. Proteksi warning-only bukan kontrol integritas; prosedur fail-closed dan backup/retensi tetap diperlukan.
- Recovery sendiri dapat timeout/fail; status terminal yang tidak dapat ditulis diverifikasi tidak boleh dilaporkan sukses.
- Queue lama tidak memiliki identity generik dan dapat mengandung operasi yang server-side sudah berhasil; inferensi otomatis berisiko ganda.
- Pembayaran yang sah dapat memiliki pelanggan/nominal/periode identik; business key/fingerprint tidak boleh digunakan sebagai identity operasi tunggal.
- Hash yang konsisten tidak memperbaiki schema mismatch, normalisasi salah, konflik edit eksternal, atau kurangnya snapshot. Perubahan fingerprint version harus dikelola.
- Audit statis tidak membuktikan runtime, data live, deployment, skema staging, atau bahwa temuan partial-write pernah terjadi.

## 13. Prasyarat sebelum implementasi Wave 1B

1. Persetujuan eksplisit pemilik repository dan spreadsheet atas ruang lingkup, journal/storage, perubahan schema, retensi/proteksi, serta batas jaminan yang diterima. Dokumen ini bukan persetujuan atau izin implementasi.
2. Revalidasi source baseline dan semua entry point saat implementasi disetujui; inventaris skema/formula, consumer RIWAYAT/PEMBAYARAN, archive, foto dan invariant di staging terisolasi.
3. Finalisasi contract/versioning operationId dan fingerprint; siapkan test vector canonicalization yang sama di browser dan GAS; uji digest dan payload legacy sebelum mengaktifkan writes.
4. Tetapkan journal schema, kapasitas hard, batas snapshot, indeks/duplikasi, akses, backup, retensi, alarm, recovery ownership dan `MANUAL_REVIEW` runbook. Jangan hapus evidence aktif.
5. Implementasi satu handler bersama tanpa nested lock; semua preflight/recheck state-dependent dilakukan di bawah ScriptLock, PREPARED read-back wajib sebelum business side effect.
6. Definisikan migration untuk offline queue lama yang aman ketika original response hilang; pastikan dead-letter/queue menyimpan payload dan reference status serta tidak menghapus pending operation.
7. Lengkapi failure injection untuk seluruh API/menu/offline/recovery, timeout setelah masing-masing write, status update/read-back, journal corrupt/full, concurrency, cache expiry, legacy payload, dan repeated recovery. Verifikasi sheet/Drive staging sebelum/after.
8. Jalankan regresi auth, perhitungan saldo, periode tertutup, append-missing, replace-master, foto, audit, dan konsumen/report. Code review, lint/test/build dan persetujuan deployment dilakukan setelah perubahan implementasi terpisah.
9. Rekonsiliasi historis awal harus read-only; transaksi lama tanpa journal tidak boleh diasumsikan gagal/berhasil hanya dari ketiadaan record journal.

## 14. Daftar file yang diperiksa

**Source dan konfigurasi yang dibaca untuk pemetaan:**

- `Api.gs`
- `Code.gs`
- `Setup.gs`
- `Migrasi.gs`
- `src/App.tsx`
- `src/components/modals/SyncModal.tsx`
- `src/components/views/PembayaranView.tsx`
- `src/components/views/InputMeterView.tsx`
- `src/utils/offlineSync.ts`
- `src/utils/auth.ts`

**Dokumen audit/rencana yang dibaca:**

- `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md`
- `audit/19-RENCANA-TEKNIS-WAVE-1B.md`
- `audit/20-AUDIT-KELAYAKAN-TXN-JOURNAL.md`

Tidak ada file source/config/Sheets/Drive/deployment yang diubah atau dijalankan. PR ini hanya dimaksudkan untuk menambahkan dokumen #21; approval dan merge tetap sepenuhnya milik pemilik repository.
