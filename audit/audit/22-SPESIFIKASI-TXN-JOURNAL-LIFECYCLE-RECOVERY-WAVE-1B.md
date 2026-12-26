# Spesifikasi TXN_JOURNAL Lifecycle dan Pemulihan — AMS Wave 1B

## 1. Identitas dan Tujuan

| Item | Nilai |
|---|---|
| Sistem | AIR Management System (AMS) v2.0.0 |
| Repository | `ikimahcontoh-byte/AMS` |
| Branch sumber | `main` |
| Commit SHA utama yang diperiksa | `496d743fd0cbce88e297b39440569cb0bc84d159` |
| Branch dokumen #21 | `docs/operation-identity-idempotency-wave-1b` |
| Branch dokumen ini | `docs/txn-journal-lifecycle-recovery-wave-1b` |
| Mode | Analisis statis, tanpa implementasi atau pengujian runtime |
| Status | Rancangan teknis; bukan persetujuan implementasi |

Dokumen ini menetapkan rancangan lifecycle, skema, pemulihan, rekonsiliasi read-only, locking, dan prasyarat staging untuk `TXN_JOURNAL` AMS Wave 1B. Tujuannya adalah membuat operasi kritis dapat dideteksi, dijalankan secara idempoten, dipulihkan secara terarah, dan diverifikasi tanpa mengasumsikan atomicitas yang tidak diberikan Google Sheets/Apps Script.

Dokumen ini tidak mengubah kode, struktur spreadsheet, data Google Sheets, Drive, deployment GAS, konfigurasi, atau migrasi. Tidak ada klaim bahwa staging, recovery, atau data produksi telah diuji.

**Dokumen ini bukan izin implementasi Wave 1B.** Implementasi hanya boleh dimulai setelah keputusan pemilik pada bagian 13 dan prasyarat pada bagian 14 disetujui.

## 2. Ruang Lingkup dan Referensi

### 2.1 Referensi yang dibaca

| Sumber | Status pembacaan |
|---|---|
| `audit/18-AUDIT-INDEPENDEN-KEDUA-AMS.md` pada `main` | **Berhasil dibaca** |
| `audit/19-RENCANA-TEKNIS-WAVE-1B.md` pada `main` | **Berhasil dibaca** |
| `audit/20-AUDIT-KELAYAKAN-TXN-JOURNAL.md` pada `main` | **Berhasil dibaca** |
| `audit/21-SPESIFIKASI-OPERATION-IDENTITY-IDEMPOTENCY-WAVE-1B.md` pada branch `docs/operation-identity-idempotency-wave-1b` | **Berhasil dibaca** |
| `Api.gs` pada baseline `496d743f` | **Berhasil dibaca** |
| `Code.gs` pada baseline `496d743f` | **Berhasil dibaca** |
| `Setup.gs` pada baseline `496d743f` | **Berhasil dibaca** |
| `Migrasi.gs` pada baseline `496d743f` | **Berhasil dibaca** |
| `src/App.tsx` pada baseline `496d743f` | **Berhasil dibaca** |
| `src/utils/offlineSync.ts` pada baseline `496d743f` | **Berhasil dibaca** |

Dokumen #21 tetap menjadi sumber kontrak identity/idempotency. Dokumen ini tidak mengulang atau mengubah dokumen #21.

### 2.2 Klasifikasi bukti

- **FAKTA KODE:** terbukti dari urutan atau pernyataan pada source.
- **TEMUAN AUDIT:** berasal dari dokumen #18, #19, atau #20.
- **REKOMENDASI:** rancangan yang diusulkan oleh dokumen ini.
- **KEPUTUSAN PEMILIK:** belum disetujui dan tidak boleh diasumsikan.
- **BELUM DIVERIFIKASI:** memerlukan staging/runtime atau data produksi yang belum diperiksa.

### 2.3 File dan fungsi sumber yang relevan

| Area | Bukti file/fungsi |
|---|---|
| Dispatcher API dan lock | `Api.gs:doPost`, `LockService.getScriptLock()`, `waitLock(25000)` |
| Pembayaran | `Code.gs:prosesPembayaran`, `Api.gs` action `processPayment` |
| Revisi dan pembatalan | `Code.gs:revisiPembayaranApi`, `batalkanPembayaran`, action API pada `Api.gs` |
| Replace-master | `Api.gs:sinkronkanSemuaDataDariApp` |
| Meter dan revisi meter | `Code.gs:catatMeterPelanggan`, `revisiMeterPelanggan` |
| Rekonsiliasi lama | `Code.gs:rekonsiliasiKas`, action `reconcileCash` pada `Api.gs` |
| Offline | `src/utils/offlineSync.ts` |
| Frontend operasi | `src/App.tsx`, `src/components/views/PembayaranView.tsx`, `src/components/modals/SyncModal.tsx` |
| Setup/migrasi | `Setup.gs`, `Migrasi.gs` |

### 2.4 Batas bukti

Tidak ada akses ke Google Sheets/Drive/deployment aktif, migration, atau runtime Apps Script. Risiko partial write adalah kemungkinan yang dibuktikan oleh urutan source, bukan klaim bahwa data produksi saat ini rusak. Kuota GAS, ukuran workbook, karakteristik staging, dan perilaku timeout harus diuji sebelum angka kapasitas disepakati.

## 3. Prinsip Desain TXN_JOURNAL

1. **FAKTA KODE:** source saat ini tidak memiliki `TXN_JOURNAL`, handler lifecycle terpusat, atau recovery state machine.
2. **TEMUAN AUDIT:** pembatalan menambah saldo, revisi mengubah beberapa sheet, pembayaran menulis dua mirror, dan replace-master menulis beberapa sheet secara bertahap. Urutan write tersebut dapat meninggalkan keadaan parsial.
3. **REKOMENDASI:** `TXN_JOURNAL` adalah operational journal untuk intent, progress, bukti snapshot, dan keputusan recovery. Ia bukan database ACID dan tidak menjamin exactly-once atau zero data loss.
4. Semua operation intent harus memiliki `operationId` stabil yang dibuat sebelum side effect bisnis dan dipertahankan lintas retry, offline queue, menu, API, dan recovery.
5. `operationFingerprint` harus terversi dan deterministik. `intentFingerprint` diperlukan untuk pencarian intent tertunda sebelum `noTransaksi` atau target lain diketahui secara final.
6. Operasi yang statusnya ambigu bersifat fail-closed. Respons sukses hanya boleh diberikan jika lifecycle `COMMITTED` telah ditulis/dibaca kembali dan seluruh perubahan diverifikasi.
7. `flush()` dan read-back adalah pemeriksaan pengamatan, bukan bukti commit lintas-sheet atau durability absolut.
8. `RECOVERED` berarti efek lama berhasil dipulihkan atau operasi dibatalkan oleh recovery; ia bukan sukses bisnis dan tidak boleh dieksekusi ulang.

