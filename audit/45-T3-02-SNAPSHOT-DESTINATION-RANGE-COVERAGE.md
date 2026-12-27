# T3-02 Follow-up — Snapshot Destination-Range Coverage

**Date:** 27 December 2026  
**Scope:** replace-master rollback snapshot coverage in `Api.gs`  
**Mode:** source-only correction.

## Finding T3-RV-05 — MEDIUM: snapshot did not cover all destination rows

The replace-master writer applies text number formats to destination ID columns before writing rows. The prior snapshot extent was based only on each sheet's previous `getLastRow()`. When incoming customer or meter data extended beyond that row, rollback cleared the new destination rows but restored formatting only within the old snapshot extent. Newly touched rows could therefore retain a formatting mutation after an otherwise verified rollback.

## Correction

Snapshot row counts now include both:
- the prior content extent; and
- the complete incoming destination extent (header row plus incoming rows).

This allows rollback to restore values, formulas, and number formats across every row the replacement path may touch in the customer and meter data ranges. Existing clear/restore/readback behavior remains unchanged.

## Validation status

| Check | Status |
|---|---|
| Write-set vs snapshot extent comparison | COMPLETED |
| Snapshot extents widened | COMMITTED |
| Api.gs / Code.gs JavaScript syntax parse | PENDING |
| Apps Script runtime / injected failure verification | NOT RUN |
| Disposable Sheet metadata comparison | NOT RUN |

**Residual:** snapshot remains limited to the explicit customer (5 columns), meter (11 columns), and settings B1:B7 ranges. It does not make the operation ACID or protect against abrupt termination between writes.
