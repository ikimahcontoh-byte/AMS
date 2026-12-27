# Audit #80 — Current-Head Source Revalidation of the Staging Guard Allowlist

Date: 2026-12-27  
Repository: `ikimahcontoh-byte/AMS`  
Branch: `work/wave1b-hardening-review`  
PR: #16 — OPEN / DRAFT / UNMERGED  
Reviewed head before this documentation commit: `bf8a530c9a2ef84708cc906ba97d8f7a9dff5691`

## 1. Purpose and limits

This is a fresh static-source revalidation of the conditional staging-guard implementation boundary already mapped in Audit #73. It does not replace the runtime identity gate E-01–E-10 in Audit #74. No Apps Script function was executed; no Apps Script project, deployment, trigger, Script Properties, Spreadsheet, Drive resource, or production system was accessed or changed.

## 2. Current-source observations

### 2.1 Active-spreadsheet-only assertion remains the core boundary gap

In `StagingConfig.gs`, `assertStagingEnvironment_()` obtains its target using `SpreadsheetApp.getActiveSpreadsheet()` and compares that ID to `AMS_EXPECTED_SPREADSHEET_ID`. It does not accept and validate an explicit Spreadsheet object supplied by a caller.

Consequence: a caller that receives or resolves a Spreadsheet object independently cannot rely on this assertion alone to prove that the object it is about to mutate is the configured staging spreadsheet. The next implementation must introduce a target-aware validator while preserving the existing no-argument behavior for menu and web-app entry points.

### 2.2 Setup helpers are still globally callable mutators

`Setup.gs` exposes all ten `setupSheet*` functions as global functions. They accept `(ss, forceReset)`; several helpers fall back to `SpreadsheetApp.getActiveSpreadsheet()` when `ss` is absent. The helpers can clear sheets, write headers/data/formulas, create sheets, or insert columns. `forceReset === true` permits destructive rebuild behavior.

The orchestrator `setupSemuaSheetInternal_(forceReset)` resolves the active spreadsheet and invokes the helpers. A guard only at an outer menu wrapper is insufficient to protect direct editor invocation or a helper called with a different Spreadsheet object.

Implementation must validate the actual target inside each public helper before its first mutation. Destructive force-reset behavior must be denied unless reached through a narrowly controlled, already-authorized internal path. Do not alter sheet names, column layouts, formulas, billing logic, or setup semantics as part of this guard patch.

### 2.3 Emergency password reset is an unguarded editor entry point

`Api.gs` still exposes `resetPasswordAdminDarurat(usernameInput, passwordBaruInput)` and `jalankanResetAdminDarurat()`. The reset function writes the USERS sheet and revokes session/cache state. It does not establish staging identity internally before mutation.

This entry point must fail closed outside the explicitly configured staging project/target. Do not expose it through a new API route and do not redesign authentication as part of this patch.

### 2.4 Domain mutators remain dependent on their callers

Current `Code.gs` source confirms that `catatMeterPelanggan`, `revisiMeterPelanggan`, `batalCatatMeter`, and `eksekusiTutupPeriode` resolve the active spreadsheet internally. Their safety depends on the caller path. The target-aware guard must be placed at the narrowest common safe boundary without introducing nested ScriptLock acquisition or changing transaction/business semantics.

T4 payment functions remain explicitly excluded from this workstream.

### 2.5 Existing API and bootstrap guards are not a substitute for worker target validation

The current request wrapper and staging bootstrap provide outer checks, but outer validation does not by itself prove that every explicit Spreadsheet object passed into a downstream worker is the expected staging target. Any worker-boundary change must preserve the existing authentication and authorization flow; a caller-supplied session object is not independent proof of authentication.

## 3. Refined conditional implementation boundary

The source-level candidate remains conditional on E-01–E-10 all being PASS and reviewed:

| Phase | File | Permitted scope | Explicit exclusions |
|---|---|---|---|
| A | `StagingConfig.gs` | Add a target-aware assertion accepting an explicit Spreadsheet object; retain current active-spreadsheet wrapper; fail closed for missing/mismatched target/config | No property provisioning, no Drive/Sheet mutations, no new environment model |
| B | `Setup.gs` | Guard all ten public setup helpers before first mutation; restrict destructive `forceReset` use to the existing controlled orchestration path; remove unsafe implicit target fallback where safe | No schema/header/formula/layout changes; no setup redesign |
| C | `Api.gs`, `Code.gs` | Guard emergency reset and operational reset against the exact validated target; preserve existing auth and backup sequencing | No password/auth redesign, no payment changes, no reset behavior expansion |
| D | `Code.gs` | Add target boundary to the non-payment domain mutators and period close helper; avoid nested lock acquisition | No billing formula/calculation changes, no payment lifecycle changes |
| E | `Api.gs` | Validate worker target provenance where explicit Spreadsheet objects are passed; preserve current request authentication path | No session redesign, no client/offline queue changes |

This table refines but does not activate the conditional allowlist in Audit #73. No source implementation is authorized by this document alone.

## 4. Required implementation tests after the runtime gate opens

At minimum, isolated tests must prove:
1. Correct staging Spreadsheet target is accepted.
2. Wrong Spreadsheet target is rejected before the first write/clear/insert/delete.
3. Missing target and missing/malformed expected ID fail closed.
4. Each public setup helper rejects direct invocation against a non-staging target, including `forceReset=true`.
5. Legitimate controlled setup orchestration still works on a disposable staging copy.
6. Emergency reset and operational reset reject wrong targets before USERS/session or operational data mutation.
7. Domain mutators reject wrong targets before any sheet or Drive mutation.
8. Existing lock ownership is preserved; no nested ScriptLock deadlock is introduced.
9. Existing authorization behavior, Sheets schema, formulas, billing calculations, payment logic, offline queue, and PWA behavior remain unchanged.

Static syntax checks alone are insufficient. Apps Script runtime tests and disposable staging Sheet/Drive fault-boundary tests are required.

## 5. Gate status and decision

- E-01–E-10: UNKNOWN pending owner-side read-only runtime evidence.
- Implementation status: BLOCKED pending runtime identity evidence and review.
- T3 runtime verification: NOT PROVEN.
- T4-01: BLOCKED and excluded.
- T7-01: remains bounded, read-only diagnostic.
- PR #16: keep OPEN / DRAFT / UNMERGED.
- No deployment or production resource mutation is authorized or performed.

**Decision:** preserve the conditional allowlist; do not begin staging-guard source edits until the actual Apps Script project and all linked resources are proven to be isolated staging resources.