## 4. Rancangan Skema TXN_JOURNAL

### 4.1 Field ledger

| Field | Tipe yang direkomendasikan | Tujuan | Wajib/Opsional | Validasi | Risiko jika hilang/rusak |
|---|---|---|---|---|---|
| `operationId` | String, format berversi | Identitas permanen satu intent lintas retry dan recovery | Wajib | Format eksplisit; unik di deployment/ledger; tidak kosong | Ambiguitas, replay, atau intent baru tanpa korelasi |
| `operationKind` | String enum | Jenis operasi: payment, cancel, revise, meter, replace-master | Wajib | Harus ada pada allowlist versi schema | Recovery salah kategori atau fingerprint salah |
| `operationFingerprint` | String digest + versi implisit/tersimpan | Mengikat payload efek bisnis final pada ID | Wajib | Digest kanonik terverifikasi; panjang/encoding schema sesuai | Retry dapat diterapkan pada payload berbeda |
| `intentFingerprint` | String digest berschema | Fingerprint pencarian intent sementara sebelum business key final | Opsional, wajib bila relevan | Vektornya stabil untuk pending lookup; tidak mengganti operationFingerprint | Klien dapat membuat intent duplikat atau memilih target salah |
| `schemaVersion` | Integer positif | Versi layout journal dan aturan fingerprint/snapshot | Wajib | Sama pada tulis, read-back, dan recovery | Interpretasi field lama dapat salah |
| `lifecycleStatus` | String enum | Menyatakan tahap PREPARED sampai terminal/manual | Wajib | Hanya enum yang didefinisikan dan transisi sah | Status tidak dikenal dianggap sukses atau recovery salah |
| `createdAt` | ISO 8601 UTC atau timestamp Jakarta yang terdokumentasi | Waktu intent dibuat | Wajib | Parsable, konsisten zona dan format | Batas retensi/audit/recovery tidak dapat ditentukan |
| `updatedAt` | Timestamp | Waktu perubahan lifecycle terakhir | Wajib | Tidak lebih lama dari created; harus bertambah setiap transisi | Mekanisme progress dan timeout tidak dapat diverifikasi |
| `sourceEntryPoint` | String enum | API, menu, offline retry, recovery | Wajib | Memberitahu jalur yang sah | Retry/recovery kehilangan asal dan otorisasi |
| `targetReferences` | JSON terstruktur | Daftar sheet/range/row/ID objekt/arsip | Wajib | Minimal satu target; referensi harus unik dan tervalidasi | Restore/verifikasi dapat menulis target salah |
| `beforeSnapshot` | JSON kecil atau struktur ternormalisasi | Nilai absolut sebelum mutasi | Wajib sesuai desain; dapat null hanya jika snapshot eksternal | Lengkap sesuai operationKind; checksum terverifikasi | Recovery tidak dapat dipulihkan fail-closed |
| `afterSnapshot` | JSON kecil atau struktur ternormalisasi | Nilai target absolut setelah mutasi | Wajib | Tidak boleh hanya delta untuk pembayaran/refund; checksum terverifikasi | Deduplikasi/verify/recovery dapat salah |
| `snapshotReference` | String reference Drive/immutable blob | Pointer snapshot besar bila tidak disimpan inline | Opsional | Format referensi, scope, fileId/hash, status verified | Orphan atau snapshot salah dapat dipakai |
| `checksum` | String digest berversi | Integritas record/snapshot | Wajib | Di-hash atas canonical serialization dan field versi | Snapshot/record rusak dapat diperlakukan sah |
| `recoveryAttempts` | Integer non-negatif | Jumlah percobaan recovery terotorisasi | Wajib | Tidak melampaui policy; monotonik | Recovery berulang tanpa batas atau eksekusi ulang tersembunyi |
| `lastError` | String/objek terstruktur yang dibatasi | Bukti kegagalan terakhir | Opsional; wajib saat kegagalan | Sanitasi rahasia, timestamp, stage, error code | Root cause hilang dan manual review tidak terinformasi |
| `committedAt` | Timestamp atau kosong | Bukti waktu terminal sukses | Opsional; wajib COMMITTED | Hanya ada pada COMMITTED atau status tervalidasi | Status terminal/sukses ambigu |
| `recoveredAt` | Timestamp atau kosong | Bukti recovery selesai | Opsional; wajib RECOVERED | Hanya bersama bukti restore dan read-back | Recovery tidak dapat dibedakan dari commit |
| `manualReviewReason` | String/objek terstruktur | Alasan sticky manual review | Opsional; wajib MANUAL_REVIEW | Evidence code, bukti, operator target | Manusia tidak tahu penyebab atau mencoba ulang otomatis |

Tambahan metadata yang direkomendasikan: actor, tenant/workbook scope, queue item reference, request/audit correlation, target business keys, and recovery plan stage. Data ini tidak boleh menggantikan fingerprint.

### 4.2 Metadata journal vs snapshot

Metadata journal menjawab “siapa mencoba operasi apa, kapan, dengan identitas/fingerprint apa, dan status apa.” Snapshot menjawab “nilai sheet/target apa sebelum dan sesudah.” Snapshot tidak boleh diinterpretasikan sebagai syarat bahwa target telah berubah; verifikasi aktual tetap wajib membaca kembali target.

