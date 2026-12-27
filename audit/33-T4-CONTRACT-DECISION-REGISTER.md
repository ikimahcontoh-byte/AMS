# Wave 1B — T4 Contract Decision Register

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Basis:** static source mapping in documents #28–#32 and current branch source.  
**Mode:** documentation-only. No application, spreadsheet, Drive, Properties, Cache, queue, or deployment mutation.  
**Status:** DECISIONS FROZEN WHERE SOURCE-PROVEN; BUSINESS CONTRACT STILL PARTIALLY BLOCKED.

## 1. Purpose and boundary

This register separates (a) facts proven by the current source, (b) conservative protocol decisions that can be fixed without changing current business behavior, and (c) decisions that cannot safely be inferred from code. It is a gate for canonicalizer/fixture work, not authorization to wire fingerprints into payment mutations.

The encoding envelope may be tested independently. Operation-specific fingerprints remain blocked until every accepted caller is normalized to a single explicit intent and the server's prepared write plan is defined.

## 2. Frozen protocol-level decisions

| ID | Decision | Rationale / constraint |
|---|---|---|
| C-01 | Keep three independent versions: canonical encoding, intent fingerprint schema, and operation fingerprint schema. | A byte-format change must not silently masquerade as a business-field change. |
| C-02 | Canonical envelope is a tagged positional JSON array: protocol tag, exact domain, schema version, then ordered `[fieldName,value]` pairs. | Avoid object-key enumeration and accidental caller property-order dependence. |
| C-03 | Serialize compact JSON, UTF-8, no BOM, no trailing newline; SHA-256 lowercase 64-character hex. | Byte-level deterministic contract. |
| C-04 | NFC normalization applies only to string fields explicitly declared string-normalized. Trimming/case-folding is field-specific. | Global normalization can change IDs, notes, or reasons. |
| C-05 | Required missing, invalid, non-finite, fractional-money, and overflow values reject before hashing. | Never silently coerce or default invalid business intent. |
| C-06 | Monetary values are integer Rupiah units encoded as base-10 digit strings after strict validation. | No locale separators, exponent form, float rounding, NaN, or Infinity. |
| C-07 | Transport/attempt metadata is excluded: request ID, queue item ID, attempts, retry timestamps, network state, session token, server request timestamp. | These values change across retries and are not business intent. |
| C-08 | Authenticated actor and authorization evidence are immutable provenance/authorization bindings, not trusted client intent. Each retry rechecks current authorization. | A fingerprint must not let a stale or forged client actor gain authority. |
| C-09 | An operation ID is distinct from transaction ID, approval request ID, actionId, requestId, and queue item ID. | No identity aliasing. |
| C-10 | Same operation ID + same version + same operation fingerprint returns existing lifecycle/result only; it never reapplies writes. Different fingerprint or incomparable version is conflict/fail-closed. | Idempotency must not become a replay mechanism. |
| C-11 | Legacy queue records lacking the complete identity envelope are retained and excluded from new-protocol replay; no replay-time ID backfill. | Preserves D-17 and avoids manufacturing identity after the original intent. |
| C-12 | A fingerprint alone never authorizes a write. The server must persist a prepared plan, preconditions, target set, and lifecycle before first side effect. | Mutable balances, ledger totals, archive state, and sheet rows are not stable client intent. |

## 3. Source-proven caller semantics — freeze as adapters, not as one guessed payload

### 3.1 Payment creation

- Browser path sends `jumlahBayar` after UI computes the amount applied to arrears. It does not send the separate `uangDiterima` value.
- Spreadsheet menu calls the GAS function directly; its amount can follow the server's received/applied/change calculation and has no caller-generated transaction ID before the function starts.
- GAS Web App path receives a caller transaction ID, while menu path lets GAS generate it.
- Online date uses server time; offline replay can use a bounded client timestamp formatted in Asia/Jakarta and checks source period against active setting.

**Decision:** do not pretend these caller forms are semantically identical. Define distinct validated adapters (browser-applied amount vs menu-received amount) that produce one explicit server-prepared payment plan. The operation fingerprint must bind the normalized accepted intent plus the reserved transaction ID; the prepared plan separately records the exact applied amount, change, customer precondition, date/period, and write targets. No change to existing calculation rules is authorized.

### 3.2 Revision and cancellation

- Revision's persisted effects depend on existing history, payment mirror, current customer and meter rows, closed-period state, and archive state.
- Cancellation restores balance using current customer balance plus the original historical applied amount.
- Browser actionId and approval idAjuan are not generic operation IDs; menu calls bypass the Web App dispatcher.

**Decision:** fingerprint only normalized requested intent and target identity; capture every mutable source row/version/value and derived absolute target in the prepared plan. Authorization/closed-period approval is rechecked and stored as provenance. Retry may resume only the same prepared plan; it must not recalculate a new delta from changed state.

