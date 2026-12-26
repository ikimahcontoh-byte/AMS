# Wave 1B — Technical Contract Closure & Implementation Gate

**Dokumen:** `audit/27-WAVE-1B-TECHNICAL-CONTRACT-CLOSURE.md`  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch dasar yang dilaporkan:** `main`  
**Baseline dokumentasi:** `ad45ae2`  
**Status:** READ-ONLY DESIGN DOCUMENT — NOT IMPLEMENTATION AUTHORIZATION

---

## 1. Ringkasan Eksekutif

Dokumen ini merangkum kontrak teknis yang masih perlu ditutup sebelum implementasi Wave 1B. Dokumen ini tidak mengubah source, tidak membuktikan perilaku runtime, tidak memverifikasi resource Google, dan tidak memberi izin untuk implementasi.

| Area | Status | Keterangan |
|---|---|---|
| Keputusan pemilik D-01–D-18 | APPROVED / RECORDED | Mengacu pada `audit/24-OWNER-DECISION-RECORD-WAVE-1B.md`. |
| Desain teknis | CONDITIONALLY READY | Perlu finalisasi schema canonical, response mapping, kapasitas, dan runbook. |
| Kesiapan kode | NOT READY | TXN_JOURNAL, lifecycle, operation identity generik, dan recovery belum terbukti tersedia di source. |
| Isolasi staging | NOT VERIFIED | Identitas spreadsheet, Apps Script project/deployment, dan folder Drive belum dibuktikan. |
| Pengujian | NOT READY | Test lintas runtime dan fault injection belum dibuktikan berjalan. |
| Gate keseluruhan | **NOT READY FOR IMPLEMENTATION** | Blocker staging, kode, dan pengujian masih terbuka. |

Prioritas berikutnya adalah membuktikan isolasi staging dan menutup kontrak teknis. Jangan mulai perubahan kode atau resource Google hanya karena spesifikasi telah disetujui.

## 2. Baseline, Cakupan, dan Metode

Dokumen ini dimaksudkan sebagai konsolidasi desain berdasarkan dokumen Wave 1B berikut:

- `audit/19-RENCANA-TEKNIS-WAVE-1B.md`
- `audit/20-AUDIT-KELAYAKAN-TXN-JOURNAL.md`
- `audit/21-SPESIFIKASI-OPERATION-IDENTITY-IDEMPOTENCY-WAVE-1B.md`
- `audit/22-SPESIFIKASI-TXN-JOURNAL-LIFECYCLE-RECOVERY-WAVE-1B.md`
- `audit/23-IMPLEMENTATION-READINESS-WAVE-1B.md`
- `audit/24-OWNER-DECISION-RECORD-WAVE-1B.md`
- `audit/25-WAVE-1B-PREIMPLEMENTATION-READINESS-AUDIT.md`
- `audit/26-WAVE-1B-ENTRYPOINT-DEPENDENCY-MAPPING.md`

Klasifikasi informasi:
- **Keputusan pemilik:** keputusan yang dicatat dalam #24.
- **Fakta source/dokumen:** temuan yang dapat ditelusuri ke source atau laporan audit.
- **Rekomendasi desain:** kontrak target yang belum tentu diimplementasikan.
- **Belum diverifikasi:** membutuhkan runtime, akses resource staging, atau pengukuran aktual.

Tidak ada Apps Script, Spreadsheet, Drive, deployment, pembayaran, reset, migrasi, rekonsiliasi, maupun cleanup yang dijalankan untuk menyusun dokumen ini. Status dan baseline harus diperiksa ulang terhadap commit aktual sebelum pekerjaan lanjutan.

## 3. Status Keputusan D-01–D-18

`audit/24-OWNER-DECISION-RECORD-WAVE-1B.md` adalah sumber kebenaran status keputusan pemilik. Dokumen ini tidak mengubah keputusan tersebut.

