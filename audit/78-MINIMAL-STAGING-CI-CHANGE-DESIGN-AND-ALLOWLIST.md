# Audit #78 — Minimal Staging CI Change Design & File Allowlist

**Tanggal:** 27 Desember 2026  
**Repository:** `ikimahcontoh-byte/AMS`  
**PR:** #16 — Draft / Open / Unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Head saat pemeriksaan:** `f1d59c32ae0c49980d5d7818ca7ee730e6a00071`  
**Mode:** STRICT READ-ONLY — workflow inventory, package scripts, lockfile metadata  
**Verdict:** **DESIGN READY FOR OWNER APPROVAL; NO WORKFLOW EDIT AUTHORIZED YET.**

---

## 1. Tujuan

Audit #78 menerjemahkan temuan Audit #77 menjadi perubahan CI sekecil mungkin. Audit ini tidak mengedit workflow, tidak menjalankan workflow, dan tidak mengubah source/package/lockfile.

## 2. Pemeriksaan repository

- Hanya satu workflow ditemukan: `.github/workflows/ci.yml`.
- Workflow saat ini:
  - `push.branches: [main]`
  - `pull_request.branches: [main]`
- PR #16 menargetkan `staging/wave1b-transaction-safety`; karena itu filter pull_request tidak cocok.
- Script package yang dipakai workflow:
  - `lint`: `tsc --noEmit`
  - `test`: `vitest run`
  - `build`: `vite build`
- Job tidak menjalankan deploy, GAS, Sheets, Drive, Cloudflare, atau Android tests.
- Workflow tidak mendeklarasikan secrets atau environment.
- Tidak ditemukan workflow kedua yang dapat memberi CI untuk PR staging.

## 3. Minimal change candidate

**Satu-satunya file kandidat:**
`.github/workflows/ci.yml`

Perubahan minimum yang disarankan adalah memperluas hanya filter target PR:

```yaml
pull_request:
  branches: [main, staging/wave1b-transaction-safety]
```

Bagian `push.branches: [main]` tetap tidak berubah. Seluruh job/step yang ada tetap sama. Tidak menambahkan `workflow_dispatch`, `pull_request_target`, deploy, credentials, secrets, environment, GAS execution, atau akses resource staging/production.

Alasan tidak menambah push trigger staging: tujuan langsung adalah memberi sinyal validasi pada PR #16 dan PR staging lain yang menargetkan branch tersebut. Push trigger tambahan bukan prasyarat dan akan memperluas jumlah workflow run.

## 4. Batas file dan perubahan jika disetujui

| File | Diizinkan | Dilarang |
|---|---|---|
| `.github/workflows/ci.yml` | Menambahkan `staging/wave1b-transaction-safety` ke filter `pull_request.branches` | Mengubah job, steps, action versions, permissions, secrets, environments, deploy, trigger push, atau workflow lain |
| Semua file lain | Tidak ada perubahan | Perubahan apa pun |

Ini adalah **candidate allowlist**, bukan persetujuan implementasi. Perubahan memerlukan persetujuan eksplisit pemilik.

## 5. Preflight concern: Bun lockfile identity

`package.json` menyebut package name `air-management-system`, sedangkan root workspace name dalam `bun.lock` yang diperiksa adalah `react-example`.

Workflow menggunakan `bun install --frozen-lockfile`. Audit ini tidak menjalankan Bun dan tidak menyimpulkan apakah mismatch tersebut menyebabkan frozen install gagal pada versi Bun yang dipakai runner.

Karena itu, setelah trigger diaktifkan, hasil job pertama harus dibaca apa adanya:
- jika install berhasil, lanjut evaluasi lint/test/build;
- jika frozen install gagal karena lockfile metadata drift, hentikan dan buat perubahan lockfile terpisah setelah review;
- jangan diam-diam mengubah `bun.lock` sebagai bagian patch trigger.

Tidak ada `package-lock.json` pada branch yang diperiksa.

## 6. Validasi setelah approval

Setelah perubahan satu-file disetujui dan dibuat:
1. Pastikan PR #16 tetap OPEN / DRAFT / UNMERGED.
2. Pastikan workflow hanya berjalan karena event pull_request ke base staging.
3. Pastikan tidak ada deploy job, secrets, atau resource mutation.
4. Tunggu hasil GitHub Actions aktual.
5. Catat tiap step pass/fail; jangan menyamakan workflow queued/in-progress dengan pass.
6. Jika workflow gagal pada install karena lockfile mismatch, jangan memperluas patch otomatis.

CI hanya membuktikan frontend TypeScript lint, Vitest, dependency audit, dan Vite build. CI tidak membuktikan GAS runtime, staging resource identity, Sheet/Drive isolation, atau Android compatibility.

## 7. Status saat audit

- PR #16: OPEN / DRAFT / UNMERGED.
- Head saat pemeriksaan: `f1d59c32ae0c49980d5d7818ca7ee730e6a00071`.
- Workflow runs/status untuk head yang diperiksa sebelumnya: tidak ditemukan.
- Workflow inventory: satu file.
- Candidate file allowlist: hanya `.github/workflows/ci.yml`.
- Runtime E-01–E-10: tetap UNKNOWN.
- Tidak ada file source/workflow/package yang diubah.
- Tidak ada workflow dijalankan atau resource runtime disentuh.

**FINAL: MINIMAL CI PATCH IS WELL-SCOPED BUT AWAITS EXPLICIT OWNER APPROVAL.**
