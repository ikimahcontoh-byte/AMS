# T4-01 — AM-01 s.d. AM-10 Source Evidence Closure

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Baseline:** source pada head PR #16 saat dokumen ini dibuat; lihat verifikasi PR setelah commit.  
**Jenis perubahan:** dokumentasi dan source review saja.

## 1. Keputusan ringkas

Pemetaan ini menutup pertanyaan **apa yang saat ini dilakukan source**, bukan keputusan produk/operasional yang hanya dapat disahkan pemilik AMS. Tidak satu pun default di bawah dianggap sebagai persetujuan pemilik.

| ID | Temuan source yang dapat dipastikan | Rekomendasi konservatif | Status |
|---|---|---|---|
| AM-01 | `PEMBAYARAN` opsional di helper pemulihan dan sebagian alur; source create/revise/cancel mengaksesnya secara kondisional. | Jangan diam-diam mengubah kompatibilitas. Untuk T4 baru, jadikan target required hanya setelah inventory staging membuktikan sheet dan kontraknya; jika tidak ada, tolak admission secara eksplisit atau gunakan mode kompatibilitas yang disetujui. | Source-mapped; owner decision pending |
| AM-02 | `INPUT METER` hanya diperbarui jika sheet/row ditemukan; tidak ada enforcement wajib. | Perlakukan sebagai derived mirror, bukan bukti commit pembayaran. Jika tetap ditulis, target dan kebijakan missing/duplicate harus eksplisit dalam plan. | Source-mapped; owner decision pending |
| AM-03 | Archive helper memindai semua tab dengan prefix `ARSIP TRANSAKSI ` yang periodenya ternormalisasi sama; dapat memperbarui satu row pertama di setiap tab yang cocok. | Jangan memilih satu tab secara implisit. Untuk operasi closed-period, topology harus di-inventory; duplikasi tab harus MANUAL_REVIEW sampai owner menetapkan canonical topology. | Source-mapped; owner decision pending |
| AM-04 | Helper mengembalikan boolean `updated`; caller mengabaikan hasilnya. Tidak ada jaminan tepat satu row archive. | Jika archive diwajibkan, wajibkan exact expected tab/row cardinality dan readback; missing/duplicate/unreadable tidak boleh COMMITTED. | Source-mapped; owner decision pending |
| AM-05 | Helper archive dipanggil untuk revisi dan pembatalan ketika `isClosedPeriod`; bukan untuk create pada jalur yang ditinjau. | Pertahankan cakupan saat ini: closed-period revise/cancel saja. Jangan menambah create archive behavior tanpa keputusan terpisah. | Source-mapped; owner decision pending |
| AM-06 | Lookup transaksi dan pelanggan umumnya berhenti pada kecocokan pertama di kolom A. | Gunakan business key yang telah dinormalisasi plus exact cardinality = 1; duplikat wajib MANUAL_REVIEW. Untuk archive, identitas harus mencakup tab + transaction ID. | Source-mapped; key contract pending |
| AM-07 | API wrapper menulis `AUDIT_LOG` setelah handler sukses, tetapi ini terpisah dari helper transaksi; menu langsung tidak melewati wrapper API yang sama. | Pisahkan audit observability dari business commit, tetapi catat audit-delivery failure sebagai status yang dapat dipulihkan/ditinjau. Jangan klaim commit-critical tanpa owner approval. | Source-mapped; owner decision pending |
| AM-08 | Revisi mengizinkan admin melanjutkan saat customer master tidak ditemukan; cancel juga dapat menyelesaikan tanpa update saldo dan mengembalikan warning. | Pertahankan perilaku hanya jika owner secara eksplisit menerima transaksi tanpa update saldo; default aman untuk T4 baru adalah reject/manual review jika target customer diwajibkan dan tidak ditemukan. | Source-mapped; owner decision pending |
| AM-09 | Pending object menyimpan `meterStatusTarget`, tetapi helper recovery menghitung ulang status dari saldo target dan kolom INPUT METER D. | Jangan hitung ulang saat recovery. Simpan dan tulis after-image meter yang immutable jika target itu disetujui; selain itu keluarkan meter dari coordinator. | Source-mapped; owner decision pending |
| AM-10 | Source payment terutama menulis nilai sel pada kolom tertentu; belum ada kontrak lengkap untuk formula, format, note, validation, protected range, atau metadata. | Tetapkan owned/preserved columns per target dari inventory disposable staging. Jangan menganggap value-only manifest sebagai kontrak lengkap. | Partial source evidence; staging inventory required |

