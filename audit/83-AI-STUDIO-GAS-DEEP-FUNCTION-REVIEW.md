# Audit #83 — Deep Review Fungsi GAS AI Studio: Guard Staging, Meter, dan Transaksi

- **Tanggal:** 28 Desember 2026
- **Mode:** STRICT READ-ONLY, source-level review
- **Sumber utama:** empat file GAS dari ZIP AI Studio terbaru yang sebelumnya diidentifikasi pada Audit #82
- **Tujuan:** menilai kesiapan integrasi fungsi kritis, bukan mengubah kode.
- **Perubahan:** dokumen audit saja; tidak ada file aplikasi/GAS aktif atau layanan Google yang diubah.

## 1. Kesimpulan

Review lebih dalam menguatkan bahwa ZIP AI Studio **tidak boleh dipasang sebagai empat file GAS pengganti secara langsung**. Alasan utamanya bukan sekadar file staging guard tidak ikut di dalam ZIP, melainkan fungsi-fungsi pada ZIP memang tidak memiliki pemanggilan guard staging yang ada pada PR #10 di entry point dan fungsi mutasi yang relevan.

Beberapa perubahan ZIP bernilai, terutama pre-validation replace-master, snapshot/rollback revisi dan pembatalan pembayaran, serta diagnostik read-only. Namun, ada blocker yang masih terbuka:
- tidak ada idempotensi berbasis fingerprint untuk pembayaran create/revise/cancel;
- rollback bersifat in-memory dan tidak diverifikasi dengan readback;
- transaksi pembayaran baru tidak mempunyai rollback multi-sheet;
- cancellation dapat mengembalikan saldo berulang pada keadaan tertentu ketika baris mirror PEMBAYARAN tidak ada;
- CacheService/actionId tidak cukup untuk menjadi bukti penyelesaian operasi secara durable.

**Rekomendasi:** pertahankan PR #10 staging guard dan perlakukan fungsi ZIP sebagai kandidat patch terpisah. Jangan replace file GAS aktif dengan ZIP.

## 2. Staging guard — HIGH / BLOCKER

### 2.1 Bukti dari ZIP
Pemeriksaan langsung pada file ZIP:
- `Api.gs::doPost` tidak memanggil `assertStagingEnvironment_()`.
- `Code.gs::onOpen` tidak memasang menu pemeriksaan staging/bootstrap yang ada pada PR #10.
- Fungsi menu dan setup operasional di ZIP tidak memiliki pemanggilan `requireStagingMenuAction_()` pada entry point yang relevan.
- `Setup.gs::setupSemuaSheet` dan `resetTotalDenganKonfirmasi` tidak memiliki guard staging.
- `Migrasi.gs::migrasiV2` tidak memiliki guard staging sebelum membuat salinan backup atau melakukan migrasi.
- ZIP tidak membawa `StagingConfig.gs` atau `StagingBootstrap.gs`.

### 2.2 Perbandingan terhadap PR #10
PR #10 memasang `assertStagingEnvironment_()` pada awal `doPost`, menambahkan `requireStagingMenuAction_()` pada operasi menu/setup, dan menyediakan menu status staging serta bootstrap admin pertama. ZIP menghapus atau tidak membawa perlindungan tersebut pada file-file yang diganti.

### 2.3 Dampak
Jika empat file ZIP menggantikan file yang aktif tanpa mempertahankan lapisan PR #10, endpoint Web App, setup/reset, dan migrasi kehilangan batas validasi target staging yang dirancang untuk mencegah salah sasaran ke Spreadsheet/Drive lain.

**Status: BLOCKER.** Integrasi fungsi ZIP hanya boleh dilakukan dengan mempertahankan guard PR #10 dan memeriksa kembali setiap entry point yang berubah.

## 3. `catatMeterPelanggan` / T10-06 — PARTIAL, belum durable

