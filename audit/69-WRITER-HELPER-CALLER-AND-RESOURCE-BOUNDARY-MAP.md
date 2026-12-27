# Audit #69 — Writer Helper Caller & Resource Boundary Map

Tanggal: 27 Desember 2026  
Branch: `work/wave1b-hardening-review`  
PR: #16 (Draft; tidak merge/deploy)  
Metode: pembacaan statis source pada branch; bukan eksekusi Apps Script.

## Tujuan dan batas

Melengkapi Audit #68 dengan pemetaan helper yang menulis, menghapus, membuat sheet/kolom, mengubah formula, atau menulis audit. Peta ini membantu menentukan titik guard staging yang benar tanpa menambahkan guard secara membabi-buta ke worker yang dipanggil dari jalur API/menu yang sudah memegang lock.

Tidak ada source aplikasi yang diubah. Tidak ada Spreadsheet, Drive, Script Properties, Cache, trigger, deployment, atau GAS runtime yang disentuh.

## Ringkasan temuan

1. Beberapa helper bukan entry point bisnis mandiri, tetapi menerima objek Spreadsheet/Sheet dari caller. Guard paling aman biasanya berada pada boundary entry point setelah identitas resource diketahui, bukan pada setiap helper.
2. Ada helper dengan fallback ke `getActiveSpreadsheet()` (`resetSemuaDataOperasional_`, `ensureAuditLogSheet_`, `tulisAudit_`) sehingga pemanggilan tanpa resource eksplisit berpotensi menyentuh spreadsheet aktif yang salah.
3. `tulisAudit_` selalu memilih spreadsheet aktif, walaupun operasi pemanggil mungkin telah menerima `ss` eksplisit. Ini adalah resource-provenance mismatch yang perlu ditangani terpisah.
4. `bersihkanFotoArsipLama_` memperoleh ScriptLock sendiri dan memutasi Drive serta LINK FOTO; jangan menambahkan lock kedua di caller tanpa memeriksa urutan lock.
5. `ensureRiwayatExtendedHeaders_` dapat menambah kolom dan menulis header/style. Ia dipanggil oleh beberapa jalur mutasi meter, pembayaran, rekonsiliasi, dan import.
6. `sinkronkanBarisArsipTransaksi_` adalah bagian dari alur revisi/pembatalan pembayaran T4. Pemetaan saja; tidak boleh disentuh sebagai bagian guard staging sebelum T4-01 siap.
7. Helper formula dan reset bekerja pada objek Sheet/Spreadsheet yang diteruskan caller; tidak memiliki guard internal. Proteksi harus ditempatkan pada entry point dan/atau boundary worker yang tidak menimbulkan nested lock.

## Peta helper

