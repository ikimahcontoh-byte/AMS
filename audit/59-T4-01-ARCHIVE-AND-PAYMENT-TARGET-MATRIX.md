# T4-01 — Archive and Payment Target Matrix

**Status:** Source-derived matrix; owner approval and runtime validation still required.  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Basis:** current PR-head `Code.gs` and `Api.gs`, plus audit documents #46–#58.  
**Change class:** Documentation only. No code, Sheet schema, Properties/Cache, Drive, staging data, production resource, or deployment changes.

## 1. Purpose and interpretation

This matrix identifies the business rows currently read or written by payment create, revision, and cancellation, including closed-period archive synchronization and related customer/meter status mirrors. It is intended to become the source for the immutable T4 prepared-target manifest.

It distinguishes:
- **Source-proven current behavior:** directly visible in the reviewed PR-head source.
- **Proposed T4 requirement:** a safety rule for the future coordinator, not a claim that current code already satisfies it.
- **Unresolved:** a target or policy that requires further source evidence or an explicit owner decision.

A sheet being present is not proof that its target row exists, is unique, or is current. A helper returning `true` is not proof that all required rows were updated. The coordinator must establish exact target cardinality and read back every required after-image before COMMITTED.

## 2. Source baseline and important limitations

Reviewed source entrypoints:
- `Code.gs::prosesPembayaran` — payment creation.
- `Code.gs::revisiPembayaranApi` — payment revision.
- `Code.gs::batalkanPembayaran` — payment cancellation.
- `Code.gs::selesaikanPendingTransaksiT4_` — current pending revision/cancellation completion helper.
- `Code.gs::sinkronkanBarisArsipTransaksi_` — closed-period archive mirror helper.
- `Code.gs::cekPeriodeTransaksiTertutup_` — active/closed period classification.
- `Api.gs` routes `processPayment`, `revisePayment`, and `cancelPayment`.

This is a static source review of the PR head. It does not establish the live staging spreadsheet's sheet presence, headers, duplicate rows, formulas, protected ranges, or archive inventory. It does not prove runtime behavior or inspect production data.

### 2.1 Current archive helper behavior

The current `sinkronkanBarisArsipTransaksi_`:
1. scans every sheet in the active spreadsheet;
2. selects names beginning `ARSIP TRANSAKSI `;
3. normalizes the suffix using `periodToMonthKeySheet` and compares it to the transaction month key;
4. reads each matching sheet's data range;
5. finds the first row whose column A equals the transaction ID;
6. updates selected columns in that row; and
7. returns a boolean indicating whether at least one row was updated.

It does not:
- require exactly one archive sheet for a month;
- require exactly one matching transaction row per archive sheet;
- report the number or identities of matched sheets/rows;
- verify the written values by readback;
- distinguish a missing required archive from an intentionally absent archive;
- prove that all relevant archive tabs have complete contents.

Because it continues through all matching archive sheets, duplicate period tabs can each receive a first-match update; duplicate rows within a tab are not detected and later duplicates are ignored. The caller in `selesaikanPendingTransaksiT4_` ignores the helper's boolean return value. These are confirmed source gaps, not hypothetical guarantees.

### 2.2 Current pending completion order

The current helper locates the first matching `RIWAYAT PEMBAYARAN` row, updates the first matching `PEMBAYARAN` row if that sheet exists, updates the first matching customer row if required, optionally updates the first matching `INPUT METER` row, attempts archive synchronization for closed periods, then updates live history, flushes, writes a revision cache hint where applicable, and deletes the pending ScriptProperties marker.

It does not prove uniqueness for these row lookups. It does not read back all required target after-images before deleting the pending marker. The payment mirror sheet may be absent and is currently skipped by the helper. The archive helper result is not checked. Therefore current completion is not a durable all-target commit protocol.

## 3. Target matrix — payment creation

Source: `prosesPembayaran`.