| ID | Keputusan yang dicatat |
|---|---|
| D-01 | TXN_JOURNAL menggunakan sheet khusus pada spreadsheet staging yang disetujui; merupakan ledger operasional, bukan transaksi ACID. |
| D-02 | Journal memakai kolom terstruktur dan `schemaVersion`, bukan satu blob JSON. |
| D-03 | `operationId` memakai format `ams1:<jenis-operasi>:<UUID-v4>` dan stabil sepanjang retry. |
| D-04 | `intentFingerprint` dan `operationFingerprint` terpisah, dengan kontrak/versi masing-masing. |
| D-05 | `retryable` bukan izin mengulang mutasi; `nextAction` mengarahkan tindakan aman. |
| D-06 | ID dan fingerprint sama menunjuk operasi yang sama; fingerprint berbeda merupakan konflik. |
| D-07 | Pembayaran identik yang sah dapat menjadi intent baru hanya setelah operasi sebelumnya terminal dan operator secara eksplisit memulai intent baru dengan ID baru. |
| D-08 | `operationId`, `noTransaksi`, `actionId`, `requestId`, dan `queueItemId` tidak saling menggantikan. |
| D-09 | Fingerprint menggunakan SHA-256 atas canonical UTF-8 berversi. |
| D-10 | Snapshot kecil dapat disimpan inline; snapshot besar memakai referensi Drive staging dengan checksum, ukuran, dan versi. |
| D-11 | Recovery otomatis hanya jika journal/snapshot valid dan target cocok dengan kondisi before/after yang diharapkan. |
| D-12 | PREPARED lama tidak auto-resume; perlu inspeksi dan keputusan operator. |
| D-13 | Journal aktif tidak dihapus; retensi/archive terminal memerlukan kebijakan yang terverifikasi. |
| D-14 | Akses journal dibatasi; kegagalan proteksi/akses harus fail-closed. |
| D-15 | Rekonsiliasi default harus benar-benar read-only, tanpa write samping. |
| D-16 | Lock gagal berarti tidak ada mutasi dan tidak ada respons sukses. |
| D-17 | Queue legacy tanpa identity tidak auto-replay dan tidak otomatis diberi ID baru. |
| D-18 | Entry point dan dependensi dipetakan dahulu; allowlist final harus rinci per file; file di luar allowlist perlu persetujuan baru. |

Catatan: apabila tabel status pada dokumen lebih lama berbeda, gunakan #24 untuk status keputusan pemilik. Dokumen readiness historis tetap berguna sebagai catatan kondisi pada saat dibuat.

## 4. Canonical Fingerprint Contract

### 4.1 Prinsip wajib

1. Hash dihitung atas byte UTF-8 dari representasi canonical deterministik, bukan object JavaScript atau Apps Script secara langsung.
2. Browser dan Apps Script harus menghasilkan byte canonical identik. Hasil tidak boleh bergantung pada locale, timezone mesin, urutan properti object, format tampilan, atau serialisasi floating point.
3. Versi fingerprint terpisah dari `schemaVersion` TXN_JOURNAL.
4. Field transport/attempt seperti `requestId`, `queueItemId`, retry counter, waktu request, dan actor audit tidak masuk fingerprint bisnis kecuali secara eksplisit merupakan bagian intent.
5. Semua field yang memengaruhi efek bisnis harus masuk fingerprint.
6. Validasi nilai dilakukan sebelum canonicalization. Nilai invalid tidak boleh diam-diam diubah menjadi nol atau default.

### 4.2 Rekomendasi bentuk canonical v1

Gunakan array bertag dengan urutan field tetap per jenis operasi, bukan serialisasi object bebas. Contoh konseptual:

```json
["ams-fingerprint","payment-intent",1,
 ["customerId","C-001"],
 ["period","2026-12"],
 ["amountMinor",125000],
 ["method","CASH"],
 ["note",null]]
```

