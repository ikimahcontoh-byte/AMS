# Audit #86 — Remaining Modules, Period Rollover & Export Review

**Status:** STRICT READ-ONLY  
**Tanggal:** 28 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `audit/ai-studio-latest-comparison`  
**Sumber:** ZIP AI Studio terbaru, source frontend dan GAS di dalam ZIP  
**Tujuan:** menuntaskan pemeriksaan modul yang belum dibahas di Audit #82–#85 dan mengonsolidasikan risiko import massal, pergantian periode, arsip, rekonsiliasi kas, serta export.

> Tidak ada file aplikasi/GAS, data Google, deployment, atau konfigurasi yang diubah. Seluruh kesimpulan di bawah adalah pemeriksaan source-level, bukan hasil runtime staging.

---

## 1. Kesimpulan

**Verdict: REVIEW REQUIRED. Belum ada dasar untuk integrasi massal ZIP AI Studio.**

Temuan tambahan paling penting:

- **HIGH — Pembuatan sheet arsip tutup periode dapat meninggalkan arsip parsial yang kemudian dianggap selesai.** `arsipkanPeriode()` membuat sheet arsip terlebih dahulu lalu menulis nilainya. Pada retry, keberadaan sheet saja membuat fungsi melewati arsip tersebut. Bila proses pembuatan/penulisan gagal setelah sheet dibuat, arsip yang tidak lengkap dapat tertinggal dan tidak diperbaiki otomatis.
- **MEDIUM — Parser impor pelanggan massal bukan parser CSV penuh.** Pemisahan koma dilakukan dengan `split(',')` tanpa dukungan quoted field. Nama berisi koma, nominal desimal berkoma, atau CSV ber-quote dapat terpecah menjadi kolom yang salah atau ditolak.
- **MEDIUM — Import massal replace mengubah master pelanggan dan meter secara optimistik sebelum hasil server final.** Ada guard transaksi berjalan dan rollback terarah, tetapi timeout/hasil UNKNOWN tetap perlu dibedakan dari kegagalan pasti.
- **MEDIUM — Ekspor Excel sudah menetralkan formula injection untuk nilai teks melalui helper bersama.** Ini merupakan kontrol positif yang patut dipertahankan. Tetap perlu uji workbook nyata, formula, format angka, dan isi seluruh periode.
- **LOW/MEDIUM — PDF memakai data snapshot dari state dan mencocokkan pelanggan dengan ID persis.** Konsistensi laporan tergantung kualitas state/snapshot yang diteruskan; bukan sumber rekonsiliasi independen.
- **Cash reconciliation UI menerapkan validasi nominal integer, kategori, alasan, dan konfirmasi selisih besar.** Namun backend tetap perlu idempotensi dan recovery transaksi sebagaimana Audit #85.

---

## 2. Temuan detail

### F-86-01 — Arsip tutup periode dapat tertinggal parsial dan tidak diperbaiki retry

**Severity: HIGH | Status: SOURCE-PROVEN | File:** `Code.gs::arsipkanPeriode()`, `Code.gs::eksekusiTutupPeriode()`

Urutan source:

1. `eksekusiTutupPeriode()` memvalidasi periode sumber/tujuan dan memastikan tidak ada revisi PENDING.
2. Fungsi memanggil `arsipkanPeriode(ss, currentPeriod)` sebelum mengubah data master.
3. Untuk arsip meter dan pelanggan, `arsipkanPeriode()` memeriksa apakah nama sheet arsip sudah ada. Jika belum, ia melakukan `copyTo()`, mengganti nama sheet, lalu membekukan formula menjadi nilai dengan `setValues(getValues())`.
4. Untuk arsip transaksi, fungsi membuat sheet dengan `insertSheet()`, lalu mengisi hasil filter transaksi menggunakan `setValues()`.
5. Pada pemanggilan berikutnya, keberadaan sheet arsip menyebabkan fungsi melewati pembuatan/penulisan ulang arsip tersebut.
6. Setelah arsip, proses rollover mengubah DATA PELANGGAN, mengosongkan Meter Kini/LINK FOTO dan memperbarui status INPUT METER, lalu menulis SETTING!B3 sebagai penanda periode baru paling akhir.

Risiko konkret: bila sheet arsip berhasil dibuat tetapi penyalinan/pembekuan nilai atau pengisian transaksi gagal, retry melihat sheet sudah ada dan menganggap arsip tersedia. Sheet parsial itu dapat tetap menjadi arsip periode tersebut. Kode tidak memeriksa kelengkapan header, jumlah baris, checksum, atau status final arsip sebelum melewati proses.

