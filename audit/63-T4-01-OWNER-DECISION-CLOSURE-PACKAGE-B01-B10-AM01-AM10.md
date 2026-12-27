# T4-01 — Owner Decision Closure Package: B-01–B-10 and AM-01–AM-10

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft, Open, Unmerged  
**Jenis:** decision synthesis; dokumentasi saja  
**Status:** RECOMMENDATIONS CONSOLIDATED — OWNER ACCEPTANCE AND RESOURCE EVIDENCE STILL REQUIRED

## 1. Executive decision

Audit #63 menggabungkan keputusan bisnis B-01–B-10 dengan keputusan target/mirror AM-01–AM-10, lalu membedakan tiga hal:

1. **Source fact:** perilaku yang terbukti pada source saat ini.
2. **Recommended safe default:** aturan konservatif yang direkomendasikan untuk protokol T4 baru.
3. **Owner decision / operational evidence:** keputusan bisnis, kebijakan operasional, atau bukti deployment yang tidak boleh diasumsikan dari source.

Tidak ada keputusan owner yang dianggap telah disetujui hanya karena rekomendasi ini ditulis. **T4 tetap BLOCKED.** Tidak ada payment code, spreadsheet schema, journal, queue, GAS deployment, Sheet, Drive, Properties, Cache, atau production resource yang diubah.

## 2. B-01–B-10 decision matrix

| ID | Rekomendasi default untuk T4 baru | Status source / batas | Yang masih harus disahkan owner |
|---|---|---|---|
| B-01 Amount semantics | Browser intent tetap `amountApplied`; jangan merekonstruksi cash received/change yang tidak dikirim browser. Menu tetap adapter terpisah `amountReceived` sampai kontrak disamakan secara eksplisit. | Source membuktikan browser mengirim jumlah terapan; menu memiliki jalur perhitungan diterima/kembalian tersendiri. | Apakah produk ingin browser kelak menyimpan cash received/change? Tidak diperlukan untuk mempertahankan perilaku sekarang; jangan ubah kalkulasi. |
| B-02 Date/period | Pertahankan aturan saat ini: online server date; offline timestamp hanya sesuai validasi existing, termasuk penolakan mismatch periode aktif. Simpan tanggal/periode/timezone yang diterima sekali dalam prepared plan; retry tidak menghitung ulang. | Source menunjukkan perbedaan online/offline dan active-period validation. | Apakah kebijakan offline lintas pergantian bulan kelak akan diubah? Default aman adalah tidak mengubahnya pada T4. |
| B-03 Actor vs cashier | Pisahkan actor terautentikasi (server-derived username/role) dari cashier display name sebagai field bisnis. Jangan gunakan display name untuk otorisasi. Pertahankan nilai display existing per entrypoint sampai diputuskan lain. | API dan menu saat ini memasok provenance berbeda; display kasir bukan bukti identitas terautentikasi. | Apakah cashier display boleh diedit, dan apakah menu harus mengidentifikasi operator dengan akun Google/session atau identitas sheet-owner? |
| B-04 Revision note/reason | Pertahankan `keterangan` dan `alasan` sebagai field terpisah; fingerprint keduanya bila keduanya memengaruhi persisted result. | Source membawa dua nilai dengan fungsi berbeda. | Tidak ada keputusan tambahan jika perilaku existing dipertahankan. |
| B-05 Meter precision | Keluarkan meter dari T4 payment coordinator pertama; jangan membuat schema meter fingerprint atau mengubah validator/precision. | Meter memiliki domain validasi dan media sendiri, bukan payment create/revise/cancel. | Jika meter kelak dimasukkan, owner harus mengesahkan precision/range dan identitas foto secara terpisah. |
| B-06 Archive | Untuk operasi yang secara eksplisit mewajibkan archive, exact tab + exact row cardinality + readback harus cocok. Missing/duplicate/ambiguous target = MANUAL_REVIEW. Jangan menganggap helper boolean sebagai verifikasi. | Helper legacy memindai banyak tab periode sama, memperbarui row pertama per tab, dan return diabaikan. | Apakah archive wajib untuk setiap closed-period revise/cancel, dan bagaimana menangani arsip historis yang hilang/duplikat? |
| B-07 Cash reconciliation | Exclude dari T4 payment rollout pertama. Jangan memperluas coordinator ke cash reconciliation tanpa kontrak ledger snapshot terpisah. | Nilai selisih bergantung pada eligible ledger total dan menu/API tidak identik. | Aturan inclusion/exclusion ledger dan kesetaraan konfirmasi menu/API harus disahkan sebelum proyek terpisah. |
| B-08 Approval link | Simpan relasi immutable `approvalRequestId ↔ operationId`; approval lifecycle terpisah dari payment operation lifecycle dan dapat dipulihkan jika salah satu tahap gagal. Jangan alias `idAjuan` sebagai operationId. | Approval mutation dan status approval adalah dua tahap; saat ini idAjuan hanya legacy actionId untuk revisi dan tidak terikat pada cancel. | Kebijakan jika payment commit sukses tetapi approval status update gagal; siapa yang boleh melakukan recovery/manual resolution? |
| B-09 Spreadsheet menu | Jangan biarkan menu bypass. Jika tetap didukung, masuk coordinator yang sama sebelum side effect dengan operation identity stabil. Jika belum bisa, jangan aktifkan T4 mutation rollout sampai menu aman atau ada deprecation resmi dan pesan operator. | Menu memanggil mutator langsung, di luar doPost. | Apakah menu pembayaran/revisi/batal tetap didukung pada rilis pertama? Default rekomendasi: tetap dukung, tetapi coordinator harus mencakupnya. |
| B-10 Legacy queue | Pertahankan item legacy; jangan backfill operationId saat replay, jangan auto-replay melalui protokol baru, dan jangan hapus otomatis. Sediakan manual-review workflow sebelum aktivasi. | Queue ID adalah transport identity dan payload lama tidak memiliki envelope/fingerprint lengkap. | Bentuk workflow operator untuk memeriksa, menyetujui penyelesaian manual, atau menolak/mengarsipkan item lama. |

