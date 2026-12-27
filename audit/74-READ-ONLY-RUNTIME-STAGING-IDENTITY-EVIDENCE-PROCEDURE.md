# Audit #74 — Read-Only Runtime Staging Identity Evidence Collection Procedure

**Tanggal:** 27 Desember 2026  
**Repository/ref:** `ikimahcontoh-byte/AMS` / `work/wave1b-hardening-review`  
**PR:** #16 — Draft / Open / Unmerged  
**Baseline commit:** `66295ff786d39e159955b2068285797fb004435f`  
**Mode:** Prosedur pengumpulan bukti manual, READ-ONLY  
**Tujuan:** Menutup runtime evidence gate Audit #73 tanpa menjalankan fungsi GAS atau mengubah resource.

---

## 1. Batas keselamatan

Dokumen ini hanya meminta pemeriksaan melalui UI Google Apps Script, Google Sheets, dan Google Drive. **Jangan klik Run, Deploy, New deployment, Save, Add trigger, Delete trigger, Edit properties, atau tombol lain yang menyimpan/mengubah konfigurasi.**

Jangan melakukan:
- Menjalankan `jalankanCekKonfigurasiStaging`, setup, reset, migrasi, cleanup, atau fungsi global apa pun.
- Membuat/menyimpan Script Properties baru atau mengubah nilai yang ada.
- Membuat, menghapus, memindahkan, atau mengganti nama spreadsheet/folder/file.
- Mengedit source GAS, menyimpan perubahan, membuat deployment, atau mengubah versi deployment.
- Menyalin ID, URL, token, password, atau nilai properti rahasia ke issue/PR publik.
- Menguji guard dengan sengaja memakai resource production.

Pemeriksaan ini tidak mengubah runtime state. Jika UI menampilkan prompt konfirmasi perubahan, batalkan.

## 2. Evidence packet yang perlu dikumpulkan

Gunakan tabel berikut sebagai checklist lokal. Nilai ID lengkap boleh tetap disimpan pemilik secara privat; untuk diskusi di PR/chat cukup gunakan label konsisten dan hasil cocok/tidak cocok. Jangan mengunggah screenshot yang menampilkan rahasia atau URL deployment lengkap.

| ID | Bukti | Lokasi UI | Yang dicatat | Kriteria |
|---|---|---|---|---|
| E-01 | Apps Script project identity | Apps Script → Project Settings | Project ID, nama project, akun/owner yang terlihat | Project ID dikenali sebagai project staging yang benar |
| E-02 | Source parity | Apps Script editor dan GitHub commit baseline | Daftar file GAS dan hasil perbandingan source | Semua file yang akan diuji cocok dengan commit yang disetujui; perbedaan dicatat |
| E-03 | Deployment inventory | Deploy → Manage deployments | Deployment type, deployment ID label, version, last updated | Deployment aktif diidentifikasi; tidak ada deployment yang dibuat/diubah |
| E-04 | Active spreadsheet identity | Spreadsheet yang terhubung | Nama file dan ID dari URL (disimpan privat) | ID sama dengan `AMS_EXPECTED_SPREADSHEET_ID` |
| E-05 | Script Properties | Project Settings → Script properties | Nama key dan status terisi/cocok; jangan salin nilai ke repo | Semua key wajib ada; environment = STAGING; environment ID sesuai staging yang dimaksud |
| E-06 | Drive root | Google Drive folder details/URL | Label root, ID privat, owner, sharing, parent | Root benar-benar folder staging dan bukan folder production |
| E-07 | Child folders | Buka folder root dan periksa children | Photo, backup, snapshot: label, ID privat, parent langsung | Ketiganya berbeda dan masing-masing child langsung dari root staging |
| E-08 | Spreadsheet placement | Google Drive file location/details | Parent folder spreadsheet | Spreadsheet berada di root staging yang dimaksud |
| E-09 | Triggers | Apps Script → Triggers (ikon jam) | Handler, event source/type, deployment, owner, failure notification | Semua trigger terinventarisasi; owner dan project sesuai staging |
| E-10 | Sharing/ownership | Drive Share dialog/details | Owner dan daftar akses secara ringkas | Tidak ada akses/ownership yang menunjukkan resource production atau akun tak dikenal |

**Penting:** Script Properties dapat berisi identifier sensitif. Jangan kirim screenshot mentah. Cukup laporkan misalnya `AMS_EXPECTED_SPREADSHEET_ID: terisi; cocok dengan spreadsheet staging: YA`.

## 3. Cara memeriksa tanpa menjalankan kode