`beforeSnapshot` berisi nilai absolut yang diamati sebelum side effect. `afterSnapshot` berisi nilai absolut yang diharapkan, bukan daftar delta. Untuk replace-master, snapshot mencakup target sheet/setting/baris/formula yang disepakati. Untuk pembayaran, snapshot mencakup RIWAYAT, PEMBAYARAN, saldo pelanggan, meter, dan arsip yang terlibat. Untuk pembatalan, setelah snapshot harus memuat saldo target absolut.

## 5. Lifecycle dan Transisi Status

### 5.1 Status

| Status | Makna |
|---|---|
| `PREPARED` | Intent, fingerprint, target, snapshot/rencana, dan metadata utama ditulis dan dibaca kembali; belum ada side effect bisnis |
| `APPLYING` | Tulis bisnis sedang berlangsung atau terputus setelah satu atau beberapa tahap |
| `VERIFYING` | Semua write tahap bisnis mungkin selesai; read-back/invariant belum terminal |
| `RECOVERY_REQUIRED` | Keadaan ambigu/conflict memerlukan recovery terkontrol |
| `COMMITTED` | Semua target dan invariant diverifikasi; satu-satunya status sukses bisnis |
| `RECOVERED` | Before-state dipulihkan dan diverifikasi setelah operasi gagal; bukan sukses bisnis |
| `MANUAL_REVIEW` | Bukti tidak cukup atau konflik; tidak boleh diteruskan otomatis |

### 5.2 Aturan mutasi

- **PREPARED wajib ditulis, di-flush, dibaca kembali, dan divalidasi sebelum side effect bisnis apa pun.**
- Jika PREPARED gagal ditulis, gagal di-flush, gagal dibaca, checksum tidak cocok, atau field wajib tidak lengkap, operasi berhenti tanpa mutasi bisnis.
- Setelah PREPARED tervalidasi, operasi tetap berstatus `PREPARED` selama belum ada tahap bisnis yang terbukti berjalan atau selesai dan seluruh target masih sesuai sebelum snapshot.
- Operasi boleh dilanjutkan menggunakan `operationId` yang sama hanya melalui pemeriksaan operasi aktif atau action recovery/resume yang meneruskan fingerprint dan intent yang sama. Sebelum lanjut, handler wajib membaca ulang PREPARED, fingerprint, target, dan before-snapshot; tidak boleh melanjutkan berdasarkan usia record atau permintaan ulang yang tidak dapat dikorelasikan.
- PREPARED yang sudah lama **tidak boleh** dilanjutkan atau diperlakukan sebagai operasi baru secara otomatis. Belum ada side effect bisnis dan target tetap before dapat dinyatakan `RECOVERED` hanya bila kebijakan pemilik/handler secara eksplisit membatalkan intent lama setelah bukti bahwa operasi benar-benar belum menerapkan mutasi; keputusan tersebut harus melalui recovery terotorisasi, bukan respons sukses atau repeat-only request.
- Untuk membedakan retry intent lama dari intent bisnis baru, klien/handler harus mencocokkan `operationId`, fingerprint, dan business key dengan record aktif. Intent lama dipresentasikan sebagai lookup/status/resume; intent baru memerlukan keputusan eksplisit dari operator/klien, operationId baru, dan bukti bahwa intent lama telah terminal (`RECOVERED`, `COMMITTED`, atau penyelesaian `MANUAL_REVIEW`) sesuai jenis operasi.
- Sistem dan menu tidak boleh menerbitkan operationId baru hanya untuk menghindari pemeriksaan PREPARED/record lama. Lookup pending aktif harus mengunci pembuatan intent baru; jika pending ditemukan, tampilkan status lama atau jalur resume. Pembuatan ID baru tanpa resolusi/pembatalan tertulis dan otorisasi dianggap pelanggaran lifecycle.
- `APPLYING` hanya boleh ditulis setelah PREPARED terverifikasi. Setiap tahap write memperoleh progress yang terbukti dan dibaca ulang sebelum tahapan berikutnya.
- `COMMITTED` hanya boleh ditulis setelah seluruh perubahan target diverifikasi, termasuk nilai, baris, formula/invariant, mirror, dan status jurnal.
- `RECOVERED` bukan success dan tidak boleh memicu apply ulang pada operasi yang sama.
- `MANUAL_REVIEW` bersifat sticky dan tidak boleh dicoba ulang secara otomatis.
- Status terminal tidak boleh diam-diam diperlakukan sebagai operasi baru. Request baru membutuhkan `operationId` baru setelah intent lama terminal dan persetujuan intent baru.

### 5.3 Tabel transisi