### 3.1 Perilaku yang ditemukan
- `Api.gs` meneruskan `data.actionId` ke `catatMeterPelanggan(..., actionId)`.
- Fungsi membentuk cache key `AIR_SAVEMETER_<actionId>`, menghapus karakter di luar `[A-Za-z0-9-]`, lalu menyimpan hasil selama 21.600 detik.
- Cache hit dianggap sama bila hanya `id` dan `meterKini` sama.
- Jika cache key sudah ada tetapi target atau meter berbeda, kode mengabaikan cache entry tersebut dan melanjutkan proses; tidak mengembalikan konflik eksplisit.
- Bila meter di sheet sudah sama dengan nilai permintaan, fungsi mengembalikan `alreadyProcessed` dan dapat mengisi cache baru meskipun tidak membuktikan side effect lain (misalnya foto, sinkronisasi saldo/status, audit) dari operasi awal selesai.
- Penulisan meter, tarif, dan tunggakan diikuti `SpreadsheetApp.flush()` sebelum kalkulasi, sinkronisasi status pelanggan, penyimpanan foto, dan flush akhir.

### 3.2 Risiko
1. CacheService adalah cache sementara, bukan ledger idempotensi yang tahan eviction/expiry.
2. Action ID yang sama dengan intent berbeda tidak ditolak sebagai konflik.
3. Sanitasi key dapat membuat beberapa action ID berbeda menjadi key yang sama.
4. Kegagalan setelah flush pertama dapat meninggalkan meter tercatat tetapi side effect berikutnya belum selesai. Retry bisa mengambil cabang `sudahInput` dan menyatakan `alreadyProcessed` tanpa menyelesaikan atau membuktikan seluruh side effect.
5. Cache entry dapat berisi hasil minimal dari cabang `sudahInput` (tanpa seluruh nilai finansial/foto), sehingga hasil retry tidak selalu setara dengan respons operasi yang benar-benar selesai.

**Status: PARTIAL.** Perlu stable operation ID + canonical intent fingerprint, konflik eksplisit untuk ID/payload berbeda, dan recovery/reconciliation untuk partial completion. Cache boleh menjadi optimasi, bukan sumber kebenaran.

## 4. `prosesPembayaran` — CREATE masih tidak atomik dan tidak fingerprint-idempotent

### 4.1 Duplicate transaction ID
Jika `requestedNoTransaksi` sudah ada di RIWAYAT PEMBAYARAN, fungsi mengembalikan `alreadyProcessed` tanpa membandingkan pelanggan, nominal, metode, tanggal, atau fingerprint intent baru terhadap transaksi yang sudah ada.

Cabang retry juga dapat mengubah saldo/status pelanggan sebelum mengembalikan `alreadyProcessed` ketika kondisi saldo tertentu cocok. Dengan demikian, keberadaan ID transaksi tidak membuktikan bahwa payload retry identik dengan intent awal.

### 4.2 Urutan multi-sheet
Alur create menulis:
1. append baris ke RIWAYAT PEMBAYARAN;
2. append baris ke PEMBAYARAN (jika sheet tersedia);
3. update saldo/status DATA PELANGGAN;
4. update status INPUT METER;
5. flush.

Tidak ada snapshot/rollback multi-sheet pada fungsi ini. Jika exception atau eksekusi terhenti setelah salah satu tahap, data dapat tertinggal sebagian. Retry dapat masuk ke duplicate-ID branch dan tidak selalu menyelesaikan semua side effect yang belum terjadi.

### 4.3 Mirror PEMBAYARAN opsional
Fungsi tidak menggagalkan operasi bila sheet PEMBAYARAN tidak ada; transaksi tetap dapat dicatat ke RIWAYAT dan saldo pelanggan diubah. Ini memperlebar kemungkinan keadaan tanpa mirror yang perlu ditangani fungsi revisi/cancel dan diagnostik.

**Status: HIGH / BLOCKER untuk klaim transaksi aman.** Butuh intent fingerprint, pemeriksaan konflik payload, dan mekanisme recovery yang mencakup seluruh write sequence.

## 5. `revisiPembayaranApi` — rollback ada, idempotensi dan verifikasi belum cukup

### 5.1 Idempotensi
- Cache key `AIR_REVPAY_<actionId>` tidak mengikat actionId ke transaksi/nominal/metode/alasan.
- Cache hit langsung mengembalikan `alreadyProcessed`, tanpa membandingkan payload.
- Bila cache tidak ada, fungsi mencari marker `[id:<actionId>]` pada CATATAN transaksi yang sedang direvisi.
- Action ID disanitasi; fingerprint canonical tidak digunakan.
- Penanda pada kolom catatan merupakan marker audit, bukan durable operation journal.

