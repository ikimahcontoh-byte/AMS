# T4-01 — Implementation Readiness Gate

**Status:** NOT READY — T4 payment mutation implementation remains blocked.  
**Repository:** `ikimahcontoh-byte/AMS`  
**PR:** #16 — Draft, open, unmerged  
**Branch:** `work/wave1b-hardening-review`  
**Evidence baseline:** audit documents #28–#57 and current source/design reviews.  
**Change class:** Documentation-only readiness decision. No application code, spreadsheet schema, Properties/Cache, Drive, staging data, production resource, or deployment changes are authorized.

## 1. Executive decision

**T4-01 is not ready for implementation.** The repository now contains a coherent proposed protocol, recovery decision table, and deterministic fault-injection test specification. Those documents establish design direction, not operational proof.

The remaining blockers are substantive:
1. Business decisions B-01–B-10 have not all been explicitly closed or formally accepted as conservative defaults/deferred scope.
2. Journal storage, schema, capacity, retention, backup, access, and recovery operations are not approved.
3. A disposable staging environment and its Sheet/Drive/Properties/Cache/deployment isolation have not been verified.
4. The exact archive target manifest and required/optional target semantics are not complete.
5. Complete coordinator coverage across browser, offline replay, Spreadsheet menus, approval, and internal callers is not implemented or runtime-proven.
6. Cross-runtime operation-specific fixtures and Apps Script runtime tests have not been executed.
7. The fault-injection matrix in #57 has not been run against disposable staging resources.

Therefore, **do not start T4 mutation implementation, create a journal tab, add journal Properties/Cache keys, alter payment functions, or enable new-protocol replay** on the basis of this readiness review.

## 2. Gate status summary

| Gate | Current status | Evidence / reason | Required closure evidence |
|---|---|---|---|
| G-01 Source and entrypoint mapping | PARTIAL — source-mapped | #48, #49, #52 map current direct callers and frontend/offline paths; source scan is not runtime proof | Reconfirm against exact implementation base SHA immediately before coding; verify dynamic/internal callers and deployment entrypoints |
| G-02 Canonical envelope primitives | PARTIAL — isolated design/harness | #34, #36–#38 contain generic canonical fixtures and harness; actual GAS execution not evidenced | Run TypeScript and Apps Script known-answer vectors in controlled CI/GAS test runtime |
| G-03 Operation-specific intent contract | BLOCKED | #51–#53 define proposed contract; business choices and per-operation schemas are not all owner-closed | Signed/recorded B-01–B-10 decision record and operation-specific canonical fixtures |
| G-04 Archive target semantics | BLOCKED | #54 identifies duplicate-period archive sheets, first-match behavior, unchecked helper result, and missing readback | Source-derived matrix by create/revise/cancel, open/closed period, archive/mirror/history target; required/optional classification approved |
| G-05 Journal storage and schema | BLOCKED | #54–#55 compare ScriptProperties, dedicated Sheet, and hybrid; no option has been provisioned or approved | Selected storage ADR with measured record sizes, capacity/quota budget, uniqueness strategy, permissions, backup/restore, retention, repair, and failure behavior |
| G-06 Concurrency and lock boundary | PARTIAL — design only | #55 proposes one shared ScriptLock boundary; API/menu lock ownership and nested-lock hazards remain to be integrated and tested | Exact lock ownership map, no nested lock acquisition, deterministic concurrency tests under actual staging deployment |
| G-07 Phase recovery and idempotency | PARTIAL — design only | #56 defines lifecycle, target classification, and manual-review rules | Implementation plus phase-by-phase tests proving journal and business target agreement |
| G-08 Fault injection | NOT RUN | #57 is a test specification only | Executed evidence for every applicable test, including applied-then-throw, partial writes, ambiguous readback, duplicate/missing targets, and lock/quota failures |
| G-09 Legacy compatibility | BLOCKED | Legacy queue and pending markers lack canonical operation identity; #53 and #57 prohibit auto-upgrade/replay | Operator-visible quarantine/manual-review workflow, preservation guarantees, and tests proving legacy records are not replayed by the new coordinator |
| G-10 Entry-point integration | BLOCKED | Menu and approval paths can bypass doPost; offline queue is transport-oriented; no integrated coordinator exists | Browser, offline, menu, approval, and internal paths either route through coordinator before side effects or are safely disabled with explicit owner approval |
| G-11 Staging isolation | NOT ESTABLISHED | No disposable journal resources or verified isolated deployment identity recorded | Approved staging spreadsheet/folder/deployment identities and proof that no production Sheet/Drive/Properties/Cache is reachable |
| G-12 Regression and independent review | NOT RUN | No T4 implementation exists to regress; no post-implementation audit | Automated tests, Apps Script runtime tests, staging fault suite, browser/offline tests, Android regression, and independent review |

