# Audit #85 — AI Studio Frontend Module & Integration Review

**Status:** STRICT READ-ONLY  
**Tanggal:** 28 Desember 2026  
**Repository target:** `ikimahcontoh-byte/AMS`  
**Branch dokumentasi:** `audit/ai-studio-latest-comparison`  
**Sumber kandidat:** ZIP AI Studio terbaru (27 Desember 2026), diekstrak di workspace audit  
**Baseline pembanding:** `main` pada PR #17; hasil fingerprint dan perbandingan awal dirujuk dari Audit #84  
**Tujuan:** menelusuri integrasi frontend ↔ GAS untuk import/restore, push/pull master, meter, pembayaran, revisi/pembatalan, rekonsiliasi kas, dan antrean offline.

> Dokumen ini hanya mencatat bukti source-level. Tidak ada file aplikasi, GAS aktif, Google Sheets, Drive, Script Properties, deployment, atau trigger yang diubah.

---

## 1. Ringkasan keputusan

**Verdict: REVIEW REQUIRED — jangan integrasikan frontend ZIP secara massal dan jangan deploy GAS ZIP.**

Temuan utama:

1. **HIGH — race kehilangan antrean offline tetap terbukti.** Enqueue memakai Web Lock `air-offline-storage`, sedangkan flush memakai lock berbeda `air-offline-flush`; fungsi `updateQueue()` melakukan read-modify-write tanpa lock. Enqueue dari tab lain dapat tertimpa saat flush menghapus atau memperbarui item.
2. **HIGH — jalur pembayaran GAS di ZIP belum aman untuk replay/partial failure.** Frontend mengirim pembayaran dengan `noTransaksi` stabil tetapi tanpa operation fingerprint; backend mengenali duplikasi berdasarkan nomor transaksi saja dan tidak membuktikan intent identik. Penulisan lintas sheet berlangsung bertahap.
3. **HIGH — hasil push master yang timeout bersifat ambigu.** SyncModal mengirim request dengan timeout 30 detik. Jika server sudah menulis tetapi respons tidak sampai, UI menampilkan gagal/timeout dan menginstruksikan pemeriksaan server sebelum retry; tidak ada operation ID/fingerprint untuk memastikan retry aman.
4. **MEDIUM — import JSON merupakan restore lokal bertahap, bukan transaksi atomik.** Data state/localStorage ditulis dalam beberapa tahap. Kegagalan storage diabaikan oleh helper penyimpanan aman; validasi transaksi dan beberapa koleksi hanya dijalankan bila properti array tersedia.
5. **MEDIUM — SyncModal push dan pull memakai snapshot props yang dapat menjadi stale selama request.** Sequence/session token melindungi sebagian lifecycle modal, tetapi tidak ada pembuktian versi lokal/mutation signature pada saat push selesai. `expectedDataVersion` membantu konflik server, bukan mendeteksi perubahan lokal setelah payload dibuat.
6. **MEDIUM — append-missing bukan mekanisme sinkronisasi penuh.** Backend hanya menambah ID pelanggan/meter/transaksi yang belum ada dan mengisi setting kosong; ia tidak memperbarui baris yang sudah ada. UI perlu menjelaskan bahwa push ini tidak menyamakan data lokal dan server.
7. **MEDIUM — cash reconciliation menghasilkan nomor transaksi unik sebelum dikirim dan mengantrekan payload, tetapi jalur ini belum menggunakan kontrak canonical operation ID/fingerprint lintas klien/server.**

**Yang dapat dipertahankan sebagai kandidat selektif:** pola session guard dan rollback optimistik frontend, validasi input tertentu, serta perbaikan PWA yang telah dibahas di Audit #84 — setelah diuji.  
**Yang harus ditahan:** `offlineSync.ts` sampai seluruh operasi queue memakai satu mekanisme sinkronisasi lintas-tab; GAS ZIP tanpa staging guard; dan seluruh perubahan pembayaran tanpa uji kegagalan parsial/replay.

---

## 2. Ruang lingkup dan metode

Pemeriksaan source-level pada file ZIP:

- `src/App.tsx`
- `src/utils/offlineSync.ts`
- `src/components/modals/SyncModal.tsx`
- `src/components/views/InputMeterView.tsx`
- `src/components/views/PembayaranView.tsx`
- `src/components/views/RiwayatPembayaranView.tsx`
- `src/components/views/SettingView.tsx`
- `Api.gs`
- `Code.gs`