**Rekomendasi:**
- Sebelum membuat arsip final, tulis ke nama sementara/penanda staging, validasi header, jumlah baris dan readback, baru tandai sebagai arsip final.
- Jika sheet final sudah ada, verifikasi kelengkapannya; jangan sekadar skip berdasarkan nama.
- Tambahkan fault-injection pada tiap fase: copy meter, freeze values, copy pelanggan, create archive transaksi, write transaksi, update master, clear meter, update SETTING!B3.
- Jangan mengubah proses rollover sebelum uji recovery membuktikan arsip tetap lengkap dan pengulangan aman.

### F-86-02 — Rollover API memiliki idempotensi periode, tetapi bukan durable transaction journal

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `Api.gs::doPost()`, `Code.gs::eksekusiTutupPeriode()`, `App.tsx::handleConfirmRollover()`

Kontrol positif:
- Frontend menolak rollover jika antrean offline/inflight atau revisi PENDING masih ada.
- Frontend meminta koneksi online dan token Admin; request dikirim dengan `allowQueue: false`.
- Server memeriksa bahwa periode aktif masih sama dengan periode sumber dan periode tujuan tepat bulan berikutnya.
- Jika periode server sudah sama dengan tujuan, server mengembalikan `alreadyProcessed: true`; ini membantu retry setelah server selesai tetapi respons hilang.
- Frontend hanya memajukan periode lokal setelah menerima status `synced`.

Batas:
- Idempotensi hanya didasarkan pada perubahan SETTING!B3 dari periode sumber ke periode tujuan; tidak ada operation ID/fingerprint yang mengikat seluruh intent.
- Tidak ada durable journal yang merekam fase arsip, update pelanggan, reset meter, dan finalisasi periode.
- Kegagalan sebelum SETTING!B3 berubah dapat membuat retry mengulang proses dari state yang sudah sebagian berubah.
- Arsip parsial dari F-86-01 tidak dipulihkan hanya dengan mekanisme alreadyProcessed.

**Rekomendasi:** pertahankan guard frontend/server. Tambahkan status/fase rollover dan validasi arsip yang lengkap sebelum melanjutkan. Jangan mengubah billing atau aturan rollover dalam perbaikan ini.

### F-86-03 — Parser bulk tidak mendukung quoted CSV dan separator koma ambigu

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `src/utils/bulkParser.ts`, `DataPelangganView.tsx`

Parser mendukung pemisah Tab, pipe, titik koma, koma, atau spasi ganda. Namun pemisahan dilakukan dengan `String.split()`, bukan parser CSV yang memahami quoted field.

Dampak:
- Baris CSV seperti `"Nama, Keluarga",125,50000` tidak diperlakukan sebagai tiga field.
- Format angka desimal koma seperti `125,5` akan terpecah ketika koma dipilih sebagai delimiter.
- Bila pemisah koma menghasilkan lebih banyak kolom daripada yang dipakai parser, kolom ekstra dapat diabaikan karena pemetaan hanya mengambil nama, meter, dan tunggakan pada indeks tertentu.
- UI menampilkan preview dan error per baris, yang membantu, tetapi tidak membuat interpretasi CSV menjadi benar.

**Rekomendasi:** pilih delimiter eksplisit dari pengguna atau gunakan parser CSV quote-aware; hindari auto-detection koma yang bertabrakan dengan format angka Indonesia. Tambahkan fixture untuk nama dengan koma, decimal comma, ribuan, quoted text, Tab, pipe, dan titik koma. Jangan mengubah cara hitung tagihan.

### F-86-04 — Bulk replace mempunyai guard dan rollback lokal, tetapi timeout tetap ambigu

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `App.tsx::handleBulkAddCustomers()`, `DataPelangganView.tsx`

Kontrol positif:
- Membutuhkan Admin dan backend writable.
- Replace mengharuskan frasa persis `GANTI DATA MASTER`.
- Menolak replace saat pembayaran sedang in-flight atau optimistic.
- Memvalidasi ID duplikat pada daftar masuk dan ID existing untuk mode append.
- Menyimpan snapshot pelanggan, meter, dan draft; rollback menggunakan session epoch, apply sequence, operation ID lokal, mutation signature, dan pemeriksaan pembayaran aktif.
- Backend menerima `expectedDataVersion` bila tersedia.

