# Audit #88 — Offline Queue Mutation Map & Wave 1 Concurrency Contract

Tanggal: 28 Desember 2026  
Repository: `ikimahcontoh-byte/AMS`  
Baseline yang diperiksa: `main`, `src/utils/offlineSync.ts`  
Jenis: STRICT READ-ONLY source review; dokumentasi saja.

## 1. Tujuan dan batas

Audit ini menyiapkan implementasi perbaikan antrean offline tanpa mengubah kode. Fokusnya adalah seluruh jalur baca-modifikasi-tulis antrean, kepemilikan akun, retry, dead-letter, dan referensi foto IndexedDB. Tidak ada perubahan aplikasi/GAS, CI, Sheets/Drive, deployment, atau data.

ZIP AI Studio yang menjadi objek audit #82–#87 tidak tersedia sebagai file kerja pada sesi pemeriksaan ini. Karena itu, rincian implementasi lock kandidat ZIP di bawah hanya menggunakan bukti yang sudah dicatat di Audit #84/#87; tidak dilakukan klaim pemeriksaan ulang byte-for-byte ZIP.

## 2. Baseline queue saat ini

File `src/utils/offlineSync.ts` pada `main` memiliki:
- Queue key `air_system_offline_queue_v1`, dead-letter key `air_system_offline_dead_v1`, dan meter cache key `air_system_meters_v6`.
- Batas antrean 200 item; dead-letter dibatasi 50.
- Item queue membawa `id`, `createdAt`, `payload`, `username`, `attempts`, dan `nextRetryAt`.
- Owner check fail-closed: hanya item dengan username yang cocok dengan akun aktif yang dikirim; item akun lain/tanpa owner dilewati.
- Foto offline disimpan di IndexedDB dan direferensikan dari payload dengan ref `idb:`; cleanup bersifat fail-safe saat referensi tidak dapat dibaca.
- Flush menggunakan Web Lock bernama `air-offline-flush` bila tersedia; tanpa Web Locks, flush berjalan tanpa cross-tab lock.
- Fungsi `updateQueue()` melakukan load → filter/update → save tanpa lock.
- Enqueue melakukan load → cek batas → simpan foto → append → save tanpa lock.
- Clear queue membaca dan memfilter seluruh antrean lalu menyimpan/menghapusnya tanpa lock.
- Dead-letter mutation juga melakukan read-modify-write tanpa lock.

Sumber: `src/utils/offlineSync.ts` pada `main`, khususnya deklarasi storage (baris awal), `updateQueue` (sekitar baris 494–513), enqueue dalam `sendOrQueueActionWithResult` (sekitar 560–650), `flushOfflineActions/flushQueue` (sekitar 760–960), serta `clearOfflineDeadLetters/clearOfflineQueue` (sekitar 1020–1095).

## 3. Matriks jalur mutasi

| Jalur | Operasi | Saat ini | Risiko |
|---|---|---|---|
| Enqueue | baca queue, cek max 200, append, save | Tidak memakai lock lintas-tab | Dua tab dapat saling menimpa hasil append; limit dapat terlampaui |
| Flush start | pilih item owner aktif | Lock `air-offline-flush` | Tidak melindungi enqueue/update/clear yang memakai storage sama |
| Flush success | hapus item berdasarkan ID melalui `updateQueue` | RMW tanpa lock | Dapat menulis snapshot stale dan menghapus enqueue tab lain |
| Retry/backoff | update attempts/nextRetryAt | RMW tanpa lock | Dapat menimpa perubahan antrean yang bersamaan |
| Permanent reject | tulis dead-letter, lalu hapus queue item | Dua storage mutation terpisah | Crash di antaranya dapat menghasilkan duplikasi/ketidakselarasan |
| Clear queue | filter owner dan save/remove | Tanpa lock | Dapat menghapus item baru yang ditambahkan tab lain |
| Clear dead-letter | filter owner dan save/remove | Tanpa lock | Dapat kehilangan dead-letter baru |
| Photo cleanup | scan queue/dead-letter/meters lalu hapus orphan | Pembacaan tidak atomik dengan mutasi | Risiko cleanup berdasarkan snapshot yang berubah; helper fail-safe mengurangi tetapi tidak menghilangkan race |

