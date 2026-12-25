# Implementation Readiness & Owner Decision Checklist — AMS Wave 1B

Dokumen ini mengonsolidasi kesiapan implementasi Wave 1B untuk tugas T3-02, T4-01, dan T7-01.
Dokumen ini **bukan izin implementasi** dan tidak menyatakan bahwa rancangan telah disetujui pemilik.

## 1. Identitas dan Baseline

| Item | Nilai |
|---|---|
| Sistem | AIR Management System (AMS) v2.0.0 |
| Repository | `ikimahcontoh-byte/AMS` |
| Branch sumber | `main` |
| Commit SHA utama aktual | `05dab7572dd0e226d94ef3a58017b5db990fab63` |
| Branch dokumentasi | `docs/wave-1b-implementation-readiness` |
| File keluaran | `audit/23-IMPLEMENTATION-READINESS-WAVE-1B.md` |
| PR #5 | OPEN; branch `docs/operation-identity-idempotency-wave-1b`; URL `https://github.com/ikimahcontoh-byte/AMS/pull/5` |
| PR #6 | MERGED; branch sumber `docs/txn-journal-lifecycle-recovery-wave-1b`; URL `https://github.com/ikimahcontoh-byte/AMS/pull/6` |

Status dokumen:

| Dokumen | Lokasi/status | Status persetujuan |
|---|---|---|
| #19 Rencana Teknis Wave 1B | Ada di `main`, `audit/19-RENCANA-TEKNIS-WAVE-1B.md` | Menunggu persetujuan pemilik sebelum implementasi |
| #20 Audit Kelayakan TXN_JOURNAL | Ada di `main`, `audit/20-AUDIT-KELAYAKAN-TXN-JOURNAL.md` | Audit source; bukan persetujuan desain |
| #21 Operation Identity & Idempotency | Ada pada branch terbuka PR #5, belum ada di `main` | BELUM DISETUJUI; PR #5 masih OPEN |
| #22 Lifecycle & Recovery | Ada di `main`, berasal dari PR #6 yang telah merged | Spesifikasi rekomendasi; keputusan pemilik tetap diperlukan |

## 2. Ringkasan Kesiapan Wave 1B

### 2.1 Ruang lingkup T3-02

Replace-master harus menangani sinkronisasi master yang tersebar pada `SETTING`, `DATA PELANGGAN`, `INPUT METER`, referensi foto, dan backup. Urutan mutasi saat ini tidak atomik dan kegagalan dapat meninggalkan master campuran atau data hilang. Implementasi belum siap sampai snapshot, PREPARED, recovery, dan restore dapat dipersiapkan serta diverifikasi di staging.

### 2.2 Ruang lingkup T4-01

Revisi dan pembatalan pembayaran menyentuh RIWAYAT, PEMBAYARAN, saldo pelanggan, status meter, dan arsip. Pembatalan saat ini memakai pengurangan/penambahan delta pada beberapa tahap, sehingga kegagalan parsial dapat menyebabkan refund ganda atau status tidak konsisten.

### 2.3 Ruang lingkup T7-01

Pemeriksaan dual-write meliputi hubungan RIWAYAT/PEMBAYARAN, saldo, meter, arsip, dan retry offline. `RIWAYAT PEMBAYARAN` diperlakukan sebagai kandidat sumber fakta transaksi, sedangkan PEMBAYARAN adalah mirror/reporting yang belum dijamin konsisten. Rekonsiliasi yang benar-benar baca-saja belum tersedia.

### 2.4 Ketergantungan antartugas

T3-02, T4-01, dan T7-01 bergantung pada kontrak identitas, ledger lifecycle, locking bersama, dan prosedur recovery yang sama. T4-01 membutuhkan aturan fingerprint dan business key yang presisi; T7-01 membutuhkan verifikasi write-set dan klasifikasi dual-write; T3-02 membutuhkan snapshot sebelum/after dan restore absolut. Rekonsiliasi hanya boleh berjalan setelah definisi journal, target, dan fungsi read-only disetujui.

### 2.5 Risiko utama

