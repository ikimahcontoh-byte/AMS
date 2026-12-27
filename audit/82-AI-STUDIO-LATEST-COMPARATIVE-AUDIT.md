# Audit #82 — Perbandingan ZIP AI Studio Terbaru dengan PR #10, PR #16, dan AMS-WorkingTree

- **Tanggal pemeriksaan:** 28 Desember 2026
- **Mode:** STRICT READ-ONLY terhadap seluruh sumber aplikasi dan layanan Google.
- **Artefak kandidat:** `remix-air-management-system-dec-27-2026-1-33-18-pm (1).zip`
- **Repo tujuan yang dipilih:** `ikimahcontoh-byte/AMS`
- **Branch laporan:** `audit/ai-studio-latest-comparison`
- **Batas:** laporan ini tidak mengubah file aplikasi, GAS aktif, Google Sheets, Drive, Script Properties, deployment, atau konfigurasi produksi.

## 1. Putusan sementara

**ZIP AI Studio terbaru belum layak menggantikan sumber GAS staging secara langsung.** ZIP ini membawa banyak peningkatan frontend dan beberapa perbaikan backend yang layak dipertimbangkan, tetapi empat file GAS di dalamnya berbeda dari semua sumber pembanding dan tidak membawa lapisan isolasi staging yang saat ini berada di `StagingConfig.gs` dan `StagingBootstrap.gs`.

Rekomendasi saat ini:

1. Pertahankan enam file GAS staging yang berasal dari PR #10 tetap utuh selama audit integrasi.
2. Perlakukan ZIP AI Studio sebagai **sumber kandidat perubahan**, bukan sebagai baseline baru.
3. Pertimbangkan perubahan frontend Wave 1C/Wave 2/Wave 3 secara terpisah setelah diff dan regresi diuji.
4. Evaluasi patch T3-02/T4-01/T10-06 secara terpisah; jangan menyalin empat file GAS sekaligus.
5. Jangan merge PR #16 atau deploy GAS dari ZIP sebelum integrasi dan pengujian staging selesai.

## 2. Sumber dan identitas pembanding

| Sumber | Identitas yang dapat diverifikasi | Status |
|---|---|---|
| PR #10 | Merge commit `63f931111fda38ffb16bedf82c217a88a7459297` di `ikimahcontoh-byte/AMS` | Sudah merged |
| PR #16 | Head `91579accff0ed7d8383d5a36794fa7ee344fafdf`; base `staging/wave1b-transaction-safety` | OPEN, DRAFT, UNMERGED; 61 file berubah, 82 commits |
| AMS-WorkingTree | Repo `ikimahcontoh-byte/AMS-WorkingTree`, branch `main` | Sumber Codespaces pembanding; bukan sumber staging aktif |
| ZIP AI Studio terbaru | Arsip tanpa metadata Git commit/branch yang dapat membuktikan asal revision | Kandidat lokal; provenance commit UNKNOWN |

Arsip ZIP berisi 121 entri dengan total ukuran ekstraksi 2,471,195 byte. Tidak ditemukan metadata Git yang mengikat arsip ini ke commit atau branch tertentu. Dokumen audit di dalam ZIP menyebut `agussn17/Ams` sebagai repository acuan, tetapi hal tersebut tidak membuktikan bahwa semua file di arsip berasal dari commit repository tersebut.

## 3. Perbandingan fingerprint file GAS

Git blob SHA-1 dihitung dari byte file ZIP menggunakan format Git `blob <length>\0<content>`. SHA dari PR/repo berasal dari GitHub Contents API.