## 3. Owner decision closure matrix

Document #53 remains the controlling decision register. A broad instruction to continue work is not a substitute for an explicit product/operations decision where behavior or resources change.

| Decision | Conservative compatibility baseline | Still required before implementation |
|---|---|---|
| B-01 Browser amount | Fingerprint applied amount only; do not synthesize cash received/change | Record acceptance of this compatibility rule; menu amount semantics remain separate |
| B-02 Date and period | Preserve current acceptance/rejection behavior; persist first accepted date/period/source/timezone in immutable plan | Close month-boundary policy or explicitly defer any behavior change |
| B-03 Cashier identity | Authenticated actor is server-derived and distinct from cashier display | Record whether cashier display remains editable; preserve current per-entry-point behavior meanwhile |
| B-04 Revision note/reason | Keep `keterangan` and `alasan` distinct | Accept as no-behavior-change compatibility rule |
| B-05 Meter | Exclude meter/photo operations from T4 payment protocol | Explicitly confirm exclusion; separate audit required before meter scope |
| B-06 Archive targets | Required targets must be uniquely identified and read-back verified | Approve exact target matrix and any optional-target exceptions |
| B-07 Cash reconciliation | Exclude from first T4 rollout | Explicitly defer; separate ledger and menu-parity decision required |
| B-08 Approval link | Persist immutable approvalRequestId ↔ operationId relation; recover approval separately | Approve storage and failure semantics for this relation |
| B-09 Spreadsheet menus | Supported menu mutations must use the same coordinator | Decide: integrate in first release, or approve a safe disablement and operator messaging |
| B-10 Legacy queue | Preserve and quarantine; never auto-backfill/replay | Approve and test manual-review/operator resolution workflow |

A decision is considered closed only when the record identifies the chosen rule, scope, owner acceptance, and any deferred behavior. A proposal in a design document is not itself owner approval.

## 4. Required architecture decisions before coding

### 4.1 Journal storage decision

No storage option is approved yet.

The decision record must compare at minimum:
- Dedicated staging journal sheet, including schema, unique operation ID enforcement under ScriptLock, row growth, readback, backup, restore, permissions, retention, and manual repair.
- ScriptProperties only, including per-value and total-store limits, quotas, compact record/index strategy, retention, and quota-exhaustion behavior.
- Hybrid storage only if a concrete consistency and index-rebuild protocol is documented and tested.

The current recommendation in #55 to evaluate a dedicated staging journal sheet is not authorization to create it. The current documented ScriptProperties limits in #54 are a reason to measure and design, not a permanent quota guarantee; verify current official limits at implementation time.

### 4.2 Prepared target manifest

For each supported operation, the manifest must specify:
- stable target reference and uniqueness/cardinality rule;
- required versus optional status;
- exact before-image and after-image;
- source preconditions and authorization evidence;
- archive-period behavior;
- deterministic readback and mismatch classification;
- safe recovery behavior when target is BEFORE, AFTER, OTHER, MISSING, DUPLICATE, or UNREADABLE.

No operation may become COMMITTED while any required target is missing, duplicated, unreadable, or mismatched.

### 4.3 Lock ownership

The initial conservative design should use one documented shared ScriptLock boundary for identity admission, plan selection, target application, verification, and terminal transition. Every caller must declare whether it owns the lock. No nested acquisition is permitted. Any exception to the shared boundary requires a separately reviewed concurrency proof.

### 4.4 Legacy and UI behavior

Before new-protocol replay is enabled:
- legacy offline items without operation identity remain retained and quarantined;
- legacy pending markers are not interpreted as canonical journal entries;
- no transaction number, `actionId`, `requestKey`, requestId, or queue ID is silently promoted to operationId;
- UI distinguishes queued, in-progress, committed, conflict, rejected, and manual-review states;
- optimistic UI state is reconciled when the server reports conflict or manual review.

