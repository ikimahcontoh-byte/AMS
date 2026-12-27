# T7-01 Follow-up — Strict Decimal and Safe-Integer Amount Parsing

**Date:** 27 December 2026  
**Scope:** `Code.gs::diagnostikKonsistensiTransaksi_()`  
**Mode:** source-only hardening; read-only diagnostic.

## Finding T7-RV-03 — MEDIUM: generic Number coercion accepted non-canonical numeric strings

After blank/null/fraction rejection, the amount helper still used generic `Number(value)`. That accepts forms such as hexadecimal and exponent notation, and can represent integers beyond JavaScript's exact-safe-integer range imprecisely. Those encodings are not appropriate for a strict financial mirror comparison.

## Correction

- Numeric sheet values must be finite whole numbers within the JavaScript safe-integer range.
- Text values must match plain base-10 integer syntax (optional leading minus, no plus sign, exponent, hexadecimal, separators, or surrounding non-whitespace characters).
- Empty, whitespace-only, boolean, object, fractional, non-finite, and unsafe-integer values are rejected as invalid.
- No rounding, coercive fallback, or repair is performed.

This is intentionally strict. If staging data contains formatted numeric strings such as currency separators, those rows will be reported for manual review rather than silently normalized.

## Validation status

| Check | Status |
|---|---|
| Source review of coercion behavior | COMPLETED |
| Strict decimal / safe-integer parsing committed | COMMITTED |
| Unit tests / GAS runtime | NOT RUN |
| Disposable-sheet tests for hex, exponent, unsafe integer | NOT RUN |
| Full lifecycle reconciliation | NOT PROVIDED |

**Conclusion:** The diagnostic no longer treats generic JavaScript numeric coercions as canonical financial values. T7 remains a bounded read-only diagnostic and is not certified complete.
