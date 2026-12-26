# Independent Source Review — T3-02 Replace-Master Recovery Follow-up

**Date:** 27 December 2026  
**Scope:** current PR #16 source, limited to replace-master photo ownership and rollback boundaries.  
**Mode:** source review; no Apps Script execution and no live resource access.

## Findings and corrections

### T3-RV-01 — HIGH: rollback could trash a caller-supplied existing photo reference

The replace-master preparation loop previously inferred that any resulting photo reference absent from the old INPUT METER map was newly uploaded by the current request. That inference was not valid: `buildInputMeterSyncRow_` can also pass through an existing `drive:` reference or HTTP(S) URL supplied in the payload. On a later write/read-back failure, the rollback cleanup could pass that reference to `hapusFotoMeterDrive_`. The helper checks that a file is inside the staging photo tree, but that check does not prove the current request created it. An unrelated existing file inside that tree could therefore be trashed.

**Correction committed:** `buildInputMeterSyncRow_` now accepts an optional request-local tracker and appends only the URL returned by `simpanFotoMeterKeDrive` when it processes a data-image payload. Replace-master rollback cleanup uses that tracker. It no longer infers ownership from a URL or from absence in the old reference map. The append-missing caller retains its previous behavior.

### T3-RV-02 — MEDIUM: LINK FOTO header mutation was outside the rollback snapshot

The blank LINK FOTO header was initialized before the replace-master snapshot. A failed replacement could therefore leave a header value/style change behind even when customer/meter/settings data was restored.

**Correction committed:** append-missing retains its previous early header initialization. Replace-master now writes the header value only after the snapshot and inside the rollback-protected try block. Cosmetic styling is deferred until after successful data read-back and is best-effort; a failed replacement restores the prior header value through the INPUT METER snapshot.

### T3-RV-03 — MEDIUM: SETTING rollback verification omitted number formats

Rollback restored SETTING B1:B7 values, formulas, and number formats, but its verification loop checked only values and formulas.

**Correction committed:** the verification loop now also compares restored number formats for all seven setting cells.

## Remaining limits

- These are source-level corrections only. No GAS runtime, disposable-sheet test, injected write failure, or Android test was run.
- Request-local rollback is not crash-safe or ACID. A process termination between writes and rollback can still leave partial state.
- T3 snapshots only the targeted values/formulas/number formats; it is not a complete snapshot of every Sheets property, note, validation, or external side effect.
- Best-effort photo cleanup after a verified replacement can still leave orphaned files if Drive operations fail. That is preferable to deleting files whose request ownership is unproven.
- The wider T4 journal/recovery architecture remains required; these corrections do not close T4-01.

## Validation status

| Check | Status |
|---|---|
| Source call-site review | COMPLETED |
| Request-created photo ownership tracking | SOURCE CORRECTED |
| Header rollback boundary | SOURCE CORRECTED |
| SETTING number-format rollback verification | SOURCE CORRECTED |
| GAS syntax/runtime | NOT RUN |
| Fault injection against disposable spreadsheet | NOT RUN |
| Production/staging Sheets or Drive mutation | NOT PERFORMED |

**Conclusion:** two rollback-scope issues and one verification gap were found and corrected in the PR branch. T3-02 is better guarded at source level but is not runtime-verified or certified crash-safe.