Aturan normalisasi yang perlu dibekukan per field:
- UTF-8 tanpa BOM.
- String Unicode NFC. Trim hanya jika aturan bisnis field memang melakukan trim.
- `null` berbeda dari string kosong `""`.
- Boolean hanya `true` atau `false`.
- Nilai uang memakai integer satuan terkecil yang disepakati; jangan memakai floating point. Tolak NaN, Infinity, dan notasi eksponen.
- Decimal non-uang harus memiliki aturan skala dan rounding yang eksplisit.
- Tanggal bisnis memakai format eksplisit seperti `YYYY-MM-DD` atau `YYYY-MM`; jangan memakai locale string atau timestamp lokal ambigu.
- Timestamp UTC ISO-8601 dengan presisi tetap hanya jika timestamp memang bagian intent.
- Urutan array dipertahankan bila bermakna. Jika secara bisnis merupakan set, aturan normalisasi dan pengurutannya harus ditentukan.
- Object nested bebas tidak diperbolehkan pada kontrak v1; gunakan struktur berurutan yang ditetapkan schema.
- Foto, bila menjadi bagian operasi, di-hash dari byte konten asli. Nama file, URL sementara, dan Drive file ID bukan content digest. Foto yang tidak ada direpresentasikan secara eksplisit.

Contoh di atas bukan schema final semua operasi. Field payment, revision, cancellation, meter, dan replace-master harus dipetakan terhadap payload aktual serta invariant bisnis masing-masing.

### 4.3 Dua fingerprint dengan tujuan berbeda

- `intentFingerprint`: mengenali intent pending sebelum `noTransaksi` tersedia; tidak memasukkan `noTransaksi`.
- `operationFingerprint`: mengikat payload final yang akan menghasilkan efek bisnis; memasukkan identitas final relevan, termasuk `noTransaksi` bila sudah ditetapkan.
- Gunakan domain separation yang mencakup nama kontrak, jenis operasi, dan versi.
- Digest SHA-256 disimpan sebagai lowercase hex 64 karakter, bersama nama dan versi kontrak.

Fingerprint intent tidak boleh dipakai sebagai pengganti fingerprint operasi final, dan sebaliknya.

### 4.4 Test vector dan bukti

Test vector pada #21 harus diperlakukan sebagai **expected contract yang belum dijalankan**, kecuali ada bukti test runner dan hasil aktual yang menyatakan sebaliknya.

Sebelum fingerprint dipakai untuk deduplikasi atau mengizinkan mutasi:
1. Bekukan schema canonical per jenis operasi.
2. Buat fixture untuk null vs empty, Unicode NFC/NFD, angka batas, tanggal, array, foto kosong/ada, dan field transport yang harus diabaikan.
3. Implementasikan generator canonical bytes secara independen di browser dan Apps Script.
4. Bandingkan byte hex terlebih dahulu, baru digest.
5. Jalankan known-answer test SHA-256 standar.
6. Simpan byte dan digest expected yang telah direview sebagai fixture.
7. Perubahan schema harus menaikkan versi, bukan mengubah hasil versi lama secara diam-diam.

**Gate:** selama canonical bytes dan digest belum terbukti identik di kedua runtime, fingerprint tidak boleh menjadi dasar mutasi atau deduplikasi otomatis.

## 5. TXN_JOURNAL dan Snapshot

### 5.1 Kebutuhan kolom konseptual

Mengikuti D-01/D-02 dan spesifikasi #22, record journal sekurang-kurangnya perlu mengakomodasi:

| Kelompok | Field konseptual |
|---|---|
| Schema | `schemaVersion`, `createdAt`, `updatedAt` |
| Identity | `operationId`, `operationKind`, `businessScope` |
| Fingerprint | `intentFingerprint` dan versinya bila relevan; `operationFingerprint` dan versinya |
| Lifecycle | `lifecycleStatus`, `nextAction`, `retryable` |
| Ownership | actor pemulai, channel, deployment/workbook scope |
| Payload | canonical payload atau referensi payload minimum yang diperlukan |
| Snapshot | mode, referensi, checksum, byte size, snapshot schema version |
| Progress | daftar target, expected before/after, marker langkah yang selesai |
| Diagnostics | error code, metadata attempt, correlation ID |
| Terminal | waktu terminal, hasil/referensi, bukti verifikasi |