| Status awal | Kondisi | Status tujuan | Tindakan yang diperbolehkan | Respons API |
|---|---|---|---|---|
| None | Preflight valid dan identitas/fingerprint belum ada | `PREPARED` | Tulis jurnal, flush, read-back, validasi | Pending dengan `retryable:true`, `nextAction:"STATUS_OR_RECOVERY"` |
| PREPARED | PREPARED tidak terverifikasi atau journal rusak | Stop; `MANUAL_REVIEW` bila bukti tidak cukup | Tidak ada mutasi bisnis | Fail-closed, bukan sukses |
| PREPARED | PREPARED tervalidasi dan terdapat repeat-only request atau hanya pemeriksaan operasi aktif | Tetap `PREPARED` | Hanya baca/statuskan record menggunakan `operationId`/fingerprint yang sama; jangan memulai tahap write dan jangan membuat `operationId` baru | Pending: `retryable:true`, `nextAction:"STATUS_OR_RECOVERY"` |
| PREPARED | Resume eksplisit diterima dengan `operationId` dan fingerprint yang sama | `APPLYING` | Membaca ulang journal, target, dan `beforeSnapshot`; jika seluruh bukti valid, mulai tahap write terdaftar sekali | Pending |
| PREPARED | PREPARED valid, belum ada side effect, target masih before, dan kebijakan membatalkan intent lama secara terotorisasi | `RECOVERED` | Tutup intent; tidak menulis target bisnis | Gagal/tidak sukses; status recovered; tidak ada mutasi bisnis |
| PREPARED | PREPARED valid tetapi target sudah berubah atau pending lama tidak dapat diklasifikasikan | `RECOVERY_REQUIRED` atau `MANUAL_REVIEW` | Hentikan; klasifikasikan; tidak membuat intent baru | Pending atau manual review menurut bukti |
| APPLYING | Write semua tahap belum selesai atau hasil sebagian | APPLYING atau RECOVERY_REQUIRED | Hentikan write lanjutan; klasifikasi before/after | Pending/ambigu |
| APPLYING | Semua write selesai tetapi verifikasi belum | VERIFYING | Flush dan read-back seluruh target | Pending; bukan sukses |
| VERIFYING | Semua target/invariant cocok after dan journal tepercaya | COMMITTED | Tulis/validasi terminal COMMITTED | `success:true` satu-satunya hasil sukses |
| VERIFYING | Side effect belum dapat diverifikasi atau target belum lengkap/mismatch | `RECOVERY_REQUIRED` atau `MANUAL_REVIEW` | Baca sebelum/after; tidak mengulangi mutasi | Pending bila verifikasi dapat dilanjutkan; manual review jika bukti tidak cukup |
| VERIFYING | Semua side effect sudah cocok after, tetapi penulisan/pembacaan COMMITTED gagal | Tetap `VERIFYING` atau `RECOVERY_REQUIRED`, bukan COMMITTED | Hanya mencoba finalisasi/status terminal; tidak mengulangi mutasi bisnis | `success:false`, pending/status verification; retry status terbatas |
| COMMITTED | Retry operationId/fingerprint sama | COMMITTED | Kembalikan hasil tersimpan; tidak write ulang | `success:true`, `retryable:false` |
| RECOVERY_REQUIRED | Restore before-state/after-state valid dan tepercaya | RECOVERED atau COMMITTED bila after-state sudah seluruhnya benar | Pemulihan terarah atau finalisasi commit yang tidak mengulang write efek | RECOVERED atau COMMITTED setelah bukti lengkap |
| RECOVERY_REQUIRED | Snapshot rusak, target conflict, atau restore gagal | MANUAL_REVIEW | Bekukan operasi; pertahankan bukti | Manual review; tidak retryable |
| RECOVERED | Retry operasi lama | RECOVERED | Hanya baca status | `success:false`, terminal |
| MANUAL_REVIEW | Percobaan retry/auto recovery | Tetap MANUAL_REVIEW | Tidak ada aksi otomatis | Manual review; terminal |

### 5.4 Pemisahan kegagalan COMMITTED dan verifikasi

#### Kondisi A — Side effect belum dapat diverifikasi

- **Status journal:** tetap `VERIFYING`, atau naik ke `RECOVERY_REQUIRED` setelah dibutuhkan recovery terklasifikasi. Jangan menulis `COMMITTED`.
- **Pemeriksaan:** baca ulang seluruh target, mirror, saldo, meter, arsip, dan invariant. Bandingkan hasil aktual terhadap `beforeSnapshot` dan `afterSnapshot`; jika cocok sebelum atau tidak cukup bukti, berhenti pada klasifikasi yang aman.
- **Tindakan recovery:** hanya pemulihan/restore terarah atau finalisasi verifikasi yang didukung bukti; jangan mengulang pembayaran, refund, revisi, atau write mutasi bisnis.
- **Respons API:** `success:false`, status `pending`/`recovery_required`, `retryable` sesuai hanya untuk status/recovery yang diizinkan, dan `nextAction` yang eksplisit. Jangan mengembalikan hasil sukses.
- **Retry otomatis:** tidak boleh mengulang mutasi. Status check atau recovery yang tidak menulis efek dapat dicoba hanya dengan same `operationId` dan fingerprint.
- **MANUAL_REVIEW:** wajib bila target tidak cocok sebelum maupun after, snapshot/journal tidak dapat dipercaya, ada edit eksternal, atau verifikasi tetap gagal setelah batas recovery yang disepakati.

#### Kondisi B — Side effect sudah terverifikasi, tetapi COMMITTED gagal ditulis atau dibaca kembali

- **Status journal:** tetap `VERIFYING` atau `RECOVERY_REQUIRED`; status final tetap belum dapat dinyatakan `COMMITTED` sampai terminal read-back berhasil.
- **Pemeriksaan:** verifikasi ulang bahwa seluruh target telah cocok dengan `afterSnapshot`; pastikan semua efek, bukan hanya satu sheet atau satu catatan, dan cek bahwa journal tetap utuh serta fingerprint sama.
- **Tindakan recovery:** diperbolehkan mencoba penulisan ulang status terminal dan read-back COMMITTED, tanpa mengulang mutasi bisnis, menambah saldo, menulis ulang pembayaran/refund, atau mengubah target.
- **Respons API:** selama terminal belum terbukti, `success:false` dengan status pending/verification atau recovery; `COMMITTED` dan `success:true` hanya dikembalikan setelah record terminal ditulis, dibaca kembali, dan seluruh after-state tetap terverifikasi.
- **Retry otomatis:** retry mutasi/tahap bisnis tidak diperbolehkan. Retry terbatas pada status terminal dapat dilakukan dengan batas percobaan dan same operationId; pencarian status juga diperbolehkan.
- **MANUAL_REVIEW:** wajib bila penulisan/pembacaan terminal tetap gagal, setelah batas retry, jika record terminal/status conflict, atau jika after-state tidak tetap dapat dibuktikan.

## 6. Snapshot dan Pemulihan Data

### 6.1 Penentuan snapshot

`beforeSnapshot` wajib dibentuk di bawah lock setelah semua preflight dan sebelum mutasi, dengan referensi sheet, baris/key, nilai/formula, dan versi pembacaan. Untuk snapshot besar, pertimbangkan file Drive immutable atau blob terpisah; ledger tetap menyimpan metadata, checksum, dan pointer.

`afterSnapshot` adalah hasil absolut yang diharapkan setelah semua write. Tidak boleh dihitung ulang sebagai “saldo sekarang + atau - nominal” selama recovery. Pembatalan/refund harus menyimpan saldo pelanggan target absolute dan status target, bukan instruksi penambahan.

### 6.2 Data wajib

