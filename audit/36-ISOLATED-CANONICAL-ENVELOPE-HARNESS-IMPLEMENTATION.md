# Wave 1B — Isolated Canonical Envelope Harness Implementation Record

**Date:** 27 December 2026  
**Branch:** `work/wave1b-hardening-review`  
**PR:** #16 (Draft, unmerged)  
**Mode:** isolated test/helper implementation only; no payment or other business mutation wiring.

## 1. Files added

| File | Purpose | Integration status |
|---|---|---|
| `src/utils/canonicalFingerprintEnvelope.ts` | TypeScript encoder for the tagged positional JSON envelope, UTF-8 hex, and SHA-256 | Not imported by application code |
| `CanonicalFingerprintEnvelope.gs` | Apps Script counterpart using `Utilities.computeDigest` and UTF-8 Blob bytes | Not called by `doPost`, menus, or business functions |
| `src/utils/__tests__/canonicalFingerprintEnvelope.test.ts` | Vitest known-answer tests for all five vectors; executes the .gs helper in a VM with a deterministic Utilities test double | Added; not yet executed |

## 2. Contract implemented

Both helpers currently implement only the generic envelope mechanics:
- Tag: `ams-fingerprint`.
- Domain string and positive safe-integer schema version.
- Ordered array of unique `[fieldName, scalarValue]` pairs.
- Compact `JSON.stringify` representation.
- UTF-8 bytes without an intentionally added BOM or newline.
- Lowercase hexadecimal UTF-8 and SHA-256 outputs.
- Reject empty domain, invalid schema version, malformed/duplicate fields, non-scalar JSON values, and non-finite numbers.

The helpers deliberately do not normalize strings, trim fields, validate Rupiah amounts, interpret dates, define operation-specific schemas, create operation IDs, or calculate business fingerprints. Those rules remain blocked by the decision register and must be implemented in operation-specific adapters only after the open decisions are resolved.

## 3. Test coverage authored

The Vitest suite is designed to:
1. Compare TypeScript output against the exact five known-answer vectors in #34.
2. Execute the Apps Script helper with a VM-provided `Utilities` test double and compare its full output to the TypeScript result.
3. Reject duplicate field names and non-finite numeric values in both implementations.
4. Verify fixture UTF-8 bytes, absence of BOM/trailing newline, and SHA-256 independently using Node crypto.

The F-004 UTF-8 literal was corrected to the exact bytes for the seven-character string `1500000`; its SHA-256 remains the previously independently verified value.

## 4. Verification status — do not overstate

| Check | Status |
|---|---|
| Five fixture literal hashes/bytes independently checked with Python hashlib | PASS (reference data only) |
| TypeScript helper added | COMPLETE |
| Apps Script helper added | COMPLETE |
| Cross-runtime Vitest harness added | COMPLETE |
| Vitest execution in Codespaces/CI | NOT RUN |
| TypeScript type-check/build | NOT RUN |
| Execution in Google Apps Script runtime | NOT RUN |
| Production/staging business routes wired | NO |
| Sheets, Drive, Properties, Cache, queue, or deployment touched | NO |

The VM test double exercises the .gs source semantics but is not a substitute for a real Apps Script runtime. A green local parity test would still not prove Google Apps Script deployment/runtime compatibility.

## 5. Safety boundary

These files are isolated helpers. No caller imports or invokes them. They cannot authorize a payment write, replay, transaction recovery, or queue action. No transaction journal or spreadsheet schema was created. No business logic, billing calculation, authentication, offline queue, or PWA behavior was changed.

T4-01 remains OPEN. Before integration, resolve the business decisions in #33/#35, add negative/metamorphic vectors, run the new test suite and type-check/build, then validate the Apps Script helper in a disposable staging project with synthetic data and no production resources.


## 6. Independent hardening review follow-up

A source review identified that the Apps Script duplicate-name tracker originally used a normal object. Inherited property names (notably `__proto__`, `constructor`, and `toString`) are unsafe keys for that pattern. The tracker now uses `Object.create(null)`, and regression tests cover those names.

Additional tests now cover:
- Unicode payload parity (including an emoji and accented character) across TypeScript and the Apps Script VM harness.
- Field order sensitivity, which is intentional for the positional contract.
- Rejection of undefined, BigInt, object, and array values in both helpers.
- Explicit Node imports for Buffer and process so the strict TypeScript check does not depend on ambient Node globals.

These are source-level/test additions only. They do not resolve the open business decisions or make the generic envelope safe for production mutation identity.


## 7. Scope clarification and normalization boundary

The Vitest parity harness evaluates the Apps Script source in a Node VM with a test double for the Apps Script `Utilities` service. This checks the helper's JavaScript logic and expected byte/digest plumbing, but it is **not** execution inside Google's Apps Script runtime and does not validate the real `Utilities.computeDigest` / `Utilities.newBlob` behavior. A disposable Apps Script runtime check remains mandatory.

The generic envelope deliberately performs no Unicode normalization or trimming. Added metamorphic tests assert that NFC and NFD inputs remain distinct and that surrounding spaces are preserved. Operation-specific adapters may normalize only fields whose business contract explicitly requires it.

JSON serialization maps numeric negative zero and positive zero to the same canonical text. Business money fields must therefore remain strictly validated integer digit strings (as specified in #33), rather than relying on generic JavaScript number serialization.


## 8. Sparse-array parity defect found and closed at source level

A follow-up review found a JavaScript edge case not covered by the original vectors: `Array.prototype.map` and `forEach` skip sparse array slots, but spreading a sparse mapped array into the TypeScript envelope serializes the missing slot as JSON `null`. The Apps Script implementation's `forEach` skipped that same slot entirely. This could produce different canonical bytes for malformed sparse input.

Both encoders now iterate by numeric index and explicitly reject a missing own-property slot. Regression coverage was added for sparse arrays, invalid envelope headers, malformed tuples, and the distinct scalar representations `null`, empty string, and numeric zero.

Status remains source-only: these new tests have been authored but not executed in Vitest or real Apps Script.


## 9. Unicode serialization edge coverage

Added a cross-encoder VM test for:
- A lone UTF-16 high surrogate, which well-formed JSON serialization should escape rather than emit as invalid UTF-8.
- U+2028 and U+2029 line/paragraph separators.
- Embedded newline, tab, and carriage-return control characters.

The test compares the complete TypeScript and Apps Script-helper outputs and asserts the lone surrogate is escaped in canonical JSON. This remains a test authored but not executed; actual Apps Script runtime verification is still required.