| Target | Current source behavior | Candidate T4 classification | Required target identity / verification | Open issue |
|---|---|---|---|---|
| `RIWAYAT PEMBAYARAN` | Required sheet; appends a row containing transaction ID, date, customer, applied amount, remaining amount, method, cashier, timestamps, note, cashier username | REQUIRED | Exactly one row by transaction ID; verify all operation-owned columns against immutable prepared after-image | Confirm header/column contract and whether any derived columns/formulas must be preserved |
| `PEMBAYARAN` | If sheet exists, appends a payment mirror row | REQUIRED only if source/business contract confirms this is a canonical ledger mirror; otherwise explicit compatibility decision required | Exactly one row by transaction ID; verify invoice total, applied amount, remaining, status, note and date | Current code silently skips if sheet absent; owner must approve whether absence is rejection or supported degraded mode |
| `DATA PELANGGAN` | Required sheet; updates customer balance and status columns D:E | REQUIRED when customer exists | Exactly one customer row by normalized customer ID; verify absolute balance/status after-image | Existing helper lookup behavior and duplicate master IDs need explicit handling |
| `INPUT METER` | If sheet exists and has data, finds first matching customer and updates payment status column J | CONDITIONAL MIRROR — unresolved required/optional classification | If included in prepared manifest, exact unique customer row and status readback; if not included, must be excluded consistently | This is a derived operational status, but no formal optionality contract is recorded |
| `AUDIT_LOG` | API request wrapper may process returned `_audit` metadata after handler execution; this is outside the direct payment function body | SEPARATE AUDIT/OBSERVABILITY TARGET — not yet classified as business commit target | Map exact wrapper behavior, failure policy, row identity, and readback before including it | Need source review of audit logging wrapper and whether failure can occur after business mutation |
| Closed-period archive tabs | No archive call in the create path shown | NOT A CURRENT CREATE TARGET | Do not invent archive creation/update as part of T4 create | Confirm whether new payments can be written into a closed period through any other supported entrypoint |

### Creation write sequence currently visible

1. Append `RIWAYAT PEMBAYARAN`.
2. Apply date/timestamp formats to the appended row.
3. If present, append `PEMBAYARAN`.
4. Update `DATA PELANGGAN` balance/status.
5. If present, update first matching `INPUT METER` payment status.
6. `SpreadsheetApp.flush()`.

There is no durable pending intent in this create path in the reviewed source. A failure after any step can leave a partial cross-sheet state. The duplicate transaction-ID branch also has existing customer balance/status mutation behavior before it returns `alreadyProcessed`; this must be treated as a separate legacy retry hazard and resolved by the canonical coordinator rather than copied into the new replay logic.

## 4. Target matrix — payment revision

Source: `revisiPembayaranApi` and `selesaikanPendingTransaksiT4_`.

| Target | Current source behavior | Candidate T4 classification | Required target identity / verification | Open issue |
|---|---|---|---|---|
| `RIWAYAT PEMBAYARAN` | Required; updates columns E:G (applied amount, remaining, method) and column K (note) | REQUIRED | Exactly one transaction row; verify every changed field and preserved fields in the target manifest | Need stable row identity beyond first matching transaction ID |
| `PEMBAYARAN` | Optional in current code; when present, helper updates first matching row columns F:I | REQUIRED if mirror is part of approved canonical payment ledger; otherwise explicit degraded-mode rule | Exactly one matching row if required; verify amount, remaining, payment status, and note | Missing sheet and missing row are currently silently skipped |
| `DATA PELANGGAN` | Required when customer exists; updates D:E to absolute balance/status | REQUIRED when `customerFound` | Exactly one normalized customer ID; verify absolute balance/status | Current code allows admin revision if customer master row is missing; resulting business semantics need explicit acceptance |
| `INPUT METER` | If sheet exists, finds first customer row and derives meter/payment status; helper currently recomputes status from balance and meter-recorded flag | CONDITIONAL MIRROR — unresolved | Either include exact row and expected status in immutable plan or explicitly exclude from T4 mutation and preserve behavior by separate reviewed rule | Pending object contains `meterStatusTarget`, but current helper calculates its own status; target contract must resolve this difference |
| Matching `ARSIP TRANSAKSI <period>` sheets | Only for closed period; helper scans all normalized matching period tabs and updates amount, remaining, method, note in first matching transaction row of each tab | REQUIRED for closed-period revision only if archive semantics confirm the archive row is canonical | Enumerate expected archive sheet(s); require approved sheet cardinality and exactly one transaction row per required sheet; read back all updated columns | Current helper updates first match per tab, does not detect duplicates, and caller ignores result |
| Revision cache hint | Writes `AIR_REVPAY_<requestKey>` after flush, best-effort, TTL 6 hours | NOT A BUSINESS TARGET; legacy transport/idempotency hint only | New protocol must not rely on cache as durable commit evidence | Cache is not a journal and may expire/be unavailable |
| Pending ScriptProperties marker | Saved before sheet writes; deleted after helper flush | LEGACY RECOVERY MARKER, not canonical operation journal | Preserve/reconcile legacy markers; never treat marker deletion alone as proof of all targets committed | Current helper deletes marker without full target readback |

