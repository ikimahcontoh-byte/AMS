# Audit #90 — Desain Regression Test Queue Offline Wave 1

Tanggal: 28 Desember 2026  
Repository: `ikimahcontoh-byte/AMS`  
Baseline: `main`  
Status: READ-ONLY TEST DESIGN — belum ada perubahan source aplikasi.

## 1. Tujuan

Menurunkan temuan Audit #88–#89 menjadi rancangan pengujian deterministik sebelum patch queue offline. Fokus pertama adalah membuktikan bahwa hasil flush yang memakai snapshot antrean lama tidak dapat menghapus item baru yang ditambahkan tab lain.

Audit ini tidak mengubah perilaku aplikasi dan tidak menyatakan race telah diperbaiki.

## 2. Bukti baseline yang diperiksa

File `src/utils/offlineSync.ts` pada `main`:
- `updateQueue()` (sekitar baris 494) membaca antrean terkini, memfilter/memperbarui item, lalu menulis seluruh array kembali tanpa lock.
- Fungsi enqueue di dalam `sendOrQueueActionWithResult()` (sekitar baris 560) membaca array, menambahkan item, lalu menyimpan seluruh array tanpa lock.
- `flushOfflineActions()` (sekitar baris 762) memakai Web Lock bernama `air-offline-flush` hanya untuk flush; fallback tanpa Web Locks menjalankan flush langsung.
- `flushQueue()` mengambil snapshot item antrean sebelum request jaringan. Setelah respons sukses, pemanggilan `updateQueue(new Set([item.id]))` menghapus item dari hasil pembacaan baru, tetapi fungsi tersebut sendiri tidak tersinkronisasi dengan enqueue.
- `clearOfflineQueue()` (sekitar baris 1055) juga melakukan read-modify-write tanpa lock.

File `src/utils/__tests__/coreLogic.test.ts` pada `main`:
- Suite `describe('offlineSync')` dimulai sekitar baris 274.
- Harness menggunakan satu `Map<string,string>` sebagai localStorage, `EventTarget`, dan navigator sederhana.
- Ada 21 pengujian offlineSync yang mencakup ownership, retry, dead-letter, foto, quota, dan hasil pengiriman.
- Harness saat ini belum menyediakan simulasi dua konteks tab yang berbagi storage, Web Locks yang dapat dikendalikan, atau interleaving operasi storage yang deterministik.

SHA baseline:
- `offlineSync.ts`: `c85f6a34375431b7a806f8d924bddf22ea2e15b9`
- `coreLogic.test.ts`: `8dde719291f61b81630398eec071a79dce3f17a6`

## 3. Regression test utama — enqueue saat flush sedang memproses respons

### Interleaving yang harus direproduksi

1. Storage awal berisi item A.
2. Tab/instance flush membaca dan mengirim A.
3. Request A ditahan oleh deferred Promise sampai test mengizinkan respons.
4. Tab/instance kedua menambahkan item B ke storage bersama.
5. Respons sukses untuk A dilepas.
6. Flush menyelesaikan penghapusan A.
7. Assertion wajib: antrean akhir tetap berisi B, dan B tidak hilang.

Pada baseline saat ini, test harus mampu menunjukkan kegagalan bila urutan operasi benar-benar menginterleaving pembacaan dan penulisan array. Test tidak boleh sekadar memanggil enqueue dan flush secara berurutan karena itu tidak membuktikan race.

### Bentuk harness yang disarankan

- Buat shared storage adapter untuk dua instance localStorage yang mengarah ke Map yang sama.
- Tambahkan hook/barrier khusus test pada operasi `getItem`/`setItem` untuk menahan operasi pada titik yang dipilih; jangan menambah hook runtime ke source produksi hanya demi test.
- Gunakan deferred Promise untuk menahan fetch A sampai enqueue B selesai.
- Pastikan test menunggu seluruh Promise yang terlibat dan memeriksa isi storage mentah serta hasil `loadOfflineQueue()`.
- Gunakan item ID deterministik atau ekstrak ID dari antrean setelah enqueue; jangan bergantung pada timestamp/random.

Jika module-level `activeFlush` menghalangi simulasi dua tab dalam satu module instance, gunakan isolasi module Vitest atau dua module context yang berbagi storage. Jangan menganggap dua pemanggilan fungsi dalam satu instance sama dengan dua tab.

## 4. Test matrix minimum sebelum patch