Batas:
- Operasi lokal dilakukan optimistik sebelum respons final.
- Operation ID `bulk-...` hanya untuk menjaga rollback lokal, bukan operation ID/fingerprint server.
- Jika request berakhir timeout/UNKNOWN setelah server berhasil menulis, client tidak boleh menyimpulkan bahwa server gagal. Rollback lokal bisa membuat state client berbeda dari server; pemulihan perlu pull/rekonsiliasi setelah aman.
- Preview parser dan validasi UI perlu diuji bersama backend, bukan hanya unit parser.

**Rekomendasi:** pertahankan guard dan rollback terarah; klasifikasikan timeout sebagai UNKNOWN. Setelah timeout replace, blokir retry otomatis dan minta pemeriksaan/pull server sebelum percobaan ulang.

### F-86-05 — Rekonsiliasi kas mempunyai validasi UI yang cukup ketat, tetapi belum menyelesaikan idempotensi backend

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `CashReconciliationModal.tsx`, `App.tsx`, `Code.gs`

Kontrol positif di modal:
- Nominal kas harus bilangan bulat non-negatif dan safe integer.
- Selisih nol ditolak.
- Kategori wajib diisi.
- Alasan minimal 10 karakter, atau 15 karakter bila melebihi batas toleransi.
- Selisih besar memerlukan konfirmasi eksplisit.
- Bila total kas berubah ketika modal terbuka, UI memberi peringatan dan tidak menimpa input pengguna secara otomatis.
- Frontend menghasilkan nomor transaksi rekonsiliasi sebelum mengirim/queue sehingga retry queue membawa nomor yang sama.

Batas:
- Nomor transaksi bisnis bukan pengganti operation ID + fingerprint.
- Status queued/synced dari UI tidak membuktikan seluruh lintas-sheet effects telah terverifikasi.
- Audit #85 telah mencatat bahwa kontrak replay dan recovery backend masih perlu diselesaikan.

**Rekomendasi:** pertahankan validasi UI; uji nominal batas, angka sangat besar, perubahan kas saat modal terbuka, retry offline, timeout, dan ID sama dengan payload berbeda.

### F-86-06 — Export Excel menerapkan sanitasi formula injection pada nilai teks

**Severity: INFO / POSITIVE CONTROL | Status: SOURCE-PROVEN | File:** `src/utils/sheetGenerator.ts`, `src/utils/formatters.ts`

Semua worksheet dibuat melalui `appendWorksheet()`, yang memproses rows dengan `sanitizeExcelRows()` dan `sanitizeExcelCell()`. Nilai string diteruskan ke `sanitizeSpreadsheetFormulaValue()`; string yang diawali spasi/tab/newline opsional lalu `=`, `+`, `-`, atau `@` diberi awalan apostrof.

Ini adalah kontrol yang baik terhadap formula injection pada teks yang diekspor. Pertahankan helper bersama ini untuk semua sheet export.

Batas uji:
- Belum menjalankan export workbook nyata dan membuka hasilnya di Excel/LibreOffice.
- Perlu uji string formula dengan whitespace/control prefix, nama pelanggan, alamat, keterangan transaksi, dan semua periode.
- Jangan mengubah tipe numeric menjadi string atau mengubah format uang saat memperbaiki sanitasi.

### F-86-07 — PDF export adalah representasi laporan dari state yang diberikan, bukan verifikasi server

**Severity: LOW | Status: SOURCE-PROVEN | File:** `src/utils/pdfGenerator.ts`, `LaporanView.tsx`

PDF menghitung total pemakaian, biaya air, tunggakan, tagihan, terbayar, kas masuk, dan piutang dari arrays yang diteruskan. Pencocokan pelanggan ke meter menggunakan ID persis. Transaksi difilter menurut periode dan transaksi batal/revisi dikecualikan dari kas aktif.

PDF juga menambahkan rincian transaksi dan memberi catatan ketika data berasal dari rekonstruksi riwayat.

Batas:
- PDF tidak mengambil snapshot server baru dan bukan bukti konsistensi data antar-sheet.
- Bila state lokal belum tersinkron atau report snapshot salah, PDF dapat merefleksikan state tersebut.
- Tidak ada pengujian visual/angka hasil render dalam audit ini.

**Rekomendasi:** sebelum export, tampilkan sumber data (aktif/arsip/rekonstruksi) dan waktu sinkronisasi yang diketahui. Jangan menyebut export sukses sebagai bukti data server konsisten.