## 4. Temuan prioritas

### Q-88-01 — HIGH: lock flush tidak melindungi operasi mutasi queue lainnya

Lock flush hanya mencegah dua flush bersamaan pada tab berbeda yang mendukung Web Locks. Enqueue, updateQueue, dan clear queue tidak mengambil lock yang sama. Maka serialisasi flush saja tidak menjamin integritas read-modify-write storage bersama.

### Q-88-02 — HIGH: stale snapshot dapat menghilangkan item baru

Contoh interleaving:
1. Tab A memulai flush dan `updateQueue` membaca queue `[A]`.
2. Tab B enqueue item B dan menyimpan `[A,B]`.
3. Tab A menyimpan hasil stale `[]` setelah menghapus A.
4. Item B hilang dari storage meskipun enqueue sempat dilaporkan berhasil.

Prinsip yang sama berlaku untuk retry metadata dan clear queue.

### Q-88-03 — HIGH: fallback tanpa Web Locks belum memiliki mutual exclusion

Browser tanpa `navigator.locks.request` menjalankan flush langsung. Jika ada beberapa tab, duplikasi request masih mungkin. Server harus tetap aman terhadap replay, tetapi client queue tidak boleh mengandalkan backend sebagai satu-satunya pengaman.

### Q-88-04 — MEDIUM/HIGH: perpindahan queue ke dead-letter bukan satu transaksi

Dead-letter disimpan sebelum queue item dihapus. Ini adalah urutan yang benar untuk menghindari kehilangan penolakan, tetapi crash setelah dead-letter tersimpan dan sebelum queue item dihapus dapat menggandakan dead-letter pada retry. Dedup berdasarkan queue item ID belum terbukti.

## 5. Kontrak perbaikan Wave 1 yang direkomendasikan

### 5.1 Satu lock storage untuk seluruh operasi queue

Gunakan satu nama lock lintas-tab yang konsisten untuk seluruh operasi read-modify-write terhadap queue/dead-letter yang terkait. Lock flush yang sekarang terpisah tidak boleh menjadi satu-satunya mekanisme sinkronisasi.

Operasi yang wajib diserialisasi:
- enqueue dan pemeriksaan batas antrean;
- update/remove item setelah respons server;
- update retry metadata;
- perpindahan item ke dead-letter;
- clear queue per akun/semua;
- clear dead-letter per akun/semua.

### 5.2 Jangan menahan lock selama network request

Urutan flush yang aman:
1. Ambil lock storage, baca queue terbaru, pilih item berdasarkan owner dan FIFO, lalu lepaskan lock.
2. Lakukan network request tanpa memegang lock.
3. Setelah respons, ambil lock storage lagi.
4. Baca ulang queue terbaru dari storage.
5. Mutasikan hanya item dengan ID yang sedang diproses; pertahankan semua item lain yang tidak berubah.
6. Simpan hasil dan lepaskan lock.

Jangan menyimpan array queue lama yang diambil sebelum request jaringan.

### 5.3 Fallback saat Web Locks tidak tersedia

Sediakan strategi yang benar-benar memiliki mutual exclusion lintas-tab atau nyatakan dukungan terbatas dengan pengamanan server yang sesuai. Jangan menganggap fallback `run()` sebagai lock. Pilihan mekanisme fallback harus ditentukan setelah kompatibilitas target browser dan kebutuhan Android diuji. Jangan menambah mekanisme lease/heartbeat yang kompleks tanpa uji crash/recovery.

### 5.4 Dead-letter dan foto

- Dead-letter harus memiliki referensi stabil ke queue item ID agar retry setelah crash dapat idempotent.
- Hapus queue item hanya setelah dead-letter tersimpan dan diverifikasi.
- Semua cleanup foto harus dilakukan setelah mutasi storage selesai, lalu menghitung ulang referensi terbaru.
- Bila pembacaan queue/dead-letter gagal atau lock tidak didapat, pertahankan foto (fail-safe).

### 5.5 Owner dan kompatibilitas data lama

