# Standalone Apps Script Runtime Harness

**Status:** ADDED; NOT YET EXECUTED IN GOOGLE APPS SCRIPT.

Create a new standalone Apps Script project and add only `CanonicalFingerprintEnvelope.gs` and `CanonicalFingerprintEnvelopeGasTests.gs`. Run `runCanonicalFingerprintEnvelopeGasTests_()`. Expected result: `ok: true`, 5 fixtures, 22 assertions. Any mismatch throws.

The runner checks exact canonical text, UTF-8 hex, SHA-256 for all five synthetic vectors, sparse-array rejection, prototype-sensitive duplicate rejection, invalid domain/version/NaN, lone-surrogate escaping, and null/empty/zero distinction.

It uses only the Apps Script runtime `Utilities` service plus standard JavaScript. It does not access Sheets, Drive, Properties, Cache, UrlFetch, transaction data, or any AMS deployment. Do not bind it to an AMS spreadsheet or deploy it. A pass validates only the generic envelope implementation in actual Apps Script V8, not business schemas or payment idempotency.