**Kesimpulan:** source evidence memperjelas perilaku legacy dan risiko, tetapi AM-01–AM-10 belum dapat dinyatakan *owner-closed*. T4 tetap **BLOCKED / NOT READY** sesuai readiness gate #58.

## 2. Bukti per keputusan

### AM-01 — Apakah sheet PEMBAYARAN wajib?

**Bukti source**
- `Code.gs::selesaikanPendingTransaksiT4_`, baris 1414–1431: sheet `PEMBAYARAN` dicari; update hanya dilakukan bila sheet ada dan memiliki data. Jika tidak ada, helper melanjutkan.
- Di helper tersebut, pencarian transaksi berhenti pada row pertama yang cocok dan tidak mewajibkan ditemukan row mirror.
- `Code.gs::revisiPembayaranApi`, baris 1502–1511: sheet dicari, tetapi validasi kelengkapan hanya mensyaratkan `RIWAYAT PEMBAYARAN` dan `DATA PELANGGAN`.
- `Code.gs::revisiPembayaranApi`, baris 1570–1581: bila sheet pembayaran tidak ada atau transaksi tidak ditemukan, nilai invoice total tetap fallback ke jumlah bayar + sisa dari history.
- `Code.gs::prosesPembayaran` mensyaratkan DATA PELANGGAN dan RIWAYAT PEMBAYARAN (baris 1070–1076); matriks source #59 mencatat mirror PEMBAYARAN ditulis kondisional jika sheet tersedia.
- `Code.gs::batalkanPembayaran`, baris 1756–1761: validasi sheet wajib hanya RIWAYAT PEMBAYARAN dan DATA PELANGGAN.

**Batas kesimpulan:** source menunjukkan kompatibilitas legacy yang memperlakukan PEMBAYARAN sebagai mirror kondisional, bukan bahwa ketiadaan sheet adalah kebijakan bisnis yang benar untuk semua deployment.

**Rekomendasi:** coordinator baru harus menetapkan satu mode secara eksplisit per deployment. Pilihan konservatif: verifikasi struktur staging sebelum aktivasi; bila mirror menjadi canonical, missing sheet/row menolak operasi sebelum PREPARED. Bila owner memilih kompatibilitas, catat bahwa target ini optional dan jangan menyebutnya ledger wajib.

**Perlu owner/inventory:** apakah sheet merupakan canonical ledger; inventory semua deployment staging yang didukung; header dan unique key yang disepakati.

### AM-02 — Apakah INPUT METER kolom J wajib?

**Bukti source**
- `Code.gs::selesaikanPendingTransaksiT4_`, baris 1447–1459: sheet INPUT METER ditulis hanya jika sheet ada dan memiliki row; lookup berhenti pada customer pertama yang cocok; kolom J (10) diperbarui.
- Jika sheet/row tidak ada, helper tetap lanjut.
- Create path dalam source matrix #59 juga memperlakukan update status meter sebagai kondisional.

**Batas kesimpulan:** source membuktikan field tersebut adalah mirror operasional kondisional; tidak membuktikan apakah laporan/operasi bisnis bergantung padanya.

**Rekomendasi:** secara default jangan jadikan kolom J syarat commit finansial. Jika tetap menjadi side effect, tetapkan sebagai target derived mirror dengan aturan missing/duplicate dan readback tersendiri; kegagalannya tidak boleh diam-diam disamakan dengan sukses penuh.

**Perlu owner:** apakah laporan/operasi harian menggunakan status J sebagai sumber kebenaran atau hanya tampilan turunan.

### AM-03 — Topology arsip yang authoritative

**Bukti source**
- `Code.gs::sinkronkanBarisArsipTransaksi_`, baris 1294–1329: helper memindai seluruh sheet, memilih setiap nama yang diawali `ARSIP TRANSAKSI `, membandingkan periode melalui `periodToMonthKeySheet`, lalu mencari transaction ID.
- Pada setiap sheet yang cocok, helper memperbarui row pertama yang ditemukan (baris 1310–1327), lalu melanjutkan pemindaian sheet berikutnya.
- Fungsi tidak menghitung jumlah sheet yang cocok, tidak menolak lebih dari satu tab untuk bulan yang sama, dan tidak memeriksa duplikasi row dalam tab.

**Batas kesimpulan:** source menerima kemungkinan beberapa tab dengan month key sama dan dapat memperbarui satu row per tab. Ini bukan bukti bahwa topology multi-tab memang disengaja.