1. Tidak ada transaksi ACID lintas Sheets/Drive/Apps Script.
2. Tidak ada ledger operational/`TXN_JOURNAL` saat ini.
3. Identity dan fingerprint belum konsisten lintas API, menu, dan offline.
4. Failure parsial dapat menggandakan refund atau meninggalkan state campuran.
5. ScriptLock tidak melindungi edit atau skrip eksternal.
6. Prosedur recovery dan retensi belum disetujui dan belum diuji.

## 3. Konsolidasi Keputusan Desain

| Topik | Keputusan yang direkomendasikan | Sumber | Status persetujuan | Risiko jika belum diputuskan |
|---|---|---|---|---|
| Penyimpanan journal | Gunakan sheet ledger `TXN_JOURNAL` bersyarat dengan snapshot kecil inline atau Drive pointer untuk snapshot besar | #19, #20, #22 | BELUM DIPUTUSKAN | Tidak ada write-ahead record/resume yang dapat disetujui; implementasi harus berhenti |
| Status lifecycle | PREPARED, APPLYING, VERIFYING, RECOVERY_REQUIRED, COMMITTED, RECOVERED, MANUAL_REVIEW | #19, #22 | BELUM DIPUTUSKAN | Respons sukses/gagal dan recovery dapat tidak konsisten |
| Operation identity | `operationId` v4-prefixed, durable lintas entry point dan retry | #21 | BELUM DIPUTUSKAN | Klik ulang, timeout, dan recovery dapat membuat intent baru |
| Fingerprint | Pemisahan intentFingerprint dan operationFingerprint; canonical SHA-256 setelah skema disetujui | #21, #22 | BELUM DIPUTUSKAN | Dua intent atau payload berbeda dapat salah dianggap retry yang sama |
| Request correlation | `requestId` audit bersifat per invokasi dan bukan identity deduplikasi | #21 | BELUM DIPUTUSKAN | Request dapat salah dipasangkan dengan operasi lama |
| noTransaksi | Business key pembayaran yang disepakati/dipesan, bukan operation ID | #21 | BELUM DIPUTUSKAN | Pembayaran baru dan retry dapat ambigu |
| actionId | Hanya alias operationId setelah lifetime/fingerprint/persistence disetujui | #21 | BELUM DIPUTUSKAN | Revisi dapat dibuat baru pada setiap klik |
| Offline retry | Queue menyimpan operationId/fingerprint/payload dan hanya menghapus setelah terminal terverifikasi | #21, #22 | BELUM DIPUTUSKAN | Queue dapat replay atau dihapus tanpa bukti commit |
| Pembatalan/refund | Maksimum satu refund sukses per noTransaksi; pemulihan memakai target absolut | #19, #20, #22 | BELUM DIPUTUSKAN | Refund ganda atau saldo salah |
| Recovery otomatis | Hanya journal tepercaya, snapshot lengkap, target cocok before/after, dan tidak ada edit eksternal | #20, #22 | BELUM DIPUTUSKAN | Restore menimpa perubahan atau menghitung ulang state yang salah |
| Rekonsiliasi | Endpoint/proses baru yang benar-benar baca-saja; riwayat hasil bukan repair | #20, #22 | BELUM DIPUTUSKAN | Rekonsiliasi dapat berubah menjadi mutasi data tanpa persetujuan |
| Lock | Satu ScriptLock koordinatif lintas entry point yang patuh, dengan no nested lock | #19, #21, #22 | BELUM DIPUTUSKAN | Race atau deadlock/lock timeout dapat menghasilkan side effect ambigu |
| File allowlist | `Api.gs` dan `Code.gs` wajib dipertimbangkan; file lain bersyarat | #19, #20, #21, #22 | BELUM DIPUTUSKAN | Perubahan menyebar tanpa batasan atau file kritikal berubah di luar rencana |

## 4. Operation Identity dan Idempotency

**operationId** direkomendasikan sebagai identitas permanen satu intent lintas API, offline retry, menu, status, dan recovery. Format dan ruang lingkup unik harus disetujui pemilik.

**intentFingerprint** membedakan kandidat intent untuk pending lookup, sedangkan **operationFingerprint** mengikat payload efek bisnis final pada satu operationId. Keduanya tidak boleh dipertukarkan.