### 5.2 Snapshot/rollback
Fungsi mengambil snapshot untuk PEMBAYARAN F:I, DATA PELANGGAN D:E, INPUT METER J, RIWAYAT E:G dan K, serta kolom E:G/K baris arsip transaksi terkait. Jika penulisan melempar exception, ia mencoba mengembalikan snapshot.

Keterbatasan:
- tidak ada readback verification setelah penulisan utama;
- rollback dinyatakan berhasil berdasarkan tidak adanya exception, bukan berdasarkan pembandingan nilai aktual setelah restore;
- tidak ada durable journal untuk pemulihan setelah eksekusi dihentikan paksa;
- status return dari `sinkronkanBarisArsipTransaksi_` tidak diperiksa, sehingga bila baris arsip tidak ditemukan fungsi dapat tetap melanjutkan dan mengembalikan sukses;
- snapshot arsip hanya memuat kolom yang helper ubah (E:G/K), tetapi hasil restore juga tidak diverifikasi.

**Status: PARTIAL.** Snapshot/rollback merupakan kemajuan, tetapi belum menutup crash consistency, konflik intent, atau bukti sukses setelah readback.

## 6. `batalkanPembayaran` — rollback ada, tetapi marker dan retry gap tetap ada

### 6.1 Urutan operasi
Fungsi mengubah status PEMBAYARAN menjadi DIBATALKAN terlebih dahulu, lalu mengembalikan saldo DATA PELANGGAN, memperbarui INPUT METER, memperbarui arsip bila periode tertutup, kemudian menandai RIWAYAT sebagai DIBATALKAN.

Pengecekan `POSSIBLE_PARTIAL_CANCEL` mencegah retry melakukan refund lagi ketika mirror PEMBAYARAN sudah DIBATALKAN tetapi RIWAYAT belum sinkron.

### 6.2 Gap
- Tidak ada actionId atau operation fingerprint untuk cancellation.
- Jika baris PEMBAYARAN tidak ditemukan, fungsi tetap dapat memperbarui saldo pelanggan dan RIWAYAT. Bila proses berhenti setelah saldo dikembalikan tetapi sebelum RIWAYAT ditandai DIBATALKAN, retry tidak mempunyai marker mirror untuk mencegah refund kedua.
- Jika arsip transaksi tertutup tidak ditemukan, helper dapat mengembalikan false; pemanggil tidak memeriksa hasilnya dan tetap melanjutkan.
- Rollback memakai snapshot in-memory dan hanya memeriksa exception, tidak melakukan readback verification.
- Tidak ada recovery durable bila runtime berhenti di tengah eksekusi sebelum catch/finally berjalan.

**Status: PARTIAL / HIGH.** Perlu operasi idempotent berbasis intent, prasyarat mirror yang eksplisit atau jalur pemulihan tanpa mirror, dan verifikasi pasca-tulis/rollback.

## 7. `deteksiDivergensiPembayaran` — diagnostik read-only, bukan rekonsiliasi penuh

Fungsi membandingkan PEMBAYARAN dan RIWAYAT PEMBAYARAN untuk:
- ID transaksi duplikat;
- transaksi yang hilang dari salah satu mirror;
- ketidakcocokan ID pelanggan;
- nominal dan sisa tunggakan yang tidak valid/tidak cocok;
- status pembatalan/penyesuaian dan konsistensi status terhadap sisa.

Batas:
- tidak memeriksa saldo pelanggan terhadap agregat lifecycle transaksi;
- tidak memeriksa INPUT METER atau arsip transaksi;
- tidak memperbaiki data;
- tidak membuktikan urutan/intent operasi;
- menggunakan peta keyed by transaction ID yang menyimpan entri pertama, sambil melaporkan duplikat terpisah; analisis mismatch untuk duplikat tetap tidak menyelesaikan setiap duplikat secara individual.

