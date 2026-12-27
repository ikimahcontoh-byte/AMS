# Wave 1B — Canonical Fingerprint Contract Closure

**Branch:** `work/wave1b-hardening-review`  
**Mode:** documentation-only; no app code, Google Sheets/Drive, Properties, Cache, migration, or deployment mutation.  
**Status:** PROPOSED V1 BASELINE — NOT RUNTIME-VERIFIED.

## 1. Decision

Documents #21 and #27 establish the correct design direction but explicitly leave field-level semantics and byte-level test vectors to be frozen. It is unsafe to write a canonicalizer that hashes guessed business fields. This document freezes the encoding proposal and identity invariants, while identifying the exact source-mapping blockers that must be resolved before code can use fingerprints for deduplication or mutation.

Proposed independent versions:
- `canonicalEncodingVersion = 1`
- `intentFingerprintVersion = 1`
- `operationFingerprintVersion = 1`

These versions are proposals, not released schemas. No digest may authorize mutation until field maps, fixtures, and browser/GAS parity pass.

## 2. Canonical encoding proposal

Use a positional tagged array, not raw request JSON or object enumeration:

```json
["ams-fingerprint","payment.create",1,
 ["customerId","C-001"],
 ["amountMinor","125000"]]
```

The first three elements are protocol tag, exact operation domain, and schema version. Remaining elements are two-element `[fieldName, typedValue]` pairs in a fixed schema-defined order.

Normative v1 mechanics:
1. Serialize the canonical array as compact JSON, UTF-8 without BOM or trailing newline.
2. Hash those exact bytes using SHA-256; store lowercase hexadecimal (64 chars).
3. Strings use Unicode NFC. Trimming and case folding are field-specific, never global.
4. Distinguish absent, null, empty string, zero, and invalid. Required missing/invalid fields reject before hashing.
5. Money is validated integer Rupiah/minor units, encoded as base-10 digits without locale separators. Reject fraction, NaN, Infinity, exponent notation, overflow, and implicit defaulting.
6. Meter decimal precision/rounding must be derived from actual domain validators before choosing an encoding; no silent rounding.
7. Period/date uses an explicit fixed business format and timezone rule. Freeze the business date at intent creation; never recompute it on retry.
8. Preserve array order if apply preserves it. If order-insensitive semantics are chosen, sort both apply input and canonical representation by the same unique stable key.
9. No arbitrary nested objects; expand fields into schema-defined pairs.
10. Exclude transport/attempt metadata: `requestId`, queue item ID, retry count/time, network flags, session token, and server request timestamp. Actor belongs in audit metadata unless explicitly a business effect.
11. Compare canonical text, UTF-8 byte hex, and digest hex between TypeScript and GAS. Any mismatch fails closed.

## 3. Candidate business field allowlists

These are derived from #21 and #28 and must be checked against actual final backend writes, not just UI payloads.

| Operation | Intent fingerprint | Operation fingerprint |
|---|---|---|
| Payment create | deployment/workbook scope; canonical customer ID; accepted payment amount; method; frozen business period/date; stored business note | all intent fields plus reserved `noTransaksi` and every additional value that changes persisted payment effects |
| Payment revise | not used for payment-create pending lookup | target `noTransaksi`; new amount; new method; stored note; reason; closed-period/override semantics when they affect permission or resulting state |
| Payment cancel | not used for payment-create pending lookup | target `noTransaksi`; reason; period/override semantics affecting permission or resulting state |
| Meter record | not used for payment-create pending lookup | customer ID; meter value; reading period/cycle; immutable photo content digest or explicit null |
| Replace-master | not used for payment-create pending lookup | workbook/deployment scope; replace-master mode; settings actually applied; complete ordered customer and meter rows actually applied; stable photo content digests where relevant |

For each operation, every value that changes persisted business effects must be included. Preconditions/authorization evidence and audit metadata are stored and validated separately unless a specific business rule makes them part of the effect. Do not hash fields merely because they exist in a transport object.

## 4. Mandatory source-to-schema mapping before implementation

For every field above, record: actual source payload path/type; existing validation and normalization; exact backend write target; whether it is effect/precondition/audit metadata; canonical field name/type; and behavior for absent/null/empty/zero/invalid/legacy values.