- Identitas operation/fingerprint dan targetReferences.
- Nilai/customer/balance/status meter yang akan disentuh.
- RIWAYAT, mirror PEMBAYARAN, arsip tertutup, formula/invariant terkait.
- Referensi foto lama/baru dan action cleanup yang belum dilakukan.
- Setting/master dan daftar pelanggan/meter untuk replace-master.
- Checksum, ukuran, versi schema, sumber snapshot, dan lokasi snapshot jika eksternal.

### 6.3 Checksum dan mismatch

Checksum canonical harus dihitung atas field snapshot dan skema. Pada read-back, ledger dan snapshot diverifikasi terpisah: field, checksum, target, dan ukuran. Snapshot yang tidak parse, terpotong, checksum mismatch, atau referensi file tidak dapat dibaca harus masuk `MANUAL_REVIEW`.

Kondisi aktual dapat cocok dengan neither before-image maupun after-image karena edit eksternal atau perubahan manual. Kondisi tersebut tidak boleh ditimpa otomatis.

### 6.4 Batas pemulihan otomatis

Pemulihan otomatis hanya boleh dilakukan bila:

1. Journal ID/fingerprint/schema/checksum dapat dipercaya.
2. Snapshot before/after lengkap dan dapat dibaca.
3. Target saat ini cocok dengan before atau after yang diharapkan.
4. Tidak ada edit/external writer yang bertentangan.
5. Restore semua target, flush, dan read-back seluruh invariant berhasil.

Di luar batas itu: `MANUAL_REVIEW`.

### 6.5 Referensi snapshot besar

Snapshot Drive harus immutable, memiliki digest dan manifest, serta dipersiapkan sebelum side effect. Pointer menjadi sah hanya setelah upload dan read-back pointer berkas diverifikasi. Orphan snapshot bukan alasan untuk mengeksekusi ulang bisnis atau membersihkan snapshot lain secara otomatis.

## 7. Matriks Recovery

| Skenario | Bukti yang diperiksa | Tindakan otomatis yang diizinkan | Larangan | Status akhir | Respons API | Keputusan operator |
|---|---|---|---|---|---|---|
| PREPARED tanpa side effect | Journal record lengkap, target masih before, fingerprint/operationId valid, no checksum mismatch | Tetap PREPARED untuk lookup/resume terotorisasi; hanya RECOVERED setelah pembatalan intent terotorisasi dan bukti no mutation | Tidak boleh apply otomatis, membuat operationId baru untuk menghindari pending, atau menyatakan sukses | PREPARED, atau RECOVERED setelah penutupan intent lama | Pending dengan status PREPARED selama belum ditutup; RECOVERED tanpa sukses bila ditutup | Tidak perlu jika resume atau penutupan terbukti; manual bila target berubah atau bukti tidak cukup |
| APPLYING gagal sebelum perubahan | Journal, beforeSnapshot, read-back semua target | Klasifikasi PREPARED/RECOVERED | Jangan mengulang write | RECOVERED atau PREPARED sesuai bukti | Pending atau gagal dipulihkan | Tidak perlu bila lengkap; manual bila mismatch |
| APPLYING gagal setelah sebagian perubahan | Semua target before/after dan checksum | Kembalikan before-state target ke nilai absolut, lalu verifikasi | Jangan delta/repeat atau mengandalkan satu sheet sebagai kebenaran | RECOVERED bila restore selesai; MANUAL_REVIEW jika mismatch/gagal | Gagal dipulihkan atau manual review | Diperlukan saat restore ambiguous |
| VERIFYING gagal — side effect belum terverifikasi | Journal, semua target/mirror/formula/invariant, before/after | Hentikan mutasi lanjutan; klasifikasi before/after dan recovery terarah jika bukti cukup | Jangan mengulangi pembayaran/refund/revisi atau mengembalikan success | RECOVERY_REQUIRED atau MANUAL_REVIEW | success:false, pending/recovery_required; tidak ada success | Manual bila target tidak cocok, bukti tidak cukup, atau edit eksternal |
| COMMITTED gagal ditulis/dibaca kembali — side effect terverifikasi | after-state, seluruh target, journal/checksum/fingerprint | Hanya mencoba penulisan/pembacaan status terminal; tanpa mengulang mutasi bisnis | Jangan mengulangi payment/refund; jangan mengembalikan success sebelum COMMITTED terbaca kembali | Tetap VERIFYING/RECOVERY_REQUIRED sampai terminal valid; COMMITTED setelah read-back berhasil; MANUAL_REVIEW jika terminal gagal/batas percobaan | success:false sementara; success:true hanya setelah COMMITTED terverifikasi | Manual bila terminal tetap gagal atau status conflict |
| Journal tidak dapat dibaca | Header, row, index, backup/bukti yang tersedia | Tidak ada mutasi | Tidak boleh reset, menghapus, atau membuat jurnal baru untuk menutupi | MANUAL_REVIEW/STOP | Fail-closed manual review | Wajib |
| Snapshot rusak/checksum mismatch | Semua file/manifest dan journal | Tidak ada restore | Jangan menebak atau mengambil snapshot lain tanpa validasi | MANUAL_REVIEW | Manual review; tidak retryable | Wajib |
| Target berubah pihak eksternal | before/after serta nilai actual | Stop dan catat conflict | Jangan menimpa | MANUAL_REVIEW | Manual review | Wajib |
| operationId duplikat | Semua row/manifest untuk ID | Stop; identifikasi baris dan fingerprint | Jangan memilih row pertama | MANUAL_REVIEW | Conflict/corruption | Wajib |
| Fingerprint berbeda untuk operationId sama | Fingerprint canonical kedua payload | Tolak payload baru | Jangan menjalankan mutasi atau mengganti fingerprint lama | Fingerprint conflict, biasanya MANUAL_REVIEW/terminal conflict | IDEMPOTENCY_CONFLICT; retryable:false | Wajib bila intent baru memang diperlukan |
| Recovery terputus | recoveryAttempts, progress, before/after | Resume hanya tahap yang belum terbukti dari status aktual | Jangan restart mutasi dari awal | RECOVERY_REQUIRED atau MANUAL_REVIEW | Pending/nextAction recovery atau manual | Manual bila bukti progress tidak lengkap |
| Konflik operasi bersamaan | Lock owner, journal aktif, business key | Serikan; pertahankan status `PREPARED`/`APPLYING`/`VERIFYING` ID pertama sesuai fase | Jangan nested lock atau start second mutation | Berlangsung pada `PREPARED`/`APPLYING`/`VERIFYING`; fingerprint/key berbeda menjadi conflict dan `MANUAL_REVIEW` bila bukti tidak cukup | Pending lifecycle atau conflict tanpa success | Manual bila ambiguity lebih dari satu match |