| File | ZIP AI Studio | PR #10 | PR #16 | AMS-WorkingTree |
|---|---|---|---|---|
| `Api.gs` | `19d096cac5db02edc254482cf158fbb9f77364c3` | `57f9713f440c34bc8e1545460c01173458801127` | `98e3841585068f37937ef987aabad9af888a99c8` | `6e82708ce4a7f07e6da35067fbb00767e934f57f` |
| `Code.gs` | `9676d1239a1e9b3f336c4044656d15fe7a4036c9` | `4edc311303ba722137727672047e51ba896e0837` | `f001a9dd9e2cf2ecaf1a535b1284df60ce885c6f` | `361e3726b8147dcfea0b38b049d53b1894a528fc` |
| `Setup.gs` | `bfb7fab1702affea1c376fc46ed6f68825c0530f` | `ffb342ec83ee6118277f31cabf68e48fd796161a` | sama dengan PR #10 | sama dengan PR #10 |
| `Migrasi.gs` | `46bdf923c2c3710d7cf7cb06e30bda1fb9dd4127` | `d61097bd944bf6a9745cbd4729d27fdbb83ab074` | sama dengan PR #10 | sama dengan PR #10 |

**Kesimpulan fingerprint:** tidak satu pun dari empat file GAS ZIP identik byte-for-byte dengan versi PR #10, PR #16, atau AMS-WorkingTree. Ini membuktikan perbedaan konten, tetapi hash sendiri tidak menjelaskan apakah perbedaannya berupa fitur, koreksi, atau regresi. Perlu review diff substantif sebelum memilih sumber.

## 4. Inventaris komponen dan kompatibilitas staging

ZIP berisi empat file GAS: `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`.

ZIP **tidak** berisi:
- `StagingConfig.gs`
- `StagingBootstrap.gs`
- `CanonicalFingerprintEnvelope.gs`
- `CanonicalFingerprintEnvelopeGasTests.gs`

Pemeriksaan pencarian pada file aplikasi non-audit di ZIP tidak menemukan referensi/pola:
- `getStagingConfig_`
- `AMS_EXPECTED_SPREADSHEET_ID`
- `StagingConfig`
- `StagingBootstrap`

Dengan demikian, ZIP tidak membawa lapisan pemeriksaan identitas Spreadsheet/Drive staging yang ditambahkan PR #10. Mengganti file GAS aktif dengan empat file ZIP tanpa mempertahankan dan menguji guard PR #10 berisiko menghilangkan batas isolasi staging. **Ini adalah blocker untuk penggunaan GAS ZIP di project staging.**

Catatan: hasil pencarian statis ini bukan verifikasi konfigurasi live. Identitas project, deployment, spreadsheet, folder, trigger, dan ownership tetap mengikuti checklist runtime E-01–E-10 dan masih harus dibuktikan secara read-only.

## 5. Temuan teknis dari kode ZIP

### 5.1 Sintaks GAS — PASS terbatas

Keempat file GAS berhasil diparse menggunakan Node.js `vm.Script`:
- `Api.gs`
- `Code.gs`
- `Setup.gs`
- `Migrasi.gs`

Ini hanya membuktikan sintaks JavaScript dapat diparse oleh Node.js. Ini **bukan** bukti kompatibilitas runtime Google Apps Script, dan bukan pengujian terhadap SpreadsheetApp, DriveApp, CacheService, LockService, trigger, atau deployment Web App.

### 5.2 T3-02 — replace-master

Dokumentasi ZIP menyatakan implementasi pre-validation, snapshot in-memory, rollback, verifikasi pasca-tulis, dan penundaan penghapusan foto lama. Pendekatan ini bernilai dan dapat menjadi kandidat dibanding implementasi PR #16.

Namun, snapshot in-memory bukan transaksi ACID/durable journal. Proses GAS yang dihentikan paksa di antara beberapa operasi tulis dapat meninggalkan keadaan parsial sebelum blok rollback sempat berjalan. Cakupan snapshot, formula, metadata, side effect Drive, dan kegagalan rollback harus diperiksa fungsi demi fungsi dan diuji dengan fault injection.

### 5.3 T4-01 — revisi/pembatalan pembayaran

