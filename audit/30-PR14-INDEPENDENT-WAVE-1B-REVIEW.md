# PR #14 Independent Review — Wave 1B Baseline Risks

**Repository:** `ikimahcontoh-byte/AMS`  
**PR reviewed:** #14 — `staging/wave1b-transaction-safety` → `main`  
**Review basis:** current PR metadata, changed-file list, patch, and source ranges from PR #14 head.  
**Status:** static source review; no GAS runtime, spreadsheet, Drive, or deployment access used.

## 1. Executive verdict

**PR #14 is not ready to merge. Keep Draft.** The branch is a useful Wave 1B baseline and CI evidence exists, but its T4-01 ScriptProperties recovery-intent mechanism is an intermediate safeguard, not transaction-safe recovery. It lacks the read-back and complete-target verification required before deleting the pending marker. T7-01 is useful as a read-only diagnostic but its current comparisons can normalize invalid amounts into apparently equal values and cover only a subset of transaction consistency.

PR #16 is based on PR #14's staging branch, so these inherited risks remain relevant to PR #16 unless explicitly corrected or gated.

## 2. PR state and validation evidence

- PR #14 is Open, Draft, and unmerged; base `main`, head `staging/wave1b-transaction-safety`.
- PR #14 reports 16 commits and four changed files: `Api.gs`, `Code.gs`, `audit/WAVE-1B-PROGRESS.md`, and `audit/WAVE-1B-STAGING-DEPLOY-RUNBOOK.md`.
- Its description records CI run #52 as successful for code commit `b4159830c639f8768273ee41eac94ccec735d1a3`; later changes are described as documentation-only.
- No GAS runtime/fault-injection, real staging spreadsheet verification, Android test, or deployment was evidenced by the PR.
- PR #16 uses PR #14's head branch as its base. PR #16 therefore layers changes over, rather than replaces, PR #14.

## 3. Findings

### P14-T4-01 — Pending marker can be deleted without proving every target was applied
**Severity: HIGH**

In `selesaikanPendingTransaksiT4_`, the code writes the payment mirror if it finds a matching row, then updates customer balance/status, optionally updates INPUT METER and closed-period archive, writes RIWAYAT PEMBAYARAN, calls `SpreadsheetApp.flush()`, and deletes the ScriptProperties pending marker.

The helper does not read back and compare all target values before deleting the marker. Specific gaps:
- If the `PEMBAYARAN` sheet is absent or the transaction row is not found, it silently continues.
- If `INPUT METER` exists but no matching customer row is found, it silently continues.
- `sinkronkanBarisArsipTransaksi_` returns an `updated` result, but the recovery helper does not require success before clearing the marker.
- Duplicate matching rows are not rejected; the first match is updated.
- A successful flush is not evidence that each intended target equals the persisted target.

**Required correction:** do not clear the pending marker until every required target has exactly one expected row, every write target has been read back and compared, optional targets are explicitly classified, and the lifecycle result is durably recorded. Any missing/duplicate/unverifiable target must retain the pending state and require controlled recovery/manual review.

### P14-T4-02 — Cancellation retry is not bound to the original request intent
**Severity: HIGH**

When `batalkanPembayaran` finds a pending `CANCEL_PAYMENT` marker for the transaction, it resumes that marker without comparing the current request's reason, actor/authorization context, or a stable operation identity/fingerprint. A changed cancellation request for the same transaction can therefore trigger completion of the earlier stored intent without a same-intent/different-intent conflict check.

**Required correction:** stable operation ID plus canonical operation fingerprint binding; same ID/same fingerprint may resume/status-check, while different intent must conflict without mutation. The existing transaction number is the business-object key, not the identity of the cancellation intent.

### P14-T4-03 — Revision request key is not a durable payload identity
**Severity: HIGH**

Revision uses sanitized `data.actionId` as `requestKey`, a temporary CacheService marker, and a note marker. The pending record is resumed when the request key matches, but it does not bind the key to a canonical payload fingerprint. A missing/empty actionId is also accepted, and sanitization can collapse distinct input strings into the same key.

**Required correction:** operation ID and versioned fingerprint must be created once at the client intent boundary, persisted durably with the operation, and compared before recovery. Do not treat `actionId` or a cache hit as sufficient idempotency proof.

### P14-T4-04 — New-payment duplicate check does not compare the retried payload
**Severity: HIGH**

In `prosesPembayaran`, an existing `requestedNoTransaksi` can return `alreadyProcessed: true` after looking up the transaction number and reading existing amount/customer. The retry payload is not compared against a canonical fingerprint for customer, amount, method, period/date, and other persisted effects.