**requestId** hanya korelasi satu invocation HTTP dan boleh berubah pada retry. **noTransaksi** adalah business key objek pembayaran. **actionId** legacy hanya boleh menjadi alias operationId setelah kontrak format, persistence, binding, dan lifetime dibuktikan. Queue item ID adalah identitas lokal antrean, bukan identitas server.

Retry offline harus mempertahankan identity/fingerprint/payload dari enqueue dan membekukan tanggal, nominal, dan periode bisnis yang relevan. Queue tidak boleh dihapus hanya karena HTTP respon hilang atau boolean legacy sukses. Legacy item tanpa identity tidak boleh diberi operationId baru lalu replay otomatis.

Empat catatan review #21 yang wajib dicatat dan belum disetujui:

1. **Pemisahan intentFingerprint dan operationFingerprint**: masih memerlukan pemilik menyetujui kapan masing-masing dihitung, disimpan, dan dicocokkan.
2. **Perbedaan retryable dan nextAction**: respons masih memerlukan kontrak eksplisit, terutama pada PREPARED, APPLYING, VERIFYING, dan RECOVERY_REQUIRED.
3. **Request bersamaan dengan operationId yang sama**: butuh aturan serialisasi dan respons status; belum terbukti bahwa lock/journal dapat menangani dua invokasi yang sama pada staging.
4. **Dua pembayaran identik sebagai intent bisnis baru**: setelah operasi lama terminal dan ada konfirmasi eksplisit, pembayaran baru dapat memakai fingerprint sama tetapi operationId baru. Kebijakan ini belum disetujui pemilik.

Operasi lama yang masih PREPARED/APPLYING/VERIFYING/RECOVERY_REQUIRED tidak boleh dianggap selesai atau diganti oleh operationId baru. Intent lama yang terminal hanya boleh ditutup atau di-resume sesuai bukti dan otorisasi. Key/payload sama dianggap retry; key sama/payload berbeda adalah conflict.

## 5. TXN_JOURNAL dan Lifecycle

Ledger bersyarat direkomendasikan sebagai sheet khusus `TXN_JOURNAL` yang menyimpan operationId, kind, fingerprint, schema version, lifecycle status, target, before/after snapshot, checksum, source, timestamps, hasil recovery, dan pointer snapshot bila perlu. Google Sheets tidak menyediakan unique constraint atau ACID lintas sheet.

Status lifecycle:

- **PREPARED**: intent/fingerprint/snapshot/rencana ditulis, di-flush, dibaca ulang, dan diverifikasi sebelum side effect.
- **APPLYING**: satu atau beberapa tahap write bisnis telah mulai; setiap tahap harus dibaca kembali.
- **VERIFYING**: seluruh write tampak selesai, tetapi seluruh target/invariant belum terbukti terminal.
- **RECOVERY_REQUIRED**: keadaan ambigu memerlukan recovery terkontrol.
- **COMMITTED**: seluruh efek/invariant dan status terminal diverifikasi; satu-satunya hasil sukses.
- **RECOVERED**: before-state dipulihkan dan diverifikasi setelah operasi gagal; bukan sukses operasi.
- **MANUAL_REVIEW**: bukti tidak cukup atau ada konflik; sticky dan tidak boleh diproses otomatis.

Hanya tujuh nilai di atas merupakan status lifecycle journal. Istilah seperti `pending`, `conflict`, `LOCK_TIMEOUT`, `BELUM DIPUTUSKAN`, `BELUM LULUS`, dan `BELUM DIUJI` pada dokumen ini menjelaskan respons, kondisi, keputusan, atau hasil pengujian; istilah tersebut bukan status lifecycle journal.

PREPARED yang gagal ditulis/di-flush/dibaca kembali atau checksum/capacity tidak lolos menghentikan mutasi. Jika penulisan atau pembacaan ulang status COMMITTED gagal, operasi tidak boleh menghasilkan respons sukses dan side effect bisnis tidak boleh diulang. Gunakan VERIFYING atau RECOVERY_REQUIRED selama pemeriksaan lanjutan masih dapat dilakukan dengan jurnal dan after-state yang tepercaya; bila jurnal rusak/tidak dapat dibaca, bukti tidak cukup, atau pemulihan tidak aman, gunakan MANUAL_REVIEW.