Ditelusuri pemanggilan API, bentuk payload, optimistik state, rollback, antrean, response handling, serta backend action dispatch. Pembandingan terhadap baseline `main` menggunakan hasil fingerprint Audit #84: App.tsx dan offlineSync.ts berubah; auth.ts identik; beberapa modul UI berubah. Audit ini tidak menganggap perubahan kandidat otomatis lebih baik.

### Batas verifikasi

- Ini bukan eksekusi Google Apps Script.
- Tidak ada Google Sheets/Drive staging yang digunakan.
- Tidak dilakukan fault injection, multi-tab browser test, Android 9/14 runtime, Playwright, TypeScript, Vitest, atau production build pada tahap ini.
- Tidak ada klaim bahwa hasil audit dokumen ZIP (misalnya jumlah test) telah direproduksi.
- Tidak ada pengujian nyata atas timeout setelah server commit.

---

## 3. Temuan detail

### F-85-01 — Queue read-modify-write tidak memakai lock yang sama

**Severity: HIGH | Status: SOURCE-PROVEN | File:** `src/utils/offlineSync.ts`

Bukti alur:

- `sendOrQueueActionWithResult()` memasukkan item ke queue di dalam `withOfflineStorageLock()`, yang meminta Web Lock bernama `air-offline-storage`.
- `flushOfflineActions()` mengunci keseluruhan flush menggunakan nama berbeda, `air-offline-flush`.
- `updateQueue()` membaca `loadOfflineQueue()`, memfilter/memperbarui item, lalu menyimpan hasil dengan `saveOfflineQueue()` tanpa lock.
- `flushQueue()` memanggil `updateQueue()` setelah respons server untuk menghapus item yang sukses atau memperbarui retry metadata.

Interleaving yang dapat kehilangan data:

1. Tab A flush telah mengambil snapshot antrean `[A]`.
2. Server mengonfirmasi A.
3. Tab B enqueue B di bawah `air-offline-storage`, lalu menyimpan `[A, B]`.
4. Tab A menjalankan `updateQueue({A})`; bila pembacaan/penyimpanan bertumpang tindih dengan enqueue, operasi flush dapat menyimpan hasil berdasarkan snapshot yang tidak mencakup B.
5. Item B berisiko hilang dari antrean.

Kondisi ini tidak diselesaikan oleh dua lock berbeda karena Web Locks hanya saling mengecualikan jika nama lock sama. Pada browser tanpa Web Locks, helper fallback menjalankan callback tanpa mutual exclusion.

**Rekomendasi:** semua operasi queue yang mengubah isi/metadata harus melalui satu primitive lock yang sama. Jangan menahan lock selama network request. Setelah respons, ambil lock, baca ulang queue terbaru, ubah item berdasarkan `id`, lalu simpan. Uji dua tab dengan interleaving enqueue saat flush sukses, retry, dan dead-letter; uji pula fallback tanpa Web Locks.

### F-85-02 — Payment create tidak mengikat duplicate transaction ID ke intent yang sama

**Severity: HIGH | Status: SOURCE-PROVEN | File:** `src/App.tsx`, `src/utils/offlineSync.ts`, `Code.gs`

Frontend:

- `executeProcessPayment()` mengirim `action: 'processPayment'` dengan `noTransaksi`, pelanggan, jumlah, metode, kasir, dan keterangan.
- Payload tidak menyertakan canonical operation ID/fingerprint.
- Queue lokal mempunyai ID item sendiri, tetapi ID lokal tersebut tidak menjadi kontrak idempotensi backend.
- Optimistic payment mengubah transaksi, saldo pelanggan, dan meter sebelum hasil server diketahui; rollback dilakukan untuk status failed/rejected dengan pemeriksaan versi/session.

Backend ZIP:

- `prosesPembayaran()` mencari `requestedNoTransaksi` yang sudah ada di RIWAYAT PEMBAYARAN.
- Bila nomor ditemukan, jalur duplicate mengembalikan `alreadyProcessed` tanpa membandingkan seluruh intent (pelanggan, nominal, metode, tanggal, dan fingerprint).
- Pada jalur pembayaran baru, penulisan terjadi bertahap ke RIWAYAT PEMBAYARAN, PEMBAYARAN (jika sheet tersedia), DATA PELANGGAN, INPUT METER, kemudian flush.
- Tidak ada transaksi database/commit atomik antar-sheet. Gangguan setelah sebagian write dapat meninggalkan state berbeda.