Ini daftar kebutuhan konseptual, bukan instruksi langsung membuat header sheet. Schema final, batas ukuran, proteksi, dan akses harus ditinjau sebelum provisioning.

### 5.2 Aturan snapshot

- Snapshot inline hanya untuk metadata kecil dengan batas ukuran yang ditetapkan.
- Snapshot besar disimpan pada folder Drive staging berdasarkan folder ID yang sudah diverifikasi, bukan pencarian nama global.
- Journal menyimpan referensi, ukuran, versi, dan checksum konten.
- Sebelum recovery, snapshot dibaca ulang dan diverifikasi checksum, scope, versi, serta strukturnya.
- Snapshot hilang atau tidak valid berarti berhenti dan masuk MANUAL_REVIEW. Jangan membuat snapshot baru dari state yang mungkin telah berubah.
- Snapshot adalah bukti before-image/metadata, bukan bukti bahwa business write telah terjadi.

### 5.3 Batas durabilitas

Google Sheets, ScriptLock, flush, dan read-back bukan transaksi ACID. Journal dapat membantu identitas, deteksi, dan recovery terkendali, tetapi tidak menjamin exactly-once atau durability absolut. Penulis eksternal dapat melewati ScriptLock. Jika target tidak cocok dengan before-image atau after-image yang diharapkan, recovery otomatis dilarang.

## 6. Kapasitas, Retensi, dan Proteksi

Audit statis tidak cukup untuk menetapkan angka kapasitas atau retensi yang aman. Jangan mengarang hard limit atau mengasumsikan kuota sama untuk semua akun/deployment.

Ukur pada staging terisolasi:
- jumlah operasi harian dan puncak;
- rata-rata serta p95 ukuran payload/snapshot;
- pertumbuhan baris journal;
- latency append/update/read-back;
- batas sel/ukuran file yang relevan;
- waktu eksekusi Apps Script untuk operasi dan recovery;
- perilaku ketika kuota atau layanan gagal;
- ukuran backup dan kebutuhan retensi.

Kebijakan yang perlu disetujui:
1. Hard ceiling record/storage konservatif dengan margin.
2. Alarm sebelum ceiling tercapai.
3. Fail-closed saat journal tidak dapat dibaca/ditulis atau kapasitas terlampaui.
4. Tidak menghapus operasi non-terminal.
5. Archive terminal hanya setelah status, evidence, dan checksum diverifikasi serta arsip dapat ditelusuri.
6. Retensi numerik ditetapkan berdasarkan kebutuhan pemilik dan operasional.
7. Proteksi sheet serta hak editor diverifikasi; warning-only bukan bukti integritas.
8. Setup, reset, dan migrasi tidak boleh menghapus journal aktif atau evidence secara tidak sengaja.

## 7. API Response Contract

### 7.1 Envelope konseptual

Response operation-aware sebaiknya konsisten, misalnya:

```json
{
  "success": false,
  "operationId": "ams1:payment:<uuid>",
  "lifecycleStatus": "VERIFYING",
  "retryable": false,
  "nextAction": "CHECK_STATUS",
  "code": "OPERATION_PENDING",
  "message": "Status operasi sedang diverifikasi.",
  "result": null
}
```

Ini contoh kontrak, bukan klaim bahwa source saat ini telah mengembalikannya.

### 7.2 Matriks perilaku