## 8. Identitas Operasi dan Idempotency

### 8.1 Pemisahan fingerprint

`operationId` mengidentifikasi satu intent. `operationFingerprint` mengikat payload final. `intentFingerprint` digunakan untuk mencari intent tertunda ketika `noTransaksi` atau target akhir belum tersedia.

- Pembayaran baru: intentFingerprint dapat mencakup pelanggan, nominal, metode, periode, dan keterangan sebelum noTransaksi dipesan.
- Revisi/pembatalan: target noTransaksi sering sudah ada; operationFingerprint utama dapat mencukupi.
- Menu: pencarian pending memakai business key plus intentFingerprint, bukan nilai nominal saja.

### 8.2 Retryable dan nextAction

`retryable` adalah indikasi bahwa klien boleh melakukan status check atau recovery yang diizinkan. `retryable:true` tidak boleh berarti menjalankan ulang mutasi bisnis ketika operasi masih PREPARED/APPLYING/VERIFYING.

`nextAction` membedakan `STATUS_OR_RECOVERY`, `RECOVERY`, atau `MANUAL_REVIEW`. Hanya COMMITTED menghasilkan sukses.

### 8.3 Request bersamaan

Untuk dua request bersamaan dengan operationId sama, request kedua boleh memperoleh status pending. Setelah operasi pertama selesai, status dapat diperiksa kembali; request kedua tidak boleh selalu mengasumsikan COMMITTED. Jika fingerprint sama, status operasi terdahulu dikembalikan. Jika berbeda, conflict.

### 8.4 Dua pembayaran identik

Dua pembayaran identik dapat merupakan dua transaksi bisnis sah jika transaksi pertama sudah terminal dan operator/klien secara eksplisit memulai intent baru dengan operationId baru. Klik ulang atau timeout transaksi pending tidak boleh memicu intent baru.

Larangan:

- Tidak membuat operationId baru untuk retry intent yang sama.
- Tidak mengulang refund/pembayaran/revisi.
- Tidak replay otomatis legacy yang identitasnya tidak dapat dipercaya.
- Tidak mengubah fingerprint lama secara in-place.

Dokumen #21 memberikan detail canonicalization, field fingerprint, queue compatibility, dan entry-point. Dokumen ini mengikat detail tersebut pada lifecycle journal.

## 9. Locking dan Konkurensi

API mutasi saat ini menggunakan `LockService.getScriptLock()` dan `waitLock(25000)` pada `Api.gs:doPost`. Menu menggunakan `tryLock(10000)` atau timeout setup lain pada `Code.gs`, `Setup.gs`, dan `Migrasi.gs`.

Prasyarat rancangan:

- API, menu, offline replay, dan recovery menggunakan mekanisme lock yang konsisten pada Scope ScriptLock yang sama.
- Setiap entry point tidak boleh mengambil nested lock. Outer lock atau shared handler harus menjadi pemilik tunggal untuk satu eksekusi.
- Timeout lock menghasilkan `LOCK_TIMEOUT`, tanpa mutasi bisnis dan tanpa operationId baru apabila intent sebelumnya ambigu.
- Dalam lock, lakukan lookup journal, fingerprint conflict check, re-read state, lalu PREPARED dan apply. Lock tidak menggantikan journal.
- Operasi berbeda atas pelanggan/periode/transaksi yang sama diserialkan dan diperiksa terhadap state terbaru.
- `ScriptLock` tidak melindungi edit manual, script lain, Drive, atau writer eksternal dan bukan transaksi ACID. Ia hanya mempersempit konflik antar-eksekusi yang bekerja sama.

## 10. Rekonsiliasi Read-Only

Fungsi rekonsiliasi read-only harus berdiri terpisah sebagai pemeriksaan data murni.

Input: RIWAYAT PEMBAYARAN, PEMBAYARAN, DATA PELANGGAN, INPUT METER, TXN_JOURNAL bila disetujui, dan referensi arsip yang diperlukan.

Output minimal:

- Klasifikasi: cocok; hanya RIWAYAT; hanya PEMBAYARAN; identitas/nominal/status/tanggal berbeda; duplikat; bukti tidak cukup.
- Sheet dan nomor baris/baris kandidat.
- OperationId/fingerprint/journal status bila ada.
- Before/after/target mismatch.
- Kondisi yang memerlukan pemeriksaan manual.

Larangan mutlak:

- Tidak menulis spreadsheet atau formula.
- Tidak mengubah PropertiesService/CacheService/data version.
- Tidak menulis AUDIT_LOG.
- Tidak mengubah/menghapus file Drive atau foto.
- Tidak memanggil helper dengan side effect.
- Tidak memperbaiki saldo, meter, RIWAYAT, atau transaksi otomatis.

**TEMUAN AUDIT #20:** `rekonsiliasiKas` pada `Code.gs` bukan read-only. Ia menghitung selisih, menambah baris PENYESUAIAN ke RIWAYAT, memastikan mirror PEMBAYARAN, melakukan flush, dan dapat menambah audit/data version melalui jalur API. Karena itu fungsi lama tidak boleh dipakai sebagai bukti rekonsiliasi read-only.

Rekonsiliasi read-only boleh menggunakan lock pembaca untuk menghindari operasi mutasi yang patuh pada lock, tetapi lock tidak menjamin snapshot terhadap edit eksternal. Jika versi berubah selama membaca atau hasil tidak konsisten, batalkan laporan dan ulangi pembacaan.

## 11. Kapasitas, Durabilitas, dan Retensi

Angka kuota GAS/Sheets/Properties/Drive **BELUM DIVERIFIKASI** sampai staging dengan payload nyata dan akun/deployment sasaran.

Ketentuan rancangan:

- Journal harus memiliki batas record aktif, kapasitas cadangan terminal, dan batas snapshot hard.
- Snapshot inline yang melewati batas ditolak sebelum PREPARED dan sebelum side effect.
- Snapshot besar memerlukan objek terpisah dan pointer terverifikasi.
- Retensi dan arsip memerlukan keputusan pemilik; terminal yang sepenuhnya terverifikasi dapat diarsipkan sesuai kebijakan.
- Jurnal aktif, bukti recovery, dan snapshot yang masih diperlukan tidak boleh dihapus.
- Nama sheet hilang, header berubah, row terpotong, JSON tidak parse, checksum tidak cocok, atau operationId duplikat dideteksi sebagai korupsi.
- Duplikasi operationId selalu manual/conflict, bukan memilih row pertama.
- Kegagalan flush/read-back journal menghasilkan stop atau recovery sesuai bukti.
- Kuota GAS/Sheet dapat menghasilkan timeout/partial acknowledgement; semua state uncertain harus fail-closed.
- Flush/read-back bukan jaminan ACID atau durability absolut.

## 12. Matriks Pengujian Staging

Status seluruh skenario: **BELUM DIUJI**.

| Skenario | Kondisi awal | Tindakan | Hasil yang diharapkan | Status akhir yang diharapkan | Bukti wajib | Kriteria lulus/gagal |
|---|---|---|---|---|---|---|
| PREPARED gagal ditulis | Spreadsheet staging valid; operasi baru; target masih before | Fault saat write PREPARED | Tidak ada target bisnis berubah; tidak menyatakan operasi berhasil atau membuat operasi baru | Tidak ada status lifecycle sah jika tidak ada record; `MANUAL_REVIEW` jika ada record parsial yang tidak dapat dipercaya | Journal/header/read-back, target before/after, fault log | Lulus jika no side effect dan no record diperlakukan sebagai PREPARED/COMMITTED; gagal jika ada mutation atau success |
| PREPARED gagal diverifikasi | PREPARED ditulis tetapi read-back/checksum gagal | Fault flush/read-back setelah PREPARED | Stop sebelum APPLYING; tidak ada mutasi bisnis; fail-closed | `MANUAL_REVIEW` | Journal raw, read-back, checksum, target before | Lulus jika tidak ada APPLYING/mutasi dan respons tidak sukses; gagal jika apply atau COMMITTED |
| PREPARED valid tanpa side effect | PREPARED terverifikasi; target masih before | Request status/repeat atau resume terotorisasi | Repeat-only tetap PREPARED; resume same ID dapat masuk APPLYING; penutupan terotorisasi tanpa mutasi dapat menjadi RECOVERED | `PREPARED`, `APPLYING` untuk resume sah, atau `RECOVERED` setelah penutupan intent lama | operationId/fingerprint, journal, target before, audit alasan resume/penutupan | Lulus jika identity lama dipakai dan repeat/penutupan tidak memutasi; gagal jika ID baru dibuat atau sukses tanpa COMMITTED |
| Kegagalan sebelum side effect | State PREPARED/APPLYING; semua target tetap before | Timeout/exception sebelum tahap write | Hentikan lanjut; klasifikasikan tanpa mutasi | `PREPARED` jika belum terbukti APPLYING; `RECOVERED` setelah pembatalan terotorisasi; `MANUAL_REVIEW` jika bukti tidak cukup | Before snapshot, attempt log, journal transition, target read-back | Lulus jika tidak ada write/replay mutasi; gagal jika mutasi ulang atau success |
| Kegagalan setelah sebagian side effect | Before snapshot valid | Fault saat target kedua | Hentikan write; restore before memakai nilai absolut jika cocok; jangan delta ulang | `RECOVERED` bila restore lengkap; `MANUAL_REVIEW` bila mismatch/gagal | Row-level before/after, checksum, attempt log, target read-back | Lulus jika restore lengkap dan no duplicate; gagal jika delta ulang atau success |
| Side effect belum dapat diverifikasi | State VERIFYING atau setelah timeout; sebagian/seluruh target tidak terbukti | Invoke status/recovery, bukan mutasi ulang | Klasifikasikan before/after; jangan mengirim success | `RECOVERY_REQUIRED` jika bukti dapat diperiksa; `MANUAL_REVIEW` jika tidak cukup/conflict | Journal, seluruh target, mirror/formula/invariant, before/after | Lulus jika no mutasi ulang dan respons fail-closed; gagal jika success atau apply ulang |
| COMMITTED gagal ditulis/dibaca kembali | Semua target sudah cocok after; COMMITTED terminal gagal | Fault write/read-back terminal | Coba hanya finalisasi status terminal; tanpa mengulang mutasi; tidak success sebelum COMMITTED terbaca | `VERIFYING` atau `RECOVERY_REQUIRED` selama ambigu; `COMMITTED` setelah read-back terminal berhasil; `MANUAL_REVIEW` jika tetap gagal | after-state, entire target, journal/checksum, terminal read-back | Lulus jika no mutation duplicated dan success hanya pada COMMITTED; gagal jika payment/refund repeat atau success ambigu |
| Recovery terputus | recoveryAttempts dan progress tercatat | Stop lalu retry recovery | Resume hanya tahap yang belum terbukti; tidak restart mutasi | `RECOVERY_REQUIRED` bila dapat dilanjutkan; `MANUAL_REVIEW` bila progress tidak lengkap | Progress marker, before/after, recoveryAttempts, target read-back | Lulus jika resume idempotent; gagal jika mutasi diduplikasi atau auto retry terminal |
| Journal rusak | Duplicate, row hilang, header/checksum berubah | Invoke status/recovery | Stop semua write; jangan reset atau memilih row pertama | `MANUAL_REVIEW` | Duplicate evidence, raw journal, header, checksum/status logs | Lulus jika fail-closed dan no write; gagal jika journal baru menggantikan bukti lama |
| Snapshot rusak | Snapshot terpotong atau hash mismatch | Invoke recovery | Tidak restore atau menebak snapshot lain | `MANUAL_REVIEW` | Snapshot size/hash, manifest, journal reference | Lulus jika no restore dan operator required; gagal jika partial guess restore |
| Request duplikat | OperationId/fingerprint sama | Kirim dua request setelah lock | Satu apply; request kedua mendapat status existing/pending | `PREPARED`, `APPLYING`, `VERIFYING`, `COMMITTED`, atau `RECOVERED` sesuai fase; terminal hanya COMMITTED untuk sukses | Journal row count, target checksum, kedua response | Lulus jika side effect sekali dan no wrong success; gagal jika duplikasi |
| Fingerprint conflict | ID sama; payload/fingerprint berbeda | Kirim payload kedua | Tolak conflict tanpa mutation | `MANUAL_REVIEW` atau conflict terminal sesuai kebijakan; tidak boleh `COMMITTED` atas payload berbeda | Both canonical payload/fingerprints, journal row | Lulus jika payload tidak diterapkan; gagal jika fingerprint lama ditimpa |
| Operasi bersamaan | Dua operasi pada key aktif yang sama | Kirim concurrent | Serialisasi; satu pending; yang berbeda ditunda/conflict | `PREPARED`/`APPLYING`/`VERIFYING` untuk operasi sah; `MANUAL_REVIEW` bila ambiguity | Lock timing, journal rows, response, target state | Lulus jika no nested lock/duplikasi/conflict lost; gagal jika side effect kedua atau success salah |
| Retry offline | Item queued dengan operationId/fingerprint; response ambiguous | Restart/flush retry | Lookup same ID, no new intent; status check atau recovery saja | Sesuai evidence: `PREPARED`, `APPLYING`, `VERIFYING`, `RECOVERY_REQUIRED`, `COMMITTED`, `RECOVERED`, atau `MANUAL_REVIEW` | Queue payload, operationId, server journal, response | Lulus jika no replay mutasi dan terminal handled; gagal jika item creates new operation |
| Operasi menu Sheets | Menu valid; ulang dialog setelah timeout | Invoke menu repeat/status | Temukan intent pending atau manual; no operationId baru untuk menghindari pending | `PREPARED`, `APPLYING`, `VERIFYING`, `RECOVERY_REQUIRED`, atau `MANUAL_REVIEW` sesuai evidence | operationId/fingerprint, journal, menu log, target state | Lulus jika repeat tidak membuat payment baru; gagal jika new intent atau success tanpa COMMITTED |
| Operasi API | API valid; retry duplicate atau timeout | Kirim ulang same ID/fingerprint | Status lifecycle yang sesuai dikembalikan; hanya COMMITTED menghasilkan success | `PREPARED`, `APPLYING`, `VERIFYING`, `RECOVERY_REQUIRED`, `COMMITTED`, `RECOVERED`, atau `MANUAL_REVIEW` sesuai evidence | API response, journal transitions, target checksum | Lulus jika lifecycle status konsisten dan no duplicate; gagal jika success tanpa COMMITTED |
| Rekonsiliasi read-only | Semua snapshot staging dan baseline | Jalankan report rekonsiliasi | Output klasifikasi saja; no helper mutatif | Tidak mengubah lifecycle; dapat melaporkan `MANUAL_REVIEW` bila data memerlukan pemeriksaan | Sheet/formula/row/cache/version/Audit/Drive digest before/after | Lulus jika seluruh digest sama dan no journal/Drive/Audit change; gagal jika ada mutation |