Dampak: retry dengan nomor yang sama tetapi payload yang berbeda dapat dianggap sudah diproses; timeout setelah sebagian write perlu rekonsiliasi, bukan blind retry.

**Rekomendasi:** jangan mengubah perilaku pembayaran sampai kontrak operation ID + fingerprint diterapkan konsisten pada online, offline queue, create, revise, cancel, dan cash reconciliation. Retry dengan ID sama dan fingerprint berbeda harus conflict. Uji kegagalan setelah setiap write dan verifikasi readback semua sheet terkait.

### F-85-03 — Revisi/pembatalan pembayaran belum memiliki jaminan replay lintas seluruh lifecycle

**Severity: HIGH | Status: SOURCE-PROVEN | File:** `App.tsx`, `Code.gs`

Frontend:

- Revisi pembayaran mengirim `actionId` bersama `action: 'revisePayment'`.
- Pembatalan mengirim `action: 'cancelPayment'`, nomor transaksi, alasan, dan flag periode tertutup; tidak terlihat canonical operation ID/fingerprint pada payload tersebut.
- Pembatalan dijalankan secara optimistic. Kegagalan memicu rollback snapshot terarah atau pull ulang jika status rollback tidak aman.
- Revisi/pembatalan dapat masuk antrean offline melalui helper yang sama.

Backend ZIP:

- Revisi dan pembatalan mempunyai marker/snapshot serta sebagian upaya rollback, tetapi belum membentuk durable journal yang menyelesaikan seluruh lifecycle.
- Jalur pembatalan menulis status mirror, saldo pelanggan, status input meter, arsip (jika periode tertutup), lalu RIWAYAT PEMBAYARAN; urutan ini menciptakan beberapa titik partial failure.
- Helper sinkronisasi arsip mengembalikan boolean, tetapi pemeriksaan hasilnya perlu dipastikan pada semua caller.
- Diagnostik divergensi pembayaran bersifat read-only dan terbatas pada mirror pembayaran, bukan bukti lengkap seluruh efek transaksi.

**Rekomendasi:** tetap BLOCKED untuk integrasi pembayaran sampai setiap tahap write, rollback, dan recovery mempunyai hasil terverifikasi dan idempotensi berbasis intent. Jangan menyamakan `actionId` cache dengan operation fingerprint.

### F-85-04 — Timeout push master dapat terjadi setelah server commit

**Severity: HIGH | Status: SOURCE-PROVEN, OUTCOME RUNTIME-UNKNOWN | File:** `SyncModal.tsx`, `Api.gs`

Frontend membuat payload `syncAllData` dan mengirimkannya dengan AbortController timeout 30 detik. Jika timeout atau respons non-JSON terjadi, UI menampilkan kegagalan/timeout dan menyarankan pengguna memeriksa status server sebelum mengulang.

Backend `sinkronkanSemuaDataDariApp()` menjalankan proses backup Drive dan write spreadsheet. Untuk `replace-master`, proses dapat selesai di server meskipun browser tidak menerima respons. Tidak ada operation ID/fingerprint pada request push yang memungkinkan client menanyakan status intent yang sama secara pasti.

Abort browser tidak membatalkan eksekusi Apps Script yang sudah berjalan.

**Rekomendasi:** status timeout harus diperlakukan sebagai UNKNOWN, bukan pasti gagal. Sebelum retry, tarik data dan lakukan rekonsiliasi manual/terarah. Untuk solusi permanen, butuh operation ID/fingerprint dan status journal yang dapat ditanyakan ulang. Uji timeout sesudah commit dan sesudah setiap fase write.

### F-85-05 — Import JSON bukan restore atomik dan sebagian field opsional dapat mempertahankan data lama

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `App.tsx::handleImportJson()`

Yang dilakukan:

