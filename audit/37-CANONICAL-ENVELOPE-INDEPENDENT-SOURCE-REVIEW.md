# Wave 1B — Independent Source Review of Canonical Envelope Harness

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 (Draft; unmerged)  
**Scope:** static review of the isolated TypeScript/Apps Script encoders, Vitest harness, package scripts, and CI trigger configuration. No runtime or external resource access.

## 1. Review result

The generic envelope implementations are structurally aligned at source level:

- Both use the same tagged positional array: `["ams-fingerprint", domain, schemaVersion, ...orderedFields]`.
- Both reject empty domain, invalid schema version, malformed field pairs, duplicate names, non-scalar values, and non-finite numbers.
- Both serialize with compact `JSON.stringify` and produce lowercase hex for UTF-8 bytes and SHA-256.
- Apps Script duplicate detection now uses a null-prototype map, avoiding inherited-property collisions.
- TypeScript uses `TextEncoder` and Web Crypto SHA-256; Apps Script uses `Utilities.computeDigest` and Blob UTF-8 bytes.

This is a source-level consistency assessment only. It is not a cryptographic certification or runtime parity result.

## 2. Harness review

The Vitest suite currently covers:
- Five known-answer fixtures.
- Full output comparison between TypeScript and the .gs helper executed in Node VM.
- Duplicate names, including prototype-sensitive names.
- Non-finite and unsupported values.
- Unicode payload parity, NFC/NFD distinction, and preservation of surrounding spaces.
- Ordered-field sensitivity.
- JSON negative-zero equivalence.
- Fixture byte, BOM/newline, and digest checks using Node crypto.

Important limitation: the .gs helper runs with a Node-provided `Utilities` test double. It does not call Google's actual Apps Script service implementation. A real disposable Apps Script test remains mandatory.

## 3. CI trigger gap confirmed

The current `.github/workflows/ci.yml` runs on pushes and pull requests targeting `main` only. PR #16 targets `staging/wave1b-transaction-safety`, so the normal pull-request workflow is not triggered for this PR.

The workflow itself already runs the desired project checks:
1. `bun install --frozen-lockfile`
2. `bun audit --audit-level=high`
3. `bun run lint`
4. `bun run test`
5. `bun run build`

No workflow file was changed in this review. Changing its branch filters is a separate CI-scope change and should be approved/reviewed independently rather than silently broadening repository automation.

## 4. Remaining verification blockers

| Gate | Status | Required evidence |
|---|---|---|
| Vitest | NOT RUN | Actual command output and exit code |
| TypeScript check | NOT RUN | Actual `bun run lint` output and exit code |
| Production build | NOT RUN | Actual `bun run build` output and exit code |
| Dependency audit | NOT RUN | Actual `bun audit --audit-level=high` output |
| Google Apps Script runtime | NOT RUN | Disposable isolated project execution with synthetic input |
| Cross-runtime real parity | NOT RUN | Same vectors through browser/Node and actual GAS runtime |

## 5. Safety and contract status

- The helpers are not imported by application code.
- No payment creation, revision, cancellation, reconciliation, meter, master-data, offline queue, or approval path uses the encoder.
- No transaction journal, spreadsheet schema, ScriptProperties, CacheService, Drive, or live Sheets resources were changed.
- No GAS deployment was created or updated.
- No business decisions in #33/#35 are considered closed by this generic helper.
- T4-01 remains OPEN and is not safe to integrate.

## 6. Recommended next action

Run the repository's existing checks from the Codespaces working tree on this branch and retain exact logs. Separately, create a disposable Apps Script project that contains only the isolated helper and synthetic known-answer vectors; do not bind it to any staging or production spreadsheet, Drive folder, or web app deployment. Resolve the CI branch-filter change separately before relying on automatic PR checks.