ZIP menggunakan snapshot nilai/formula dan rollback multi-sheet pada `revisiPembayaranApi` dan `batalkanPembayaran`, serta guard `POSSIBLE_PARTIAL_CANCEL`. Ini berbeda dari pendekatan pending-intent helper di PR #16.

Rollback merupakan peningkatan yang layak dievaluasi, tetapi tetap best-effort: jika proses berhenti mendadak atau rollback juga gagal, tidak ada jaminan atomik. Dokumentasi ZIP menyatakan pengujian menggunakan Node VM dengan mock; runtime GAS dan Google Sheets staging belum dibuktikan. Jangan anggap T4-01 selesai hanya berdasarkan simulasi mock.

### 5.4 T10-06 — actionId saveMeter

Ada pembaruan nyata dibanding laporan audit #32 yang lebih lama:
- `Api.gs` meneruskan `data.actionId` ke `catatMeterPelanggan(...)`.
- `Code.gs` menerima parameter `actionId` dan memakai CacheService dengan TTL 21.600 detik.
- Cache ditulis setelah alur penyimpanan mencapai flush terakhir.

Namun ada risiko yang perlu ditutup sebelum patch diterima:
1. Cache bersifat sementara (maksimum enam jam), bukan jurnal idempotensi durable.
2. Bila cache ditemukan tetapi ID/payload berbeda, kode tidak mengembalikan konflik eksplisit; eksekusi dapat berlanjut.
3. Fungsi menulis meter pada kolom D dan melakukan flush sebelum kalkulasi/status pelanggan/foto selesai. Jika terjadi exception setelah flush pertama, retry dengan meter yang sama dapat masuk ke cabang `sudahInput` dan mengembalikan `alreadyProcessed` tanpa membuktikan seluruh side effect sebelumnya selesai.
4. Smoke test yang dicatat dalam audit #33 belum membuktikan fault injection pada setiap batas tulis/flush/Drive.

Karena itu T10-06 **terpasang secara kode tetapi belum terbukti aman terhadap partial failure**.

### 5.5 Wave 2/3 frontend dan operasional

ZIP memuat dokumentasi serta perubahan yang diklaim untuk offline storage, multi-tab, timeout, PWA update/offline fallback, performa, CSP, dan CI. Ini kandidat peningkatan yang luas. Namun, laporan pengujian di dalam ZIP adalah klaim dari workspace pembuat arsip; pemeriksaan independen pada audit ini belum menjalankan `bun install`, `tsc`, Vitest, Vite build, browser E2E, Android 9/14, atau staging GAS.

Satu temuan penting: workflow `.github/workflows/ci.yml` di ZIP hanya memicu `pull_request` untuk branch `main`. Ini tidak mempertahankan perubahan minimal yang sebelumnya disetujui untuk menambahkan `staging/wave1b-transaction-safety` ke filter `pull_request.branches`. Bila workflow ZIP dipakai, cakupan trigger PR staging harus dipulihkan tanpa mengubah trigger push atau job lainnya.

### 5.6 Konsistensi dokumentasi

Dokumen `audit/32` mencatat T10-06 masih parsial karena backend belum meneruskan actionId. Dokumen berikutnya `audit/33` melaporkan patch backend diterapkan. Source ZIP saat ini memang menunjukkan forwarding tersebut. Urutan ini masuk akal sebagai snapshot sebelum dan sesudah patch, tetapi laporan audit akhir perlu diperbarui agar tidak meninggalkan status T10-06 yang tampak saling bertentangan.

Dokumen audit ZIP juga mengklaim 139/139 test, build, audit dependency, dan smoke test lulus. Audit ini belum mengulang pengujian tersebut; statusnya tetap **CLAIM IN ZIP — NOT INDEPENDENTLY REPRODUCED**.

## 6. Perbandingan pendekatan dan keputusan integrasi

