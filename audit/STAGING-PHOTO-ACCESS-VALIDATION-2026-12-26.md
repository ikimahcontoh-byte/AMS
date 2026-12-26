# Staging Runtime Validation — GAS Isolation & Meter Photo Access

- **Date:** 2026-12-26
- **Repository:** `ikimahcontoh-byte/AMS`
- **Target branch at validation:** `main`
- **Validated source commit:** `690edc7123dd1c40af86f7eeac3555133d37e433`
- **Scope:** Staging GAS resource isolation and authenticated meter-photo access after PR #10 and PR #12.

## 1. Change set under validation

| Pull request | Change | Result |
|---|---|---|
| [PR #10](https://github.com/ikimahcontoh-byte/AMS/pull/10) | Staging GAS spreadsheet/Drive isolation and staging-only resource guards | Merged to staging `main` |
| [PR #12](https://github.com/ikimahcontoh-byte/AMS/pull/12) | Authenticated GAS photo retrieval; remove direct Drive thumbnail/open-link paths | Merged to staging `main` |

Merge commits:
- PR #10: `63f931111fda38ffb16bedf82c217a88a7459297`
- PR #12: `690edc7123dd1c40af86f7eeac3555133d37e433`

## 2. Automated checks

Checks were run locally in Codespaces after fast-forwarding local `main` from `origin/main`.

| Command | Result | Evidence |
|---|---|---|
| `npm run lint` | PASS | `tsc --noEmit` completed without errors |
| `npm test` | PASS | 1 test file passed; 130/130 tests passed |
| `npm run build` | PASS with warning | Vite 8.4.6 transformed 1,918 modules and completed the build in 7.82s |

### Build warning

Vite reported that `vendor-excel` is 926.86 kB after minification, above the 500 kB advisory threshold. The build still completed successfully. This warning was not changed as part of the photo-access validation.

## 3. Staging runtime checks

The app was run from the Codespaces development server (`npm run dev -- --host 0.0.0.0`) and accessed through forwarded port 3000. The app was logged into the staging environment. The test record concerns the staging dummy customer `A001 - Contoooh`.

| Test | Action | Observed result | Status |
|---|---|---|---|
| R-01 | Open the meter photo while it resides in `FOTO METER AIR/Desember 2026` | Photo displayed in the app | PASS |
| R-02 | Move the same Drive photo to sibling folder `TEST-OUTSIDE-PHOTO`, then reload the photo in the app | App showed `Akses foto ditolak` | PASS |
| R-03 | Move the photo back to `FOTO METER AIR/Desember 2026`, then reload | Photo displayed again | PASS |

These observations verify the tested folder-membership behavior for this staging sample: allowed folder = accessible; sibling folder outside the allowed tree = denied; restoring the file to the allowed folder restores access.

## 4. Overall result and limitations

**Result: PASS for the specific staging checks listed in this document.**

This result is limited to:
- The automated checks recorded above.
- The Codespaces browser runtime connected to the staging backend.
- The single staging sample customer/photo and the three folder-placement scenarios listed above.

This document does **not** claim a complete security audit, production readiness, Android-device validation, or validation of every API/action and Drive edge case.

## 5. Deployment and production safety

- No Cloudflare deployment was performed.
- No production GAS deployment was performed.
- No production spreadsheet or Drive resources were changed.
- Validation was performed against staging only.

## 6. Evidence source

The command output and runtime observations were supplied by the user during the staging validation session on 2026-12-26. No screenshots, credentials, photo contents, or customer personal data are included in this report.
