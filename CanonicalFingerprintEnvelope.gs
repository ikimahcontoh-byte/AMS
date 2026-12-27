/**
 * Isolated Apps Script byte-envelope encoder for T4 protocol experiments.
 * No business schema, journal access, or mutation authorization is included.
 */
function amsEncodeCanonicalEnvelope_(input) {
  if (!input || typeof input.domain !== 'string' || input.domain.length === 0) {
    throw new TypeError('domain wajib berupa string non-empty');
  }
  if (typeof input.schemaVersion !== 'number' ||
      !isFinite(input.schemaVersion) ||
      Math.floor(input.schemaVersion) !== input.schemaVersion ||
      input.schemaVersion < 1 ||
      input.schemaVersion > 9007199254740991) {
    throw new TypeError('schemaVersion wajib integer aman >= 1');
  }
  if (!Array.isArray(input.fields)) throw new TypeError('fields wajib array');

  // Null-prototype map avoids inherited keys such as __proto__, constructor, and toString.
  var names = Object.create(null);
  var envelope = ['ams-fingerprint', input.domain, input.schemaVersion];
  for (var fieldIndex = 0; fieldIndex < input.fields.length; fieldIndex++) {
    if (!Object.prototype.hasOwnProperty.call(input.fields, fieldIndex)) {
      throw new TypeError('fields tidak boleh memiliki slot kosong: ' + fieldIndex);
    }
    var field = input.fields[fieldIndex];
    if (!Array.isArray(field) || field.length !== 2 ||
        typeof field[0] !== 'string' || field[0].length === 0) {
      throw new TypeError('setiap field wajib berupa pasangan [nama, nilai]');
    }
    if (Object.prototype.hasOwnProperty.call(names, field[0])) {
      throw new TypeError('nama field duplikat: ' + field[0]);
    }
    names[field[0]] = true;
    var value = field[1];
    var valueType = typeof value;
    if (value !== null && valueType !== 'string' &&
        valueType !== 'number' && valueType !== 'boolean') {
      throw new TypeError('nilai field bukan scalar JSON: ' + field[0]);
    }
    if (valueType === 'number' && !isFinite(value)) {
      throw new TypeError('nilai numerik tidak finite: ' + field[0]);
    }
    envelope.push([field[0], value]);
  }

  var canonicalText = JSON.stringify(envelope);
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonicalText,
    Utilities.Charset.UTF_8
  );
  var digestHex = digest.map(function(byte) {
    return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join('');
  var utf8Hex = Utilities.newBlob(canonicalText, 'text/plain').getBytes().map(function(byte) {
    return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join('');

  return {
    canonicalText: canonicalText,
    utf8Hex: utf8Hex,
    sha256Hex: digestHex
  };
}