- Jangan mengubah bentuk item queue lama secara destruktif.
- Item tanpa username tetap dikarantina; jangan auto-assign ke akun aktif.
- Item akun lain tidak boleh dihapus/diubah saat akun aktif melakukan clear.
- Pertahankan queue key dan IndexedDB database/store/ref yang ada.
- Jangan menghapus atau memigrasikan item lama hanya karena field baru belum ada.

## 6. Test plan wajib sebelum merge implementasi

| ID | Skenario | Hasil wajib |
|---|---|---|
| Q-T01 | Dua tab enqueue bersamaan | Kedua item tersimpan tepat satu kali |
| Q-T02 | Flush A bersamaan enqueue B | B tetap ada setelah A sukses |
| Q-T03 | Retry metadata bersamaan enqueue | Item baru dan metadata item lama sama-sama terjaga |
| Q-T04 | Clear akun X bersamaan enqueue akun Y | Item Y tidak terhapus |
| Q-T05 | Dua tab flush bersamaan | Satu item tidak dikirim paralel dua kali bila browser mendukung lock |
| Q-T06 | Web Locks tidak tersedia | Perilaku fallback teruji dan tidak mengklaim mutual exclusion palsu |
| Q-T07 | Crash setelah dead-letter save sebelum queue removal | Retry tidak membuat dead-letter duplikat |
| Q-T08 | QuotaExceeded saat queue save | Aksi tidak dilaporkan queued jika tidak persisten |
| Q-T09 | Storage JSON korup | Tidak ada destructive cleanup; item dipertahankan/karantina |
| Q-T10 | Akun logout/switch saat request in-flight | Tidak mengirim item akun lama memakai token akun baru |
| Q-T11 | Item legacy tanpa owner/field opsional | Tetap dikarantina dan tidak hilang |
| Q-T12 | Foto dirujuk oleh queue/dead-letter/meter aktif | Cleanup tidak menghapus foto yang masih direferensikan |
| Q-T13 | Batas 200 item pada dua tab | Batas tidak terlampaui oleh enqueue bersamaan |
| Q-T14 | Android 9 target dan Android 14 | Lock/fallback, lifecycle tab, dan IndexedDB teruji |

Test wajib mencakup unit test dengan storage adapter yang dapat mengontrol interleaving, multi-tab browser test, dan uji fisik Android. Vitest single-threaded saja tidak membuktikan race lintas-tab telah tertutup.

## 7. Batas implementasi kandidat

File kandidat minimal:
- `src/utils/offlineSync.ts` — seluruh operasi storage queue harus memakai satu kontrak lock dan reread-before-write.
- File test queue yang benar-benar ada di repo setelah inventaris test — tambahkan interleaving, owner, quota, dead-letter, dan fallback tests.
- `src/utils/offlinePhotoStore.ts` hanya bila bukti test menunjukkan cleanup foto perlu perubahan; jangan masukkan otomatis.

Belum diizinkan:
- Mengubah format/key queue atau database IndexedDB.
- Mengubah API payload/backend/payment logic.
- Mengubah auth/session, billing, Sheets schema, PWA cache strategy, atau deployment.
- Mengambil seluruh `offlineSync.ts` dari ZIP AI Studio sebagai pengganti baseline.

## 8. Batas bukti dan status

- Pemeriksaan langsung saat ini: baseline `src/utils/offlineSync.ts` pada `main`.
- Temuan tentang kandidat ZIP berasal dari audit sebelumnya #84/#87; ZIP tidak tersedia di runtime pemeriksaan ini untuk verifikasi ulang.
- Jalur test spesifik belum teridentifikasi: dua path tebakan `src/utils/__tests__/offlineSync.test.ts` dan `src/utils/offlineSync.test.ts` tidak ditemukan. Harus inventaris test repository sebelum implementasi.
- Belum menjalankan Vitest, TypeScript, build, browser multi-tab, GAS runtime, atau Android.
- Tidak ada perubahan source code.

## 9. Keputusan

**Wave 1 queue hardening: READY FOR TEST-INVENTORY, NOT READY FOR CODING.**

Sebelum implementasi, inventaris lokasi test dan pola mock/storage yang benar-benar digunakan repository. Setelah itu susun patch kecil pada file allowlist, dengan semua test Q-T01–Q-T14. PR tetap terpisah, OPEN/DRAFT/UNMERGED sampai review dan persetujuan eksplisit.