### B-01–B-10 summary

Default teknis yang dapat dijadikan baseline adalah mempertahankan semantik saat ini dan menolak membuat identitas bisnis dari data transport. Namun B-02, B-03, B-06, B-08, B-09, dan B-10 memerlukan keputusan operasional eksplisit sebelum implementasi. B-01/B-04 dapat dipertahankan tanpa perubahan bisnis; B-05/B-07 direkomendasikan di luar scope pertama.

## 3. AM-01–AM-10 target and storage decision matrix

| ID | Recommended safe default | Source evidence / boundary | Required owner or staging evidence |
|---|---|---|---|
| AM-01 PEMBAYARAN | Jangan mengubah kompatibilitas legacy. Untuk T4, tentukan mode per deployment sebelum admission: canonical required atau optional mirror yang dinyatakan eksplisit. Bila required dan sheet/row tidak tersedia, reject sebelum PREPARED. | Source memperlakukan sheet/mirror secara kondisional pada sejumlah path. | Konfirmasi apakah PEMBAYARAN canonical ledger; inventory nama/header/unique key di disposable staging. |
| AM-02 INPUT METER | Perlakukan sebagai derived operational mirror, bukan bukti financial commit. Bila ditulis, definisikan missing/duplicate/readback policy terpisah. | Source hanya memperbarui bila sheet/row ditemukan; tidak selalu wajib. | Konfirmasi apakah kolom J digunakan sebagai sumber kebenaran operasional atau tampilan turunan. |
| AM-03 Archive topology | Jangan update semua tab dengan normalized month key sama. Tentukan satu topology canonical; duplicate matching tabs = MANUAL_REVIEW. | Helper memindai semua tab archive dengan month key sama. | Inventory tab arsip pada disposable staging dan konfirmasi apakah multi-tab historis memang disengaja. |
| AM-04 Archive requiredness | Jika owner menetapkan archive required, expected target count harus tepat dan readback wajib; zero/multiple/mismatch tidak COMMITTED. | Boolean helper hanya menyatakan setidaknya ada update; caller mengabaikan hasil dan tidak readback. | Owner menetapkan apakah setiap closed-period revise/cancel wajib memiliki tepat satu archive row; kebijakan data historis. |
| AM-05 Archive operation scope | Pertahankan source scope: closed-period revise/cancel; jangan menambah create archive behavior. | Source archive helper digunakan pada revise/cancel closed-period dalam jalur yang dipetakan. | Owner mengesahkan apakah closed-period revise/cancel selalu wajib mengubah arsip dan aturan row hilang. |
| AM-06 Unique keys | Semua target yang diwajibkan harus memiliki normalized business key dan exact cardinality 1. Duplicate/missing = MANUAL_REVIEW, bukan first-match update. Archive key mencakup tab + transaction ID. | Legacy lookups umumnya berhenti pada kecocokan pertama. | Verifikasi duplicate legacy data dan definisi normalization/key di staging. |
| AM-07 AUDIT_LOG | Default sementara: observability/best-effort sink yang memiliki delivery status terpisah; jangan membuat kegagalan append mengubah transaksi yang sudah committed menjadi retryable. Stable event ID berasal dari operationId; exact readback/dedup. | Writer dapat return false setelah append dan caller mengabaikan hasil; ensure dapat membuat/mengubah sheet. | Owner menetapkan apakah log observability, audit operasional wajib, atau compliance/commit-critical; retention, access, backup, menu actor provenance. |
| AM-08 Missing customer | Untuk T4 baru, jika customer balance/status adalah required target dan customer row tidak ditemukan, reject sebelum PREPARED atau MANUAL_REVIEW bila telah ada side effect. Jangan menganggap payment commit sukses tanpa target wajib. | Legacy revise/cancel dapat melanjutkan dengan warning saat customer tidak ditemukan. | Owner menetapkan apakah ada skenario sah untuk transaksi tanpa customer master/balance update; staging inventory untuk exact customer key. |
| AM-09 Meter status | Jangan hitung ulang status dari state terbaru saat recovery. Default: keluarkan meter status dari financial commit manifest kecuali owner menetapkannya required; bila included, simpan immutable before/after target. | Pending record menyimpan meterStatusTarget tetapi helper recovery menghitung ulang status. | Owner menetapkan apakah meter status wajib/derived dan aturan konsistensinya; test disposable staging. |
| AM-10 Cell metadata | Sebelum implementasi, inventarisasi per target kolom mana owned/preserved untuk value, formula, number format, notes, validation, protected ranges, dan struktur. Jangan menganggap value-only write plan lengkap. | Source review belum membuktikan kontrak lengkap seluruh metadata sheet. | Snapshot metadata pada disposable staging; persetujuan eksplisit atas owned columns dan preservation rules. |

