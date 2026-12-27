/**
 * Isolated byte-envelope encoder for T4 protocol experiments.
 * This module does not define business schemas or authorize mutations.
 */
export type CanonicalScalar = string | number | boolean | null;
export type CanonicalField = readonly [name: string, value: CanonicalScalar];

export interface CanonicalEnvelopeInput {
  domain: string;
  schemaVersion: number;
  fields: readonly CanonicalField[];
}

export interface CanonicalEnvelopeOutput {
  canonicalText: string;
  utf8Hex: string;
  sha256Hex: string;
}

function validateInput(input: CanonicalEnvelopeInput): void {
  if (!input || typeof input.domain !== 'string' || input.domain.length === 0) {
    throw new TypeError('domain wajib berupa string non-empty');
  }
  if (!Number.isSafeInteger(input.schemaVersion) || input.schemaVersion < 1) {
    throw new TypeError('schemaVersion wajib integer aman >= 1');
  }
  if (!Array.isArray(input.fields)) throw new TypeError('fields wajib array');
  const names = new Set<string>();
  for (let index = 0; index < input.fields.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input.fields, index)) {
      throw new TypeError(`fields tidak boleh memiliki slot kosong: ${index}`);
    }
    const field = input.fields[index];
    if (!Array.isArray(field) || field.length !== 2 || typeof field[0] !== 'string' || field[0].length === 0) {
      throw new TypeError('setiap field wajib berupa pasangan [nama, nilai]');
    }
    if (names.has(field[0])) throw new TypeError(`nama field duplikat: ${field[0]}`);
    names.add(field[0]);
    const value = field[1];
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
      throw new TypeError(`nilai field bukan scalar JSON: ${field[0]}`);
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError(`nilai numerik tidak finite: ${field[0]}`);
    }
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function encodeCanonicalEnvelope(
  input: CanonicalEnvelopeInput
): Promise<CanonicalEnvelopeOutput> {
  validateInput(input);
  const envelope: unknown[] = [
    'ams-fingerprint',
    input.domain,
    input.schemaVersion,
    ...input.fields.map(([name, value]) => [name, value])
  ];
  const canonicalText = JSON.stringify(envelope);
  const bytes = new TextEncoder().encode(canonicalText);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return {
    canonicalText,
    utf8Hex: toHex(bytes),
    sha256Hex: toHex(new Uint8Array(digest))
  };
}
