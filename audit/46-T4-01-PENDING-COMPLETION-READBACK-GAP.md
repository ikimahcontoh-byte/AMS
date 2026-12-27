# T4-01 Follow-up — Pending Completion Recovery Is Not Yet Verifiable

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review`  
**Scope:** static review of `Code.gs::selesaikanPendingTransaksiT4_(ss, intent)` and its callers.  
**Mode:** documentation-only. No payment mutation source, Sheets, Properties, Cache, Drive, queue, or deployment changes.

## Finding T4-RV-01 — HIGH: pending completion can delete its recovery marker without proving every required target

### Source-proven behavior

The current completion helper:

1. Finds the history row by transaction number and throws if no history row is found.
2. Treats the payment mirror as optional: if the `PEMBAYARAN` sheet is missing, it skips that target; if the sheet exists but no matching row is found, the loop ends without error.
3. Updates customer balance/status when `intent.customerFound` is true and updates the first matching meter row when one exists; a missing meter match is not treated as an error.
4. Calls `sinkronkanBarisArsipTransaksi_` for closed-period operations but does not inspect or verify its return value in this helper.
5. Updates the history row and note, calls `SpreadsheetApp.flush()`, then writes the revision cache marker (best effort) and deletes the pending ScriptProperties marker.
6. Does not read back and compare every written target against the persisted intent before deleting the pending marker.

### Why this matters

A pending marker is the remaining recovery evidence for a multi-target operation. Deleting it after only a flush, while a required mirror/archive/meter target may have been skipped or not verified, can make a partially completed revision/cancellation appear finished. A flush is not proof that all intended rows were uniquely found and durably match the prepared plan.

This is distinct from duplicate operation identity. Even after an operation ID/fingerprint is introduced, the lifecycle cannot safely transition to COMMITTED until the complete prepared write set has unique targets and exact read-back verification.

## Required design before T4 integration

- Prepared plan must classify each target as required or optional before the first side effect.
- Required targets must resolve to exactly one row; zero or multiple matches must stop in MANUAL_REVIEW.
- Archive helper outcomes must be explicit and checked; no implicit success from a void/ignored return.
- Each written target must be read back and compared against the exact absolute target stored in the prepared plan.
- Pending/journal recovery evidence must remain until all required targets verify and the lifecycle transition is itself persisted and verified.
- A retry must resume the same immutable plan, not recalculate from changed customer/payment/archive state.
- Fault injection must cover failure before/after each target write and before/after marker transition.

## Scope and safety decision

Do not patch this helper in isolation. Its safe correction depends on the operation journal contract, target classification, stable operation identity, and all entry points (browser, offline replay, menu, approval, internal callers). A local patch could alter legacy revision/cancellation behavior without providing complete idempotency.

## Validation status

| Gate | Status |
|---|---|
| Current source path reviewed | COMPLETED |
| Required-target/read-back gap identified | COMPLETED |
| Application source changed | NO |
| TypeScript/GAS runtime tests | NOT RUN |
| Fault injection / disposable Sheets | NOT RUN |
| T4-01 mutation integration | BLOCKED |

**Conclusion:** current pending completion is a recovery aid, not a verified transaction journal. T4-01 remains OPEN. Keep payment revision/cancellation integration blocked until the shared operation coordinator and immutable prepared-plan lifecycle are designed and tested across every entry point.