### AM-01–AM-10 summary

Source evidence sudah cukup untuk menjelaskan perilaku legacy, tetapi bukan untuk menetapkan ledger policy atau struktur deployment. Tidak boleh membuat keputusan required/optional berdasarkan asumsi. Semua inventory harus dilakukan pada resource disposable yang identitas dan isolasinya diverifikasi terlebih dahulu.

## 4. Additional decision: AUDIT_LOG semantics (AM-07)

Pilihan yang perlu owner tetapkan:

- **Observability:** audit delivery tidak menentukan financial commit; kegagalan dicatat sebagai delivery backlog/status yang dapat dipulihkan.
- **Operationally mandatory:** transaksi dapat tetap committed, tetapi operasi tidak boleh dianggap fully reconciled sampai audit delivery berhasil; operator workflow wajib tersedia.
- **Compliance/commit-critical:** memerlukan durable outbox/journal semantics sebelum side effects dan recovery lintas sink; append post-commit ke AUDIT_LOG saja tidak cukup.

**Rekomendasi:** jangan pilih compliance/commit-critical tanpa persyaratan formal dan rancangan outbox yang dapat diuji. Jangan melempar exception dari writer setelah payment commit karena client dapat mengulang operasi yang sebenarnya sudah terjadi.

## 5. Cross-cutting decisions that must be frozen before code

