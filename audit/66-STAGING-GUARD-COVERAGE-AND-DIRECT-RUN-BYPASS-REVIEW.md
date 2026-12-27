# Audit #66 — Apps Script Staging Guard Coverage & Direct-Run Bypass Review

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft / Open / Unmerged  
**Mode:** Strict read-only source review; dokumentasi saja  
**Verdict:** **HIGH — terdapat fungsi mutasi global yang dapat dijalankan langsung dari Apps Script editor tanpa memanggil staging guard. Jangan deploy source ini ke project yang resource-nya belum diverifikasi.**

## 1. Ringkasan

Audit #65 menemukan bahwa guard staging berada pada batas API, helper Drive tertentu, dan wrapper menu. Pemeriksaan lanjutan terhadap semua entry point global menemukan celah berbeda: beberapa fungsi mutasi publik mengandalkan pemanggil (API/menu) untuk melakukan validasi, tetapi fungsi tersebut juga dapat dipilih/dijalankan langsung dari Apps Script editor.

Temuan terkuat:
1. `eksekusiTutupPeriode()` tidak memanggil `assertStagingEnvironment_()` atau `requireStagingMenuAction_()`. Jika dijalankan langsung tanpa argumen, fungsi menggunakan spreadsheet aktif, menghitung periode berikutnya, mengarsipkan data, memperbarui DATA PELANGGAN dan INPUT METER, lalu mengubah SETTING!B3.
2. `setupSheetUsers()`, `setupSheetAuditLog()`, dan `setupSheetPengajuanRevisi()` memiliki fallback ke `SpreadsheetApp.getActiveSpreadsheet()` ketika argumen spreadsheet tidak diberikan, tetapi tidak memvalidasi staging. Fungsi-fungsi tersebut dapat membuat/memformat sheet dan, jika sheet belum memiliki data, menjalankan `clear()` lalu menulis ulang header.
3. Beberapa fungsi mutasi domain seperti `catatMeterPelanggan()`, `prosesPembayaran()`, `revisiPembayaranApi()`, `batalkanPembayaran()`, dan `rekonsiliasiKas()` juga tidak memiliki staging guard internal. Jalur normal saat ini memanggilnya dari `doPost` yang telah memvalidasi staging atau wrapper menu yang telah divalidasi, tetapi pemanggilan langsung dari editor/internal caller tetap tidak diproteksi oleh boundary fungsi itu sendiri.

Ini adalah temuan source-level tentang jalur pemanggilan yang tersedia. Tidak ada fungsi dijalankan pada spreadsheet mana pun. Dampak aktual bergantung pada project Apps Script, spreadsheet aktif, hak editor, dan source yang terpasang.

## 2. Sumber dan metode

Branch yang diperiksa: `work/wave1b-hardening-review`.

Blob SHA pada saat review:
- `Api.gs`: `98e3841585068f37937ef987aabad9af888a99c8`
- `Code.gs`: `f001a9dd9e2cf2ecaf1a535b1284df60ce885c6f`
- `Setup.gs`: `ffb342ec83ee6118277f31cabf68e48fd796161a`
- `Migrasi.gs`: `d61097bd944bf6a9745cbd4729d27fdbb83ab074`
- `StagingConfig.gs`: `b3e7ae3065dd076f82afab1b4ef5d27817416b16`
- `StagingBootstrap.gs`: `6d4e43599e102b660ec4d2a068bd5a38a42cfba2`

Pemeriksaan dilakukan melalui source search dan pembacaan fungsi/ruang lingkup pemanggil. Ini bukan Apps Script runtime test, bukan bukti deployment source, dan bukan percobaan menjalankan fungsi.

## 3. Kontrol yang sudah ada

| Entry point | Guard source | Catatan |
|---|---|---|
| `doGet` | `assertStagingEnvironment_()` | Termasuk ping identity. |
| `doPost` | `assertStagingEnvironment_()` sebelum dispatch | Jalur API terlindungi pada boundary request. |
| Menu input/revisi/reset meter, pembayaran, cancel, cash reconcile | `requireStagingMenuAction_()` pada dialog wrapper | Menu memvalidasi sebelum mutasi normal. |
| `konfirmasiTutupPeriode` | `requireStagingMenuAction_()` | Wrapper menu terlindungi. |
| `setupSemuaSheet`, `resetTotalDenganKonfirmasi` | `requireStagingMenuAction_()` | Wrapper setup/reset terlindungi. |
| `migrasiV2` | `assertStagingEnvironment_()` | Dry-run juga melewati guard yang sama. |
| `jalankanBootstrapAdminPertamaStaging`, `buatAdminPertamaStaging` | `assertStagingEnvironment_()` | Dialog dan server callback masing-masing memvalidasi. |
| `simpanFotoMeterKeDrive`, `hapusFotoMeterDrive_` | Folder staging / validasi ownership pada helper Drive | Helper foto memakai folder ID staging dan validasi lokasi sebelum trash. |
| `jalankanDiagnostikKonsistensiTransaksi` | Conditional `requireStagingMenuAction_()` | Fungsi diagnostik internal tetap perlu batas yang jelas bila dipanggil langsung. |

