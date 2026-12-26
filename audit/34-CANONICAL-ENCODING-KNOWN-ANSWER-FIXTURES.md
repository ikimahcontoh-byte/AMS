# Wave 1B — Canonical Encoding Known-Answer Fixtures (Envelope Only)

**Repository:** `ikimahcontoh-byte/AMS`  
**Branch:** `work/wave1b-hardening-review`  
**Status:** INDEPENDENT REFERENCE VECTORS — PROTOCOL ENVELOPE ONLY.  
**Purpose:** validate compact JSON → UTF-8 → SHA-256 byte mechanics independently of the future business-field schemas.

## 1. Critical scope warning

These fixtures test only the proposed tagged-array encoding envelope. The field names and values below are synthetic examples to exercise encoding. They are **not approved payment, revision, cancellation, reconciliation, meter, or production fingerprint schemas**. In particular, they do not settle the open business decisions in document #33.

No production canonicalizer, TypeScript/GAS implementation, fixture runner, transaction journal, queue migration, or mutation guard is included in this commit.

## 2. Normative encoding under test

For each fixture:
1. Use the exact JSON array shown in `canonicalText`.
2. Encode exactly that text as UTF-8, with no BOM and no trailing newline.
3. `utf8Hex` is the exact byte sequence in lowercase hexadecimal.
4. Compute SHA-256 over those exact bytes; `sha256Hex` is lowercase hexadecimal.
5. Do not parse and reserialize the fixture before hashing; the displayed canonical text is the byte authority.

The protocol envelope is:
`["ams-fingerprint", <domain>, 1, ["fieldName", <typedValue>], ...]`

## 3. Known-answer fixtures

### F-001 — payment.create-shaped synthetic envelope

- canonicalText: `["ams-fingerprint","payment.create",1,["customerId","C-001"],["amountAppliedMinor","125000"]]`
- utf8Hex: `5b22616d732d66696e6765727072696e74222c227061796d656e742e637265617465222c312c5b22637573746f6d65724964222c22432d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c22313235303030225d5d`
- sha256Hex: `34452626f21ffe5bfc8a53ec82a63d95efd7aeb1d871094369d3b7bc25eb51a5`

### F-002 — payment.revise-shaped synthetic envelope

- canonicalText: `["ams-fingerprint","payment.revise",1,["transactionId","TRX-20261227-001"],["amountAppliedMinor","90000"]]`
- utf8Hex: `5b22616d732d66696e6765727072696e74222c227061796d656e742e726576697365222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c223930303030225d5d`
- sha256Hex: `85a2fa14fb403c60aa9b7f720e2af0fecc49ee37ea227da33b94f568a81f09e5`

### F-003 — payment.cancel-shaped synthetic envelope

- canonicalText: `["ams-fingerprint","payment.cancel",1,["transactionId","TRX-20261227-001"],["reason","Pembayaran ganda"]]`
- utf8Hex: `5b22616d732d66696e6765727072696e74222c227061796d656e742e63616e63656c222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22726561736f6e222c2250656d6261796172616e2067616e6461225d5d`
- sha256Hex: `fc24f2998a2f011e66022bafe155dc81a169bedd3194f6d1d527bf2b486b038c`

### F-004 — cash.reconcile-shaped synthetic envelope

- canonicalText: `["ams-fingerprint","cash.reconcile",1,["period","2026-12"],["targetCashMinor","1500000"]]`
- utf8Hex: `5b22616d732d66696e6765727072696e74222c22636173682e7265636f6e63696c65222c312c5b22706572696f64222c22323032362d3132225d2c5b22746172676574436173684d696e6f72222c2231353030303030225d5d`
- sha256Hex: `1ba1a782738c2776e06d9cbdb6685727a2636685b50462c31fc2c5c13b7de3fd`

### F-005 — meter.record-shaped opaque-value envelope

- canonicalText: `["ams-fingerprint","meter.record",1,["customerId","C-001"],["meterValue","123.456"]]`
- utf8Hex: `5b22616d732d66696e6765727072696e74222c226d657465722e7265636f7264222c312c5b22637573746f6d65724964222c22432d303031225d2c5b226d6574657256616c7565222c223132332e343536225d5d`
- sha256Hex: `a1f260680d9ddcb5c6fd9556fcdd9405f9844166440e76ca38a4ac0713ab5e47`

F-005 deliberately encodes the meter value as an opaque string. It makes no claim that three decimal places are valid meter precision.

## 4. Independent verification procedure

A verifier must:
- compare the canonical text byte-for-byte, not merely compare parsed JSON values;
- decode `utf8Hex` and confirm it reproduces the exact canonical text;
- independently hash the decoded bytes with a separate SHA-256 implementation;
- fail if there is a BOM, newline, whitespace insertion, key reordering, changed Unicode normalization, or uppercase digest;
- consume these fixtures unchanged in both TypeScript and Apps Script test harnesses when those harnesses are implemented.

The five values were independently rechecked from the literal canonical text using Python's hashlib.sha256 and direct UTF-8 byte encoding. All five SHA-256 digests and all five UTF-8 hexadecimal byte strings matched exactly. This verifies the reference values, not TypeScript/GAS implementation parity.

## 5. Required negative and metamorphic fixtures still outstanding

These vectors do not yet cover:
- NFC/NFD normalization pairs and field-specific trimming.
- absent vs null vs empty vs zero vs invalid values.
- money rejection (fraction, exponent, NaN, Infinity, overflow).
- reordered source object keys producing the same schema-ordered canonical array.
- intent fingerprint excluding reserved transaction ID while operation fingerprint includes it.
- same operation ID / same fingerprint vs changed fingerprint conflict.
- date and Asia/Jakarta cutoff behavior.
- duplicate IDs, row ordering, photo byte digest, and legacy queue retention.

Those cases require a finalized per-operation schema and must not be invented from the synthetic examples here.

## 6. Acceptance status

| Gate | Status |
|---|---|
| Literal canonical text and UTF-8 bytes | DOCUMENTED |
| SHA-256 known answers | GENERATED AND VERIFIED AGAINST PYTHON hashlib.sha256; all five digest and UTF-8 hex values match the literal canonical text |
| TypeScript consumer | IMPLEMENTED IN ISOLATED MODULE; EXECUTION NOT YET VERIFIED |
| Apps Script consumer | IMPLEMENTED AS ISOLATED .gs HELPER; EXECUTION NOT YET VERIFIED IN GOOGLE APPS SCRIPT |
| Cross-runtime parity | VITEST PARITY HARNESS ADDED; NOT YET EXECUTED |
| Business operation schemas | NOT FROZEN |
| Safe mutation/replay | NOT AUTHORIZED |

**Conclusion:** the byte envelope now has reproducible reference vectors and isolated TypeScript/Apps Script implementations with a shared Vitest parity harness. The harness has not yet been executed in this repository or in a real Apps Script runtime. This is not an application integration and does not close T4-01.
