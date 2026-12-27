# PR #10 → PR #16 GAS Integration Compatibility Review

Date: 2026-12-28
Repository: `ikimahcontoh-byte/AMS`
Comparison baseline: PR #10 merge commit `63f931111fda38ffb16bedf82c217a88a7459297`
Comparison target: PR #16 head `126f318a51dbbedffc3d11835901197fe4f202a9`

## 1. Scope and evidence boundary

This is a repository-source comparison only. It does not inspect the live Apps Script editor, deployment version, Script Properties, spreadsheet contents, Drive permissions, triggers, or Google runtime. It does not establish that the uploaded staging project currently matches either repository revision.

The user confirmed that the six deployed GAS source files are intended to originate from PR #10, including `Migrasi.gs`. The user also confirmed PR #16 has not yet been copied into the live GAS project.

## 2. File identity comparison

The following SHA values are identical at the PR #10 merge commit and PR #16 head:

| File | Git blob SHA | Result |
|---|---|---|
| `Setup.gs` | `ffb342ec83ee6118277f31cabf68e48fd796161a` | Identical |
| `Migrasi.gs` | `d61097bd944bf6a9745cbd4729d27fdbb83ab074` | Identical |
| `StagingConfig.gs` | `b3e7ae3065dd076f82afab1b4ef5d27817416b16` | Identical |
| `StagingBootstrap.gs` | `6d4e43599e102b660ec4d2a068bd5a38a42cfba2` | Identical |

Therefore PR #16 did not modify these four files relative to the selected PR #10 merge commit.

The two overlapping files changed:

| File | PR #10 blob SHA | PR #16 blob SHA | Result |
|---|---|---|---|
| `Api.gs` | `57f9713f440c34bc8e1545460c01173458801127` | `98e3841585068f37937ef987aabad9af888a99c8` | Changed |
| `Code.gs` | `4edc311303ba722137727672047e51ba896e0837` | `f001a9dd9e2cf2ecaf1a535b1284df60ce885c6f` | Changed |

Two new GAS files are present in PR #16:

- `CanonicalFingerprintEnvelope.gs`
- `CanonicalFingerprintEnvelopeGasTests.gs`

## 3. API.gs source-level change map

Compared function declarations and bodies show these existing functions changed:

- `doPost`
- `resetAllDataApi_`
- `deleteCustomerApi`
- `updateCustomerApi`
- `buildInputMeterSyncRow_`
- `sinkronkanSemuaDataDariApp`

New helper declarations include:

- `t3Snap`
- `t3Restore`
- `t3Eq`
- `t3Verify`
- `t3VerifySnap`
- `t3Cleared`

The PR #16 `doPost` retains the staging assertion before action dispatch. A simple source count found two occurrences of `assertStagingEnvironment_()` in both versions. This count is only a source-presence check; it is not proof every callable path or runtime target is safe.

The `replace-master` implementation contains snapshot, rollback, and read-back verification logic in PR #16. It also tracks newly uploaded photo references for cleanup. This needs to remain paired with the unchanged staging folder boundary code from PR #10.

## 4. Code.gs source-level change map

Existing changed functions:

- `onOpen`
- `prosesPembayaran`
- `sinkronkanBarisArsipTransaksi_`
- `revisiPembayaranApi`
- `batalkanPembayaran`
- `dialogBersihkanFotoArsipLama`

New helper/entrypoint declarations:

- `kunciPendingTransaksiT4_`
- `ambilPendingTransaksiT4_`
- `cariPendingPelangganT4_`
- `cariPendingTransaksiT4ApaPun_`
- `simpanPendingTransaksiT4_`
- `selesaikanPendingTransaksiT4_`
- `diagnostikKonsistensiTransaksi_`
- `jalankanDiagnostikKonsistensiTransaksi`

The PR #16 menu adds a read-only transaction consistency diagnostic. Its menu entrypoint calls `requireStagingMenuAction_()` before running the diagnostic. A simple source count found ten `requireStagingMenuAction_()` occurrences in PR #10 and eleven in PR #16.