Kontrol di atas tidak otomatis melindungi fungsi lain yang dapat dipanggil terpisah.

## 4. Temuan

### F-66-01 — Direct execution dapat menutup periode tanpa staging guard

**Severity: HIGH**

Lokasi: `Code.gs::eksekusiTutupPeriode(expectedPeriod, requestedPeriod, fromApi)`, sekitar baris 2141.

Bukti source:
- Fungsi langsung mengambil `SpreadsheetApp.getActiveSpreadsheet()`.
- Tidak memanggil `assertStagingEnvironment_()` atau `requireStagingMenuAction_()` sebelum membaca/menulis.
- Jika tidak diberikan `expectedPeriod` dan `requestedPeriod`, fungsi menentukan periode aktif dari SETTING!B3 dan menghitung periode berikutnya.
- Fungsi memanggil `arsipkanPeriode(ss, currentPeriod)`.
- Fungsi mengubah DATA PELANGGAN (meter awal/tunggakan/status), mengosongkan kolom Meter Kini dan status terkait di INPUT METER, kemudian mengubah SETTING!B3 menjadi periode baru dan melakukan flush.
- Parameter `fromApi` hanya memengaruhi penulisan audit log; parameter ini bukan kontrol otorisasi/staging.

Jalur normal:
- Menu memanggil `konfirmasiTutupPeriode()`, yang melakukan staging guard sebelum memanggil helper.
- API action `rolloverPeriod` berada di bawah `doPost` yang sudah melakukan staging guard dan autentikasi admin.

Namun fungsi helper sendiri merupakan fungsi global tanpa suffix underscore. Pemanggilan langsung dari editor tidak melalui wrapper normal dan tidak memasok `fromApi`; source tidak memblokir eksekusi tersebut.

**Dampak potensial:** pergantian periode dan mutasi/arsip data pada spreadsheet aktif project, termasuk jika editor menjalankannya tanpa memahami bahwa helper ini adalah mutator internal.

**Rekomendasi:** tambahkan guard pada boundary helper mutasi sebelum akses spreadsheet pertama, atau ubah desain menjadi private helper dengan satu entry point tervalidasi yang eksplisit. Jika guard ditambahkan pada helper, uji jalur API/menu agar tidak menimbulkan masalah LockService atau perubahan semantik. Jangan melakukan patch satu baris tanpa memetakan seluruh pemanggil dan menguji dry-run/failure path.

### F-66-02 — Fungsi setup sheet publik dapat menyentuh spreadsheet aktif tanpa guard

**Severity: HIGH**

Lokasi:
- `Setup.gs::setupSheetUsers(ss, forceReset)`, sekitar baris 616.
- `Setup.gs::setupSheetAuditLog(ss, forceReset)`, sekitar baris 665.
- `Setup.gs::setupSheetPengajuanRevisi(ss, forceReset)`, sekitar baris 725.

Bukti source:
- Ketiganya mengisi `ss` dari `SpreadsheetApp.getActiveSpreadsheet()` ketika argumen kosong.
- Tidak ada `assertStagingEnvironment_()` atau `requireStagingMenuAction_()` pada fungsi tersebut.
- Bila sheet target tidak memiliki data (atau hanya header sehingga `getLastRow() <= 1`), jalur `!hasData` memanggil `sheet.clear()` lalu menulis ulang header.
- `setupSemuaSheetInternal_()` memang dipanggil melalui wrapper `setupSemuaSheet()` yang guarded, tetapi fungsi-fungsi sheet tersebut sendiri adalah global dan tidak seluruhnya private.

**Dampak potensial:** perubahan struktur/header atau pengosongan sheet target pada spreadsheet aktif ketika fungsi dipilih langsung dari Apps Script editor. Untuk USERS, AUDIT_LOG, dan PENGAJUAN_REVISI, perubahan dapat memengaruhi autentikasi, audit, atau approval.

**Rekomendasi:** ubah helper sheet menjadi private (suffix underscore) bila tidak dimaksudkan sebagai entry point publik, dan/atau wajibkan objek spreadsheet tervalidasi yang hanya dibuat oleh wrapper guarded. Hindari fallback implicit ke spreadsheet aktif pada helper mutasi. Tambahkan tes yang membuktikan panggilan tanpa context tervalidasi gagal sebelum melakukan operasi sheet.

### F-66-03 — Domain mutators bergantung pada pemanggil untuk staging boundary

**Severity: MEDIUM-HIGH (perlu klasifikasi final setelah pemetaan seluruh caller)**

Contoh fungsi global:
- `Code.gs::catatMeterPelanggan`
- `Code.gs::revisiMeterPelanggan`
- `Code.gs::batalCatatMeter`
- `Code.gs::prosesPembayaran`
- `Code.gs::revisiPembayaranApi`
- `Code.gs::batalkanPembayaran`
- `Code.gs::rekonsiliasiKas`
- `Api.gs::resetAllDataApi_` dan fungsi mutasi API lain yang mengandalkan dispatcher.

