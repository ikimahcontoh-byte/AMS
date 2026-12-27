# T4-01 — Legacy Retry Identity and Duplicate-Create Side-Effect Findings

**Date:** 27 December 2026  
**Source baseline:** `b07b6abab09d5f5d5dca50d83e5f5b1fa11fa977`  
**Mode:** static source review; documentation-only. No application or runtime resource changed.

## 1. Executive finding

The legacy transaction-number recovery path is not equivalent to operation-level idempotency. Three distinct behaviors are confirmed:

- Payment create's existing transaction-ID branch can mutate customer balance/status before determining whether the incoming request matches the original payment intent.
- Payment revision's pending-resume decision compares operation type and a sanitized `requestKey`, but not a canonical fingerprint of the complete requested intent.
- Payment cancellation resumes any pending cancellation for the same transaction without comparing the new request's reason, actor, authorization context, or fingerprint.

These are separate correctness risks. Do not fix them by adding a cache key or by changing one helper in isolation. They must be addressed by the shared coordinator and immutable prepared-plan protocol.

## 2. Finding T4-RV-02 — Duplicate create may write before intent comparison

**Source:** `Code.gs::prosesPembayaran`, lines 1084–1111 in the reviewed PR head.

When a caller supplies an existing `requestedNoTransaksi`, the function scans payment history and finds a row with that transaction ID. Before returning `alreadyProcessed`, it may:
1. read the customer row;
2. compare current balance with `existingRem + existingAmt`;
3. write the customer's balance and status, or write status alone;
4. flush the spreadsheet.

The incoming request's customer ID, amount, method, cashier, note, timestamp, and period are not first compared against an immutable accepted intent for that transaction ID.

**Impact:** an ID collision or altered retry payload can trigger a repair-like customer write based on the existing transaction row and then return success for a request whose intent was never proven equal. The response does not establish same-intent idempotency.

**Required disposition:**
- Existing transaction ID lookup must be read-only until the server has matched a persisted operation ID and fingerprint or established a separately defined legacy duplicate-resolution rule.
- A same transaction number with different incoming intent must conflict/manual-review; it must not write customer state.
- Do not silently remove the existing balance repair behavior without a separate compatibility analysis; move/redefine it only within the approved coordinator plan and tests.
- Test same transaction ID with same payload, changed customer, changed amount, changed method, and response-loss retry. Assert no mutation occurs before identity comparison.

## 3. Finding T4-RV-03 — Revision pending resume is not complete intent matching

**Source:** `Code.gs::revisiPembayaranApi`, lines 1513–1530.

The function sanitizes `data.actionId` into `requestKey`. If a pending intent exists for the transaction:
- it resumes when `operation === "REVISE_PAYMENT"` and stored `requestKey` equals the incoming key;
- it does not compare amount, method, cashier, note, reason, actor, authorization provenance, or fingerprint at this point;
- when both keys are empty, the equality check also succeeds.

**Impact:** requestKey equality is not proof that the current request is the same immutable intent. An empty or reused key can resume a stored plan without proving the caller's current intent matches it.

**Required disposition:**
- New-protocol operation ID must be mandatory and strictly validated; empty IDs reject before mutation.
- Same ID + same fingerprint may resume only the immutable prepared plan.
- Same ID + different fingerprint must conflict.
- Legacy pending records require a separately defined compatibility/manual recovery rule; do not auto-convert them into new journal entries.

## 4. Finding T4-RV-04 — Cancellation pending resume ignores incoming intent

**Source:** `Code.gs::batalkanPembayaran`, lines 1745–1754.

If a pending record exists for the transaction and its operation is `CANCEL_PAYMENT`, the function immediately calls `selesaikanPendingTransaksiT4_` and returns success. It does not compare the incoming `alasan`, `sessionOrName`, `allowClosedPeriod`, approval request, or any operation fingerprint to the stored pending intent.

**Impact:** a later request for the same transaction but different reason or provenance can trigger completion of an earlier pending cancellation and receive a success response. The completed mutation may be the stored intent, but the response is not bound to the caller's submitted intent.

**Required disposition:**
- Pending completion must be addressed by stable operation ID + matching fingerprint, not transaction number alone.
- Preserve original reason and actor/approval provenance in the accepted immutable intent.
- A mismatched request must return conflict and must not complete the pending operation.
- Keep legacy pending cancellation in manual/compatibility recovery until a safe identity mapping is approved.

## 5. Shared root cause

All three findings stem from mixing:
- business transaction identity (`noTransaksi`);
- retry hints (`actionId` / `requestKey`);
- pending recovery lookup key;
- accepted business intent;
- prepared absolute write plan.

These concepts must remain separate. A transaction number identifies a business record; it does not identify one immutable attempt to create/revise/cancel it.

## 6. Bounded remediation proposal

Required files remain:
- `Code.gs`: enforce coordinator as the only payment mutation boundary; move duplicate-create repair semantics into a separately verified coordinator decision; bind legacy pending recovery to explicit manual-review rules.
- `Api.gs`: pass operation envelopes for browser and approval callers; persist approval-to-operation linkage.
- `src/App.tsx`: create operation ID before first attempt and preserve the same ID and intent across retries.
- `src/utils/offlineSync.ts`: persist/replay the exact envelope; do not synthesize identity for old queue records.
- Tests: fake-store/unit and staging fault injection for the cases in sections 2–4.

Do not add journal storage or change application files until business decisions, storage choice, staging isolation, and final allowlist are approved.

## 7. Verification limits

This is static source analysis only. No Apps Script runtime, Sheets data, ScriptProperties, Cache, Drive, offline queue, browser, Android, or staging fault-injection test was run. Line numbers refer to the source version reviewed; re-check them before implementation.

**Disposition:** T4-RV-02, T4-RV-03, and T4-RV-04 are implementation blockers. T4 remains BLOCKED; PR #16 remains Draft and unmerged.
