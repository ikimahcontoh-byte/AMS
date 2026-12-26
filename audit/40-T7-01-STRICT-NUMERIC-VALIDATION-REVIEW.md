# T7-01 Reconciliation Diagnostic — Strict Numeric Validation Review

**Date:** 27 December 2026  
**Scope:** `Code.gs::diagnostikKonsistensiTransaksi_()`  
**Mode:** source-only review; diagnostic remains read-only.

## Finding T7-RV-01 — MEDIUM: coercion and rounding could hide invalid financial values

The prior helper used `Number(value)` followed by `Math.round`. This treated `null`, empty strings, and whitespace-only strings as zero, and rounded fractional values to whole currency units. Consequently, malformed or fractional sheet data could compare equal to a valid counterpart after coercion/rounding, weakening the reconciliation result.

## Correction

The amount normalizer now:
- Rejects null, undefined, empty, and whitespace-only values as invalid (`NaN`).
- Rejects booleans.
- Accepts only finite whole-number values (including numeric strings that parse to whole numbers).
- Does not round or otherwise repair source values.

The existing comparison code treats invalid normalized values as mismatches because `NaN` does not compare equal to a valid amount or another `NaN`. The diagnostic does not write or repair any sheet data.

## Remaining T7 limitations

1. It compares a bounded set of fields, not the full transaction lifecycle or every payment write target.
2. Duplicate transaction IDs are reported, but pairwise comparison is intentionally skipped for ambiguous duplicate groups.
3. Result details are capped at 100 items per category. The aggregate `truncated` flag is conservative and may be true even if no single category exceeds 100.
4. It does not reconcile customer balance, meter status, archive rows, approval request state, pending ScriptProperties markers, or the proposed TXN_JOURNAL.
5. It is a diagnostic snapshot under ScriptLock, not a repair tool and not a substitute for T4 recovery.
6. No live GAS invocation or sheet-level read-only observation has been performed in this review.

## Validation status

| Check | Status |
|---|---|
| Source review of amount coercion | COMPLETED |
| Strict integer-only amount normalization | COMMITTED |
| Read-only behavior in inspected function | SOURCE CONFIRMED |
| GAS syntax/runtime execution | NOT RUN |
| Disposable-sheet test with blank/fractional/corrupt values | NOT RUN |
| Real staging/production sheet access | NOT PERFORMED |

**Conclusion:** T7's numeric comparison is less permissive and less likely to hide invalid financial values. T7 remains a bounded diagnostic and is not certified as complete reconciliation.