Jalur normal API melewati `doPost` guard. Jalur normal menu melewati wrapper guarded. Namun tidak ada guard internal seragam pada setiap mutator. Ini meningkatkan risiko saat fungsi dipanggil oleh menu baru, trigger, helper, editor, atau integrasi internal yang melewati wrapper.

Tidak semua fungsi contoh ini pasti dapat menghasilkan mutasi ketika dijalankan tanpa argumen; hal itu tidak diklaim. Temuan adalah tidak adanya staging boundary internal yang konsisten dan perlunya memetakan semua direct caller.

**Rekomendasi:** tetapkan satu kontrak internal: mutator hanya menerima context/resource handle tervalidasi atau selalu memvalidasi staging sebelum efek samping pertama. Pisahkan fungsi pure/validator dari fungsi yang menulis sheet/Drive. Untuk jalur API yang sudah memegang ScriptLock, validasi staging tidak boleh memperkenalkan nested lock.

### F-66-04 — Wrapper guarded tidak cukup untuk melindungi helper global yang bisa dipanggil terpisah

**Severity: MEDIUM**

`konfirmasiTutupPeriode` dan `setupSemuaSheet` telah guarded, tetapi helper yang dipanggilnya tetap global. Ini pola umum yang juga berisiko pada masa depan ketika caller baru dibuat. Dokumentasi atau nama fungsi saja bukan access control.

**Rekomendasi:** buat daftar allowlist entry point publik yang boleh dijalankan dari editor/menu, dan audit seluruh global function yang melakukan write. Helper internal diberi suffix underscore serta tidak boleh menjadi menu target. Namun suffix underscore hanya mengurangi eksposur di UI Apps Script; bukan pengganti guard pada boundary sensitif.

## 5. Scope guard yang perlu dipertahankan

Jangan menghapus atau melemahkan:
- validasi `AMS_ENVIRONMENT`, `AMS_ENVIRONMENT_ID`, spreadsheet ID, dan folder IDs;
- pengecekan spreadsheet aktif terhadap expected ID;
- pengecekan folder foto/backup/snapshot berbeda dan anak langsung root;
- pengecekan file spreadsheet berada di root staging;
- guard pada `doGet`/`doPost`, migrasi, bootstrap, menu setup/reset, dan Drive helper.

Perhatikan juga bahwa `AMS_ENVIRONMENT_ID` adalah label yang disimpan dalam Script Properties, bukan attestation independen. Hasil guard tetap harus dibandingkan dengan project/deployment/resource identity yang telah diverifikasi secara terpisah (Audit #65).

## 6. Rekomendasi urutan perbaikan

1. **Freeze deployment/runtime mutation** sampai identitas Apps Script project dan resource aktual lolos checklist Audit #65.
2. Buat inventory semua fungsi global yang dapat dipilih dari editor, menu callback, trigger callback, API dispatcher, dan `google.script.run` callback.
3. Tetapkan allowlist public entry point. Identifikasi helper yang harus menjadi private/internal.
4. Perbaiki F-66-01 dan F-66-02 terlebih dahulu karena ada jalur direct-run yang memiliki efek mutasi konkret.
5. Terapkan kontrak staging guard untuk seluruh domain mutators tanpa memindahkan atau menggandakan LockService secara keliru.
6. Tambahkan static test untuk memastikan setiap mutator memiliki boundary tervalidasi dan tidak ada helper internal yang menjadi menu target.
7. Jalankan unit/source tests; lalu verifikasi pada Apps Script project disposable yang telah terbukti terisolasi. Uji negative case: property hilang/salah, spreadsheet mismatch, folder mismatch, serta direct-run entry point.
8. Baru setelah hasil tersebut ditinjau, pertimbangkan provisioning journal T4. Audit ini tidak mengizinkan provisioning.

## 7. Batas dan non-actions

Tidak dilakukan:
- menjalankan `eksekusiTutupPeriode`, `setupSheetUsers`, atau fungsi lain;
- mengubah Code.gs, Api.gs, Setup.gs, Migrasi.gs, StagingConfig.gs, atau StagingBootstrap.gs;
- membuat/mengubah sheet, header, folder, file, Properties, Cache, atau deployment;
- mengakses project Google runtime, Cloudflare, atau production;
- menjalankan GAS runtime, staging mutation, fault injection, Vitest, typecheck, build, atau Android test.

## 8. Verdict

**HIGH — source-level direct-run guard bypass confirmed.**

Audit #65 resource identity/isolation blockers tetap berlaku. Temuan ini menambah alasan untuk tidak melakukan GAS deployment atau staging mutation sebelum source guard coverage diperbaiki dan runtime identity diverifikasi.

T4-01 tetap **BLOCKED**. PR #16 harus tetap Draft, Open, dan Unmerged.