### 3.1 Apps Script project identity (E-01)
1. Buka project Apps Script yang diyakini sebagai staging dari sumber pemiliknya.
2. Buka **Project Settings**.
3. Catat nama project dan Project ID pada catatan privat.
4. Catat akun Google yang sedang membuka project dan owner yang terlihat.
5. Jangan mengubah setting.

Jika tidak dapat membuktikan project tersebut adalah project staging yang dimaksud, tandai **UNKNOWN** dan berhenti. Jangan menebak berdasarkan nama project.

### 3.2 Source-to-commit parity (E-02)
1. Di GitHub, buka commit baseline `66295ff786d39e159955b2068285797fb004435f` pada branch `work/wave1b-hardening-review`.
2. Di Apps Script editor, inventarisasi file source yang benar-benar ada pada project.
3. Bandingkan isi file yang relevan satu per satu, minimal:
   - `Api.gs`
   - `Code.gs`
   - `Setup.gs`
   - `Migrasi.gs`
   - `StagingConfig.gs`
   - `StagingBootstrap.gs`
   - `CanonicalFingerprintEnvelope.gs`
   - `CanonicalFingerprintEnvelopeGasTests.gs`
4. Catat untuk setiap file: identik / berbeda / tidak ada / tidak dapat diperiksa.
5. Jangan menekan Save pada editor. Jika source editor menunjukkan perubahan belum tersimpan, jangan simpan; catat sebagai parity tidak terbukti.

**Batas penting:** commit GitHub tidak otomatis menjadi source project GAS. Jika file tidak identik, deployment parity belum terpenuhi. Jangan melakukan copy/paste source sebagai bagian prosedur ini.

### 3.3 Deployment inventory (E-03)
1. Buka **Deploy → Manage deployments**.
2. Catat jenis deployment, versi yang ditunjuk, deskripsi, dan waktu pembaruan yang terlihat.
3. Jangan klik Edit, New deployment, atau Deploy.
4. Jika ada beberapa deployment aktif, inventarisasi semuanya dan identifikasi deployment yang digunakan staging.
5. Jangan menyimpulkan deployment menggunakan source commit tertentu hanya dari nama deployment atau tanggal. Hubungkan versi deployment dengan source melalui riwayat versi dan bukti parity yang tersedia.

Jika tidak dapat menghubungkan deployment aktif dengan source yang diperiksa, tandai **UNKNOWN**.

### 3.4 Spreadsheet dan Script Properties (E-04/E-05)
1. Buka spreadsheet staging yang benar-benar terhubung dengan project.
2. Catat ID spreadsheet secara privat dari URL.
3. Kembali ke Apps Script → Project Settings → Script properties.
4. Periksa keberadaan key berikut tanpa mengubahnya:
   - `AMS_ENVIRONMENT`
   - `AMS_ENVIRONMENT_ID`
   - `AMS_EXPECTED_SPREADSHEET_ID`
   - `AMS_DRIVE_ROOT_FOLDER_ID`
   - `AMS_PHOTO_FOLDER_ID`
   - `AMS_BACKUP_FOLDER_ID`
   - `AMS_SNAPSHOT_FOLDER_ID`
5. Cocokkan nilai ID secara privat dengan resource yang diperiksa.
6. Di catatan yang dibagikan, tulis hanya status terisi/cocok/tidak cocok. Jangan salin nilai lengkap.

Jika properti tidak ada, tidak dapat dibaca, atau menunjuk resource yang belum dapat diidentifikasi, tandai **BLOCKED**.

### 3.5 Drive isolation (E-06/E-07/E-08/E-10)
1. Buka folder root berdasarkan ID yang sudah dicocokkan secara privat.
2. Pastikan folder tersebut benar-benar root staging, bukan folder bernama mirip.
3. Buka folder photo, backup, dan snapshot.
4. Periksa masing-masing ID secara privat dan pastikan ketiganya berbeda.
5. Pastikan ketiganya merupakan child langsung dari root staging.
6. Periksa lokasi file spreadsheet; pastikan berada dalam root staging.
7. Periksa owner dan sharing secara ringkas. Jangan mengubah akses.
8. Jika folder berisi file yang tampak berasal dari production, hentikan pemeriksaan dan jangan jalankan cleanup.

Nama folder bukan bukti identitas. Gunakan ID dan relasi parent aktual.