### Revision target details

Current closed-period classification is based on transaction month key being earlier than the active month key. Closed-period mutation requires explicit permission and a reason of at least 15 characters. The operation plan must persist the accepted period classification and authorization evidence; a retry must not silently recalculate it against a later active period.

For revision, the source derives absolute customer balance/status targets and payment/history targets before saving the pending marker. The new coordinator must store these exact accepted after-images. It must not recompute a balance delta from a newer customer balance during retry.

## 5. Target matrix — payment cancellation

Source: `batalkanPembayaran` and `selesaikanPendingTransaksiT4_`.

| Target | Current source behavior | Candidate T4 classification | Required target identity / verification | Open issue |
|---|---|---|---|---|
| `RIWAYAT PEMBAYARAN` | Required; helper sets method column G to `DIBATALKAN` and note column K | REQUIRED | Exactly one transaction row; verify cancellation marker and complete note | Current lookup selects first match only |
| `PEMBAYARAN` | If sheet exists, helper updates first matching row columns H:I to cancellation status/note | REQUIRED if approved as canonical mirror; otherwise explicit degraded-mode rule | Exactly one matching row if required; verify both fields | Missing sheet/row is silently skipped |
| `DATA PELANGGAN` | When customer master row exists, adds payment amount to current balance and writes status | REQUIRED when `customerFound` | Exactly one normalized customer row; immutable absolute balance/status after-image | Current code derives target from current balance before marker creation; replay must not repeat the addition |
| `INPUT METER` | If present, helper updates first matching customer's payment status | CONDITIONAL MIRROR — unresolved | Include with exact target and readback, or explicitly exclude under approved contract | Derived status and duplicate customer rows need handling |
| Matching `ARSIP TRANSAKSI <period>` sheets | Only for closed period; helper sets method to `DIBATALKAN` and note | REQUIRED for closed-period cancellation only if archive is canonical | Exact archive sheet/row cardinality and readback | Same duplicate/missing/readback gaps as revision |
| Pending ScriptProperties marker | Saved before helper writes; deleted after flush | LEGACY RECOVERY MARKER | New coordinator must not equate marker deletion with commit | No full readback before deletion |

Cancellation intent must bind the reason, authenticated actor/provenance, closed-period authorization, target transaction, and approval relation when applicable. A retry with changed reason/actor/authorization is a conflict, not a continuation of the old cancellation.

## 6. Archive target matrix by period

| Period condition | Current source path | Archive target expectation | T4 disposition |
|---|---|---|---|
| Active/open period | `cekPeriodeTransaksiTertutup_` returns `isClosedPeriod:false` | No archive synchronization in current pending completion helper | Do not create or update an archive target unless a separate source path is proven |
| Closed period, permission absent | Revision/cancellation rejected before pending intent is saved | No archive mutation should occur | REJECTED before PREPARED/APPLYING |
| Closed period, permission present and reason valid | Pending completion calls archive helper | Matching normalized archive tab(s) and transaction row(s) are candidates | Must resolve exact expected archive cardinality and readback; missing/duplicate/unreadable target => MANUAL_REVIEW or pre-write rejection according to approved policy |
| Period suffix malformed/un-normalizable | Helper cannot match suffix through `periodToMonthKeySheet` | No verified archive target | Do not treat as “no archive required”; classify as unresolved/manual review when archive is required |
| Multiple archive tabs normalize to same month | Current helper visits all matching tabs | Ambiguous archive topology | MANUAL_REVIEW until the owner-approved target set is explicit |
| One matching tab contains duplicate transaction IDs | Current helper updates first matching row only | Ambiguous target identity | MANUAL_REVIEW; never select first and declare complete |
| Matching tab exists but transaction row absent | Helper returns false only if no sheet/row was updated anywhere | Required archive missing | No COMMITTED if archive is required |