**Required correction:** compare the same operation ID and final operation fingerprint; same ID with changed payload must conflict. Preserve the distinct business key `noTransaksi`.

### P14-T4-05 — ScriptProperties pending scan is a transitional global lockout, not a journal lifecycle
**Severity: MEDIUM-HIGH**

The `AIR_T4_PENDING_*` helpers scan ScriptProperties to block some operations. This is a useful conservative guard, but it has no typed lifecycle, schema version, progress evidence, durable operator status interface, snapshot reference/integrity, or explicit MANUAL_REVIEW state. Corrupt values produce broad synthetic pending results in the scan helpers, which is fail-closed but not diagnosable or recoverable through a controlled protocol.

**Required correction:** migrate only through the approved TXN_JOURNAL design after staging isolation and resource-provisioning gates; retain corrupt/ambiguous records for manual review rather than silently deleting or auto-repairing them.

### P14-T7-01 — Amount normalization can hide invalid or fractional discrepancies
**Severity: MEDIUM**

The diagnostic's `toAmount` applies `Number(value)` and `Math.round`. This can collapse values that should be reported as invalid (for example, fractional Rupiah values), and empty/null-like values may coerce to zero. A reconciliation diagnostic should distinguish valid integer amounts from invalid data rather than silently normalizing it.

**Required correction:** strict integer validation; report invalid cells as their own findings. Do not round or coerce invalid values into valid transaction amounts.

### P14-T7-02 — The diagnostic is a useful subset check, not a complete reconciliation
**Severity: MEDIUM**

The diagnostic compares transaction ID, customer ID, amount, remaining balance, status, and total amount for unique mirror pairs. It does not prove all fields or all related targets are consistent. It also skips detailed pair comparisons when duplicate IDs exist, which is appropriate as a caution but should be reflected clearly in the report. Its truncation flag is based on aggregate issue groups even though details are capped separately per category.

**Required correction:** label the output as a bounded subset diagnostic; report duplicate groups as unresolved, include invalid-value categories, and calculate truncation per category. Expand fields only after the authoritative sheet semantics and column mappings are documented.

## 4. Positive aspects retained

- The recovery intent is persisted before the main sheet writes.
- Replay uses absolute target values rather than re-applying a balance delta, reducing duplicate-delta risk.
- Some operations are conservatively blocked while a pending recovery exists.
- T7 diagnostic acquires/releases ScriptLock and does not intentionally mutate Sheets/Properties/Drive.
- T3 flush-before-old-photo-cleanup reduces the risk of deleting old photos before the sheet write is flushed.
- Runbook correctly warns that `.clasp.json` is absent and the Apps Script Script ID must be independently verified before any push.

These are useful interim safeguards, not proof of full T3/T4/T7 completion.

## 5. Relationship to PR #16

PR #16 is based on `staging/wave1b-transaction-safety` and adds request-local T3 snapshot/rollback/read-back hardening, an Admin-only API route to the T7 diagnostic, and documents #28/#29. The PR #16 changes do not resolve the T4 gaps above: its own document #28 correctly states that TXN_JOURNAL, operation identity/fingerprints, complete recovery verification, all-entry-point integration, and legacy queue policy remain unimplemented.

The new T7 API route does not change the diagnostic's comparison semantics. PR #16's T3 changes improve the replace-master path but do not make PR #14's T4 recovery lifecycle safe.

## 6. Merge and runtime recommendation

1. Keep PR #14 Draft and unmerged. Do not deploy or push Apps Script source.
2. Treat PR #14 as a staging baseline only; do not describe T4-01 as complete.
3. Keep PR #16 Draft; resolve the documented T3 limitations and complete the T4 design/gates before claiming Wave 1B completion.
4. Before any GAS runtime test, independently verify the staging Apps Script Script ID, spreadsheet identity, Drive folder IDs, account ownership/access, backup/reset target, and cleanup scope.
5. Run fault-injection tests only on disposable isolated staging resources after explicit resource authorization. Verify every target by read-back and confirm pending state is retained on any uncertainty.
6. Keep the reconciliation endpoint read-only and test that it performs no writes to Sheets, ScriptProperties, CacheService, Drive, or audit/version metadata.

**Final verdict: PR #14 is a useful but incomplete Wave 1B staging baseline. HIGH T4 recovery/idempotency gaps remain. Keep Draft; no merge, deploy, or live-resource mutation.**