### 3.6 Trigger inventory (E-09)
1. Buka Apps Script → **Triggers** (ikon jam).
2. Catat seluruh handler, event source, event type, deployment target jika terlihat, dan owner.
3. Jangan menambah, menghapus, atau mengedit trigger.
4. Jika trigger dimiliki akun lain, catat sebagai unknown sampai pemilik/tujuannya terkonfirmasi.
5. Cocokkan apakah setiap trigger memang diharapkan untuk project staging.

Jika halaman trigger tidak dapat diakses atau daftar tidak lengkap, tandai **UNKNOWN**. Source repository saja tidak dapat menutup gap ini.

## 4. Format hasil yang aman untuk dibagikan

Gunakan ringkasan tanpa nilai rahasia:

| Evidence | Status | Catatan non-rahasia |
|---|---|---|
| E-01 Project identity | PASS / FAIL / UNKNOWN | Project staging teridentifikasi / belum |
| E-02 Source parity | PASS / FAIL / UNKNOWN | Jumlah file identik dan jumlah berbeda |
| E-03 Deployment inventory | PASS / FAIL / UNKNOWN | Deployment staging teridentifikasi / belum |
| E-04 Spreadsheet identity | PASS / FAIL / UNKNOWN | ID aktif cocok dengan property: YA/TIDAK |
| E-05 Script Properties | PASS / FAIL / UNKNOWN | Semua key wajib terisi: YA/TIDAK |
| E-06 Root folder | PASS / FAIL / UNKNOWN | Root staging teridentifikasi: YA/TIDAK |
| E-07 Child folders | PASS / FAIL / UNKNOWN | 3 folder unik dan child langsung: YA/TIDAK |
| E-08 Spreadsheet placement | PASS / FAIL / UNKNOWN | Spreadsheet di root staging: YA/TIDAK |
| E-09 Triggers | PASS / FAIL / UNKNOWN | Semua handler dan owner terinventarisasi: YA/TIDAK |
| E-10 Sharing/ownership | PASS / FAIL / UNKNOWN | Tidak ada indikasi resource production: YA/TIDAK |

Jangan menyertakan:
- Project ID lengkap, Spreadsheet ID, Drive folder/file ID.
- Deployment URL atau deployment ID lengkap.
- Isi Script Properties.
- Access token, session token, password, secret, atau email pribadi.
- Screenshot yang menampilkan data pelanggan, transaksi, atau informasi personal.

Jika perlu bukti visual, buat screenshot yang sudah disensor sebelum dibagikan.

## 5. Stop conditions

Hentikan proses dan jangan lanjut ke implementasi/runtime test jika:
- Project ID atau owner project tidak dapat dipastikan.
- Source aktif berbeda dari commit yang disetujui atau tidak dapat dibandingkan.
- Deployment aktif tidak dapat dipetakan ke source yang diperiksa.
- Spreadsheet ID tidak cocok dengan property.
- Salah satu Drive ID tidak cocok, folder tidak unik, atau parent tidak sesuai.
- Spreadsheet berada di luar root staging.
- Ada trigger yang tidak dikenal atau owner tidak dapat dikonfirmasi.
- Sharing/ownership menunjukkan kemungkinan keterkaitan dengan production.
- Bukti hanya berdasarkan nama project/folder, bukan identifier dan relasi aktual.

Satu saja status FAIL atau UNKNOWN pada E-01 sampai E-10 berarti runtime mutation gate tetap **BLOCKED**.

## 6. Apa yang dapat dilakukan setelah evidence packet tersedia

1. Review ringkasan E-01 sampai E-10.
2. Jika seluruhnya PASS, lakukan independent review terhadap source parity dan deployment mapping.
3. Finalisasi allowlist per fungsi dari Audit #73; jangan otomatis mengaktifkan semua Phase A–E.
4. Siapkan disposable staging copy dan recovery plan yang diverifikasi.
5. Minta persetujuan eksplisit terpisah sebelum source patch atau runtime test mutatif.
6. Uji satu kelompok kecil, mulai dari target validator, dengan sentinel data dan bukti tidak ada write saat ditolak.

Audit #74 sendiri tidak mengizinkan langkah 3–6.

## 7. Final disposition

**READ-ONLY PROCEDURE READY.** Prosedur ini dapat digunakan pemilik untuk mengumpulkan bukti runtime staging tanpa menjalankan fungsi atau mengubah konfigurasi.

**RUNTIME GATE: BLOCKED sampai E-01–E-10 terbukti PASS.**

PR #16 wajib tetap Draft / Open / Unmerged. Tidak ada source code yang diubah oleh dokumen ini; tidak ada fungsi GAS, deployment, trigger, Script Properties, Cache, Spreadsheet, Drive, Cloudflare, atau resource production yang diakses atau dimutasi.