**Important:** The source currently creates archive tabs through other archive/period workflows. This review has not proven that every existing archive tab is complete or that exactly one tab should exist per month. Tab existence alone cannot establish archive completeness.

## 7. Proposed T4 target manifest schema

The following is a logical contract, not an approved Sheet schema:

| Field | Meaning |
|---|---|
| `targetId` | Stable identifier within the operation plan, e.g. `live.history`, `live.paymentMirror`, `customer.balance`, `meter.paymentStatus`, `archive.2026-12.history` |
| `spreadsheetRole` | Logical staging resource role; do not embed production IDs in fixtures |
| `sheetName` | Exact expected tab name, where applicable |
| `rowKey` | Stable business key plus uniqueness rule |
| `expectedCardinality` | Exact number of matching rows/sheets expected |
| `required` | Whether failure blocks COMMITTED |
| `beforeImage` | Exact source precondition, or explicit absence for append |
| `afterImage` | Immutable absolute values to write |
| `ownedColumns` | Columns the operation may change |
| `preserveColumns` | Columns that must remain unchanged |
| `verification` | Exact readback comparison and normalization rule |
| `recoveryPolicy` | Action for BEFORE, AFTER, OTHER, MISSING, DUPLICATE, UNREADABLE |
| `periodPolicy` | Active/closed-period rule and authorization evidence reference |

Do not store formulas or volatile values as if they were stable business intent. Where a target includes formula-driven or computed fields, identify whether the operation owns those fields or must preserve and separately verify them.

## 8. Target classification and recovery rules

For every required target, classify the observed state:

- **BEFORE:** exact prepared before-image; safe to apply the stored after-image if all operation preconditions still hold.
- **AFTER:** exact prepared after-image; do not write again; mark this target verified.
- **OTHER:** neither before nor after; stop and MANUAL_REVIEW.
- **MISSING:** required target absent; apply only if the immutable plan explicitly defines a safe create/append and uniqueness is proven; otherwise MANUAL_REVIEW.
- **DUPLICATE:** more than one matching target; MANUAL_REVIEW.
- **UNREADABLE:** readback fails or is ambiguous; no COMMITTED.

For append targets, the before-image is an exact absence assertion for the operation's unique business key. If exactly one matching row exists after an ambiguous append, compare every operation-owned field to the immutable after-image. If zero exist, append only under the stored plan and after rechecking uniqueness while holding the shared lock. If more than one exists, MANUAL_REVIEW.

For update targets, a retry must never rederive the after-image from current mutable values. It compares actual state with the stored before/after images and either applies the exact stored after-image or stops.

## 9. Unresolved decisions required from source review / owner

