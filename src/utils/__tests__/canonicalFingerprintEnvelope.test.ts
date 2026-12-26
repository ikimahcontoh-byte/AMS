import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import { encodeCanonicalEnvelope } from '../canonicalFingerprintEnvelope';

const fixtures = [
  {
    domain: 'payment.create',
    fields: [['customerId', 'C-001'], ['amountAppliedMinor', '125000']],
    canonicalText: '["ams-fingerprint","payment.create",1,["customerId","C-001"],["amountAppliedMinor","125000"]]',
    utf8Hex: '5b22616d732d66696e6765727072696e74222c227061796d656e742e637265617465222c312c5b22637573746f6d65724964222c22432d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c22313235303030225d5d',
    sha256Hex: '34452626f21ffe5bfc8a53ec82a63d95efd7aeb1d871094369d3b7bc25eb51a5'
  },
  {
    domain: 'payment.revise',
    fields: [['transactionId', 'TRX-20261227-001'], ['amountAppliedMinor', '90000']],
    canonicalText: '["ams-fingerprint","payment.revise",1,["transactionId","TRX-20261227-001"],["amountAppliedMinor","90000"]]',
    utf8Hex: '5b22616d732d66696e6765727072696e74222c227061796d656e742e726576697365222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c223930303030225d5d',
    sha256Hex: '85a2fa14fb403c60aa9b7f720e2af0fecc49ee37ea227da33b94f568a81f09e5'
  },
  {
    domain: 'payment.cancel',
    fields: [['transactionId', 'TRX-20261227-001'], ['reason', 'Pembayaran ganda']],
    canonicalText: '["ams-fingerprint","payment.cancel",1,["transactionId","TRX-20261227-001"],["reason","Pembayaran ganda"]]',
    utf8Hex: '5b22616d732d66696e6765727072696e74222c227061796d656e742e63616e63656c222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22726561736f6e222c2250656d6261796172616e2067616e6461225d5d',
    sha256Hex: 'fc24f2998a2f011e66022bafe155dc81a169bedd3194f6d1d527bf2b486b038c'
  },
  {
    domain: 'cash.reconcile',
    fields: [['period', '2026-12'], ['targetCashMinor', '1500000']],
    canonicalText: '["ams-fingerprint","cash.reconcile",1,["period","2026-12"],["targetCashMinor","1500000"]]',
    utf8Hex: '5b22616d732d66696e6765727072696e74222c22636173682e7265636f6e63696c65222c312c5b22706572696f64222c22323032362d3132225d2c5b22746172676574436173684d696e6f72222c2231353030303030225d5d',
    sha256Hex: '1ba1a782738c2776e06d9cbdb6685727a2636685b50462c31fc2c5c13b7de3fd'
  },
  {
    domain: 'meter.record',
    fields: [['customerId', 'C-001'], ['meterValue', '123.456']],
    canonicalText: '["ams-fingerprint","meter.record",1,["customerId","C-001"],["meterValue","123.456"]]',
    utf8Hex: '5b22616d732d66696e6765727072696e74222c226d657465722e7265636f7264222c312c5b22637573746f6d65724964222c22432d303031225d2c5b226d6574657256616c7565222c223132332e343536225d5d',
    sha256Hex: 'a1f260680d9ddcb5c6fd9556fcdd9405f9844166440e76ca38a4ac0713ab5e47'
  }
] as const;

function loadGasEncoder() {
  const source = readFileSync(resolve(cwd(), 'CanonicalFingerprintEnvelope.gs'), 'utf8');
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA-256' },
    Charset: { UTF_8: 'UTF-8' },
    computeDigest(_algorithm: string, value: string) {
      return Array.from(createHash('sha256').update(value, 'utf8').digest(), (byte) => byte > 127 ? byte - 256 : byte);
    },
    newBlob(value: string) {
      return { getBytes: () => Array.from(Buffer.from(value, 'utf8'), (byte) => byte > 127 ? byte - 256 : byte) };
    }
  };
  const context: Record<string, unknown> = { Utilities };
  runInNewContext(source + '\nthis.encoder = amsEncodeCanonicalEnvelope_;', context);
  return context.encoder as (input: unknown) => { canonicalText: string; utf8Hex: string; sha256Hex: string };
}