| ID | Skenario | Invarian yang wajib dipertahankan |
|---|---|---|
| Q-T01 | Enqueue B saat flush A menerima respons sukses | B tetap berada di queue |
| Q-T02 | Enqueue B saat flush A memperbarui retry metadata | B tetap ada; metadata A terbarui |
| Q-T03 | Dua tab memulai flush bersamaan dengan Web Locks tersedia | A tidak dikirim dua kali secara paralel |
| Q-T04 | Dua tab flush saat Web Locks tidak tersedia | Tidak ada klaim mutual exclusion palsu; fallback harus terbukti aman atau dibatasi |
| Q-T05 | Clear queue bersamaan dengan enqueue | Semantik clear terdefinisi; item baru tidak terhapus tanpa keputusan eksplisit |
| Q-T06 | Dead-letter disimpan lalu tab crash sebelum queue removal | Retry tidak membuat dead-letter duplikat tanpa dedup yang dapat diverifikasi |
| Q-T07 | Queue mendekati batas 200 dan dua enqueue bersamaan | Batas maksimum tidak terlampaui |
| Q-T08 | Cleanup foto berjalan bersamaan dengan enqueue item yang mereferensikan foto | Foto yang masih direferensikan tidak dihapus |
| Q-T09 | Akun berubah ketika request sedang in-flight | Respons sesi lama tidak menghapus atau memodifikasi item milik sesi/akun lain |
| Q-T10 | Storage write gagal saat mutasi queue | Item yang belum tersimpan/terverifikasi tidak dilaporkan berhasil diantrekan |
| Q-T11 | Item legacy/unowned dan item akun lain berada bersama | Aturan fail-closed dan ownership tetap terjaga |
| Q-T12 | Corrupt JSON / quota error | Pemulihan tidak menghapus data valid lain secara diam-diam |

Q-T01 adalah gerbang pertama. Q-T02–Q-T12 tidak boleh dianggap selesai hanya karena Q-T01 lulus.

## 5. Kontrak implementasi yang harus diuji

1. Semua operasi read-modify-write pada queue dan dead-letter harus memakai satu mekanisme koordinasi storage lintas-tab yang konsisten, termasuk enqueue, remove/update, clear, dan pemindahan ke dead-letter.
2. Request jaringan tidak boleh dijalankan saat storage lock dipegang.
3. Flush harus memilih item di bawah lock, melepas lock sebelum fetch, lalu mengambil lock lagi, membaca state terbaru, dan menerapkan hasil hanya terhadap item ID yang diproses.
4. Mutasi tidak boleh menulis kembali snapshot antrean lama yang dapat menimpa enqueue atau metadata baru.
5. Fallback tanpa Web Locks harus memiliki strategi mutual exclusion yang nyata dan diuji, atau harus memiliki perilaku pembatasan yang eksplisit. Pemanggilan fungsi biasa bukan lock.
6. Dead-letter harus mempunyai hubungan/dedup yang stabil dengan queue item ID agar crash window dapat dipulihkan.
7. Cleanup foto harus dilakukan setelah perubahan storage terverifikasi dan setelah referensi aktif diperiksa ulang.
8. Pertahankan queue key, dead-letter key, struktur item legacy, owner classification, urutan FIFO, dan referensi IndexedDB foto kecuali ada bukti dan persetujuan terpisah.

## 6. Batas perubahan yang diusulkan — belum disetujui

Jika test design disetujui dan gerbang implementasi dibuka, kandidat allowlist minimum:
- `src/utils/offlineSync.ts` — koordinasi mutasi storage.
- `src/utils/__tests__/coreLogic.test.ts` — regression tests dan harness.

File helper test terpisah hanya boleh ditambahkan bila benar-benar diperlukan dan harus dijelaskan sebelum perubahan. Tidak ada izin untuk mengubah `offlinePhotoStore.ts`, `App.tsx`, auth/session, GAS, CI, schema Sheets, schema IndexedDB, formula billing, PWA, atau file lain.

## 7. Urutan pelaksanaan setelah persetujuan

1. Tambahkan Q-T01 sebagai test merah terhadap baseline.
2. Jalankan test terpilih dan simpan output kegagalan yang membuktikan reproduksi.
3. Implementasikan patch terkecil dalam allowlist.
4. Jalankan Q-T01 dan seluruh suite offlineSync.
5. Jalankan seluruh Vitest, TypeScript check, dan production build.
6. Audit diff untuk memastikan tidak ada file di luar allowlist.
7. Tambahkan test untuk fallback/no-Web-Locks, clear, dead-letter, photo cleanup, dan account switch sebelum menyatakan Wave 1 siap.
8. Tetap jangan merge/deploy atau menyentuh GAS/Sheets/Drive.

## 8. Kesimpulan

Baseline mengonfirmasi bahwa enqueue, update/remove, dan clear queue tidak memakai koordinasi storage yang sama dengan flush. Ini mendukung risiko lost-update yang dijelaskan Audit #88. Namun, race belum direproduksi melalui test otomatis dalam audit ini.

**Status: READY FOR REGRESSION TEST AUTHORING; NOT AUTHORIZED FOR SOURCE PATCH.**

Tidak ada file aplikasi yang diubah, tidak ada test/build yang dijalankan, dan tidak ada perubahan runtime atau Google resource.