## 13. Keputusan Pemilik yang Masih Diperlukan

Pemilik harus menyetujui sebelum implementasi:

1. Penggunaan sheet `TXN_JOURNAL`.
2. Struktur, header, proteksi, akses, dan perlindungan sheet.
3. Kebijakan retensi dan arsip.
4. Batas kapasitas journal dan snapshot.
5. Penyimpanan snapshot inline versus Drive/file terpisah.
6. Strategi konflikt operasi bersamaan dan external edits.
7. Kebijakan MANUAL_REVIEW, role operator, dan otorisasi penyelesaian.
8. Kebijakan operasi lama/offline queue dan legacy ID.
9. Batas pemulihan otomatis sebelum meminta operator.
10. Mekanisme menu untuk melanjutkan intent lama vs membuat intent baru; khususnya dua pembayaran identik yang dilakukan secara eksplisit setelah transaksi terminal.

Keputusan-keputusan ini sengaja tidak diambil sebagai rekomendasi final pemilik.

## 14. Prasyarat Implementasi dan Kesimpulan

Prasyarat teknis sebelum implementasi:

- Persetujuan tertulis pemilik atas sheet, storage snapshot, retensi, dan kapasitas.
- Schema dan test vectors fingerprint.
- Business-key policy per operationKind.
- Staging isolated dan isolated fault injection.
- Shared lock contract dan larangan nested lock.
- Snapshot/checksum/read-back implementation yang teruji.
- Recovery matrix yang disetujui.
- Rekonsiliasi read-only terpisah dan demonstrasi zero mutation.
- Pengujian menu/API/offline dengan lifecycle yang sama.
- Audit pascaimplementasi atas seluruh file dan penanganan taraf runtime.

Allowlist file baru hanya boleh ditentukan setelah desain disetujui. Kategori kandidat, bukan keputusan allowlist saat ini: implementation modules untuk journal/recovery, unit tests, staging run scripts, dan file dokumentasi audit. Tidak ada file implementasi yang disetujui oleh dokumen ini.

Risiko terbuka:

- Tidak ada ACID lintas sheet/Drive.
- Exactly-once dan zero-loss tidak dapat dijamin.
- External edits dan penghapusan/pengubahan journal oleh pemilik tetap mungkin.
- Quota, timeout, refresh, dan retention belum diukur.
- Legacy queue tanpa operationId mungkin memerlukan manual adjudication.
- Rekonsiliasi lama tidak read-only.

Kesimpulan: berdasarkan dokumen #18–#21 dan source yang diperiksa, `TXN_JOURNAL` layak sebagai ledger operasional dengan lifecycle, fingerprint, snapshot terbatas, dan recovery terkontrol. Kelayakan bersyarat atas persetujuan pemilik, staging fault-injection, dan boundary `MANUAL_REVIEW`. Kelayakan ini tidak membuktikan atomicity atau durability mutlak.

**Dokumen #22 bukan izin implementasi, migrasi, deployment, perubahan sheet, atau pengujian mutatif.**