| Helper | Definisi | Caller yang terbukti dari source | Target resource | Efek mutasi | Boundary/risiko |
|---|---|---|---|---|---|
| `resetSemuaDataOperasional_(ss)` | Code.gs:2720 | Setup.gs: reset total; Api.gs:2151 dari handler reset total | `ss` jika diberikan, fallback active spreadsheet | Membersihkan data operasional pada sheet yang ditentukan; USERS, SETTING, AUDIT_LOG dipertahankan | Worker berisiko tinggi. Pastikan setiap caller mengunci dan memvalidasi spreadsheet yang sama; fallback aktif sebaiknya tidak digunakan untuk operasi sensitif. |
| `bersihkanFotoArsipLama_(retentionMonths)` | Code.gs:2814 | `dialogBersihkanFotoArsipLama` (Code.gs:2939) | Drive foto/arsip dan LINK FOTO pada spreadsheet aktif | Menghapus file Drive lama dan memperbarui referensi sheet | Memiliki ScriptLock internal. Dialog menu perlu guard staging sebelum konfirmasi/panggilan; validasi folder Drive harus memastikan hanya folder staging. |
| `tulisAudit_(entry)` | Code.gs:250 | Code.gs:2264, 2364, 2421, 2468, 2516, 2564, 2616, 2895; Setup.gs:159; Api.gs:528, 4910 | Selalu active spreadsheet; memanggil `ensureAuditLogSheet_(ss)` | Membuat/menambah kolom AUDIT_LOG, mengisi header, append row | Tidak menerima `ss`; audit dari operasi dengan target eksplisit dapat tertulis ke spreadsheet aktif lain. Hindari guard/lock tambahan di helper sebelum desain caller diperiksa. |
| `ensureAuditLogSheet_(ss)` | Code.gs:140 | `tulisAudit_` | `ss` atau fallback active spreadsheet | Membuat sheet AUDIT_LOG atau menambah kolom dan mengisi header/style | Worker mutatif tanpa guard internal. Perlu resource eksplisit dari caller; saat sheet belum ada ia memanggil setup helper. |
| `ensureRiwayatExtendedHeaders_(sheetRiwayat)` | Code.gs:98 | Code.gs:935, 1207, 1647, 1830, 1995; Api.gs:2987 | Objek Sheet dari caller | Menambah kolom sampai 12 dan menulis header/style kolom 9–12 | Worker mutatif tanpa spreadsheet identity/guard. Caller harus sudah melewati staging boundary. Risiko schema/metadata: insertColumnsAfter adalah perubahan struktur. |
| `ensureReconciliationPaymentRow(ss,...)` | Code.gs:2041 | Code.gs:1914, 2014 (dari jalur rekonsiliasi kas) | Spreadsheet eksplisit `ss` | Memastikan baris pembayaran terkait rekonsiliasi ada/terbarui | Internal worker; caller rekonsiliasi harus tervalidasi. Tidak tampak sebagai UI/HTML entry point langsung. |
| `sinkronkanStatusPelanggan(ss,...)` | Code.gs:343 | Code.gs:689, 891, 1046; Api.gs:2623 | Spreadsheet eksplisit `ss` | Menulis saldo/status ke DATA PELANGGAN dan INPUT METER | Worker domain yang dipakai meter/payment. Jangan menaruh guard UI di sini; caller server boundary yang mengotorisasi operasi harus memvalidasi target. |
| `pastikanKalkulasiBarisMeter_(sheetInput,...)` | Code.gs:565 | Code.gs:687, 888 | Sheet INPUT METER eksplisit | Memvalidasi hasil hitung; jika ada ketidaksesuaian, melakukan koreksi pada sel kalkulasi | Worker sheet-scoped; dipanggil dalam catat/revisi meter. Tidak bisa memverifikasi identitas spreadsheet sendiri dari parameter Sheet secara andal tanpa perubahan kontrak. |
| `arsipkanPeriode(ss, periodeText)` | Code.gs:2091 | Code.gs:2178 dalam `eksekusiTutupPeriode` | Spreadsheet eksplisit `ss` | Membuat/mengisi sheet arsip periode | Worker tutup periode; caller API/menu harus tervalidasi. Helper bukan entry point. |
| `sinkronkanBarisArsipTransaksi_(ss,...)` | Code.gs:1294 | Code.gs:1471 dalam coordinator revisi/pembatalan transaksi | Spreadsheet eksplisit `ss` | Memutasi baris ARSIP TRANSAKSI | T4-01 scope. Mapping only; jangan ubah selama hardening staging guard. |
| `pulihkanFormulaTarif_(sheetInput)` | Code.gs:2662 | Code.gs:2251 dalam `eksekusiTutupPeriode` | Sheet INPUT METER eksplisit | Menulis ulang formula tarif | Worker tutup periode; harus tetap berada di bawah caller guard. |
| `pulihkanFormulaTunggakanLalu(sheetInput)` | Code.gs:2647 | Code.gs:2252 dalam `eksekusiTutupPeriode` | Sheet INPUT METER eksplisit | Menulis ulang formula tunggakan | Sama seperti helper formula tarif. |
| `clearStaticCellsKeepFormulas_(sheet,...)` | Code.gs:2687 | Code.gs:2766 dalam reset/rollover laporan | Sheet laporan eksplisit | Menghapus nilai statis sambil mempertahankan formula | Worker internal; caller reset/rollover perlu guard. |

## Boundary dan lock yang perlu diperhatikan