Checksum canonical harus mencakup field ledger/snapshot dan schema version. Snapshot inline cocok untuk payload kecil; snapshot Drive memerlukan manifest, digest, dan pointer terverifikasi. Kapasitas terminal, snapshot maksimum, retensi, arsip, dan backup cadangan belum ditentukan dan harus disetujui.

## 6. Recovery dan Rekonsiliasi

Recovery otomatis hanya boleh memakai nilai absolut dari before/after yang terverifikasi. Tambahan aditif, terutama pengembalian saldo berbasis `saldo saat ini + jumlah`, dilarang untuk pembatalan/refund.

MANUAL_REVIEW diwajibkan bila:

- snapshot atau checksum rusak/tidak lengkap;
- journal tidak dapat dibaca atau memiliki ID/fingerprint duplikat;
- target cocok neither before nor after;
- restore atau read-back gagal;
- ada perubahan penulis eksternal;
- terminal status tidak dapat dibuktikan setelah batas retry yang disepakati.

Pemulihan replace-master harus memulihkan sebelum-state untuk seluruh target yang disepakati, termasuk SETTING, DATA PELANGGAN, INPUT METER, dan referensi terkait. Foto lama tidak boleh dihapus sebelum commit/diverifikasi; foto baru yang orphan memerlukan cleanup terkontrol.

Rekonsiliasi benar-benar baca-saja harus membaca RIWAYAT, PEMBAYARAN, journal bila tersedia, dan referensi yang diperlukan; ia hanya menghasilkan klasifikasi dan laporan. Tidak boleh memanggil fungsi mutatif lama, audit/cache helper, repair, sync, reconcileCash, atau cleanup Drive. Snapshot/hash sebelum dan sesudah harus identik pada staging.

## 7. Locking dan Concurrency

Seluruh API write, offline replay, menu Sheets, dan recovery harus berkoordinasi pada satu ScriptLock yang disepakati. Lock hanya diambil sekali pada boundary entry point dan diteruskan ke handler bersama; nested lock dilarang karena dapat menunggu atau deadlock.

Urutan preflight wajib: auth/precondition, lookup operation/journal, cocokkan fingerprint, re-read state bisnis, tentukan conflict/pending, tulis dan baca PREPARED, baru mutasi. Lock timeout mengembalikan hasil ambiguity tanpa mutasi baru dan menyimpan operationId/fingerprint untuk status/recovery.

ScriptLock tidak atomik lintas sheet dan tidak melindungi pemilik spreadsheet, editor manusia, skrip eksternal, DriveApp, atau layanan lain. Operasi bersamaan tetap diserialkan untuk pelaksana yang patuh lock, tetapi perubahan eksternal atau bypass lock dapat membuat target cocok neither before nor after dan harus masuk MANUAL_REVIEW.

## 8. Owner Decision Checklist

