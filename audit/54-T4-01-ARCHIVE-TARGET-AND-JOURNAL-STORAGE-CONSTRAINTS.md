# T4-01 — Archive Target Semantics and Journal Storage Constraints

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 (Draft; unmerged)  
**Reviewed source:** current branch `Code.gs` and `Api.gs`; related findings #46, #47, #49, #52, #53.  
**Mode:** strict read-only source review plus public Google Apps Script documentation review.  
**No application code, spreadsheet schema/data, ScriptProperties, Cache, Drive, queue, or deployment was changed.**

## 1. Executive conclusion

Two additional T4 blockers are now source-proven:

1. Closed-period archive synchronization is not a uniquely targeted, verified write. It scans every archive sheet whose period normalizes to the transaction month, updates the first matching transaction row in each matching sheet, and returns only a boolean. The pending completion helper ignores that boolean and performs no archive read-back.
2. ScriptProperties is not a safe default for storing complete immutable operation plans. Google currently documents a 9 KB per-property value limit, 500 KB total storage per property store, and daily read/write quotas. A single verbose prepared plan can exceed one value limit, while a growing operation history can exhaust the total store. These limits are subject to change.

**Disposition:** do not implement a journal on ScriptProperties by default, and do not classify archive writes as verified/mandatory until the archive identity and duplicate policy are made explicit. No sheet/journal provisioning is authorized.

## 2. Archive source findings

### 2.1 Closed-period detection

`Code.gs::cekPeriodeTransaksiTertutup_` compares the normalized transaction month key with the active period month key. A transaction is treated as closed when its month key is earlier than the active month key. A closed-period change requires the caller's explicit permission flag and a reason of at least 15 characters.

This means archive handling is conditional: current/open-period mutations do not enter the archive synchronization branch; closed-period revision/cancellation does.

### 2.2 Archive lookup and write semantics

Source: `Code.gs::sinkronkanBarisArsipTransaksi_(ss, txMonthKey, noTransaksi, updates)`.

The helper:
- returns `false` for missing arguments or unavailable period-key helper;
- scans all spreadsheet tabs whose name starts with `ARSIP TRANSAKSI `;
- normalizes each tab's period name and continues when it does not match `txMonthKey`;
- scans rows from row 2 and updates the first matching transaction number in each matching archive tab;
- updates selected columns (amount, remaining amount, method, note) independently;
- sets `updated = true` if any matching row was updated;
- returns a boolean, without reporting which tab/row was changed, how many candidates existed, or whether exactly one target was found.

Consequences:
1. Zero matches return false; the caller currently ignores the result.
2. Duplicate transaction rows within one archive tab are not detected; only the first is changed.
3. Multiple archive tabs whose names normalize to the same month key are all eligible; the first matching row in each is changed. The helper does not enforce one authoritative archive tab.
4. There is no read-back verification against the intended absolute values.
5. A true result means at least one row was changed, not that the correct unique row was changed.

### 2.3 Pending completion integration

Source: `Code.gs::selesaikanPendingTransaksiT4_`.

For a closed-period intent, the helper constructs archive updates and calls `sinkronkanBarisArsipTransaksi_`, but does not inspect its boolean result. It then updates the live history row, calls `SpreadsheetApp.flush()`, and deletes the pending ScriptProperties marker.

Thus the pending marker can be deleted even if:
- no archive row was found;
- only one of multiple duplicate transaction rows was updated;
- multiple archive tabs were updated;
- an archive target write did not match the prepared target after persistence.

This strengthens #46: archive is not merely an unchecked optional target; its current lookup contract cannot establish target uniqueness.

### 2.4 Archive creation behavior

Source: `Code.gs::arsipkanPeriode` and `eksekusiTutupPeriode`.

- Archive tabs are created only if the expected name does not already exist.
- Transaction archive rows are selected by the normalized period key.
- If a matching archive tab already exists, the close-period path does not rebuild it from live history.
- Therefore archive correctness depends on the existing tab's prior contents and identity; existence alone is not proof that it is complete or current.

This review does not prove that archive data is currently wrong. It proves that the T4 helper does not validate uniqueness/completeness before relying on it.

## 3. Required archive contract before T4 integration

For each closed-period revision/cancellation:
1. Resolve the canonical archive tab name from the transaction month key.
2. Require exactly one canonical archive tab. If none or more than one candidate can represent the month, stop in MANUAL_REVIEW.
3. Require exactly one row matching the business transaction ID in that tab. Zero or duplicate matches stop in MANUAL_REVIEW.
4. Persist the stable target reference and expected before-state in the prepared plan.
5. Apply absolute target values only to that row.
6. Read back the exact target cells and verify them before marking the archive target complete.
7. Keep the operation recovery evidence until all required targets and the terminal journal state have been read back and verified.