| Area | PR #10 | PR #16 | ZIP AI Studio terbaru | Keputusan sementara |
|---|---|---|---|---|
| Isolasi staging GAS | Guard terpisah dan konfigurasi target | Mempertahankan guard PR #10 di source PR | Guard/config tidak ikut | Pertahankan guard PR #10 sebagai lapisan wajib |
| T3-02 | Belum menyelesaikan atomic replacement | Snapshot/restore/verify untuk replace-master | Pre-validation + snapshot/rollback | Bandingkan fungsi dan cakupan snapshot; jangan pilih hanya dari dokumentasi |
| T4-01 | Belum ada hardening lengkap | Pending-intent helper parsial; Audit #81 menyatakan BLOCKED | Snapshot/rollback multi-sheet | ZIP layak kandidat review, belum layak deploy |
| T7-01 | Belum ada | Diagnostik read-only | Deteksi divergensi read-only | Pertahankan read-only; bandingkan cakupan dan hasil |
| T10-06 | Belum ada patch actionId terbaru | Belum menutup idempotensi saveMeter pada source yang diaudit | ActionId + CacheService, ada partial-failure concern | Perlu desain idempotensi dan fault injection sebelum diterima |
| CI PR staging | Belum menjadi trigger awal | Perubahan trigger staging disetujui di PR #16 | ZIP hanya trigger PR main | Pertahankan tambahan trigger staging yang telah disetujui |

## 7. Pengujian yang benar-benar dilakukan pada audit ini

| Pemeriksaan | Hasil |
|---|---|
| Membaca daftar isi ZIP dan mengekstrak arsip | PASS — 121 entri |
| Menghitung ukuran ekstraksi | PASS — 2,471,195 byte |
| Menghitung Git blob SHA untuk 4 file GAS ZIP | PASS |
| Mengambil fingerprint 4 file GAS dari PR #10, PR #16, dan AMS-WorkingTree | PASS |
| Node.js `vm.Script` untuk 4 file GAS ZIP | PASS |
| Pencarian marker staging pada kode non-audit ZIP | Tidak ditemukan |
| `bun install`, `tsc`, Vitest, Vite build | NOT RUN — Bun/dependencies tidak tersedia di runtime pemeriksaan |
| GAS runtime, Sheets/Drive staging, fault injection nyata | NOT RUN |
| Android 9/14 dan browser E2E | NOT RUN |
| Deploy atau perubahan layanan Google/Cloudflare | NOT PERFORMED |

## 8. Rekomendasi langkah berikutnya

1. Selesaikan review fungsi demi fungsi untuk `Api.gs` dan `Code.gs` ZIP, khususnya staging guard, `saveMeter`, replace-master, revisi pembayaran, pembatalan, dan rekonsiliasi.
2. Bandingkan perubahan frontend ZIP dengan branch staging AMS menggunakan fingerprint/diff file, bukan hanya ringkasan audit AI Studio.
3. Buat matriks allowlist integrasi per file; file GAS hanya boleh masuk setelah guard PR #10 dipertahankan dan kompatibilitasnya terbukti.
4. Siapkan tes regresi/fault injection untuk partial write, rollback gagal, retry `actionId` dengan payload sama/berbeda, dan timeout setelah flush.
5. Jalankan CI pada branch staging, lalu staging GAS terpisah dan pengujian perangkat Android 9/14.
6. Semua hasil implementasi harus berupa branch dan PR terpisah; PR tetap OPEN/DRAFT/UNMERGED sampai ada persetujuan eksplisit. Tidak ada deployment produksi dalam tahapan ini.

**Verdict:** ZIP AI Studio terbaru berisi beberapa peningkatan yang bernilai dan patut dipakai sebagai sumber kandidat. Namun, **belum aman dijadikan pengganti penuh repo AMS atau file GAS staging**. Pendekatan terbaik adalah integrasi selektif ke repo utama AMS, sambil mempertahankan lapisan staging PR #10 dan menyelesaikan validasi independen.
