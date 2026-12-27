# Audit #71 — Setup Helpers, Force-Reset Surface, and Emergency Admin Reset Boundary

**Date:** 27 December 2026  
**Repository/ref reviewed:** `ikimahcontoh-byte/AMS` / `work/wave1b-hardening-review`  
**PR:** #16 — Draft, open, unmerged  
**Scope:** Strict read-only source review. No source/runtime/resource changes.

## Executive result

The source review confirms that the staging guard currently protects the intended menu wrappers, but does not protect the lower-level global setup functions or the emergency password-reset function when invoked directly from the Apps Script editor.

This is not merely a theoretical helper concern: every `setupSheet*` function is a top-level Apps Script function, accepts a `forceReset` argument, and performs sheet writes. `forceReset === true` can clear target sheets. The common setup wrapper passes `false`; the destructive total-reset wrapper passes `true` to the internal setup orchestrator.

**Disposition:** source patch remains blocked. Before any code change or GAS runtime test, the actual Apps Script project/deployment identity and staging spreadsheet/Drive resource IDs must be verified independently. A repository branch is not proof that the active GAS project runs this source.

## 1. Setup entry points and caller map

### Intended orchestration

- `setupSemuaSheet()` first calls `requireStagingMenuAction_()`, takes ScriptLock, then calls `setupSemuaSheetInternal_(false)`.
- `setupSemuaSheetInternal_(forceReset)` obtains `SpreadsheetApp.getActiveSpreadsheet()` and invokes ten setup helpers with the same `isForce` flag:
  1. `setupSheetSetting`
  2. `setupSheetDataPelanggan`
  3. `setupSheetInputMeter`
  4. `setupSheetPembayaran`
  5. `setupSheetRiwayatPembayaran`
  6. `setupSheetLaporan`
  7. `setupSheetDashboard`
  8. `setupSheetUsers`
  9. `setupSheetAuditLog`
  10. `setupSheetPengajuanRevisi`
- With `forceReset === true`, the orchestrator additionally scans archive tabs, deletes matching archive sheets, and attempts to delete their meter-photo Drive files.
- `resetTotalDenganKonfirmasi()` has a staging menu guard and a ScriptLock; after the exact destructive confirmation phrase and a successful backup, it calls `setupSemuaSheetInternal_(true)`. It then clears caches/increments data version and writes an audit record.

### Global helper surface

All ten `setupSheet*` functions are top-level/global functions. The source repository contains no other direct call sites for the individual setup helpers beyond the orchestrator, except:
- `ensureAuditLogSheet_(ss)` calls `setupSheetAuditLog(targetSs, false)` when AUDIT_LOG is absent.
- `bukaAtauSetupSheetUsers()` (itself guarded by `requireStagingMenuAction_()`) calls `setupSheetUsers(ss)` when USERS is absent.

Several setup helpers and `getOrCreateSheet(ss, sheetName)` fall back to `SpreadsheetApp.getActiveSpreadsheet()` if `ss` is absent. Therefore, editor execution can operate on the active spreadsheet without going through the guarded wrapper. A supplied `ss` argument is not itself validated against the configured staging spreadsheet.

### Per-helper destructive behavior

Each helper obtains or creates its named sheet through `getOrCreateSheet`, then writes formats/column widths/frozen rows/protections and may create missing columns/rows. When `forceReset === true`, or when the sheet is considered empty (`getLastRow() <= 1`), the helper uses `sheet.clear()` and rewrites the initial content/header. The relevant sheet targets are:

| Global function | Sheet | Source-proven write surface |
|---|---|---|
| `setupSheetSetting` | SETTING | Clear/reinitialize setting rows; write default tariff/configuration values; formats/widths. |
| `setupSheetDataPelanggan` | DATA PELANGGAN | Clear/reinitialize headers/default structure when forced or empty; formatting/widths. |
| `setupSheetInputMeter` | INPUT METER | Clear/reinitialize headers/default structure when forced or empty; formatting/widths. |
| `setupSheetPembayaran` | PEMBAYARAN | Clear/reinitialize headers/default structure when forced or empty; formatting/widths. |
| `setupSheetRiwayatPembayaran` | RIWAYAT PEMBAYARAN | Clear/reinitialize headers/default structure when forced or empty; formatting/widths. |
| `setupSheetLaporan` | LAPORAN | Clear/reinitialize structure when forced or empty; formulas/layout and formatting are written. |
| `setupSheetDashboard` | DASHBOARD | Clear/reinitialize dashboard structure when forced or empty; formulas/layout and formatting are written. |
| `setupSheetUsers` | USERS | Clear/reinitialize user header when forced or empty; formatting/protection changes. |
| `setupSheetAuditLog` | AUDIT_LOG | Clear/reinitialize audit header when forced or empty; may insert columns; formatting. |
| `setupSheetPengajuanRevisi` | PENGAJUAN_REVISI | Clear/reinitialize request header when forced or empty; may insert columns; formatting. |

The helper parameter `forceReset` is not protected by an internal staging assertion or confirmation. Apps Script global functions are editor-executable regardless of whether their names end in an underscore. Therefore a direct invocation with `true` can bypass the guarded orchestrator and invoke a destructive sheet reset. This is a source-level capability finding; it does not prove anyone has executed it.

### Resource identity gap

The orchestrator uses the active spreadsheet. Helpers may accept a Spreadsheet object, but no helper validates that its ID matches `AMS_EXPECTED_SPREADSHEET_ID`. A guard that checks only the active spreadsheet would not be sufficient when a helper is passed a different explicit Spreadsheet object.

Any eventual guard design must validate the **actual target spreadsheet argument** (or explicitly reject non-active targets), and must do so before creating sheets, clearing cells, inserting columns, formatting, or changing protections. It must not rely solely on the menu wrapper.

## 2. Emergency admin password reset

### Source behavior

`Api.gs::resetPasswordAdminDarurat(usernameInput, passwordBaruInput)` is a top-level function explicitly documented for manual Apps Script editor use. It:
1. Validates username/password policy.
2. Takes ScriptLock.
3. Uses the active spreadsheet and `ensureUsersSheet(ss)`.
4. Finds the named user and checks the normalized role is admin.
5. Writes a new password hash to USERS column C and flushes.
6. Revokes sessions and clears activity/role/login-failure/reset-failure cache entries.
7. Writes an audit entry through `tulisAudit_`.

There is no call to `assertStagingEnvironment_()` or `requireStagingMenuAction_()` before these operations. It can therefore mutate whichever active spreadsheet is attached to the executing Apps Script project. The function does not accept an explicit spreadsheet argument and does not validate the active spreadsheet ID itself.

`jalankanResetAdminDarurat()` is also global and simply calls the reset function with empty arguments. In the current source it returns validation failure and does not reset a password; it is not an effective staging safety boundary.

No references from menu/HTML/API dispatch were found in the reviewed repository source. That does not establish absence of Apps Script triggers or external/manual invocations.

## 3. Operational reset paths are distinct

Do not conflate these three operations:

- **Setup normal:** guarded `setupSemuaSheet()`, ScriptLock, invokes individual helpers with `false`.
- **Total setup reset:** guarded `resetTotalDenganKonfirmasi()`, user confirmation, ScriptLock, creates backup, invokes setup orchestrator with `true`, deletes archive sheets/photos, and refreshes cache/version state.
- **Web reset-all-data:** API route requires admin authentication and calls `resetAllDataApi_`; that function verifies the admin password, checks pending T4 recovery, creates a staging backup, and calls `resetSemuaDataOperasional_(ss)`. That helper clears operational rows, report static cells, and archive sheets/photos; it does not call the setup orchestrator.