### F-86-08 — Excel template menyertakan sheet sensitif dengan header saja, bukan data kredensial

**Severity: INFO / POSITIVE CONTROL | Status: SOURCE-PROVEN | File:** `src/utils/sheetGenerator.ts`

Template XLSX membuat sheet USERS hanya dengan header dan tidak mengekspor password pengguna. AUDIT_LOG dan PENGAJUAN_REVISI juga dibuat sebagai header-only pada template. Ini mengurangi risiko kebocoran kredensial melalui template unduhan.

Tetap pastikan fungsi export backup penuh dan template tidak tertukar secara UX; keduanya memiliki tujuan berbeda.

---

## 3. Pemetaan status seluruh area yang ditinjau

| Area | Status | Keputusan |
|---|---|---|
| GAS staging guards | ZIP tidak membawa file guard PR #10 | Jangan replace GAS staging |
| Payment create/revise/cancel | Replay/partial failure belum tertutup | Tahan integrasi |
| Offline queue | Race lintas-tab | Tahan `offlineSync.ts` |
| Master push/replace | Rollback source-level ada; timeout UNKNOWN | Uji sebelum integrasi |
| Import JSON | Restore lokal bertahap | Kandidat dengan penguatan |
| Bulk import pelanggan | Preview/validasi ada; CSV parsing terbatas | Perbaiki parser terpisah |
| Period rollover | Guard dan periode idempotency ada; arsip parsial belum tertangani | Uji fault injection |
| Cash reconciliation | Validasi UI baik; backend replay belum final | Tahan perubahan transaksi |
| Excel export | Sanitasi formula injection ada | Pertahankan |
| PDF export | Data berasal dari snapshot props | Pertahankan, jelaskan sumber |
| PWA/session | Dibahas Audit #84 | Kandidat selektif setelah runtime test |
| Billing formula | Tidak ada alasan untuk diubah | Bekukan |

---

## 4. Paket fault-injection minimum

### Period rollover
- Gagal sesudah setiap sheet arsip dibuat dan sebelum seluruh nilai tertulis.
- Gagal setelah arsip meter selesai tetapi sebelum arsip pelanggan.
- Gagal saat arsip transaksi dibuat/diisi.
- Gagal setelah DATA PELANGGAN diperbarui.
- Gagal setelah INPUT METER dikosongkan tetapi sebelum SETTING!B3 berubah.
- Retry seluruh skenario dan pastikan arsip lengkap serta hasil akhir identik dengan satu rollover sukses.

### Bulk import
- ID duplikat case-insensitive, ID kosong, ID numerik, ID alfanumerik, data pelanggan existing.
- CSV quote-aware, nama berisi koma, desimal koma, ribuan titik, nominal negatif, field kosong.
- Replace timeout sesudah server commit dan rollback client.

### Export
- Formula injection payload dalam setiap field teks.
- Periode aktif, arsip rollover, snapshot manual, rekonstruksi.
- Bandingkan total PDF/XLSX dengan dataset referensi yang diketahui.

### Cash reconciliation
- Batas toleransi tepat sama, satu rupiah di atas batas, safe integer maksimum, angka di luar safe integer.
- Perubahan total kas saat modal terbuka.
- Retry antrean dengan nomor transaksi sama dan fingerprint berbeda.

---

## 5. Rekomendasi akhir dan urutan kerja

1. Perbaiki desain arsip rollover agar keberadaan sheet bukan satu-satunya indikator sukses.
2. Selesaikan queue race dengan satu primitive lock untuk seluruh mutasi queue dan tes multi-tab.
3. Selesaikan operation ID/fingerprint dan recovery seluruh payment lifecycle serta cash reconciliation.
4. Perjelas status timeout menjadi UNKNOWN untuk bulk replace dan push master.
5. Ganti pemisahan CSV sederhana dengan delimiter eksplisit/parser quote-aware.
6. Jalankan test suite frontend dan build pada lingkungan bersih; setelah itu staging GAS/Sheets/Drive fault injection serta Android 9/14.
7. Baru tetapkan allowlist implementasi per file.

**Kesimpulan:** source ZIP memiliki kontrol positif yang patut dipertahankan (validasi UI, rollback lokal terarah, sanitasi formula export, header-only USERS pada template), tetapi risiko integritas pada queue, transaksi, dan arsip periode belum selesai. Tidak ada perubahan kode yang direkomendasikan untuk diterapkan sebelum rencana uji dan allowlist disetujui.