**Status: GOOD AS READ-ONLY MIRROR DIAGNOSTIC, NOT FULL RECONCILIATION.** Pertahankan sifat read-only dan jangan menyebutnya pemulihan otomatis.

## 8. `sinkronkanSemuaDataDariApp` / T3-02

ZIP memiliki pre-validation lebih ketat sebelum backup/tulis, snapshot in-memory, rollback, readback verification pada data master utama, serta pelacakan file foto yang benar-benar diunggah pada invocation tersebut.

Tetap ada batas:
- snapshot tidak durable dan tidak menutup penghentian runtime mendadak di antara beberapa operasi;
- rollback harus diuji saat write gagal di setiap batas, termasuk ketika restore sendiri gagal;
- operasi Drive dan pembersihan backup/foto tidak berada dalam transaksi Spreadsheet;
- perlu memastikan helper staging guard dari PR #10 tetap dipanggil pada entry point API yang menerima sinkronisasi;
- belum ada bukti fault-injection pada Google Sheets/Drive staging nyata.

**Status: CANDIDATE WITH REQUIRED HARDENING/TESTING.** Lebih baik daripada replace-master tanpa pre-validation, tetapi belum merupakan transaksi atomik.

## 9. Matriks status

| Area | Status | Keputusan |
|---|---|---|
| Staging guards | BLOCKER | Wajib pertahankan PR #10; jangan deploy ZIP mentah |
| T10-06 saveMeter | PARTIAL | Butuh fingerprint dan recovery partial write |
| Payment create | HIGH / BLOCKER | Belum aman untuk retry/partial failure |
| Payment revise | PARTIAL | Snapshot/rollback ada; intent conflict/readback/durable journal belum |
| Payment cancel | PARTIAL / HIGH | Retry gap jika mirror pembayaran tidak ada; rollback belum diverifikasi |
| T7 diagnostik mirror | GOOD, LIMITED | Read-only diagnostic saja |
| T3 replace-master | CANDIDATE | Perlu fault-injection dan verifikasi staging nyata |

## 10. Rekomendasi implementasi selektif (belum menjadi izin perubahan)

1. **Jangan mengganti empat file GAS aktif dengan ZIP.**
2. Pertahankan `StagingConfig.gs` dan `StagingBootstrap.gs` dari PR #10 serta semua pemanggilan guard yang relevan.
3. Rancang satu kontrak operation ID + canonical fingerprint untuk payment create/revise/cancel dan saveMeter; ID sama + fingerprint sama boleh mengembalikan hasil tersimpan, ID sama + fingerprint berbeda harus conflict.
4. Pisahkan status operasi (prepared / applying / committed / needs-review) dari CacheService; gunakan penyimpanan durable yang aman terhadap schema dan kebutuhan backup yang sudah ada, setelah desain disetujui.
5. Tambahkan recovery/readback untuk setiap tahap mutasi multi-sheet dan rollback; bila rollback tidak dapat diverifikasi, tandai manual review dan cegah retry otomatis.
6. Tambahkan fault-injection tests untuk kegagalan sebelum/sesudah setiap write/flush, termasuk ketika mirror sheet hilang dan ketika restore gagal.
7. Validasi hasil di project GAS staging dan spreadsheet/Drive staging terisolasi sebelum mempertimbangkan promosi.

## 11. Batas pengujian audit ini

- Pemeriksaan source code dan alur fungsi: DONE untuk fungsi yang disebut pada dokumen ini.
- Node `vm.Script` parse empat file GAS: PASS (sebagaimana dicatat Audit #82).
- Google Apps Script runtime: NOT RUN.
- Google Sheets/Drive staging: NOT RUN.
- Fault injection runtime: NOT RUN.
- Vitest/TypeScript/Vite build: NOT RUN.
- Android/browser E2E: NOT RUN.
- Deployment/production mutation: NOT PERFORMED.

**Verdict akhir:** ZIP AI Studio memiliki peningkatan yang layak diambil secara selektif, tetapi transaksi pembayaran belum aman untuk dinyatakan idempotent atau crash-consistent. Lapisan staging PR #10 wajib dipertahankan. Tidak ada dasar untuk mengganti GAS staging atau deploy berdasarkan audit source ini saja.