## 5. Minimum evidence package required to reopen the gate

The following artifacts must exist and be reviewed before an implementation allowlist is finalized:

1. **Decision closure:** updated B-01–B-10 record with accepted defaults, explicit deferrals, and unresolved choices.
2. **Storage ADR:** chosen staging journal storage, schema, size/capacity budget, retention, backup/restore, permissions, operator repair, and quota behavior.
3. **Resource isolation record:** staging deployment, spreadsheet, Drive folder, Properties, and Cache identity verification; production resource IDs excluded.
4. **Archive target matrix:** all required/optional target rows by operation and period type, including duplicate/missing archive handling.
5. **Coordinator integration map:** every browser, offline, menu, approval, and internal caller; exact lock ownership and no bypass paths.
6. **Operation-specific fixtures:** create/revise/cancel canonical text, UTF-8 bytes, fingerprint versions, and digest vectors with independent verification.
7. **Runtime baseline:** actual Apps Script execution of the canonical envelope runner and coordinator test harness; static syntax checks are not a substitute.
8. **Fault suite:** executed #57 test matrix with journal and business-target snapshots/readbacks.
9. **Regression plan:** browser, offline queue, menu, approval, Android 9, Android 14, and desktop checks, with billing/auth/schema invariants.
10. **Implementation allowlist:** exact file-by-file scope, permitted changes, excluded files, rollback plan, and separate approval for any schema or staging resource creation.

## 6. Implementation sequencing after gate closure

Only after all blockers are closed should work proceed in this order:

1. Freeze operation schemas and canonical fixtures without changing mutation behavior.
2. Provision only the explicitly approved disposable staging journal resource.
3. Implement journal adapter and transition readback independently of payment mutations.
4. Implement coordinator admission, immutable prepared plans, and recovery classification.
5. Integrate one operation path at a time, beginning with a narrowly scoped staging-only path.
6. Integrate all in-scope entrypoints before enabling retries or replay.
7. Run fault injection after each integration stage; stop on any false COMMITTED, duplicate effect, or unexplained partial state.
8. Complete browser/offline/menu/approval regression and independent post-implementation audit.
9. Obtain separate approval for any production rollout. This PR does not authorize deployment.

At each stage, a failure that cannot be classified deterministically must stop in MANUAL_REVIEW; do not “repair” by clearing a marker, deleting a queue item, or repeating a balance mutation.

## 7. Explicit non-goals and protected areas

The first T4 rollout remains limited to payment create/revision/cancellation and the minimum approval linkage required by the approved scope. Unless separately audited and approved, it excludes:
- cash reconciliation;
- meter records and photos;
- billing calculations and tariff logic;
- authentication/session behavior;
- spreadsheet schema changes outside an explicitly approved journal resource;
- production Sheets, Drive, Properties, Cache, and deployments;
- legacy queue auto-backfill or automatic replay.

Do not broaden the implementation allowlist merely because a helper is nearby or a test is convenient. Any additional file or behavior requires a new evidence-backed decision.

## 8. Final readiness verdict

**VERDICT: NOT READY — KEEP T4 BLOCKED.**

What is ready:
- source-level problem mapping and coordinator design direction;
- generic canonical envelope fixtures and a standalone GAS harness design;
- phase-by-phase recovery decision table;
- deterministic fault-injection test specification.

What is not ready:
- owner decision closure;
- approved journal storage/schema and staging resource isolation;
- complete archive target contract;
- integrated coordinator and entrypoint coverage;
- executed Apps Script runtime and staging fault-injection evidence;
- legacy manual-review workflow;
- regression and independent implementation review.

**Next safe action:** continue documentation/evidence closure only—prepare the archive target matrix and storage decision record for explicit review. Do not begin payment mutation implementation or provision resources until the owner decisions and staging isolation gates are satisfied.

## 9. Evidence limitations

This readiness decision is based on repository source and design artifacts. It does not claim:
- that Apps Script runtime tests were executed;
- that a journal Sheet or Properties/Cache record was created;
- that staging spreadsheet/Drive fault injection was run;
- that browser/offline/Android tests passed;
- that production resources were inspected or changed;
- that T4 payment mutation is safe to release.

PR #16 must remain Draft and unmerged pending further review.