- `eksekusiTutupPeriode(expectedPeriod, requestedPeriod, fromApi)` tetap merupakan worker yang sebelumnya teridentifikasi tidak memiliki staging assert internal. Ia dipanggil oleh menu `konfirmasiTutupPeriode` dan jalur API. Menambahkan ScriptLock pada helper tanpa memetakan lock caller berisiko nested ScriptLock/deadlock. Pilihan yang lebih aman adalah satu boundary yang memvalidasi target Spreadsheet dan lock, lalu memanggil worker tanpa lock kedua.
- `resetSemuaDataOperasional_` memiliki dua caller utama yang harus ditelusuri sampai entry point: reset total dari Setup.gs dan handler API reset dari Api.gs. Keduanya tidak boleh diasumsikan aman hanya karena worker menerima parameter `ss`.
- `bersihkanFotoArsipLama_` mengambil ScriptLock sendiri. Guard staging harus dilakukan sebelum Drive mutation dan harus memastikan identitas folder yang dipakai benar-benar berasal dari konfigurasi staging; menu guard saat ini hanya wrapper UI.
- `tulisAudit_` adalah efek samping lintas alur. Ia tidak boleh menjadi satu-satunya tempat staging guard karena bisa dipanggil setelah mutasi utama terjadi. Perlu memutuskan apakah ia menerima `ss` eksplisit atau dipanggil hanya dari boundary yang telah memverifikasi active spreadsheet.
- Helper yang menerima `ss` atau `sheet` eksplisit tidak otomatis aman: caller dapat meneruskan objek dari resource yang salah. Identitas resource harus diverifikasi di boundary yang memiliki konteks Spreadsheet.
- Akhiran underscore adalah konvensi helper/private untuk pemanggilan HTML Service, bukan kontrol akses yang dapat menggantikan staging guard atau otorisasi. Fungsi global yang dapat dipilih dari editor juga harus diperlakukan sebagai permukaan eksekusi tersendiri.

## Candidate allowlist untuk patch guard berikutnya (belum disetujui untuk implementasi)

Patch minimal nantinya kemungkinan hanya perlu menyentuh:
- `Code.gs`: boundary menu/worker tutup periode dan dialog pembersihan foto; evaluasi resource eksplisit untuk audit writer; helper global berisiko yang dapat dipanggil langsung dari editor.
- `Setup.gs`: boundary reset total dan setup helper yang dapat membuat/menghapus/memformat sheet.
- `Api.gs`: hanya boundary handler yang belum memverifikasi staging sebelum operasi reset/admin; jangan mengubah semantics T4/payment.
- `StagingConfig.gs`: tidak ada perubahan yang dibenarkan oleh bukti statis saat ini; evaluasi hanya jika temuan runtime membuktikan bug pada validasi resource.

Eksklusi eksplisit:
- `Migrasi.gs` kecuali ada caller tanpa guard yang terbukti; migrasi utama telah memiliki assert staging.
- `StagingBootstrap.gs`; kedua fungsi utama sudah memiliki assert staging dan callback memiliki ScriptLock.
- `sinkronkanBarisArsipTransaksi_`, seluruh T4 coordinator/payment semantics, canonical envelope, queue/offline logic, schema pembayaran, dan kalkulasi tagihan.
- Tidak menambahkan guard ke setiap helper secara otomatis; tidak menambah ScriptLock ke worker yang mungkin dipanggil saat lock sudah dipegang.

## Evidence gaps yang masih wajib ditutup

1. Trigger installable aktif, pemilik trigger, deployment/version GAS, dan project identity tidak dapat dibuktikan dari GitHub source. Repository tidak berisi `appsscript.json` atau konfigurasi trigger yang cukup.
2. Belum ada bukti bahwa source branch ini sama dengan source yang terpasang pada Apps Script staging project.
3. Belum ada verifikasi nilai Script Properties staging, Spreadsheet ID, folder IDs, sharing/ownership Drive, atau browser localStorage URL. Jangan meminta atau menaruh secret/ID sensitif ke PR/chat.
4. Belum dilakukan Apps Script runtime, disposable staging Sheet/Drive test, fault injection, atau Android test.

## Gate sebelum source patch

Tidak boleh mengubah source guard sampai:
- setiap entry point global/editor/menu/API/trigger/HTML Service terkait terpetakan;
- setiap caller worker mutatif dan sumber objek Spreadsheet/Sheet-nya terverifikasi;
- lock ownership dan nested-lock risk jelas;
- runtime project/deployment dan trigger evidence staging tersedia;
- final allowlist per file dan fungsi disetujui.

Status: **DOCS-ONLY COMPLETE; SOURCE PATCH BLOCKED BY EVIDENCE GATE.**