| ID keputusan | Topik | Opsi atau rekomendasi | Risiko | Bukti yang dibutuhkan | Status | Catatan pemilik |
|---|---|---|---|---|---|---|
| D-01 | Penyimpanan journal | Setuju `TXN_JOURNAL`; atau tolak dan pilih/definisikan storage eksternal | Journal sheet bukan ACID/durability absolut | Persetujuan pemilik repo/spreadsheet; ukuran/kapasitas/retensi | BELUM DIPUTUSKAN |  |
| D-02 | Schema dan field | Setujui schema #22 + penambahan metadata yang disarankan #21 | Recovery salah dari data incomplete | Schema terdokumentasi, sample staging, validasi header/read-back | BELUM DIPUTUSKAN |  |
| D-03 | operationId | Gunakan `ams1:<kind>:<UUID-v4>` seperti rekomendasi #21 | Replay/key collision/intent baru | Format, scope unik, test vectors, reservasi legacy | BELUM DIPUTUSKAN |  |
| D-04 | intentFingerprint vs operationFingerprint | Tetapkan pemisahan dan canonicalization untuk pending lookup vs payload final | False conflict atau false deduplikasi | Skema field, canonical rules, hash vectors GAS/browser | BELUM DIPUTUSKAN | Keempat catatan #21 perlu jawaban eksplisit |
| D-05 | retryable vs nextAction | Setujui kontrak respons lifecycle dan action | Klien salah apply ulang atau mengabaikan pending | Contoh respons tiap status dan implementasi staging | BELUM DIPUTUSKAN |  |
| D-06 | Request bersamaan operationId sama | Serialkan dan kembalikan status existing; conflict fingerprint berbeda | Efek ganda/hasil ambiguity | Uji concurrency staging dari dua tab/API/menu | BELUM DIPUTUSKAN |  |
| D-07 | Dua pembayaran identik | Operasi baru hanya setelah lama terminal + konfirmasi eksplisit | Dua transaksi sah tidak sengaja digabungkan | Keputusan produk dan aturan UI/menu/queue | BELUM DIPUTUSKAN |  |
| D-08 | noTransaksi/actionId/requestId/queue ID | Gunakan role berbeda seperti #21 | Salah memakai audit/request/queue sebagai identity | Dokumen kontrak per entry point | BELUM DIPUTUSKAN |  |
| D-09 | Canonical fingerprint | Tetapkan canonicalization, field nullable, timezone, angka, foto, array | Retry lintas browser/GAS mismatch | Test vectors dan hasil byte-for-byte staging | BELUM DIPUTUSKAN |  |
| D-10 | Snapshot | Inline terbatas + pointer Drive untuk payload besar, atau inline-only | Snapshot hilang/terpotong; kompleksitas dua penyimpanan | Ukuran nyata, batas snapshot, upload/read-back staging | BELUM DIPUTUSKAN |  |
| D-11 | Batas recovery otomatis | Terapkan matrix #22 dan MANUAL_REVIEW pada semua outside case | Restore menimpa conflict eksternal | Matriks staging dan bukti edge-case | BELUM DIPUTUSKAN |  |
| D-12 | Recovery PREPARED lama | Izinkan penutupan RECOVERED hanya dari bukti no mutation dan otorisasi | Intent lama salah dikunci atau salah ditutup | Kebijakan umur/pending dan bukti target tetap before | BELUM DIPUTUSKAN |  |
| D-13 | Retensi/kapasitas | Tetapkan batas snapshot/journal, cadangan terminal, retensi, arsip | Pembersihan bukti recovery atau workbook penuh | Ukuran riil, quota, kebijakan arsip, alarm | BELUM DIPUTUSKAN |  |
| D-14 | Proteksi journal | Setujui pemilik/editor/penghapusan/proteksi sheet | Bukti direvisi/dihapus oleh manusia/sistem | Access matrix, proteksi staging, rerun setup | BELUM DIPUTUSKAN |  |
| D-15 | Rekonsiliasi read-only | Setujui endpoint report baru; larang reconcileCash lama sebagai repair | Penulisan atau deletion tanpa konfirmasi | Tinjauan source dan hash staging sebelum/sesudah | BELUM DIPUTUSKAN |  |
| D-16 | Batas timeout lock | Tetapkan timeout dan respons `LOCK_TIMEOUT` | Mutasi setelah timeout atau deadlock | Uji lock staging dan respons API/menu | BELUM DIPUTUSKAN |  |
| D-17 | Legacy/offline | Definisikan migrasi queue dan penanganan item lama tanpa identity | Replay lama atau operasi ganda | Inventory queue/payload, migration test, dead-letter test | BELUM DIPUTUSKAN |  |
| D-18 | File allowlist final | Tetapkan hanya setelah D-01 sampai D-17 cukup bukti | Perubahan melebar atau file kritikal rusak | PR review, staged diff, acceptance evidence | BELUM DIPUTUSKAN |  |

Status tabel tetap BELUM DIPUTUSKAN karena belum ada bukti persetujuan eksplisit pemilik. Status dokumen #19/#22 juga bukan bukti persetujuan.

## 9. Implementation Readiness Gates

Tidak ada gate yang lulus tanpa bukti terverifikasi. Status seluruh gate adalah BELUM LULUS.

### GATE 0 — Persetujuan desain

- **Persyaratan:** Keputusan D-03 sampai D-09, D-11, D-12, dan D-17 terdokumentasi dan diputuskan pemilik.
- **Bukti kelulusan:** Catatan persetujuan eksplisit pemilik, daftar keputusan tertutup, dan tidak ada keputusan tersirat.
- **Pihak menyetujui:** Pemilik repository dan pemilik spreadsheet/produk.
- **Gagal bila:** Salah satu keputusan utama masih terbuka atau status DISETUJUI tanpa persetujuan tertulis.