**No archive sheet rename, rebuild, deletion, or schema change is authorized by this design.** A separate migration/reconciliation plan would be required if existing data contains aliases, duplicates, or missing rows.

## 4. ScriptProperties constraints from official documentation

Google's current Apps Script quotas documentation lists the following current limitations:
- Property value size: **9 KB per value**.
- Total property storage: **500 KB per property store**.
- Daily property read/write quotas: **50,000** for consumer accounts and **500,000** for Google Workspace accounts.

Google states quotas/limits may change without notice. See the official quotas page:
https://developers.google.com/apps-script/guides/services/quotas

The Properties Service guide describes Script Properties as a script-wide key-value store, with all values stored as strings. It is intended for simple key-value data/configuration, not a transactional database:
https://developers.google.com/apps-script/guides/properties

### Implications for the proposed operation journal

- A prepared plan containing intent, source snapshots, target manifests, before/after values, and recovery evidence may exceed 9 KB for one operation.
- Retaining committed operation records for idempotent duplicate responses consumes the same 500 KB store; deleting them too early removes replay proof, while keeping them indefinitely is not viable.
- Current code scans all ScriptProperties to locate pending customer/transaction intents. That is O(total properties) and couples journal lookup to unrelated session/configuration properties.
- ScriptProperties exposes get/set/delete primitives, but the current code does not implement a compare-and-swap or multi-record atomic transaction. ScriptLock can serialize cooperating callers, but does not make a multi-service Sheets + Properties write ACID and cannot protect callers that bypass the same lock/coordinator.
- Quota failure at any lifecycle transition must fail closed and preserve the previous recoverable evidence. It must never fall back to unjournaled writes.

### Storage disposition

| Candidate | Assessment | Current disposition |
|---|---|---|
| ScriptProperties only | Per-value and total-store limits make full plans/retained results risky; no atomic multi-step transaction; global scans already exist. | Do not select as default journal without a proven compact-record/index/retention design and quota tests. |
| Dedicated Sheet | Better operator inspectability and larger record capacity, but introduces schema, unique-key, concurrency, retention, backup, and partial-write risks. | Not authorized; needs disposable staging proof and explicit schema approval. |
| Hybrid | Can separate compact lookup/index from detailed plan/evidence, but creates cross-store consistency and ordering problems. | Not selected; requires a failure matrix and recovery proof before approval. |

## 5. Additional failure cases to include in the T4 test plan

### Archive
- No archive tab for a closed-period transaction.
- Two archive tabs whose names normalize to the same month key.
- No transaction row in the canonical archive.
- Two rows with the same transaction ID in one archive tab.
- Archive row exists but its before-state differs from the prepared precondition.
- Write succeeds but read-back differs or fails.
- Archive write succeeds but live history write fails, and vice versa.
- Existing archive tab is stale/incomplete when period close is retried.

### Journal storage
- Single record just below and above 9 KB.
- Store usage just below and above 500 KB.
- Property quota exception before PREPARED, after PREPARED, and between every lifecycle transition.
- Concurrent same-ID/same-fingerprint and same-ID/different-fingerprint requests.
- Retention cleanup interrupted while a duplicate request arrives.
- Journal read unavailable after one or more business writes.
- ScriptLock acquisition timeout and a direct caller that does not participate in the coordinator.

All tests must use disposable staging resources and synthetic data.

## 6. Updated T4 readiness

| Requirement | Status |
|---|---|
| Archive helper behavior mapped | COMPLETED (static source review) |
| Unique archive target contract | NOT IMPLEMENTED |
| Archive read-back verification | NOT IMPLEMENTED |
| ScriptProperties current limits documented | COMPLETED (official docs review) |
| Journal storage selected | BLOCKED |
| Journal quota/retention/fault tests | NOT RUN |
| Disposable staging journal resources verified | NOT ESTABLISHED |
| T4 payment coordinator integration | BLOCKED |

## 7. Explicit non-actions

This review did not:
- change `Code.gs`, `Api.gs`, frontend, or tests;
- create or modify any archive or journal tab;
- write/delete ScriptProperties or Cache entries;
- alter Drive files, payments, billing, queue records, or user sessions;
- deploy Apps Script or web assets;
- merge PR #16.

**Conclusion:** archive synchronization currently has no uniqueness or read-back guarantee, and ScriptProperties has documented size/storage constraints that make it an unproven journal choice. The next step is a storage and archive recovery design comparison backed by disposable staging tests—not payment mutation implementation.
