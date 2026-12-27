# Audit #72 — Global Domain Mutators and API Helper Direct-Execution Boundary

**Date:** 27 December 2026  
**Reviewed ref:** `work/wave1b-hardening-review`  
**PR:** #16 — Draft/open/unmerged  
**Mode:** Strict read-only source audit. No source edits, executions, or resource access.

## Executive finding

The previous audits closed the setup and emergency-reset surface, but the same architectural pattern exists across core domain functions: several globally declared mutators rely on `doPost` or a menu wrapper to perform staging checks, authentication, and locking. Their function bodies do not consistently enforce those boundaries themselves.

Apps Script editor execution can invoke top-level functions directly. Consequently, route-level authentication and staging checks do not protect a function when it is invoked directly from the editor, a trigger, or another script entry point.

This audit identifies **candidate HIGH direct-execution surfaces**, not proof of an actual unauthorized execution. The next implementation must not blindly add guards to every helper: some are internal functions called under an existing lock, some are invoked from authenticated dispatchers, and adding a lock/assertion at the wrong layer can create nested-lock deadlocks or break intended flows.

## 1. Domain mutation surface

### Code.gs

| Function | Resource/effect | Source boundary observed | Direct-run assessment |
|---|---|---|---|
| `setUserOffline(username)` | Writes USERS column F | No internal staging assertion or authorization check; resolves active spreadsheet | HIGH — direct invocation can change a user status. |
| `sinkronkanStatusPelanggan(ss,...)` | Writes customer balance/status and related meter fields | Accepts arbitrary Spreadsheet object; no target-ID assertion | HIGH as a callable writer; target spreadsheet provenance is caller-controlled. |
| `catatMeterPelanggan(...)` | Writes INPUT METER/customer state and may store photo | Uses active spreadsheet; no internal staging assertion/auth check at function entry | HIGH — route/menu caller protections do not apply to direct execution. |
| `revisiMeterPelanggan(...)` | Revises meter data/history | Uses active spreadsheet; no internal staging assertion/auth check at function entry | HIGH. |
| `batalCatatMeter(...)` | Cancels meter record and updates related state | Uses active spreadsheet; no internal staging assertion/auth check at function entry | HIGH. |
| `prosesPembayaran(...)` | Payment/customer/history writes | Uses active spreadsheet; no internal staging assertion/auth check at function entry | HIGH; do not modify until T4 is unblocked and full entrypoint contract is ready. |
| `revisiPembayaranApi(data, session)` | Payment revision and recovery journal operations | Receives session object; function body does not itself establish authenticated session | HIGH direct-call surface; T4 implementation remains blocked. |
| `batalkanPembayaran(..., sessionOrName,...)` | Cancels payment and resumes pending recovery | Accepts session/name argument; function body does not itself establish authenticated session | HIGH direct-call surface; T4 implementation remains blocked. |
| `rekonsiliasiKas(...)` | Writes reconciliation transaction rows | Uses active spreadsheet; no internal staging assertion/auth check at function entry | HIGH. |
| `eksekusiTutupPeriode(...)` | Archives/changes monthly operational state | Called by guarded menu and guarded API path; helper itself lacks staging assertion | HIGH; already identified in Audit #66/#67. |
| `bersihkanFotoArsipLama_(...)` | Deletes Drive photos and clears archive links | Owns ScriptLock, but resolves active spreadsheet and has no independent staging assertion | HIGH resource-mutating helper; preserve its lock ownership and avoid wrapping it in another lock. |
| `resetSemuaDataOperasional_(ss)` | Clears operational rows, deletes archive tabs/photos | Active-spreadsheet fallback; no intrinsic target assertion | MEDIUM-HIGH, already identified in Audit #71. |

`konfirmasiTutupPeriode`, menu dialogs, `dialogBersihkanFotoArsipLama`, and `resetTotalDenganKonfirmasi` have menu-level staging checks. Those checks protect the wrappers, not the underlying helper when directly invoked.

### Photo storage exception

`simpanFotoMeterKeDrive(...)` obtains its folder through `getStagingPhotoFolder_()`. That helper routes through staging configuration validation before returning the configured folder. This is a stronger boundary than the domain mutators above. It still does not make the caller's spreadsheet target safe, nor does it prove the configured Drive folder is actually isolated at runtime.

## 2. API mutation helpers and dispatcher reliance

The following globally declared functions mutate spreadsheet or account state and are designed to be called by the API dispatcher:

| Function | Expected dispatcher boundary | Internal function-level enforcement |
|---|---|---|
| `tambahUserBaru(data)` | Admin route/authentication | Function accepts data only; does not establish session itself. |
| `updateUserApi(data, session)` | Admin route/authentication | Receives a session object; no independent token validation. |
| `deleteUserApi(data, session)` | Admin route/authentication | Receives a session object; no independent token validation. |
| `addCustomerApi(data)` | Role-checked API route | Function accepts data only; no independent session validation. |
| `deleteCustomerApi(data)` | Role-checked API route | Function accepts data only; no independent session validation. |
| `updateCustomerApi(data)` | Role-checked API route | Function accepts data only; no independent session validation. |
| `updateSettingsApi(settings, alasan)` | Admin route/authentication | Function accepts settings/reason; no independent session validation. |
| `submitRevisionRequestApi_(data, session)` | Authenticated revision-request route | Receives session object; direct caller can supply a fabricated object. |
| `approveRevisionRequestApi_(data, session)` | Admin route/authentication | Receives session object; no independent token validation. |
| `rejectRevisionRequestApi_(data, session)` | Admin route/authentication | Receives session object; no independent token validation. |
| `resetAllDataApi_(data, session)` | Admin route/authentication + password verification + pending-T4 check | It performs role/password checks itself, but does not independently verify that active spreadsheet is the configured staging spreadsheet. |
| `sinkronkanSemuaDataDariApp(payload)` | Guarded `doPost` dispatcher | Route boundary protects API use; direct editor invocation bypasses dispatcher guard. |
| `syncDatabase(payload)` | Delegates to `sinkronkanSemuaDataDariApp` | Same direct-run concern as delegate. |