### GATE 1 — Persetujuan penyimpanan TXN_JOURNAL dan skema

- **Persyaratan:** D-01, D-02, D-10, D-13, dan D-14 disetujui.
- **Bukti kelulusan:** Nama/header/version sheet atau keputusan storage lain, batas snapshot/capacity, retensi, akses/proteksi, dan setup/rollback staging.
- **Pihak menyetujui:** Pemilik repository, pemilik spreadsheet, dan pemilik operasional data.
- **Gagal bila:** Schema/retensi belum disetujui, kapasitas tidak diukur, atau setup dapat menghapus journal.

### GATE 2 — Persetujuan identitas operasi dan fingerprint

- **Persyaratan:** D-03 sampai D-09 dan D-17 disetujui.
- **Bukti kelulusan:** Format operationId, canonicalization, field fingerprint, test vectors lintas GAS/browser, dan aturan legacy/queue.
- **Pihak menyetujui:** Pemilik produk dan pemilik teknis GAS.
- **Gagal bila:** SHA/canonicalization tidak kompatibel, payload identik dapat berbeda, atau key identity tidak ditetapkan.

### GATE 3 — Persetujuan recovery dan MANUAL_REVIEW

- **Persyaratan:** D-11 dan D-12 disetujui; lifecycle #22 diputuskan.
- **Bukti kelulusan:** Matriks recovery, bukti staging semua failure point, prosedur MANUAL_REVIEW, dan sticky terminal.
- **Pihak menyetujui:** Pemilik repository, pemilik spreadsheet, dan operator/admin penanganan manual.
- **Gagal bila:** Snapshot/restore ambiguous, recovery dapat menimpa edit eksternal, atau dampak refund/replace dapat ganda.

### GATE 4 — Persetujuan rekonsiliasi read-only

- **Persyaratan:** D-15 disetujui; klasifikasi dan endpoint read-only ditentukan.
- **Bukti kelulusan:** Hash/snapshot sebelum-sesudah staging identik, semua sheet/Drive/cache tidak berubah, dan fungsi lama side-effect tidak dipanggil.
- **Pihak menyetujui:** Pemilik operasional data dan pemilik sistem.
- **Gagal bila:** Laporan menulis sheet/Drive/cache/audit, mengubah saldo, atau memakai reconcileCash lama untuk repair.

### GATE 5 — Persetujuan staging dan fault injection

- **Persyaratan:** Lingkungan staging terisolasi, data uji, wrapper/harness fault injection, dan matriks pengujian #23 tersedia.
- **Bukti kelulusan:** Setiap skenario minimal berstatus DIUJI/BERHASIL dengan bukti row/cell/value dan journal; tidak ada penggunaan produksi.
- **Pihak menyetujui:** Pemilik teknis, QA/pengujian, dan pemilik data.
- **Gagal bila:** Staging tidak terisolasi, fault injection belum deterministik, atau bukti hanya unit test frontend.

### GATE 6 — Persetujuan file allowlist dan rencana implementasi

- **Persyaratan:** GATE 0–5 lulus dan D-18 disetujui.
- **Bukti kelulusan:** Allowlist final bertanda izin eksplisit, daftar file terlarang, urutan implementasi, dan batas rollback.
- **Pihak menyetujui:** Pemilik repository dan pemilik spreadsheet/produk.
- **Gagal bila:** File allowlist masih kandidat, perubahan menyentuh deployment/prod, atau rencana belum punya evidence staging.

## 10. File Allowlist dan Batas Implementasi

Semua entry berikut adalah **KANDIDAT**, bukan izin perubahan. Allowlist final hanya boleh ditetapkan setelah desain disetujui.

