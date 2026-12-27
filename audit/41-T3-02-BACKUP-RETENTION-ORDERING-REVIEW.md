# T3-02 Independent Follow-up — Backup Retention Ordering

**Date:** 27 December 2026  
**Scope:** `Api.gs::sinkronkanSemuaDataDariApp()`, replace-master backup lifecycle  
**Mode:** source-only review.

## Finding T3-RV-04 — MEDIUM: old backup retention cleanup ran before replacement success

The flow created a fresh Drive backup, then immediately ran `bersihkanBackupDriveLama_`, and only afterward began the replace-master sheet writes. If the replacement subsequently failed and rolled back, the retention pass may already have moved older backups to Trash. That is an avoidable loss of recovery points on a failed replacement.

## Correction

The retention cleanup call is now deferred until after the replacement's sheet read-back succeeds. Cleanup remains best-effort and logs failures without undoing a verified replacement.

This preserves existing backups if the replacement write or rollback fails. The newly created pre-change backup remains the recovery point for the operation.

## Boundaries and remaining risks

- This is ordering hardening, not an ACID transaction or crash-safe journal.
- Backup creation still occurs before sheet writes and can leave an extra backup if a later write fails; this is intentional and safer than losing a recovery point.
- Drive retention cleanup is still an external side effect after successful data verification; failure can leave excess backups but must not reverse the committed sheet replacement.
- The snapshot/rollback still covers targeted values, formulas, and number formats only; it does not snapshot every Sheets property or arbitrary external side effect.
- No Drive or Spreadsheet runtime operation was performed during this review.

## Validation

| Check | Status |
|---|---|
| Source ordering review | COMPLETED |
| Retention cleanup moved after successful read-back | COMMITTED |
| Syntax check / build / tests | NOT RUN |
| GAS runtime / fault injection | NOT RUN |
| Disposable staging Sheet and Drive verification | NOT RUN |

**Conclusion:** A failed replace-master attempt no longer triggers the old-backup retention pass before the replacement outcome is known. T3 remains pending real GAS fault-injection and disposable-resource verification.