1. Identity separation: `operationId`, `noTransaksi`, `approvalRequestId`, `offlineQueueItemId`, `requestId`, legacy `actionId/requestKey` remain distinct.
2. The immutable operation envelope is created before the first attempt and preserved byte-for-byte through retries/replay.
3. Actor/role are server-derived provenance; authorization is rechecked on each request/recovery.
4. Journal transition is durably written and read back before any next side effect.
5. Prepared plan contains absolute after-images, source preconditions, target manifest, required/optional classification, and verification rules.
6. Same ID/same fingerprint never reapplies committed writes; changed fingerprint/version conflicts.
7. Ambiguous write or journal state becomes MANUAL_REVIEW; no blind replay.
8. Legacy queue/pending markers are not auto-upgraded.
9. All supported browser, offline, menu, approval, and internal paths enter one shared server-side coordinator.
10. Cash reconciliation and meter operations remain outside first T4 scope.
11. Storage selection must account for per-record/total quota, concurrency, lock ownership, retention, inspection, backup/restore, and crash recovery.
12. No schema, journal, queue, billing, auth/session, or deployment changes before separate approval and staging isolation proof.

## 6. Evidence and implementation gates

| Gate | Current status | What closes it |
|---|---|---|
| Source mapping of browser/offline/menu/approval/internal paths | Static mapping available (#48/#49/#62); external/dynamic paths not proven | Independent source review plus runtime call coverage in disposable staging |
| B-01–B-10 owner acceptance | Open | Owner records accepted defaults or explicit alternatives |
| AM-01–AM-10 policy/topology | Open | Owner policy + disposable staging inventory |
| Journal storage ADR | Open | Quota/concurrency/retention/recovery comparison and owner approval |
| Lock ownership and critical-section design | Proposed only (#55) | Source-reviewed coordinator/lock map and deadlock-safe contract |
| Exact target manifests | Partial (#59/#60) | Per-operation target columns, keys, cardinality, metadata, archive semantics |
| Operation-specific fingerprints | Not ready | Final accepted field schemas and TS/GAS known-answer fixtures |
| Legacy queue operator workflow | Not implemented | UI/operational procedure and tests |
| Recovery/fault injection | Specification only (#57) | Disposable isolated staging, deterministic injected failures and readback evidence |
| Final implementation allowlist | Not approved for T4 mutation work | File-by-file allowlist after all above gates |

## 7. Recommended next work — still read-only

The next safe repository work is a **journal storage ADR and resource-isolation evidence checklist**, comparing ScriptProperties, dedicated journal sheet, and hybrid storage without provisioning anything. This can be done from current source and official Apps Script quota documentation, but it cannot choose a production/staging resource or create a sheet.

After that, the owner can accept/reject the decision package. Only then should the T4 readiness gate be revised. Payment mutation implementation remains prohibited until the implementation gates above close.

## 8. Non-execution and safety record

- This audit is a documentation-only decision synthesis.
- No owner decision is marked accepted by inference.
- No payment business logic, billing calculation, spreadsheet schema, auth/session, IndexedDB queue, Drive photo, Properties, Cache, GAS deployment, or production resource was changed.
- No live Sheet/Drive mutation, GAS runtime, browser/Android test, Vitest, typecheck, build, or fault injection was run by this document creation.
- PR #16 must remain Draft, open, and unmerged.

**Conclusion:** B-01–B-10 and AM-01–AM-10 are now consolidated into one owner-review package with explicit safe defaults and evidence requirements. This reduces ambiguity but does not remove the owner/resource gates. T4 remains **BLOCKED / NOT READY**.