**Rekomendasi:** inventory nama tab arsip di disposable staging dan tentukan canonical topology. Sampai ada keputusan, lebih dari satu tab dengan normalized month key yang sama harus MANUAL_REVIEW, bukan update semua tab secara otomatis.

**Perlu owner/inventory:** apakah ada deployment historis yang memang menggunakan lebih dari satu tab per bulan; tab mana yang authoritative bila ditemukan duplikat.

### AM-04 — Apakah setiap closed-period payment wajib punya tepat satu archive row?

**Bukti source**
- `Code.gs::selesaikanPendingTransaksiT4_`, baris 1462–1472: untuk intent closed-period, membentuk archive update lalu memanggil helper tanpa memeriksa nilai return.
- `Code.gs::sinkronkanBarisArsipTransaksi_`, baris 1295 dan 1329: mengembalikan false jika input tidak lengkap/tidak ada update; true jika setidaknya satu row diperbarui.
- Return true tidak menjamin satu row saja: helper dapat meng-update row pertama di beberapa tab; return false tidak dibedakan menjadi missing tab, missing row, atau invalid input.
- Tidak ada readback archive setelah helper selesai sebelum pending marker dihapus (helper pending berakhir pada flush dan penghapusan marker di baris 1483–1492).

**Batas kesimpulan:** source membuktikan archive result tidak menjadi gate commit saat ini; tidak menetapkan kewajiban bisnis archive.

**Rekomendasi:** jika archive diwajibkan, target manifest harus menyebut exact tab set dan exact row cardinality. Zero, >1, atau readback tidak sama harus menghentikan COMMITTED. Jangan menganggap boolean true sebagai verifikasi.

**Perlu owner:** apakah setiap closed-period transaction harus tercermin; aturan untuk data historis yang belum memiliki arsip.

### AM-05 — Apakah archive diperlukan untuk revise dan cancel?

**Bukti source**
- `Code.gs::selesaikanPendingTransaksiT4_`, baris 1462–1472: archive branch berjalan ketika `intent.isClosedPeriod && intent.txMonthKey`; payload berbeda untuk REVISE_PAYMENT dan CANCEL_PAYMENT.
- REVISE menyiapkan jumlah bayar, sisa tunggakan, metode, catatan (baris 1463–1469).
- CANCEL menyiapkan metode `DIBATALKAN` dan catatan (baris 1470).
- Create path yang dipetakan dalam #59 tidak memanggil helper archive ini.

**Batas kesimpulan:** source menetapkan perilaku saat ini untuk dua jenis intent; tidak membuktikan bahwa archive row harus ada di semua kondisi atau bahwa semantics-nya sesuai kebijakan arsip.

**Rekomendasi:** jangan memperluas ke create. Untuk closed-period revise/cancel, coordinator harus mengikat keputusan archive ke period classification yang disimpan saat admission, bukan menghitung ulang saat retry. Operasi ditahan jika archive policy belum disahkan.

**Perlu owner:** apakah revise/cancel harus mengubah archive untuk semua transaksi closed-period; bagaimana menangani archive historis yang hilang.

### AM-06 — Unique key dan cardinality target

