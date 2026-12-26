# Staging GAS Drive Isolation Hardening

Status: implementation patch on an isolated branch. **Not deployed and not runtime-tested.**

Baseline: `main` at `0be35f6a7748eb91caff4ea6c3f56240ca631ecf`.

## Scope

- Add `StagingConfig.gs` with fail-closed staging identity and Drive-boundary checks.
- Require the active bound spreadsheet ID to match `AMS_EXPECTED_SPREADSHEET_ID`.
- Require the spreadsheet to be directly inside the configured staging root Drive folder.
- Require photo, backup, and snapshot folders to be separate direct children of that root.
- Restrict API POST requests (including login) and ping to the configured staging environment.
- Hide the normal spreadsheet menu unless staging identity checks pass, and guard every normal menu action (including reset/setup, reconciliation, period close, and migration).
- Store meter photos only under the configured photo folder; reject deletion of files outside that folder tree.
- Create reset, master-replacement, and migration backups only inside the configured backup folder.
- Restrict backup cleanup to that configured backup folder. The global Drive search fallback is removed.

No changes are intended to billing calculations, business sheet columns, authentication rules, payment processing, offline queue semantics, or transaction journaling.

## Required Google resources (must be created manually in a separate staging Google account)

Create a dedicated Drive root folder, for example `AMS-STAGING`. Place the new staging spreadsheet directly inside that root folder. Inside the root create three folders:

- `FOTO METER AIR` — photo folder
- `BACKUP AIR` — backup folder
- `SNAPSHOT AIR` — reserved snapshot folder

Do not reuse the production spreadsheet, production Drive folders, or production Google account. Record the IDs of the spreadsheet and four folders.

## Apps Script setup

1. Create a new **container-bound Apps Script project** from the staging spreadsheet.
2. Copy all five files from this patch into that project: `Api.gs`, `Code.gs`, `Setup.gs`, `Migrasi.gs`, and `StagingConfig.gs`. Replace the generated `Code.gs` only after confirming this is the new staging project.
3. In Apps Script **Project Settings → Script Properties**, add all properties below:

| Property | Value |
|---|---|
| `AMS_ENVIRONMENT` | `STAGING` |
| `AMS_ENVIRONMENT_ID` | `AMS-STAGING-WAVE1B` |
| `AMS_EXPECTED_SPREADSHEET_ID` | ID of the staging spreadsheet |
| `AMS_DRIVE_ROOT_FOLDER_ID` | ID of `AMS-STAGING` |
| `AMS_PHOTO_FOLDER_ID` | ID of `FOTO METER AIR` |
| `AMS_BACKUP_FOLDER_ID` | ID of `BACKUP AIR` |
| `AMS_SNAPSHOT_FOLDER_ID` | ID of `SNAPSHOT AIR` |

4. Confirm the spreadsheet is directly inside the configured root folder and the three distinct photo/backup/snapshot folders are direct children of that root.
5. Run the normal non-destructive initial sheet setup function only after reviewing the staging spreadsheet is blank. Do **not** run total reset or migration as a bootstrap step.
6. Before deployment, run the static checks and the manual isolation tests below. Do not deploy until they pass.

## Expected fail-closed behavior

- Missing Script Property: request/backup/photo operation is blocked.
- Environment other than `STAGING`: request is blocked.
- Active spreadsheet ID mismatch: request is blocked.
- Spreadsheet outside the configured root: request is blocked.
- Photo/backup/snapshot folder outside the configured root, not a direct child, or sharing an ID with another configured folder: request is blocked.
- Photo deletion target outside the configured photo folder tree: deletion is refused.
- Backup creation failure: the calling reset/import/migration path must abort before its business mutation.

## Required manual tests before any deployment

1. Valid staging configuration: `GET ?action=ping` returns `environment=STAGING` and the expected environment ID.
2. Remove one required property: ping and POST fail closed.
3. Change expected spreadsheet ID: ping and POST fail closed.
4. Point one child folder ID outside the staging root: ping and POST fail closed.
5. Upload a test meter photo: it appears only inside the configured photo folder tree.
6. Attempt photo deletion using a file ID from outside the photo folder: the file remains untouched.
7. Create a test backup: it appears only inside the configured backup folder.
8. Populate a similarly named `BACKUP_AIR_...` file outside the backup folder: cleanup must not touch it.
9. Verify reset and migration backup failures abort before data mutation.
10. Confirm the production spreadsheet and production Drive remain unchanged.

## Important limitations

- This repository currently has no staging Apps Script project, spreadsheet, Drive folders, or deployment. Therefore no Google-side runtime test was possible.
- This patch does **not** implement TXN_JOURNAL, operation fingerprints, payment idempotency, recovery, or Wave 1B payment/master-data atomicity. Audit #25/#27 readiness blockers remain.
- The snapshot folder is reserved and validated, but no snapshot writer is implemented here.
- The code requires the spreadsheet to be directly inside the root folder. If the intended staging layout differs, change the layout deliberately and review the boundary logic before use.
- Do not transfer these staging-only guards to production unchanged. Production requires its own explicit environment design and review.