| File kandidat | Bukti aktual dan alasan kandidat | Status |
|---|---|---|
| `Api.gs` | Menjadi endpoint replace-master dan sinkronisasi dual-write; menampung lock/dispatch API; kandidat untuk journal/recovery dan read-only reconciliation | KANDIDAT |
| `Code.gs` | Menangani pembayaran, revisi, pembatalan, menu Sheets, dan lock; kandidat untuk identity/recovery/absolute restore | KANDIDAT |
| `Setup.gs` | Hanya perlu dipertimbangkan jika pemilik menyetujui pembuatan/pemeliharaan schema `TXN_JOURNAL` | KANDIDAT BERSYARAT |
| `src/utils/offlineSync.ts` | Queue sudah menyimpan payload/item dan memiliki retry; kandidat hanya bila perlu menambahkan identity/fingerprint/status lifecycle | KANDIDAT BERSYARAT |
| `src/App.tsx` | Mungkin perlu mengekspose pending/status/new intent; kandidat hanya jika tes membuktikan UI saat ini tidak dapat mempertahankan identity | KANDIDAT BERSYARAT |
| `src/utils/auth.ts` | Kandidat hanya jika kontrak identity/status/recovery memerlukan korelasi otorisasi; tidak diasumsikan berubah | KANDIDAT BERSYARAT |
| `tests/gas/*` atau harness staging baru | Repository saat ini tidak memiliki harness GAS yang membuktikan fault injection; kandidat untuk staging terisolasi | KANDIDAT BERSYARAT |

File yang tidak boleh dianggap allowlist:

- `src/utils/appsScriptCode.ts`
- `src/types/index.ts`
- `Migrasi.gs`
- `package.json`
- `bun.lock`
- `vite.config.ts`
- workflow CI/deployment
- konfigurasi auth/deployment GAS
- formula/struktur sheet bisnis
- data/setting Sheet produksi
- Drive/deployment produksi

Dokumen #23 tidak memberikan izin mengubah file kandidat. Tidak boleh mengubah file aplikasi, spreadsheet, Drive, atau deployment sebagai bagian dokumen ini.

## 11. Matriks Pengujian dan Penerimaan

Status semua skenario: **BELUM DIUJI** karena tidak ada runtime test, staging, atau fault injection dijalankan untuk dokumen ini.

| Skenario | Lingkup | Status | Bukti yang diperlukan |
|---|---|---|---|
| Duplicate request | API, menu, queue; same ID/fingerprint | BELUM DIUJI | Single row/write-set, committed result, balance unchanged on repeat |
| Fingerprint conflict | Same operationId/payload berbeda | BELUM DIUJI | Conflict response, journal unchanged, no business write |
| Concurrent request | Dua tab/API/menu | BELUM DIUJI | One serialized apply, lock behavior, same status/result |
| PREPARED failure | Write/flush/read-back/checksum/capacity | BELUM DIUJI | No business mutation; fail-closed/MANUAL_REVIEW evidence |
| Partial side effect | Write setelah tahap pertama | BELUM DIUJI | Exact before restore or manual review; no repeated delta |
| COMMITTED failure | Terminal write/read-back gagal | BELUM DIUJI | No repeat write; finalization only or MANUAL_REVIEW |
| Recovery interruption | Stop on APPLYING/VERIFYING/RECOVERY_REQUIRED | BELUM DIUJI | Same operationId; RECOVERED/COMMITTED/MANUAL_REVIEW per evidence |
| MANUAL_REVIEW | Conflict/snapshot/journal/target mismatch | BELUM DIUJI | Sticky status, evidence retained, no automatic overwrite |
| Offline retry | Restart, cache expiry, timeout, queue replay | BELUM DIUJI | Identity/payload retained, terminal clears queue, ambiguous item retained |
| Sheets menu | Payment, revise/cancel; repeat click | BELUM DIUJI | Pending lookup, no new ID, no duplicate refund |
| API | Payment/revise/cancel/replace/recovery | BELUM DIUJI | Lifecycle response contract and no success-shaped ambiguity |
| Read-only reconciliation | RIWAYAT/PEMBAYARAN/journal/target | BELUM DIUJI | Hash/values/row counts unchanged across all touched data |
| Rollback/restore replace-master | SETTING, data pelanggan, meter, photo reference | BELUM DIUJI | Before snapshot exact; invariant/read-back passes or manual review |
| Pencegahan pembayaran ganda | Payment new/retry/queue | BELUM DIUJI | One noTransaksi and one write-set |
| Pencegahan refund ganda | Cancel API/menu/concurrent retry | BELUM DIUJI | Balance target unchanged after repeat; one cancelled status |
| Retensi/kapasitas | Full journal, snapshot over-limit, archive | BELUM DIUJI | Fail before side effect; active recovery never deleted |
| Canonicalization | Object order, 0/null/empty, date/number/photo transport | BELUM DIUJI | Byte-for-byte GAS/browser vectors |
| External edit | Change during apply/recovery | BELUM DIUJI | Neither before/after result enters MANUAL_REVIEW |