- Memvalidasi ukuran JSON maksimum 5 MB, settings/tarif, sebagian field pelanggan dan meter.
- Menggunakan `reconcileBalancesByCustomerAuthority()` untuk membangun pelanggan/meter hasil restore.
- Menaikkan sequence sync dan menghapus tracking operasi optimistik, lalu memperbarui React state dan beberapa localStorage key.
- Transaksi hanya diganti jika `data.transactions` berupa array; revisionRequests dan periodReports juga hanya diganti jika properti terkait berupa array.
- Sync config yang diimpor mempertahankan URL aktif bila sudah ada.
- Menandai `pendingLocalRestore` agar sinkronisasi otomatis tidak menimpa restore lokal; pengguna harus memilih push atau pull secara manual.

Risiko:

- Update state/localStorage berlangsung dalam beberapa operasi; tidak ada rollback keseluruhan bila salah satu penyimpanan gagal.
- Helper `safeSetLocalStorage` mengembalikan boolean, tetapi hasilnya tidak diperiksa pada rangkaian import.
- Bila file tidak menyertakan `transactions`, transaksi lokal yang sudah ada tetap dipertahankan, sehingga hasil bukan replace seluruh snapshot.
- Beberapa struktur (revisionRequests/periodReports) hanya diperiksa keberadaan minimal, tidak divalidasi sedalam pelanggan/meter/transaksi.

**Rekomendasi:** pertahankan mode restore lokal yang menahan auto-pull. Tambahkan validasi seluruh snapshot sebelum perubahan state, hasil staging sementara, pemeriksaan hasil penyimpanan, dan pemulihan jika commit lokal gagal. Tentukan eksplisit apakah field yang hilang berarti kosong, pertahankan, atau file tidak valid; jangan membiarkan semantik implisit.

### F-85-06 — SyncModal pull/push menggunakan data props snapshot

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `SyncModal.tsx`

- Pull menolak berjalan jika masih ada antrean offline apa pun, termasuk akun lain/unowned; ini konservatif dan mengurangi risiko menimpa perubahan lokal yang belum terkirim.
- Push juga menolak jika ada antrean offline apa pun.
- Payload push dinormalisasi dari props `customers`, `meterRecords`, `transactions`, `settings` pada saat handler dimulai.
- Request menjaga urutan modal/session melalui request sequence dan token aktif.
- `expectedDataVersion` dikirim bila tersedia untuk mencegah overwrite jika versi server berubah.
- Namun, request tidak mengunci snapshot state lokal. Perubahan lokal yang terjadi setelah payload dibentuk tidak otomatis masuk ke payload yang sedang berjalan. Session guard hanya memastikan sesi/token tetap sama, bukan bahwa seluruh state lokal tetap sama.

**Rekomendasi:** sebelum push, bekukan snapshot beserta signature/sequence lokal; cegah mutasi yang bertentangan selama proses atau deteksi perubahan lokal sebelum menampilkan sukses. Sesudah push sukses, jangan menganggap state lokal dan server identik jika ada perubahan lokal selama request.

### F-85-07 — Append-missing bukan full synchronization

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `SyncModal.tsx`, `Api.gs::sinkronkanSemuaDataDariApp()`

UI menyediakan mode `append-missing` dan `replace-master`. Backend append-missing:

- hanya menambahkan ID pelanggan yang belum ada;
- hanya menambahkan ID meter yang belum ada;
- hanya menambahkan nomor transaksi yang belum ada;
- hanya mengisi setting yang masih kosong.

Data dengan ID yang sudah ada tidak diperbarui oleh append-missing. Karena itu mode ini tidak dapat dipakai untuk menyamakan koreksi lokal terhadap data server yang sudah eksis.

UI menyebut mode ini “Tambah Data Baru Saja (Aman)”, yang sesuai dengan semantik append, tetapi pengguna dapat salah mengartikannya sebagai sinkronisasi dua arah.

**Rekomendasi:** pertahankan nama/penjelasan yang eksplisit “tambah yang belum ada saja; tidak memperbarui data existing”. Untuk koreksi data existing gunakan workflow revisi/replace yang tervalidasi, bukan append-missing.

### F-85-08 — Replace-master mengirim transaksi/settings meski cakupan backend terbatas

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `SyncModal.tsx`, `Api.gs`

Frontend mengirim `customers`, `meterRecords`, `transactions`, dan `settings` pada payload untuk kedua mode. Untuk `replace-master`, backend yang ditinjau melakukan snapshot/write pada data master target dan settings yang ditentukan; riwayat pembayaran dan sheet pembayaran tidak dimaksudkan untuk ditimpa oleh mode ini. Karena payload membawa `transactions`, perlu dijaga agar tidak menimbulkan kesan bahwa transaksi ikut diganti.