| Kondisi | success | retryable | nextAction | Aturan |
|---|---:|---:|---|---|
| PREPARED | false | sesuai kondisi, bukan izin mutasi | CHECK_STATUS / WAIT | Bukan business success. |
| APPLYING | false | false | CHECK_STATUS | Mutasi mungkin sedang berlangsung; status check saja. |
| VERIFYING | false | false | CHECK_STATUS | Verifikasi target; jangan apply ulang. |
| RECOVERY_REQUIRED | false | false | MANUAL_REVIEW / RECOVER | Recovery terkontrol sesuai bukti dan otorisasi. |
| COMMITTED | true | false | NONE | Hanya setelah seluruh target dan invariant lolos read-back. |
| RECOVERED | false untuk business success baru | false | REVIEW_RESULT | Jangan mengulang business side effect. |
| MANUAL_REVIEW | false | false | MANUAL_REVIEW | Stop; tidak ada retry otomatis. |
| ID/fingerprint conflict | false | false | MANUAL_REVIEW | ID sama dengan payload berbeda adalah konflik. |
| LOCK_TIMEOUT | false | true | WAIT / CHECK_STATUS | Tidak ada mutasi; pertahankan operationId. |
| Pending intent match | false | false | CHECK_STATUS | Kembalikan operasi pending yang sama. |
| Resolver response hilang | unknown/false | true | CHECK_STATUS | Periksa status menggunakan identity asal; jangan buat ID baru. |
| Legacy queue tanpa ID | false | false | MANUAL_REVIEW | Jangan auto-replay atau mint ID baru. |

`retryable` hanya menjelaskan apakah pemeriksaan/transport dapat dicoba lagi. Itu bukan izin mengulang side effect bisnis. `nextAction` adalah arahan tindakan yang lebih kuat.

### 7.3 Aturan sukses dan kompatibilitas

- `success:true` hanya untuk COMMITTED yang telah diverifikasi.
- Pending, PREPARED, APPLYING, VERIFYING, RECOVERY_REQUIRED, RECOVERED, dan MANUAL_REVIEW bukan sukses baru.
- Respons hilang setelah commit ditangani dengan status lookup menggunakan operationId yang sama.
- Jangan membuat operasi baru hanya karena klien tidak menerima respons.
- Field response lama harus dipertahankan selama masa transisi. Mapping status baru ke UI/legacy harus ditulis dan diuji sebelum rollout.

## 8. Offline Queue Compatibility

### 8.1 Queue baru

Queue item perlu menyimpan secara durable:
- `operationId`;
- jenis dan versi fingerprint;
- fingerprint yang relevan;
- payload bisnis asli yang dibutuhkan untuk replay;
- `queueItemId` lokal yang tetap terpisah;
- owner scope dan waktu enqueue;
- status lokal/backoff tanpa mengubah lifecycle server.

Replay harus memakai operationId dan fingerprint yang sama. Timeout atau response loss menghasilkan CHECK_STATUS, bukan ID baru. Item tidak boleh dihapus sebelum status terminal dan aturan retensi evidence terpenuhi.

### 8.2 Queue legacy

Untuk item tanpa operationId/fingerprint:
- jangan auto-replay;
- jangan membuat identity baru secara otomatis;
- jangan menghapus payload;
- pertahankan payload dan metadata pada jalur review/dead-letter;
- periksa status transaksi server secara read-only;
- jika operator memutuskan membuat operasi baru, perlakukan sebagai intent baru dengan konfirmasi eksplisit dan ID baru, bukan replay yang disamarkan.

### 8.3 Dampak UI

`App.tsx`, `offlineSync.ts`, `SyncModal.tsx`, dan `PembayaranView.tsx` perlu membedakan pending/unknown/manual review dari sukses. Optimistic UI tidak boleh menampilkan keberhasilan final sebelum status terminal. Rollback tidak boleh menimpa perubahan yang lebih baru. Semua ini masih kandidat desain, bukan izin edit.

## 9. MANUAL_REVIEW dan Recovery Runbook

### 9.1 Prinsip

