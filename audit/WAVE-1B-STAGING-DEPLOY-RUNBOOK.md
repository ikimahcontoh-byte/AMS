# Wave 1B — STAGING deployment and runtime test runbook

> **Safety gate:** this runbook is for the dedicated Apps Script STAGING project only.
> Do not run `clasp push`, `clasp deploy`, or any deployment command until the project ID is independently confirmed in Apps Script Project Settings and matches the STAGING project. The web-app deployment URL is not the Apps Script Script ID.

## 1. Confirm Codespaces branch and source

In the Codespaces terminal:

```bash
cd /workspaces/AMS
git fetch origin
git switch staging/wave1b-transaction-safety
git pull --ff-only origin staging/wave1b-transaction-safety
git status --short --branch
```

Expected branch: `staging/wave1b-transaction-safety`. Stop if there are unexpected local changes; do not discard them.

## 2. Confirm the Apps Script target before pushing

1. Open the dedicated **AMS STAGING** Apps Script project from the staging spreadsheet (Extensions → Apps Script), not the production spreadsheet.
2. In Apps Script **Project Settings**, copy the **Script ID**.
3. Confirm its project belongs to the staging spreadsheet/account and is the project serving the known staging deployment. The `AKfycb...` value in a deployed `/exec` URL is a deployment ID, **not** the Script ID.
4. In Codespaces, inspect the local `.clasp.json` (it is not committed in this repository). Its `scriptId` must exactly match the Script ID copied from the dedicated staging project.
5. If `.clasp.json` is missing or its target cannot be proven, **STOP**. Do not create a new one from a guessed ID and do not push.

Read-only preflight commands, after the target is confirmed:

```bash
clasp status
clasp deployments
```

Check the listed project/deployments against the STAGING project in the Apps Script UI. If any mismatch or ambiguity remains, stop.

## 3. Push source to STAGING only

Only after the Script ID check is complete:

```bash
clasp push
```

Review the CLI file list before confirming. It must contain only the intended Apps Script source files from this branch (including `Code.gs` and `Api.gs`); it must not include frontend files, audit documents, credentials, or production config.

Do not create a new deployment yet. First save the source, run the manual tests below from the staging spreadsheet, and inspect execution logs. If an existing staging web-app deployment uses a pinned version, create/update a staging deployment only after the source has passed the runtime tests. Never deploy from this branch to production.

## 4. Runtime checks — read-only first

### T7-01 diagnostic
- Open the staging spreadsheet.
- Run menu **Diagnostik Konsistensi Transaksi**.
- Inspect Apps Script execution logs.
- Confirm it reports duplicates/missing/mismatched records without writing to any sheet.

### T3-02 master replacement
- Use a disposable staging dataset and staging-only Drive photo folder.
- Test successful replacement with old and new photos; verify the new master rows exist before old photos are trashed.
- Test a controlled write failure before cleanup (do not simulate this against production); verify old photos remain intact.
- Confirm no production Drive folder or photo is touched.

### T4-01 payment recovery
Use a disposable staging customer and a small test transaction. Record the original customer balance and transaction rows first.

For both revision and cancellation, inject a controlled exception at each boundary:
1. after payment mirror write;
2. after customer balance write;
3. after meter status write;
4. after archive mirror write (closed-period case);
5. after final RIWAYAT write/flush but before pending-property deletion.

After each interruption:
- confirm the matching `AIR_T4_PENDING_...` property remains;
- retry the **same** operation (same actionId for revision, same transaction ID for cancellation);
- verify all mirrors converge to the intended values;
- verify customer balance reflects the operation exactly once;
- verify the pending property is deleted only after all writes and `SpreadsheetApp.flush()` succeed;
- verify a different payment/revision/cancellation, customer edit/delete, master sync, and full reset are rejected while a pending intent exists.

Do not use a real customer or production data. If fault injection requires adding temporary code, keep it staging-only, document it, remove it after tests, and re-run syntax/CI checks.

## 5. Stop conditions

Stop and report without merging if:
- Script ID cannot be independently verified as STAGING;
- the CLI lists unexpected files or a non-STAGING project;
- any test changes a balance more than once;
- a pending intent is lost before successful flush;
- any mirror fails to converge;
- the read-only diagnostic mutates data;
- any production URL, spreadsheet, or Drive resource is touched.

## Current status

- CI for code commit `b4159830c639f8768273ee41eac94ccec735d1a3`: PASS.
- Current branch includes additional documentation commits only after that tested code commit.
- Apps Script project target is **not yet verified from this environment**; `.clasp.json` is absent from the repository by design/ignore or local configuration.
- No GAS source has been pushed by this workflow. No deployment or merge has been performed.