**Rekomendasi:** jangan mengubah schema/semantik saat ini. Perjelas UI dan kontrak API bahwa transactions hanya relevan untuk append-missing dan diabaikan untuk replace-master. Pertimbangkan menghilangkan field yang tidak relevan dari payload setelah kontrak diuji.

### F-85-09 — Cash reconciliation memakai noTransaksi unik tetapi bukan canonical idempotency contract

**Severity: MEDIUM | Status: SOURCE-PROVEN | File:** `App.tsx::handleReconcileCash()`

Frontend menghasilkan `REKONSILIASI-<timestamp>-<random>` sebelum mengirim request dan mengirim `action: 'reconcileCash'`. Payload dapat masuk antrean offline dan nomor transaksi yang sama akan ikut terbawa saat retry antrean.

Ini lebih baik daripada membuat nomor baru pada setiap flush, tetapi masih belum setara dengan kontrak operation ID + fingerprint: server tidak dapat membuktikan bahwa retry nomor yang sama membawa intent identik, dan status akhir setelah timeout tetap ambigu.

**Rekomendasi:** masukkan cash reconciliation dalam kontrak idempotensi yang sama; jangan menganggap nomor transaksi bisnis sebagai pengganti fingerprint.

### F-85-10 — Photo reference lifecycle perlu pengujian lintas operasi

**Severity: MEDIUM | Status: SOURCE-PROVEN, DATA LOSS NOT REPRODUCED | File:** `offlineSync.ts`, `App.tsx`

Queue menyimpan foto lokal sebagai referensi `idb:`; saat flush, referensi dibaca menjadi data URL untuk request. Bila foto tidak ditemukan, payload foto dihapus dan angka meter tetap dikirim dengan warning. Saat queue storage penuh, ada jalur yang menyimpan aksi tanpa foto dan mengeluarkan warning.

Perilaku ini menghindari hilangnya pencatatan meter, tetapi dapat menghasilkan catatan meter tanpa bukti foto. Pembersihan foto bergantung pada pemeriksaan referensi aktif dan beberapa jalur async.

**Rekomendasi:** uji foto hilang, quota penuh, foto baru yang kemudian queue gagal, revisi yang mengganti/menghapus foto, logout/account switch, serta flush bersamaan. Pastikan UI membedakan “angka meter tersimpan” dari “foto ikut tersimpan”.

---

## 4. Pemetaan alur frontend ↔ GAS

| Alur | Frontend action/payload | GAS target | Catatan |
|---|---|---|---|
| Push master | `syncAllData`, mode append/replace | `sinkronkanSemuaDataDariApp` | Timeout dapat ambigu; append hanya menambah yang belum ada |
| Pull | `getAllData` | dispatcher `getAllData` | Menolak pull bila antrean lokal masih ada |
| Catat meter | `saveMeter` / `actionId` | `catatMeterPelanggan` | Audit #83: actionId cache bukan fingerprint; side effects dapat parsial |
| Revisi meter | `reviseMeter` / `actionId` | revisi meter API/helper | Queue race berlaku; T10-06 belum membuktikan seluruh efek samping selesai |
| Pembayaran baru | `processPayment` / `noTransaksi` | `prosesPembayaran` | Duplicate ID tidak mengikat intent; multi-sheet partial write |
| Revisi pembayaran | `revisePayment` / `actionId` | `revisiPembayaranApi` | Belum canonical lifecycle idempotency |
| Pembatalan | `cancelPayment` / `noTransaksi` | `batalkanPembayaran` | Retry/recovery dan multi-sheet partial write perlu diuji |
| Rekonsiliasi kas | `reconcileCash` / `noTransaksi` | handler reconcile cash | Stable business ID, belum fingerprint |
| Import JSON | lokal, tidak langsung mengirim API | localStorage + React state | Restore lokal bertahap; sinkronisasi ditahan sampai pilihan eksplisit |

---

## 5. Keputusan integrasi per area