### 3.3 Cash reconciliation

- Adjustment depends on the eligible ledger total at execution, not only target cash.
- Menu and Web App currently differ in stable ID and confirmation inputs.

**Decision:** do not enable idempotent reconciliation under a target-cash-only fingerprint. Prepared plan must bind active period, exact eligible ledger snapshot/total, computed difference, category/reason, confirmation, and reserved adjustment ID. Menu adapter must be explicitly brought to the same validation contract before integration.

## 4. Business decisions still open — do not guess

| ID | Open question | Safe default until resolved |
|---|---|---|
| B-01 | Is a browser payment's canonical intent the applied amount only, or must cash received/change also be persisted and represented? | Preserve current browser API semantics (applied amount); do not infer or reconstruct omitted cash received. Keep menu adapter distinct. |
| B-02 | What is the authoritative date/period at explicit user-intent creation for online, offline, replay, and menu flows? | Preserve current route behavior; freeze the actual accepted server business date/period in the prepared plan. Do not recompute on retry. |
| B-03 | Is cashier display name an editable persisted business field or only provenance? | Authenticated identity is authoritative for actor/username. Preserve existing persisted cashier display behavior per entry point until a product rule is confirmed; do not trust a client value as authorization. |
| B-04 | Are revision note and reason separately meaningful persisted values? | Preserve both existing fields exactly through the current normalization; do not collapse them. |
| B-05 | What exact meter numeric precision/range is valid? | No meter fingerprint schema until existing validator and storage representation are confirmed. |
| B-06 | Which archive row/key is mandatory for each closed-period operation, and what constitutes a unique verified match? | Treat missing/duplicate/ambiguous required archive target as MANUAL_REVIEW; do not silently skip. |
| B-07 | What is the complete immutable snapshot key for cash reconciliation? | Keep operation outside automatic replay until ledger snapshot binding and menu parity are implemented. |
| B-08 | How should approval requests link to operation lifecycle if mutation commits but approval status update fails? | Persist explicit requestId-to-operationId relation in the journal; do not reuse request ID as operation ID. |
| B-09 | How are direct Spreadsheet menu actions assigned an operation ID before first side effect? | No mutation under new protocol until menu adapter can create/persist stable identity before calling business logic. |
| B-10 | What operator workflow resolves retained legacy queue items? | Retain and expose manual review; never silently replay, delete, or synthesize IDs. |

## 5. Entry-point integration rule

A guard placed only in `Api.gs::doPost` is insufficient. Required coverage includes:
1. Browser online actions.
2. Browser offline enqueue and replay.
3. Spreadsheet menu direct calls.
4. Approval submission and approval execution.
5. Internal/direct business-function callers.

A mutation is not T4-ready while any path can reach a protected business write without the same identity, fingerprint, prepared-plan, and lifecycle checks.

## 6. Payment-create duplicate-path blocker

The existing duplicate transaction-ID branch can update customer balance/status before comparing the retry's incoming payload to the original intent. This behavior must be removed or redesigned inside the shared idempotency integration, not papered over by a fingerprint calculated after the write. Until then, duplicate requests with an existing transaction ID are not safe proof of same intent.

## 7. Readiness matrix

| Area | Status |
|---|---|
| Canonical byte envelope | FROZEN AS PROTOCOL PROPOSAL; independent vectors in #34 |
| Generic string/number/null validation rules | PARTIALLY FROZEN; per-field schema still required |
| Payment create business field schema | BLOCKED by browser/menu amount and date adapter contract |
| Payment revision business field schema | BLOCKED by cashier/note/reason semantics and source-plan binding |
| Payment cancellation business field schema | BLOCKED by reason/actor provenance and prepared-plan binding |
| Cash reconciliation business field schema | BLOCKED by ledger snapshot and menu parity |
| Meter record schema | OUT OF CURRENT T4 PAYMENT SCOPE; precision/photo identity unresolved |
| Browser/GAS implementation parity | NOT IMPLEMENTED |
| Journal / recovery lifecycle | NOT IMPLEMENTED |
| Legacy queue safe handling | DESIGN REQUIRED; no queue mutation authorized |

## 8. Explicit non-authorization

This register does not authorize changing Sheets schema, provisioning TXN_JOURNAL, modifying Apps Script Properties/Cache, migrating queue records, changing billing calculations, deploying GAS, or touching production resources. PR #14 and PR #16 remain Draft/unmerged.

**Conclusion:** protocol envelope decisions are sufficiently stable for isolated known-answer tests. Operation-specific fingerprints are not ready to authorize mutation. Resolve the business blockers and implement one prepared-plan lifecycle across every entry point before T4 can be called complete.