1. Bekukan mutasi untuk operationId dan scope terkait.
2. Jangan menjalankan retry bisnis, reset, sinkronisasi, atau rekonsiliasi kas.
3. Kumpulkan journal record, snapshot/ref/checksum, request correlation, audit log, target rows, dan bukti Drive yang relevan.
4. Pastikan pemeriksaan benar-benar read-only. Hindari helper yang mengubah audit log, cache, dataVersion, mirror, atau file Drive.
5. Catat before/after dan identitas pemeriksa.
6. Hanya operator berwenang yang boleh memilih pemulihan. Jika bukti tidak lengkap, tetap MANUAL_REVIEW.

### 9.2 Tabel keputusan awal

| Kondisi | Tindakan awal | Recovery otomatis |
|---|---|---|
| Journal tidak valid/tidak dapat dibaca | Stop mutasi scope; kumpulkan evidence | Tidak |
| Snapshot hilang/checksum mismatch | Stop; jangan bangun ulang dari target sekarang | Tidak |
| Target seluruhnya cocok before-image | Inspeksi dan keputusan eksplisit; jangan auto-resume PREPARED lama | Tidak otomatis |
| Target seluruhnya cocok after-image dan invariant lolos | Verifikasi seluruh target dan terminal write | Hanya jika seluruh syarat D-11 terbukti |
| Target campuran before/after | Catat tiap target; jangan mutasi otomatis | Tidak |
| Target berbeda dari before dan after | Anggap ada kemungkinan external edit/unknown writer | Tidak |
| Lock timeout | Tidak ada mutasi; status check dengan ID sama | Tidak perlu recovery |
| Recovery terputus | Periksa ulang journal dan seluruh target | Jangan ulang side effect tanpa bukti |
| COMMITTED gagal ditulis/read-back | Jangan laporkan sukses; periksa target dan journal | Tidak otomatis |
| Drive tidak tersedia | Stop jika snapshot/foto diperlukan untuk invariant | Tidak |
| Journal penuh | Fail-closed; jangan hapus evidence spontan | Tidak |
| Legacy queue tanpa identity | Pertahankan payload; investigasi read-only | Tidak |

### 9.3 Otorisasi

Pemilik sistem harus menetapkan operator MANUAL_REVIEW dan pihak yang menyetujui recovery. Developer tidak boleh menganggap role Admin aplikasi otomatis merupakan persetujuan recovery. Pemisahan pemeriksa dan penyetuju disarankan untuk pembayaran/pembatalan berisiko. Runbook final perlu memuat identitas deployment, backup contact, evidence wajib, dan eskalasi.

## 10. Staging Isolation Evidence Checklist

Seluruh item di bawah berstatus **NOT VERIFIED** sampai tersedia bukti yang dapat diperiksa.

| Bukti | Status | Bukti penutupan |
|---|---|---|
| Spreadsheet ID staging | NOT VERIFIED | ID staging yang disetujui dan hubungan ke akun/project |
| Apps Script Script ID staging | NOT VERIFIED | Script ID dan bukti project bound ke spreadsheet staging |
| Web App deployment URL staging | NOT VERIFIED | URL deployment dan versi aktif |
| URL → Apps Script mapping | NOT VERIFIED | Bukti URL menunjuk Script ID staging |
| Drive folder ID foto staging | NOT VERIFIED | Folder ID, owner, parent, permission |
| Drive folder ID backup staging | NOT VERIFIED | Folder ID terpisah dan parent benar |
| Akun owner/editor | NOT VERIFIED | Daftar principal berwenang |
| Isolasi resource | NOT VERIFIED | Bukti staging tidak dapat menulis resource production |
| Backup/reset target | NOT VERIFIED | Jalur backup/restore terikat ke resource staging |
| Cleanup scope | NOT VERIFIED | Semua query/trash dibatasi folder ID staging, tanpa global fallback |

**Gate mutlak:** jangan provisioning journal, menjalankan test mutatif/fault injection, backup, reset, atau cleanup sampai mapping kritis diverifikasi. Pencarian folder berdasarkan nama dan global Drive search fallback harus ditangani sebelum pengujian mutatif.