The API reset route is protected at the doPost/authentication path, but the internal helper `resetSemuaDataOperasional_(ss)` has an active-spreadsheet fallback and no intrinsic staging assertion. It should remain internal to the authenticated reset workflow; future guard placement must avoid breaking the API's existing lock/guard ordering.

## 4. Candidate source allowlist — not yet authorized for implementation

The following is a proposed **minimum review allowlist**, not permission to edit. No source patch is made in this audit.

| File | Candidate function(s) | Potentially permitted change | Required design condition |
|---|---|---|---|
| `StagingConfig.gs` | staging assertion helpers | Add/adjust a target-Spreadsheet validator only if current helper cannot validate explicit targets | Must be read-only, lock-free, compare actual target ID to configured expected ID, and fail closed. |
| `Setup.gs` | ten `setupSheet*` globals; `getOrCreateSheet`; `setupSemuaSheetInternal_`; `resetTotalDenganKonfirmasi` | Add a first-operation target guard to every externally callable setup helper, and prevent unsafe force-reset direct invocation | Guard must validate the actual `ss` target; no accidental nested lock; preserve intended internal orchestration. |
| `Api.gs` | `resetPasswordAdminDarurat`; optional removal/disablement of empty runner | Guard active spreadsheet before USERS/cache/session/audit mutations; remove misleading empty runner only if separately approved | Keep emergency recovery path usable only in a verified staging project; do not put secrets in source. |
| `Code.gs` | `resetSemuaDataOperasional_` only if final call graph proves a safe internal target guard is required | Validate the passed target spreadsheet and disallow active-spreadsheet fallback for privileged destructive use | Must preserve authenticated reset-all flow and avoid lock reentrancy. |

**Not in the allowlist:** payment functions, T4 journal/recovery, spreadsheet schema redesign, billing formulas/calculation, offline queue/IndexedDB, auth/session redesign, Drive folder provisioning, production resources, frontend, and unrelated API routes.

## 5. Required evidence before implementation or mutative tests

1. Confirm the exact Apps Script project ID and deployed version/source correspondence for the staging project.
2. Confirm the active spreadsheet ID equals the intended staging spreadsheet ID and the Script Property `AMS_EXPECTED_SPREADSHEET_ID`.
3. Confirm configured `AMS_ENVIRONMENT`, `AMS_ENVIRONMENT_ID`, root/photo/backup/snapshot Drive folder IDs and parent relationships in the actual staging project.
4. Inspect Apps Script Triggers UI and identify installable triggers/owners; repository source cannot enumerate these.
5. Confirm the staging Apps Script project is not bound to the production spreadsheet and has no production Drive folder IDs.
6. Only then design a disposable staging test plan for direct execution of each global setup helper, `forceReset=true` rejection, emergency reset rejection outside staging, and intended guarded wrapper behavior.

No Apps Script function was executed. No Script Properties, Cache, Spreadsheet, Drive, deployment, trigger, or Cloudflare resource was read or changed through runtime access in this audit.

## 6. Validation and limits

- Evidence is source-only from the named branch.
- No Apps Script runtime, V8 Apps Script execution, staging spreadsheet, Drive, trigger UI, or deployment inspection was performed.
- No test result is claimed.
- This document does not establish which source version is currently deployed.
- PR #16 must remain Draft/open/unmerged; no merge or deployment is authorized.

## Final disposition

**HIGH — direct-run setup helper bypass:** individual global setup helpers lack target validation and accept a destructive `forceReset` argument.  
**HIGH — emergency admin reset bypass:** password reset mutates USERS/session/cache/audit using active spreadsheet without internal staging guard.  
**MEDIUM-HIGH — reset helper target fallback:** `resetSemuaDataOperasional_` defaults to active spreadsheet; its present API caller is authenticated, but helper-level target validation is absent.  
**BLOCKED — implementation:** wait for actual staging Apps Script project and resource identity evidence.