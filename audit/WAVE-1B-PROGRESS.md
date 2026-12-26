# Wave 1B — Progress Report

- Repository: `ikimahcontoh-byte/AMS`
- Branch: `staging/wave1b-transaction-safety`
- Base: `main`
- Status: **IN PROGRESS — NOT READY TO MERGE**
- Scope: T7-01, T4-01, T3-02
- Production code, production Sheets, and production deployment: **untouched**

## Implemented in this branch

### T7-01 — Read-only transaction consistency diagnostics

File: `Code.gs`

- Added a spreadsheet menu action: **Diagnostik Konsistensi Transaksi**.
- Compares transaction IDs and key financial fields between `PEMBAYARAN` and `RIWAYAT PEMBAYARAN`.
- Reports duplicate IDs, missing mirror rows, and mismatched customer/payment/balance/status/total fields.
- Excludes internal revision-only rows (`REVISI METER`, `REVISI PEMBAYARAN`) from the mirror expectation.
- Uses a ScriptLock while taking the read-only snapshot.
- Logs up to 100 details per category in Apps Script execution logs.
- **No automatic repair, no sheet/schema change, and no data mutation.** `RIWAYAT PEMBAYARAN` remains the application source of truth.

### T3-02 — Delay old-photo cleanup until master writes are flushed

File: `Api.gs`

- The current source already builds customer and meter replacement rows, including photo uploads, before clearing the live master sheets.
- Added an explicit `SpreadsheetApp.flush()` after writing the replacement meter rows and before moving obsolete Drive photos to Trash.
- If the replacement write/flush throws, execution does not reach old-photo cleanup.

## T4-01 — Not marked complete

The current baseline already writes the revised payment mirror/customer/meter/archive state before the final RIWAYAT idempotency marker/cache, and marks a cancellation as `DIBATALKAN` only after the dependent updates. This ordering is retained.

A remaining recovery gap exists if execution fails after a customer balance has been changed but before the final RIWAYAT marker is committed: retrying can still apply the balance delta again. Cancellation currently has no client action ID. A correct fix needs a durable, deterministic recovery intent and protection against later transactions overtaking a pending recovery. A superficial cache flag or moving the marker earlier would risk hiding incomplete writes, so no unsafe workaround was added.

## Verification status

- Repository diff checked: branch is 2 commits ahead of `main`, 0 commits behind.
- No production files, Sheets, Apps Script deployment, or Cloudflare deployment were changed.
- `tsc`, Vitest, Vite build, GAS syntax validation, and live staging menu execution: **NOT RUN in this environment**.
- Runtime test still required on the staging spreadsheet. Run the new menu action and inspect Apps Script execution logs before using its results for any manual repair.
- Do not merge until T4-01 recovery design is completed and the full test/runtime checklist passes.

## Changed application files

- `Code.gs`
- `Api.gs`


## T4-01 — Re-check against current source (26 Dec 2026)

The detailed audit report's cited line ordering is stale relative to the current `main` source: the current `revisiPembayaranApi` already writes `PEMBAYARAN`, `DATA PELANGGAN`, `INPUT METER`, and archive mirrors before the final `RIWAYAT PEMBAYARAN` update, then flushes, then writes the 6-hour cache marker. The current `batalkanPembayaran` also updates the payment mirror, customer balance, meter status, and archive before setting `RIWAYAT PEMBAYARAN` to `DIBATALKAN` and flushing. These order changes are already present in the branch baseline and were not newly introduced by this PR.

However, a hard execution interruption after a balance write but before the final RIWAYAT marker can still leave a partial operation. A later retry may recalculate from the already-mutated balance and apply the delta again. Cancellation has no durable operation-intent record. This residual recovery risk is **still open**; T4-01 is not complete.

A safe fix needs a durable pending intent with absolute target values plus a fail-closed guard so another payment for the same customer cannot overtake recovery. A simple reordering, cache-only marker, or early `DIBATALKAN` marker is not sufficient. No such mechanism has been added yet because it needs dedicated fault-injection/runtime verification on the staging spreadsheet.

### Revised Wave 1B status

- T7-01: code added; staging runtime execution and result review pending.
- T3-02: flush-before-old-photo-cleanup added; staging runtime failure-path test pending.
- T4-01: open; current source already contains the audit's basic write-order recommendation, but durable recovery from interruption remains unresolved.


## T4-01 — Durable recovery implementation added (26 Dec 2026)

Files: `Code.gs`, `Api.gs`

- Before revisi/batal writes begin, the backend stores a durable intent in Script Properties, keyed by a SHA-256 digest of the transaction ID.
- The intent contains absolute target values (including the target customer balance/status), so replay writes the same target rather than applying the balance delta again.
- Recovery replays the payment mirror, customer balance/status, current meter status, and closed-period archive mirror, then writes the final RIWAYAT marker and flushes. The pending property is deleted only after the flush succeeds.
- Repeating the same revision request ID or retrying the same cancellation transaction resumes the pending intent.
- New payments, other revisions/cancellations for the same customer, customer edits/deletion, master sync, and full reset are blocked while a pending recovery exists. This prevents later operations from overtaking a partial transaction.
- No new Google Sheets tab, columns, or billing formula was introduced.

### Remaining T4-01 verification

The recovery design is now implemented in code, but it is **not yet runtime-verified**. It must be fault-injected on the staging spreadsheet at multiple interruption points (after payment mirror write, after customer balance write, after meter/archive write, and after final RIWAYAT write) and replayed with the same request. Verify the customer balance changes exactly once and that the pending Script Property is cleared only after all writes/flush complete. Also test that a different payment/master edit is rejected while pending.

## Latest static verification

- `new Function(Code.gs)`: PASS (V8 syntax parse).
- `new Function(Api.gs)`: PASS (V8 syntax parse).
- GitHub Actions CI for the current branch head: queued/in progress at last check; result not yet available.
- TypeScript/Vitest/build and live GAS runtime/fault-injection: still pending.


## CI update

- GitHub Actions **CI run #52** for code commit `b4159830c639f8768273ee41eac94ccec735d1a3`: **SUCCESS**.
- Completed steps: dependency install, security audit, TypeScript type-check, unit tests, and production build.
- The only commit after that CI head is this progress-document update; no application code changed after the tested code commit.
- GAS runtime/fault-injection is not covered by this CI workflow.

## T3-02 source-baseline clarification

Re-reading the current `main` implementation confirms it already builds `cRows` and all `mRows` (including Drive photo uploads) before clearing the live customer/meter ranges. The new Wave 1B change adds an explicit flush after the new meter rows are written and before old-photo cleanup. The remaining acceptance check is staging runtime/failure-path verification.