## 11. Kandidat Allowlist — Belum Final

Tabel ini adalah kandidat perencanaan berdasarkan dependency mapping #26. Ini **bukan izin implementasi**.

### 11.1 Kandidat inti

| File | Area | Workstream | Batas perubahan yang diusulkan |
|---|---|---|---|
| `Api.gs` | Dispatcher, operation/status routing, replace-master boundary, response envelope | T3-02/T4-01/T7-01 | Routing ke handler; pertahankan auth, role, session, audit correlation, dan validasi bisnis. |
| `Code.gs` | Payment, revision, cancellation, menu entrypoints, mutation boundary | T4-01/T7-01 | Orkestrasi journal tanpa mengubah rumus saldo, periode, mirror, atau format sheet. |
| `src/App.tsx` | Callback payment/revision/cancel/replace, status UI, optimistic rollback | T3-02/T4-01 | Teruskan identity stabil; jangan mengubah auth/session. |
| `src/utils/offlineSync.ts` | Enqueue, queue schema, replay, queue deletion | T3-02/T4-01 | Persist/replay identity sama; legacy fail-closed; jangan hapus pending payload. |
| `src/components/modals/SyncModal.tsx` | Replace-master request/status | T3-02 | Pertahankan konfirmasi dan admin guard; ikat request ke identity/status. |
| `src/components/views/PembayaranView.tsx` | Pembuatan payment intent | T4-01 | Identity dibuat sekali per intent; intent baru eksplisit mendapat ID baru. |

### 11.2 Kandidat bersyarat

| File | Hanya jika | Batas |
|---|---|---|
| `Setup.gs` | Provisioning/protection journal atau reset safeguard memang memerlukan perubahan | Tidak menjalankan reset; tidak mengubah schema bisnis; journal aktif terlindungi. |
| `Migrasi.gs` | Rollout memerlukan migrasi schema journal yang disetujui | Terpisah, idempotent, staging-only; dry-run benar-benar read-only. |
| `src/utils/__tests__/coreLogic.test.ts` | Regression test frontend/queue diperlukan | Test client bukan bukti GAS runtime. |
| Test harness GAS baru | Backend/fault injection memerlukan harness | Path disetujui terpisah; tidak memakai resource production. |

Allowlist final hanya boleh ditetapkan setelah kontrak dibekukan, entrypoint ditelusuri ulang pada SHA implementasi yang disetujui, lock boundary ditentukan tanpa nested lock, staging isolation lulus, test plan lengkap, dan pemilik menyetujui file/fungsi/batas diff.

## 12. Area yang Dikecualikan

Kecuali terbukti sebagai dependensi wajib dan disetujui terpisah:
- Auth, password hashing, session/token, role, login, dan permission.
- Perhitungan tagihan, tarif, tunggakan, saldo, periode tertutup, dan formula bisnis.
- Schema/header sheet bisnis selain penambahan journal yang disetujui terpisah.
- Foto Drive, folder lookup, backup cleanup, global Drive search, reset, dan restore sebelum staging isolation lulus.
- Rekonsiliasi kas dan helper mutatif yang bukan reader read-only.
- Trigger, `onEdit`, migrasi umum, rollover, dan operasi master lain yang bukan dependency langsung.
- `package.json`, lockfile, build config, workflow CI, dan konfigurasi deployment.
- Semua file di luar allowlist final yang kelak disetujui.

## 13. Rekonsiliasi Antar-Dokumen

