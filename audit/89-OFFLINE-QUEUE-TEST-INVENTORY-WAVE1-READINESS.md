# Audit #89 — Offline Queue Test Inventory & Wave 1 Readiness

Tanggal: 28 Desember 2026  
Repository: `ikimahcontoh-byte/AMS`  
Baseline: `main`  
Jenis: STRICT READ-ONLY inventory; hanya dokumentasi yang ditambahkan.

## 1. Ringkasan

Inventaris repository menunjukkan test offline queue memang tersedia, bukan tidak ada. Seluruh test offline utama berada di satu file besar:

- `src/utils/__tests__/coreLogic.test.ts`
- SHA baseline: `8dde719291f61b81630398eec071a79dce3f17a6`
- Ukuran: 172,959 karakter.
- Blok `describe('offlineSync')`: 21 test.
- Blok `describe('offlinePhotoStore cleanupOrphanOfflineMeterPhotos')`: terpisah setelah blok offlineSync.
- `package.json` menjalankan `vitest run`; `lint` menjalankan `tsc --noEmit`.

Audit #88 perlu diperbarui: lokasi test sudah ditemukan dan dapat dipakai sebagai dasar perluasan. Namun implementasi belum dimulai dan belum ada test yang dijalankan dalam pemeriksaan ini.

## 2. Cakupan 21 test offlineSync yang sudah ada

| Area | Test yang sudah ada |
|---|---|
| Quota | Menurunkan foto dari payload ketika quota storage gagal |
| Dead-letter | Memindahkan penolakan permanen ke dead-letter |
| Foto | Event warning ketika upload foto gagal |
| Ownership | Normalisasi username, karantina unowned, clear parsial |
| Flush ownership | Tidak mengirim item akun lain/unowned |
| Retry | Backoff respons non-JSON dan dead-letter setelah batas |
| Network error | Tidak mengubah error jaringan menjadi dead-letter |
| Account switch | Mempertahankan owner asli pada dead-letter |
| Dead-letter storage failure | Item queue dipertahankan dan FIFO dihentikan |
| Foto cleanup | Referensi queue/dead-letter dan cleanup fail-safe |
| API version | Memblokir write ketika backend usang |
| Queue full | Mengembalikan QUEUE_FULL |
| Enqueue result | synced, queued, rejected, failed |
| Auth response | Enqueue dilakukan sebelum event auth-expired |

Test ini memberi fondasi cukup baik untuk mempertahankan perilaku existing ketika lock diperkenalkan.

## 3. Kesenjangan test yang belum tertutup

Belum ditemukan test eksplisit untuk:
- dua tab melakukan enqueue bersamaan;
- enqueue bersamaan dengan update/remove setelah flush;
- dua flush lintas-tab dengan Web Locks aktif;
- fallback tanpa Web Locks yang benar-benar memiliki mutual exclusion;
- clear queue bersamaan dengan enqueue;
- retry metadata bersamaan dengan enqueue;
- crash/retry pada sela dead-letter save dan queue removal;
- batas 200 item di bawah enqueue bersamaan;
- interleaving queue storage dan cleanup foto;
- request in-flight saat akun berganti yang memastikan token lama tidak dipakai untuk operasi akun baru.

Harness offlineSync yang diperiksa menggunakan Map sebagai mock localStorage, EventTarget sebagai event target, dan navigator mock sederhana `{ onLine: true }`. Harness tersebut belum menunjukkan simulasi multi-tab atau Web Locks. Test yang mengubah konteks username selama fetch menguji atribusi owner dead-letter, tetapi bukan bukti bahwa token/request tidak dapat menyeberang sesi.

## 4. Rekomendasi struktur test

Pertahankan file test saat ini untuk menghindari refactor test suite besar. Tambahkan helper test kecil di blok offlineSync untuk:
1. membuat storage adapter yang bisa menjeda get/set dan mengatur urutan interleaving;
2. memalsukan `navigator.locks.request` dengan lock manager deterministik;
3. menjalankan dua instance konteks/tab terhadap storage bersama;
4. memaksa skenario lock tidak tersedia;
5. menguji event storage dan persistensi item berdasarkan ID.

Jika helper membesar, baru pertimbangkan file test khusus `offlineSync.concurrent.test.ts`; keputusan ini harus mengikuti konfigurasi Vitest dan mock global aktual, bukan asumsi. Jangan memindahkan 21 test existing sebagai bagian dari patch pertama.

## 5. Kontrak implementasi yang harus dipertahankan

- Queue key tetap `air_system_offline_queue_v1`.
- Dead-letter key tetap `air_system_offline_dead_v1`.
- IndexedDB tetap `air_system_offline_media_v1`, store `meter_photos`, ref `idb:`.
- Item legacy, owner lain, dan unowned tidak boleh hilang.
- Tidak ada network request di dalam storage lock.
- Setelah request selesai, baca ulang queue terbaru dan mutasikan hanya item berdasarkan ID.
- Lock harus melindungi enqueue, update/remove, retry metadata, clear queue, dan operasi dead-letter yang read-modify-write.
- Jangan menyatakan fallback aman lintas-tab kecuali mutual exclusion-nya diuji.

## 6. Urutan kerja yang aman

1. Buat helper test interleaving dan lock manager tanpa mengubah production code.
2. Tambahkan test regresi yang mereproduksi stale-write/lost-enqueue pada baseline.
3. Jalankan test regresi dan pastikan reproduksi benar-benar gagal sebelum patch.
4. Terapkan patch terkecil pada `src/utils/offlineSync.ts`.
5. Jalankan 21 test existing + test baru, lalu `npm run lint` dan `npm run build`.
6. Lakukan review diff, terutama fallback browser dan lifecycle tab.
7. Jalankan browser multi-tab dan uji Android 9/14 sebelum menganggap Wave 1 selesai.

## 7. Allowlist implementasi yang disarankan

- `src/utils/offlineSync.ts` — satu-satunya file production yang saat ini terbukti diperlukan untuk queue lock/RMW.
- `src/utils/__tests__/coreLogic.test.ts` — tambahkan test regresi dan concurrency.
- File test helper baru hanya jika diperlukan dan sesuai konfigurasi Vitest.

Tidak ada alasan saat ini untuk mengubah `offlinePhotoStore.ts`, App.tsx, auth/session, GAS, queue schema, IndexedDB schema, billing, CI, atau PWA.

## 8. Status verifikasi

Pemeriksaan yang dilakukan:
- Git tree repository default branch untuk menemukan seluruh file test.
- Pembacaan `package.json`.
- Pembacaan blok offlineSync dan test foto di `coreLogic.test.ts`.
- Pembacaan baseline `offlineSync.ts` dan `offlinePhotoStore.ts`.

Tidak dilakukan:
- Vitest, TypeScript, build, Playwright/browser multi-tab, Android, GAS runtime, atau perubahan source.
- Tidak ada klaim bahwa test saat ini lulus pada commit terbaru; belum ada workflow run atau eksekusi lokal yang diperiksa di langkah ini.

## 9. Keputusan

**Wave 1: READY FOR REGRESSION-TEST AUTHORING. NOT YET READY FOR PRODUCTION PATCH.**

Lokasi test dan allowlist minimal sudah diketahui. Langkah coding berikutnya harus dimulai dari test yang mereproduksi lost enqueue pada interleaving, bukan langsung menambahkan lock secara spekulatif. Perubahan hanya boleh menyentuh allowlist di atas; file lain memerlukan review dan persetujuan terpisah.