Kriteria penerimaan tidak dapat dinyatakan lulus sampai semua gate dan skenario relevan telah diverifikasi di staging.

## 12. Risiko dan Hal yang Belum Diverifikasi

### Fakta kode

- Tidak ada ledger `TXN_JOURNAL` pada source aktual.
- `Api.gs` dan `Code.gs` memiliki write bertahap lintas sheet/Drive.
- Pembayaran, revisi, pembatalan, replace-master, dan meter tidak memiliki state machine journal saat ini.
- `requestId` audit dibuat per request dan bukan identity transaksi.
- `noTransaksi` normal dapat stabil untuk queue pembayaran, tetapi menu dan beberapa jalur lain membuat identity baru.
- Revisi API memakai `actionId`/CacheService/catatan dan belum memenuhi binding fingerprint durable.
- Pembatalan tidak memiliki action identity dan dapat menggunakan penambahan saldo delta.
- Rekonsiliasi kas saat ini adalah fungsi write, bukan read-only.
- ScriptLock ada pada banyak jalur tetapi endpoint baca tertentu tidak mengambil lock.
- Source utama yang dibaca adalah main aktual pada SHA di atas.

### Temuan audit

- Mutasi T3-02, T4-01, dan T7-01 berisiko partial failure.
- Sheet/Properties/Drive masing-masing tidak menyediakan ACID atau commit atomik.
- Rekonsiliasi historical dapat menghasilkan klasifikasi mismatch tanpa repair.
- Retry offline legacy dapat ambigu dan tidak memiliki lifecycle status.
- Retensi, kapasitas, dan durabilitas journal belum dibuktikan.

### Rekomendasi

- Gunakan journal bersyarat, operation identity, fingerprint, lifecycle, recovery, dan read-only reconciliation.
- Gunakan target nilai absolut untuk recovery.
- Gunakan satu lock/handler bersama untuk entry point yang patuh.
- Jaga fallback legacy fail-closed dan retain evidence.

### Keputusan pemilik

- Pilihan storage/schema, kapasitas/retensi/proteksi.
- Format/normalisasi identity dan fingerprint.
- Kebijakan request bersamaan dan pembayaran identik.
- Pembatasan recovery dan MANUAL_REVIEW.
- Kontrak retryable/nextAction.
- Allowlist final dan jadwal staging.

### Belum diverifikasi

- Semua test runtime/staging dan fault injection.
- Kompatibilitas SHA-256/canonicalization antara GAS dan browser.
- Batas kapasitas/latensi/retensi riil.
- Perilaku concurrent lock dan timeout.
- Dukungan restore sheet/mirror/arsip/foto.
- Dampak perubahan status terhadap UI dan integrasi.
- Frekuensi edit eksternal atau skrip competing.

## 13. Kesimpulan dan Langkah Selanjutnya

Desain konseptual dokumen #19–#22 cukup terstruktur untuk masuk tahap persetujuan desain, tetapi belum cukup matang sebagai izin implementasi. Keempat catatan review #21 dan keputusan storage, schema, identitas, fingerprint, recovery, read-only reconciliation, staging, serta allowlist masih menghalangi implementasi.

Pemilik harus memutuskan keputusan D-01 sampai D-18 secara eksplisit, memberikan bukti persetujuan, menyetujui staging/fault injection, dan menetapkan allowlist final. Pemilik juga harus menjawab empat catatan review #21 dan memastikan tidak ada kontradiksi antardokumen sebelum implementasi.

Dokumen #23 **bukan persetujuan implementasi**. Tidak ada perubahan kode aplikasi, Sheets, Drive, deployment, migrasi, atau pengujian runtime yang dilakukan oleh dokumen ini.