The dispatcher is a meaningful control for HTTP calls, but it is not a security boundary for Apps Script editor execution. In particular, functions accepting a plain `session` object must not treat that object as proof of authentication unless it is validated against the server-side session store.

This audit did not reproduce direct execution and did not invoke any function. Findings are derived from top-level declarations and function-entry source. Full route-by-route role matrix remains in prior Wave 1B audit artifacts and must be preserved when designing guards.

## 3. Migration and trigger surfaces

- `migrasiV2(dryRun)` begins with `assertStagingEnvironment_()`; its direct editor entry is staging-gated at source level.
- `migrasiV2DryRun()` delegates to `migrasiV2(true)`, so it inherits that guard.
- `onEdit(e)` takes ScriptLock and updates script cache/data version only; it does not directly mutate business rows in the inspected body. It lacks a staging assertion, but its present source effects are cache/version maintenance.
- Whether installable triggers exist, their owners, and which Apps Script project they belong to cannot be established from repository source. Inspect the actual staging Apps Script Triggers UI before runtime tests.

## 4. Why a blanket guard patch is unsafe

1. **Lock reentrancy:** some functions are called from wrappers that already hold ScriptLock; some helpers such as `bersihkanFotoArsipLama_` acquire their own lock. Adding locks at both levels can deadlock or cause avoidable lock failures.
2. **Target ambiguity:** several helpers accept a Spreadsheet object while others use the active spreadsheet. A guard must validate the actual target, not merely the active spreadsheet.
3. **Session provenance:** a plain object passed as `session` is not equivalent to a validated session token. A direct-call guard must not accept caller-supplied role strings as authentication.
4. **T4 coupling:** payment create/revise/cancel functions must remain untouched until T4 journal/recovery design and all entry points are ready.
5. **Trigger behavior:** simple/installable triggers have different execution contexts and may not support UI operations. A generic guard cannot assume menu context.
6. **Drive side effects:** photo/archive cleanup requires validating the target spreadsheet and Drive tree before deletion; spreadsheet-only checks are insufficient.

## 5. Candidate source allowlist for a later, separately approved guard wave

This is a proposed mapping, not implementation authorization.

| File | Candidate functions | Scope |
|---|---|---|
| `StagingConfig.gs` | Add target-object validator if needed | Read-only validation of actual Spreadsheet ID against expected staging ID; fail closed. |
| `Code.gs` | `setUserOffline`, `sinkronkanStatusPelanggan`, `catatMeterPelanggan`, `revisiMeterPelanggan`, `batalCatatMeter`, `rekonsiliasiKas`, `eksekusiTutupPeriode`, `bersihkanFotoArsipLama_`, `resetSemuaDataOperasional_` | Guard only after call graph, lock ownership, and explicit target are finalized. |
| `Api.gs` | `tambahUserBaru`, `updateUserApi`, `deleteUserApi`, `addCustomerApi`, `deleteCustomerApi`, `updateCustomerApi`, `updateSettingsApi`, revision-request helpers, `sinkronkanSemuaDataDariApp` | Validate trusted invocation/session provenance and staging target without trusting caller-supplied session objects. |
| `Setup.gs` | Ten global setup helpers and orchestrator | Covered by Audit #71; do not duplicate or widen without a consolidated patch plan. |

**Explicitly excluded from this candidate wave:** `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, T4 pending-journal helpers, canonical fingerprint envelope, billing calculations/formulas, offline queue/IndexedDB, spreadsheet schema redesign, production resource IDs, and frontend code.

## 6. Runtime evidence gate

Before any mutative staging test:
1. Verify Apps Script project ID and deployed source/version correspondence.
2. Verify active spreadsheet ID and `AMS_EXPECTED_SPREADSHEET_ID`.
3. Verify environment ID and root/photo/backup/snapshot Drive folder IDs and parent relationships.
4. Inspect actual triggers and trigger owners.
5. Verify the project is isolated from production spreadsheet and Drive resources.
6. Prepare disposable staging fixtures and fault-injection/rollback procedures.
7. Approve a per-function implementation allowlist and test matrix.

No Apps Script functions were run. No Spreadsheet, Drive, Script Properties, Cache, deployment, trigger, or Cloudflare resource was read or changed. No test result is claimed.

## Final disposition

- **HIGH:** direct execution of core domain mutators can bypass dispatcher/menu staging and authentication boundaries.
- **HIGH:** API helper functions that rely on a supplied session object do not independently prove that the session is genuine.
- **HIGH:** Drive archive cleanup requires target and Drive-root isolation checks before any direct execution.
- **BLOCKED:** no implementation until runtime staging identity is proven and a minimal per-function allowlist is approved.
- PR #16 remains Draft/open/unmerged; no merge, deployment, or production mutation is authorized.