| ID | Question | Why it blocks |
|---|---|---|
| AM-01 | Is `PEMBAYARAN` mandatory for all payment operations, including legacy deployments where the tab is absent? | Current code treats it as optional; coordinator needs deterministic required-target behavior |
| AM-02 | Is `INPUT METER` payment-status column J a required payment mirror or a derived convenience field? | Current create/revise/cancel paths update it conditionally; recovery manifest must be stable |
| AM-03 | What is the authoritative archive topology: exactly one archive tab per normalized month, or can multiple same-month tabs be valid? | Current helper scans all matching tabs and has no canonical identity |
| AM-04 | Must every closed-period payment have exactly one archive row? What is the approved behavior if archive row is absent? | Current helper result is ignored and no readback occurs |
| AM-05 | Are archive mirror rows required for both revision and cancellation in all closed-period cases? | Source invokes helper for both, but business archive contract is not owner-closed |
| AM-06 | What is the authoritative uniqueness key for each live/history/archive row? | Current code uses first match by transaction ID; duplicates are not handled safely |
| AM-07 | Does `AUDIT_LOG` count as a commit-critical target or a separately recoverable audit side effect? | Audit logging is outside the direct mutation helper; failure ordering must be mapped |
| AM-08 | When customer master is missing, is admin revision/cancellation still supported with warning, or must operation be rejected? | Current code permits some admin paths without a customer balance update |
| AM-09 | Is `INPUT METER` status recalculation allowed during payment recovery, or must the prepared plan preserve exact precomputed status? | Current helper recalculates rather than using all pending fields |
| AM-10 | What exact columns, formulas, formatting, notes, validations, and protected ranges are part of each target contract? | Value-only snapshots may miss non-value side effects and schema dependencies |

Do not silently resolve these product/operations questions in code. Document accepted defaults or explicit deferrals before finalizing the T4 allowlist.

## 10. Minimum archive and target test additions

Add these source-specific cases to the generic fault suite #57:

| Test ID | Fixture condition | Required assertion |
|---|---|---|
| AM-T01 | One expected archive tab, one transaction row | Exact archive after-image is read back |
| AM-T02 | No matching archive tab for a closed-period operation | No COMMITTED if archive is required |
| AM-T03 | Two tabs normalize to same month | Detect ambiguous topology; no first-match success |
| AM-T04 | Duplicate transaction ID rows in one archive tab | Detect duplicate; no COMMITTED |
| AM-T05 | Archive write applies then throws | Recovery detects exact AFTER state without applying twice |
| AM-T06 | Archive write not applied | Recovery applies immutable after-image only if uniqueness and preconditions remain valid |
| AM-T07 | Archive helper returns false | Coordinator does not ignore failure |
| AM-T08 | Helper returns true but readback differs | MANUAL_REVIEW |
| AM-T09 | Live history has duplicate transaction IDs | Stop before any target mutation |
| AM-T10 | Payment mirror sheet missing | Follow explicitly approved required/optional policy; never silently assume |
| AM-T11 | Customer master has duplicate IDs | MANUAL_REVIEW; do not update first row |
| AM-T12 | Meter row duplicate/missing | Apply only the approved optional/required policy |
| AM-T13 | Crash after customer balance write but before live history update | Recover from immutable target manifest; no repeated delta |
| AM-T14 | Pending marker exists but target state is partially updated | Preserve marker/evidence until every required target is verified |
| AM-T15 | Archive and live targets disagree before operation admission | Reject or MANUAL_REVIEW according to approved precondition policy |

All tests must inspect both journal state and every business target. API success alone is not a pass.

## 11. Readiness impact

This matrix advances source mapping but does not close the T4 gate.

| Readiness gate | Updated assessment |
|---|---|
| Source target identification | IMPROVED — create/revise/cancel live and archive targets mapped from current source |
| Exact archive topology | BLOCKED — owner decision and staging inventory needed |
| Required/optional classification | BLOCKED — AM-01, AM-02, AM-04, AM-07, AM-08, AM-09 open |
| Unique target key/cardinality | BLOCKED — no current exact-cardinality enforcement |
| Readback and recovery | BLOCKED — current helper does not verify all target after-images |
| Staging fault injection | NOT RUN |
| T4 implementation | BLOCKED |

## 12. Decision

**T4-01 remains BLOCKED.** The matrix identifies the target families and confirms that the existing pending completion helper is not sufficient evidence of a committed multi-sheet operation. The archive helper's boolean return and first-match behavior cannot support safe commit decisions without a stronger target contract.

Next safe work is to resolve AM-01–AM-10 through focused source evidence and explicit owner decisions, then prepare a storage decision record and staging isolation plan. Do not create a journal sheet, change payment code, modify existing spreadsheet schema, replay legacy queue items, or touch production resources under this document.