The following are explicit blockers, not assumptions:
- Payment accepted amount versus amount actually applied after arrears/overpayment rules.
- Exact source and Asia/Jakarta semantics for payment date and period.
- Revision note/reason/period-override fields and defaults.
- Cancellation reason and override semantics.
- Meter precision/range and conversion from data URL/IndexedDB photo references to content bytes.
- Replace-master row ordering, optional fields, photo references, and explicit handling of transaction payloads that replace mode does not apply.

Trace final backend writes and validators. UI labels alone are not sufficient evidence. If a source value cannot be mapped unambiguously, reject/fail closed rather than invent a default.

## 5. Identity and idempotency invariants

- `operationId` format is `ams1:<operation-kind>:<UUID-v4>`; create once per explicit intent and persist before side effects.
- `operationId`, `noTransaksi`, `actionId`, `requestId`, and queue `item.id` are distinct identities.
- Payment `intentFingerprint` excludes `noTransaksi`; final `operationFingerprint` includes the reserved `noTransaksi`.
- Same operation ID + same operation fingerprint + same version returns existing status/result; it never reapplies business writes.
- Same operation ID + different fingerprint, or an incomparable version, is conflict/fail-closed without business mutation.
- Intent fingerprint supports pending lookup; it is not a permanent duplicate-payment rule. A legitimate new payment after the earlier operation is terminal requires explicit new intent and new operation ID.
- One payment can have at most one successful cancellation/refund.
- Legacy offline queue items without operation identity/fingerprints remain retained and flagged for manual review; never auto-replay or backfill IDs.
- `retryable` never authorizes business replay. Ambiguous lifecycle states require status/recovery handling.

## 6. Shared fixture acceptance matrix

One reviewed fixture corpus must be consumed unchanged by TypeScript and Apps Script. Each valid fixture stores input, expected canonical text, expected UTF-8 byte hex, and independently generated SHA-256 hex. Expected values must not be generated by the implementation under test.

| Group | Cases | Required result |
|---|---|---|
| Encoding | reordered source keys; Unicode NFC/NFD | same canonical bytes after field normalization |
| Nullability | absent/null/empty/zero | distinct unless schema explicitly equates them |
| Numeric | zero, boundaries, fraction, exponent, NaN, Infinity | valid canonical; invalid rejected |
| Date | browser/server timezone variation; invalid date; month boundary | same frozen business date; invalid rejected |
| Payment | same intent, different reserved transaction number | same intent digest; different operation digest |
| Binding | same ID/same digest; same ID/different digest; version mismatch | existing status; conflict; fail closed |
| Arrays | reordered rows; duplicate stable key | same only if apply order is also canonical; duplicates rejected |
| Photo | same bytes via online/offline reference; changed bytes; missing bytes | same digest only for verified same bytes; otherwise reject/manual review |
| Transport | changed request ID, queue ID, attempts, network state | no digest change |
| Legacy | missing photo digest or frozen date | never silently upgraded and replayed as v1 |

## 7. Gates

1. **Source mapping:** complete and review per-operation mapping from payload through validation to final writes.
2. **Fixture freeze:** commit known-answer canonical text/byte/digest fixtures, independently generated and reviewed.
3. **Cross-runtime parity:** TypeScript and GAS match canonical text, bytes, and digest for all fixtures; invalid cases reject identically.
4. **Photo identity:** prove content digest works for online and IndexedDB-backed photos without breaking existing storage compatibility.
5. **Legacy compatibility:** prove legacy queue retention and no automatic replay/identity backfill.
6. **Journal:** only after staging resource isolation is independently verified and separate provisioning authorization exists.
7. **Mutation:** fingerprints may authorize deduplication/mutation only after all prior gates and every entry point are integrated.

## 8. Safety boundary and conclusion

No application code or Google resource was changed. No canonicalizer, fixture runner, journal, recovery path, or runtime parity is claimed to exist or pass. This document does not alter D-01–D-18 or authorize staging/production resource provisioning.

**DESIGN BASELINE NARROWED; IMPLEMENTATION GATES OPEN.** The encoding envelope and identity invariants are proposed v1. Source-to-schema mapping, independent fixtures, GAS/browser parity, photo semantics, staging isolation, and journal lifecycle remain prerequisites.