describe('canonical fingerprint envelope — protocol vectors only', () => {
  it.each(fixtures)('matches exact canonical text, UTF-8 bytes, and SHA-256 for $domain', async (fixture) => {
    const input = { domain: fixture.domain, schemaVersion: 1, fields: fixture.fields };
    const ts = await encodeCanonicalEnvelope(input);
    expect(ts).toEqual({
      canonicalText: fixture.canonicalText,
      utf8Hex: fixture.utf8Hex,
      sha256Hex: fixture.sha256Hex
    });
    const gas = loadGasEncoder()(input);
    expect(gas).toEqual(ts);
  });

  it('rejects duplicate field names and non-finite values in both runtimes', async () => {
    const invalid = [
      { domain: 'x', schemaVersion: 1, fields: [['a', '1'], ['a', '2']] },
      { domain: 'x', schemaVersion: 1, fields: [['a', Number.NaN]] }
    ];
    for (const input of invalid) {
      await expect(encodeCanonicalEnvelope(input as never)).rejects.toThrow();
      expect(() => loadGasEncoder()(input)).toThrow();
    }
  });


  it('rejects duplicate prototype-sensitive field names in the Apps Script encoder', () => {
    const encoder = loadGasEncoder();
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const input = { domain: 'x', schemaVersion: 1, fields: [[name, '1'], [name, '2']] };
      expect(() => encoder(input)).toThrow();
    }
  });

  it('preserves ordered fields and encodes non-ASCII text identically', async () => {
    const input = {
      domain: 'payment.cancel',
      schemaVersion: 1,
      fields: [['reason', 'Pembatalan 🚰 — café'], ['actor', 'admin']] as const
    };
    const ts = await encodeCanonicalEnvelope(input);
    const gas = loadGasEncoder()(input);
    expect(gas).toEqual(ts);
    expect(ts.canonicalText.indexOf('reason')).toBeLessThan(ts.canonicalText.indexOf('actor'));
    const reordered = await encodeCanonicalEnvelope({
      ...input,
      fields: [['actor', 'admin'], ['reason', 'Pembatalan 🚰 — café']] as const
    });
    expect(reordered.sha256Hex).not.toBe(ts.sha256Hex);
  });

  it('rejects unsupported scalar values in both encoders', async () => {
    const invalidValues = [undefined, 1n, {}, []];
    for (const value of invalidValues) {
      const input = { domain: 'x', schemaVersion: 1, fields: [['a', value]] };
      await expect(encodeCanonicalEnvelope(input as never)).rejects.toThrow();
      expect(() => loadGasEncoder()(input)).toThrow();
    }
  });


  it('does not apply implicit Unicode normalization or trimming', async () => {
    const nfc = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', '\u00e9']]
    });
    const nfd = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', 'e\u0301']]
    });
    const padded = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', ' e ']]
    });
    expect(nfc.sha256Hex).not.toBe(nfd.sha256Hex);
    expect(padded.canonicalText).toContain(' e ');
    expect(loadGasEncoder()({ domain: 'x', schemaVersion: 1, fields: [['value', '\u00e9']] })).toEqual(nfc);
    expect(loadGasEncoder()({ domain: 'x', schemaVersion: 1, fields: [['value', 'e\u0301']] })).toEqual(nfd);
  });

  it('documents JSON number serialization equivalence for negative zero', async () => {
    const negativeZero = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', -0]]
    });
    const positiveZero = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', 0]]
    });
    expect(negativeZero.canonicalText).toBe(positiveZero.canonicalText);
    expect(negativeZero.sha256Hex).toBe(positiveZero.sha256Hex);
  });

  it('confirms fixtures contain no BOM or trailing newline', () => {
    for (const fixture of fixtures) {
      const bytes = Buffer.from(fixture.utf8Hex, 'hex');
      expect(bytes.toString('utf8')).toBe(fixture.canonicalText);
      expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
      expect(fixture.canonicalText.endsWith('\n')).toBe(false);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256Hex);
    }
  });

  it('serializes lone surrogates and Unicode separators consistently across encoders', async () => {
    const cases = [
      { domain: 'x', schemaVersion: 1, fields: [['value', '\uD800']] },
      { domain: 'x', schemaVersion: 1, fields: [['value', '\u2028\u2029']] },
      { domain: 'x', schemaVersion: 1, fields: [['value', 'line\nfeed\tand\rreturn']] }
    ];
    for (const input of cases) {
      const ts = await encodeCanonicalEnvelope(input as never);
      expect(loadGasEncoder()(input)).toEqual(ts);
    }
    const loneSurrogate = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', '\uD800']]
    });
    expect(loneSurrogate.canonicalText).toContain('\\ud800');
  });


  it('rejects sparse fields, malformed tuples, and invalid envelope headers in both runtimes', async () => {
    const sparse = new Array(2);
    sparse[1] = ['present', 'value'];
    const invalidInputs: unknown[] = [
      { domain: 'x', schemaVersion: 1, fields: sparse },
      { domain: '', schemaVersion: 1, fields: [] },
      { domain: 'x', schemaVersion: 0, fields: [] },
      { domain: 'x', schemaVersion: 1.5, fields: [] },
      { domain: 'x', schemaVersion: Number.POSITIVE_INFINITY, fields: [] },
      { domain: 'x', schemaVersion: 1, fields: [[]] },
      { domain: 'x', schemaVersion: 1, fields: [['only-name']] },
      { domain: 'x', schemaVersion: 1, fields: [['name', 'value', 'extra']] },
      { domain: 'x', schemaVersion: 1, fields: [['', 'value']] }
    ];
    const gas = loadGasEncoder();
    for (const input of invalidInputs) {
      await expect(encodeCanonicalEnvelope(input as never)).rejects.toThrow();
      expect(() => gas(input)).toThrow();
    }
  });

  it('keeps null, empty string, and zero distinct across both runtimes', async () => {
    const values = [null, '', 0] as const;
    const ts = await Promise.all(values.map((value) => encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', value]]
    })));
    const gas = loadGasEncoder();
    const gasResults = values.map((value) => gas({
      domain: 'x', schemaVersion: 1, fields: [['value', value]]
    }));
    expect(new Set(ts.map((result) => result.sha256Hex)).size).toBe(3);
    expect(gasResults).toEqual(ts);
  });

  it('serializes negative zero as JSON zero identically across both runtimes', async () => {
    const negative = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', -0]]
    });
    const positive = await encodeCanonicalEnvelope({
      domain: 'x', schemaVersion: 1, fields: [['value', 0]]
    });
    expect(negative).toEqual(positive);
    expect(loadGasEncoder()({ domain: 'x', schemaVersion: 1, fields: [['value', -0]] })).toEqual(negative);
  });

});
