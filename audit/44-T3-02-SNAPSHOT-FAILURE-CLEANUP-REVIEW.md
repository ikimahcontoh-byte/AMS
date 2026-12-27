# T3-02 Follow-up — Snapshot Acquisition Failure Cleanup

**Date:** 27 December 2026  
**Scope:** `Api.gs::sinkronkanSemuaDataDariApp()`, replace-master path  
**Mode:** source-only correction; no staging or production resources accessed.

## Finding T3-RV-04 — MEDIUM: snapshot acquisition could fail after new Drive photos were uploaded

The replace-master path prepares meter rows (which may upload new photo files) before taking the rollback snapshots. Snapshot reads were outside the protected write/rollback `try`. If a Sheets read failed while acquiring the snapshots, the function would abort before changing sheet data but could leave request-owned newly uploaded photos orphaned.

## Correction

- Snapshot acquisition is now guarded separately before any target sheet mutation.
- On snapshot failure, the function returns `MASTER_REPLACEMENT_SNAPSHOT_FAILED` with `recovery: NOT_STARTED`.
- It attempts cleanup only for references recorded as newly uploaded by this request.
- Cleanup failures are logged; the pre-created sanitized Drive backup is retained.
- No old photo or caller-supplied photo reference is deleted by this path.

## Validation status

| Check | Status |
|---|---|
| Source ordering reviewed | COMPLETED |
| Snapshot failure guard added | COMMITTED |
| Api.gs JavaScript syntax parse | PASS (local parser) |
| GAS runtime / forced snapshot failure | NOT RUN |
| Disposable Drive cleanup verification | NOT RUN |

**Residual:** cleanup is best effort. If Drive deletion fails, newly uploaded files may remain orphaned; the function reports that snapshot acquisition failed and does not begin sheet replacement.