Important: PR #16 also includes partial T4 pending-payment recovery helpers and changes payment-related functions. This is not equivalent to a completed or runtime-proven T4-01 implementation. The existing T4 readiness gate remains BLOCKED. Do not interpret the presence of these functions as permission to deploy or activate the payment recovery path.

## 5. Canonical envelope files

`CanonicalFingerprintEnvelope.gs` adds the isolated Apps Script canonical-envelope encoder.

`CanonicalFingerprintEnvelopeGasTests.gs` adds a standalone synthetic test runner. Its header states that it does not access Sheets, Drive, Properties, Cache, UrlFetch, or the AMS deployment. The runner still needs execution in a disposable/test Apps Script project to establish actual GAS runtime parity; repository presence and CI success do not execute it.

## 6. Integration risks and constraints

1. Do not replace the live `Api.gs` or `Code.gs` by blind copy/paste. Both contain substantial changes, including payment-path changes.
2. Keep `Setup.gs`, `Migrasi.gs`, `StagingConfig.gs`, and `StagingBootstrap.gs` unchanged during the first integration review; their repository blobs are identical between the compared revisions.
3. The PR #16 staging assertion counts in `Api.gs` are unchanged, and the menu guard count in `Code.gs` increases by one for the new diagnostic. These counts do not prove all direct-call surfaces are protected.
4. T3-02 source rollback logic is not ACID and is not proven against abrupt termination, Drive failure, or real Sheets behavior.
5. T4-01 remains BLOCKED. No payment-recovery deployment or operational use is authorized by this comparison.
6. T7-01 is a bounded read-only mirror diagnostic, not full payment lifecycle reconciliation.
7. The uploaded runtime configuration records `AMS_ENVIRONMENT_ID=AMS-STAGING`, while the PR #10 README example specifies `AMS-STAGING-WAVE1B`. The current `StagingConfig.gs` source checks that this property is non-empty but does not hard-code either value. Decide and document the intended environment identifier; do not change Script Properties during this review.

## 7. Recommended next sequence

1. Complete read-only runtime evidence E-01–E-10 from Audit #74.
2. Verify live GAS project identity and source parity for all six PR #10 files.
3. Verify active deployment version/source parity and trigger inventory.
4. Resolve the intended `AMS_ENVIRONMENT_ID` naming convention without changing runtime properties until reviewed.
5. Review the PR #16 `Api.gs` and `Code.gs` patches against the live PR #10 source, including staging guard call paths and payment recovery side effects.
6. Only after the staging identity gate is satisfied, prepare a per-file integration allowlist and test plan. Keep PR #16 open/draft/unmerged and do not deploy.

## 8. Verdict

**Source compatibility: PARTIAL / REVIEW REQUIRED.**

Four of the six PR #10 staging-support files are byte-identical at the compared repository revisions. The two overlapping core files, `Api.gs` and `Code.gs`, have material changes and require careful controlled integration review. Two new canonical-envelope GAS files are isolated additions.

**Runtime parity: UNKNOWN.** This report does not establish that the live GAS project or deployment matches PR #10 or PR #16.

**Deployment recommendation: DO NOT DEPLOY PR #16 GAS changes yet.** Complete E-01–E-10 and the targeted source/entrypoint review first.


## 9. PR description consistency note

The PR #16 description currently states that T4 business mutation semantics remain unchanged and that no recovery workflow is implemented. However, the source comparison above shows new pending-intent helpers and modifications to `prosesPembayaran`, `revisiPembayaranApi`, `batalkanPembayaran`, customer update/delete paths, reset, and master synchronization. This is a documentation/source-scope mismatch that must be reconciled before any integration or deployment decision.

This observation does not establish that the new recovery path is correct or complete. It strengthens the requirement to keep T4 blocked and to review the exact payment write/replay behavior against the T4 readiness gate.