**Bukti source**
- History lookup pada `selesaikanPendingTransaksiT4_`, baris 1404–1412: transaction ID dibandingkan dari kolom A dan loop berhenti pada kecocokan pertama.
- Payment mirror lookup, baris 1416–1430: kolom A, berhenti pada kecocokan pertama.
- Customer lookup, baris 1436–1445: customer ID kolom A, berhenti pada kecocokan pertama.
- INPUT METER lookup, baris 1448–1458: customer ID kolom A, berhenti pada kecocokan pertama.
- Archive lookup, baris 1310–1327: transaction ID kolom A, row pertama per tab.
- Revisi dan cancel juga mengambil transaksi history pertama yang cocok (lihat #59 dan source functions).

**Batas kesimpulan:** source mengungkap field pencarian legacy, bukan constraint unik yang ditegakkan. Tidak ada bukti bahwa duplikat mustahil terjadi.

**Rekomendasi:** candidate key:
- payment history/mirror: normalized transaction ID, exact cardinality 1;
- customer master: normalized customer ID, exact cardinality 1;
- meter mirror: normalized customer ID dengan scope periode/row sesuai skema aktual; exact cardinality harus ditentukan dari inventory;
- archive: exact canonical sheet identity + normalized transaction ID, exact cardinality 1.
Semua duplikat harus MANUAL_REVIEW. Ini usulan teknis, bukan keputusan owner.

**Perlu owner/inventory:** aturan normalisasi ID, uniqueness lintas periode, apakah transaksi ID pernah dipakai ulang, dan struktur row INPUT METER.

### AM-07 — Apakah AUDIT_LOG commit-critical?

**Bukti source**
- `Api.gs`, baris 522–543: setelah handler menghasilkan response sukses, API wrapper memanggil `tulisAudit_` untuk action yang masuk daftar `auditActions`, kecuali `alreadyProcessed/alreadyExists`.
- `Api.gs`, baris 544–546: properti `_audit` dihapus dari response setelah audit call.
- Panggilan audit berada di luar helper mutasi payment di Code.gs. Menu Spreadsheet memanggil fungsi mutasi langsung, sehingga tidak melewati wrapper `doPost` yang mengeksekusi blok audit tersebut.
- `Code.gs::ensureAuditLogSheet_`, baris 140–150 menunjukkan sheet dapat dibuat jika belum ada; ini adalah helper setup, bukan bukti delivery atomic dengan pembayaran.

**Batas kesimpulan:** API audit adalah side effect terpisah setelah handler sukses, sedangkan jalur menu memiliki jalur pemanggilan berbeda. Source yang ditinjau belum membuktikan apakah `tulisAudit_` gagal selalu melempar error, menelan error, atau melakukan retry; juga belum membuktikan audit log sebagai bagian ledger finansial.

**Rekomendasi:** pisahkan status business commit dan audit-delivery. Jika audit log diwajibkan secara compliance/operasional, simpan audit intent/outbox yang dapat dipulihkan dan jangan mengklaim transaksi selesai tanpa status audit sesuai kebijakan. Jangan menambahkan AUDIT_LOG sebagai business target tanpa keputusan owner.

**Perlu source follow-up:** review lengkap `tulisAudit_` dan seluruh `auditActions`/jalur menu. **Perlu owner:** klasifikasi audit wajib dan kebijakan ketika audit sink gagal.

### AM-08 — Customer master tidak ditemukan

**Bukti source**
- `Code.gs::revisiPembayaranApi`, baris 1600–1614: pencarian customer berhenti pada match pertama; bila tidak ditemukan, non-admin ditolak, tetapi admin dapat lanjut.
- Baris 1625–1630: saat customer tidak ditemukan, `newBalance` bernilai null dan `newRemaining` dihitung dari remaining transaksi lama.
- Baris 1695–1697: response sukses menyertakan warning bahwa master customer telah dihapus dan saldo tunggakan tidak dapat diperbarui.
- `Code.gs::batalkanPembayaran`, baris 1838–1849: customer lookup opsional; jika tidak ditemukan, intent tetap dibuat dengan `customerFound:false`.
- Baris 1868–1870 (dan response lanjutan) memberikan warning bahwa saldo tidak dapat diperbarui.

**Batas kesimpulan:** source membuktikan compatibility path admin tanpa customer master, bukan bahwa saldo/ledger tetap konsisten secara bisnis.

**Rekomendasi:** T4 baru sebaiknya menolak atau mengirim MANUAL_REVIEW bila target customer balance diwajibkan dan customer tidak ditemukan. Jika owner ingin mempertahankan admin exception, exception harus eksplisit, beralasan, tercatat, dan target manifest menandai customer balance sebagai tidak berlaku—bukan seolah-olah sudah terverifikasi.

**Perlu owner:** apakah admin exception dipertahankan; bagaimana rekonsiliasi saldo untuk pelanggan yang telah dihapus.

### AM-09 — Status meter dihitung ulang atau dipersistenkan?

**Bukti source**
- `Code.gs::revisiPembayaranApi`, baris 1652–1669: menghitung `meterStatus` saat menyiapkan pending revision; hasil disimpan sebagai `meterStatusTarget` pada baris 1685.
- `Code.gs::selesaikanPendingTransaksiT4_`, baris 1447–1458: recovery tidak membaca `intent.meterStatusTarget`; ia menghitung ulang status dari `customerBalanceTarget` dan apakah INPUT METER kolom D sudah terisi, lalu menulis kolom J.
- Dengan demikian hasil recovery bergantung pada state INPUT METER yang mungkin berubah setelah intent dibuat.

**Batas kesimpulan:** source membuktikan ketidakkonsistenan antara field yang disiapkan dan field yang digunakan recovery; tidak membuktikan apakah formula status harus mengikuti data meter terbaru atau snapshot saat operasi diterima.

**Rekomendasi:** untuk recovery idempotent, after-image yang disiapkan harus immutable. Jika meter status termasuk target, gunakan nilai yang dipersistenkan dan verifikasi; jangan menghitung ulang dari state mutable saat replay. Jika kebijakan mengharuskan status derived terbaru, itu adalah operasi terpisah yang harus memiliki kontrak/recovery sendiri. Default scope aman: keluarkan INPUT METER dari coordinator pembayaran sampai keputusan ditutup.

**Perlu owner:** apakah status meter merupakan snapshot transaksi atau derived status yang boleh berubah secara independen.

### AM-10 — Kolom, formula, format, note, validation, protected range

**Bukti source**
- Helper recovery menulis value ke kolom spesifik: PEMBAYARAN F:I atau H:I (baris 1419–1428), DATA PELANGGAN D:E (baris 1445), INPUT METER J (baris 1456), RIWAYAT PEMBAYARAN E:G / G / K (baris 1474–1483), archive E:G dan K (baris 1313–1324).
- Source juga melakukan format tanggal/nomor dan memastikan header extended di fungsi lain; tidak semua side effect tersebut berada di helper recovery.
- Source review saat ini tidak melakukan inventory runtime atas formula, number formats, notes, data validation, conditional formatting, protected ranges, merged cells, named ranges, filter, atau row/column structure pada staging Sheet.

**Batas kesimpulan:** source code menunjukkan kolom yang ditulis langsung, tetapi tidak dapat membuktikan kondisi aktual metadata dan formula pada setiap deployment Sheet. Snapshot nilai saja tidak cukup untuk menyimpulkan semua side effect aman.

**Rekomendasi:** sebelum implementasi, lakukan inventory read-only pada disposable staging copy untuk setiap target tab: headers, formulas, values, number formats, notes, validations, protections, merged ranges, filters, hidden state, dan row/column capacity. Definisikan owned columns serta preserve invariants. Jangan jalankan inventory atau mutasi pada production.

**Perlu owner/runtime:** struktur sheet resmi yang didukung, apakah formula/format tertentu adalah bagian kontrak, serta persetujuan disposable staging resource.

## 3. Keputusan yang dapat dipastikan vs belum dapat ditutup

**Dapat dipastikan dari source:**
1. PEMBAYARAN dan INPUT METER diperlakukan kondisional di jalur pemulihan.
2. Archive helper dapat memproses banyak tab periode yang sama, first-match per tab, dan hanya mengembalikan boolean.
3. Archive helper dipanggil untuk closed-period revise/cancel dan return-nya diabaikan.
4. Transaction/customer lookup legacy menggunakan first match, bukan exact-cardinality enforcement.
5. Revisi admin dan pembatalan memiliki jalur sukses dengan customer master tidak ditemukan.
6. `meterStatusTarget` disimpan saat revisi tetapi tidak digunakan helper recovery.
7. API audit diproses di wrapper setelah handler sukses, terpisah dari helper mutasi.

**Belum dapat ditutup tanpa owner/inventory/runtime evidence:**
- required/optional target policy;
- canonical archive topology dan archive completeness;
- authoritative uniqueness contract;
- audit criticality dan failure semantics;
- admin exception untuk customer yang hilang;
- semantic status meter;
- metadata/formula/format contract;
- actual staging deployment and Sheet topology.

## 4. T4 disposition dan gerbang berikutnya

T4 tetap **BLOCKED — DO NOT IMPLEMENT PAYMENT MUTATION/JOURNAL**.

Urutan aman:
1. Pemilik AMS menerima/menolak setiap rekomendasi AM-01–AM-10 secara eksplisit; rekomendasi konservatif di dokumen ini bukan persetujuan.
2. Lakukan source follow-up untuk implementasi `tulisAudit_`, daftar `auditActions`, dan semua direct menu caller.
3. Sediakan disposable staging spreadsheet/folder/deployment terisolasi dan persetujuan inventory read-only.
4. Catat archive topology dan target metadata dari staging.
5. Finalisasi storage ADR, target manifest, lock ownership, legacy quarantine, dan test plan sebelum allowlist implementasi.

Tidak ada perubahan payment source, sheet schema, ScriptProperties/Cache, Drive, data staging/production, deployment, atau replay queue yang dilakukan dalam pekerjaan ini. Tidak ada Apps Script runtime, fault injection, browser, Android, atau test suite yang dijalankan.