| Area | Keputusan | Syarat sebelum diambil |
|---|---|---|
| `auth.ts` | Pertahankan baseline | Sudah identik menurut Audit #84; jangan ganti tanpa alasan |
| `App.tsx` | Ambil selektif saja | Review diff per handler; pertahankan billing/session protections; uji rollback |
| `offlineSync.ts` | **TOLAK sementara** | Satu lock untuk semua queue mutations; uji multi-tab dan fallback tanpa Web Locks |
| `SyncModal.tsx` | Kandidat dengan revisi | Perjelas append/replace, snapshot state, timeout UNKNOWN |
| `InputMeterView.tsx` | Kandidat selektif | Uji validasi, foto, lonjakan, revisi, offline/online |
| `PembayaranView.tsx` / `RiwayatPembayaranView.tsx` | **TOLAK sementara** | Kontrak idempotensi + uji create/revise/cancel/reconcile dan periode tertutup |
| `SettingView.tsx` | Kandidat selektif | Audit restore/export, URL backup, user management, PWA install |
| `Api.gs` / `Code.gs` ZIP | **JANGAN DEPLOY / JANGAN REPLACE** | Staging guards PR #10 harus dipertahankan; audit integrasi dan runtime wajib |
| `Setup.gs` / `Migrasi.gs` ZIP | **JANGAN DEPLOY / JANGAN REPLACE** | ZIP tidak membawa guard staging terpisah dan berbeda dari baseline PR #10 |

---

## 6. Rencana verifikasi sebelum allowlist implementasi

### A. Queue concurrency
- Dua tab: enqueue saat flush sukses, retry, permanent rejection, dan dead-letter.
- Browser tanpa Web Locks.
- Simulasikan tab tertutup setelah server commit tetapi sebelum queue item dihapus.
- Pastikan queue tidak kehilangan item dan tidak mengirim duplikat tanpa kendali.

### B. Pembayaran
- Create: respons normal, timeout setelah tiap fase write, retry ID sama/sama intent, retry ID sama/intent berbeda.
- Revise/cancel: failure setelah setiap write, rollback gagal, arsip periode tertutup, mirror hilang.
- Cash reconciliation: retry dan timeout.
- Pastikan readback RIWAYAT, PEMBAYARAN, DATA PELANGGAN, INPUT METER, dan arsip konsisten.

### C. Import/restore dan master push
- JSON tanpa transaksi; array kosong; duplicate ID; field invalid; storage quota.
- Restore lokal lalu app cold-start; pastikan pending restore tetap ada.
- Push append-missing dengan existing ID yang berbeda nilainya.
- Replace-master dengan server version conflict, timeout sesudah commit, rollback berhasil/gagal.

### D. Photo/PWA/session
- Foto hilang/quota penuh/replace/remove; offline queue lintas akun.
- Tab account switch saat flush berjalan.
- Fresh install offline dan lazy-loaded routes.
- Android 9 Chrome aktual, Android 14, desktop.

Tidak satu pun skenario di atas dinyatakan lulus pada audit ini.

---

## 7. Rekomendasi urutan kerja

1. Tutup temuan queue race dengan desain lock yang benar dan test multi-tab — **tanpa mengubah file lain**.
2. Audit kontrak operation ID/fingerprint untuk seluruh alur transaksi; jangan implementasi parsial hanya pada create.
3. Lakukan fault-injection test pada backend payment dan master replace.
4. Perbaiki semantik UI timeout menjadi status tidak diketahui dan verifikasi server sebelum retry.
5. Setelah hasil tes tersedia, buat allowlist final per file. Implementasi tetap terpisah dari PR dokumentasi ini.

---

## 8. Batas keamanan dan operasional

- PR #17 tetap dokumentasi saja.
- Tidak ada perubahan kode aplikasi/GAS.
- Tidak ada merge, deployment, Apps Script save/run, atau perubahan Google resources.
- ZIP AI Studio tidak boleh dipakai sebagai pengganti langsung project GAS staging karena tidak menyertakan staging guard PR #10.
- Jangan mengubah rumus tagihan, schema Sheets, auth, session, IndexedDB key, maupun queue contract tanpa audit dan persetujuan terpisah.

**Kesimpulan:** kandidat AI Studio memuat sejumlah peningkatan frontend yang layak ditinjau, tetapi integrasi queue dan transaksi masih memiliki risiko integritas. Langkah paling aman adalah menyelesaikan concurrency queue dan kontrak idempotensi terlebih dahulu, kemudian baru menyusun allowlist implementasi.