| Dokumen | Perlakuan |
|---|---|
| #19 — Rencana teknis | Roadmap awal; keputusan yang lebih baru mengungguli asumsi lama. |
| #20 — Feasibility journal | Rujukan batas Sheets/ScriptLock dan kelayakan bersyarat. |
| #21 — Identity/idempotency | Kontrak identity; test vectors belum dianggap lulus tanpa bukti eksekusi. |
| #22 — Lifecycle/recovery | Spesifikasi lifecycle, bukan bukti implementasi source. |
| #23 — Readiness historis | Gunakan sebagai catatan historis; status keputusan pemilik mengikuti #24. |
| #24 — Owner Decision Record | Sumber kebenaran D-01–D-18. |
| #25 — Preimplementation audit | Blocker staging, journal, reconciliation, dan fault injection tetap berlaku sampai dibuktikan tertutup. |
| #26 — Entry-point/dependency mapping | Dasar kandidat file dan jalur mutasi; allowlist masih non-final. |

Jangan mengedit histori dokumen secara diam-diam. Koreksi terhadap dokumen lama harus dibuat sebagai perubahan dokumentasi terpisah dengan jejak review.

## 14. Remaining Blockers

| Blocker | Kondisi | Syarat penutupan |
|---|---|---|
| Fingerprint lintas runtime | Belum terbukti | Canonical bytes dan SHA-256 browser/GAS identik untuk fixture final. |
| Staging isolation | Belum diverifikasi | Seluruh ID, deployment mapping, owner/access, folder IDs, cleanup scope terbukti. |
| Journal | Belum ada bukti implementasi | Schema, protection, retention disetujui; implementasi setelah allowlist. |
| Response/UI compatibility | Belum dibuktikan | Mapping status baru ke API/UI/offline diuji tanpa merusak kontrak lama. |
| Kapasitas/retensi | Belum diukur | Pengukuran load, size, latency, retention dan alarm policy disetujui. |
| Recovery runbook | Belum operasional | Owner menetapkan approver/operator dan evidence minimum. |
| Read-only reconciliation | Belum tersedia | Reader terpisah dirancang dan dibuktikan tanpa write samping. |
| Fault injection | Belum dijalankan | Uji kegagalan di staging terisolasi dengan bukti before/after. |
| External writers | Belum terkunci oleh ScriptLock | Inventarisasi writer dan aturan konflik/manual review. |
| Final allowlist | Belum disetujui | Review per file/fungsi/batas diff dan persetujuan pemilik. |

## 15. Implementation Gate

Gate harus dilewati berurutan. Kegagalan satu gate menghentikan tahap berikutnya.

| Gate | Kriteria | Status |
|---|---|---|
| G0 — Owner decisions | D-01–D-18 tercatat di #24 | PASS |
| G1 — Source mapping | Mapping #26 tersedia; revalidasi pada baseline implementasi | CONDITIONAL |
| G2 — Design contract | Fingerprint, response, journal, snapshot, recovery, retention final dan direview | OPEN |
| G3 — Staging isolation | Spreadsheet/Script/deployment/Drive identity dan access boundary terbukti | NOT VERIFIED |
| G4 — Test readiness | Test vectors, GAS harness, fault matrix, rollback evidence plan tersedia | NOT READY |
| G5 — Final allowlist | File/fungsi/batas perubahan disetujui eksplisit pemilik | NOT APPROVED |
| G6 — Implementation authorization | Persetujuan terpisah untuk implementasi, environment, dan schema/resource | NOT GRANTED |

Merge dokumen audit, kelengkapan spesifikasi, atau adanya kandidat allowlist bukan persetujuan implisit untuk implementasi.

## 16. Kesimpulan

**OVERALL: NOT READY FOR IMPLEMENTATION.**

Desain dapat ditinjau lebih lanjut, tetapi belum boleh dianggap sebagai implementasi siap jalan. Kode belum terbukti memiliki mekanisme yang dirancang; staging belum terbukti terisolasi; test runtime dan fault injection belum dibuktikan berjalan.

Dokumen ini:
- tidak mengubah D-01–D-18;
- tidak mengubah source aplikasi;
- tidak mengakses atau mengubah resource Google;
- tidak mengesahkan schema, deployment, atau data mutation;
- tidak memberi izin implementasi.

Setiap perubahan kode, schema, deployment, atau data tetap memerlukan allowlist final dan persetujuan eksplisit pemilik.
