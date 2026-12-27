/**
 * Standalone Apps Script runtime harness. Synthetic inputs only.
 * No Sheets, Drive, Properties, Cache, UrlFetch, or AMS deployment access.
 */
function runCanonicalFingerprintEnvelopeGasTests_() {
  var fixtures = [
    ['payment.create',[['customerId','C-001'],['amountAppliedMinor','125000']],'["ams-fingerprint","payment.create",1,["customerId","C-001"],["amountAppliedMinor","125000"]]','5b22616d732d66696e6765727072696e74222c227061796d656e742e637265617465222c312c5b22637573746f6d65724964222c22432d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c22313235303030225d5d','34452626f21ffe5bfc8a53ec82a63d95efd7aeb1d871094369d3b7bc25eb51a5'],
    ['payment.revise',[['transactionId','TRX-20261227-001'],['amountAppliedMinor','90000']],'["ams-fingerprint","payment.revise",1,["transactionId","TRX-20261227-001"],["amountAppliedMinor","90000"]]','5b22616d732d66696e6765727072696e74222c227061796d656e742e726576697365222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22616d6f756e744170706c6965644d696e6f72222c223930303030225d5d','85a2fa14fb403c60aa9b7f720e2af0fecc49ee37ea227da33b94f568a81f09e5'],
    ['payment.cancel',[['transactionId','TRX-20261227-001'],['reason','Pembayaran ganda']],'["ams-fingerprint","payment.cancel",1,["transactionId","TRX-20261227-001"],["reason","Pembayaran ganda"]]','5b22616d732d66696e6765727072696e74222c227061796d656e742e63616e63656c222c312c5b227472616e73616374696f6e4964222c225452582d32303236313232372d303031225d2c5b22726561736f6e222c2250656d6261796172616e2067616e6461225d5d','fc24f2998a2f011e66022bafe155dc81a169bedd3194f6d1d527bf2b486b038c'],
    ['cash.reconcile',[['period','2026-12'],['targetCashMinor','1500000']],'["ams-fingerprint","cash.reconcile",1,["period","2026-12"],["targetCashMinor","1500000"]]','5b22616d732d66696e6765727072696e74222c22636173682e7265636f6e63696c65222c312c5b22706572696f64222c22323032362d3132225d2c5b22746172676574436173684d696e6f72222c2231353030303030225d5d','1ba1a782738c2776e06d9cbdb6685727a2636685b50462c31fc2c5c13b7de3fd'],
    ['meter.record',[['customerId','C-001'],['meterValue','123.456']],'["ams-fingerprint","meter.record",1,["customerId","C-001"],["meterValue","123.456"]]','5b22616d732d66696e6765727072696e74222c226d657465722e7265636f7264222c312c5b22637573746f6d65724964222c22432d303031225d2c5b226d6574657256616c7565222c223132332e343536225d5d','a1f260680d9ddcb5c6fd9556fcdd9405f9844166440e76ca38a4ac0713ab5e47']
  ];
  var count = 0;
  function eq(a,b,label) { if (a !== b) throw new Error(label+' mismatch'); count++; }
  function throws(fn,label) { var failed=false; try { fn(); } catch(e) { failed=true; } if(!failed) throw new Error('Expected rejection: '+label); count++; }
  fixtures.forEach(function(f,i) {
    var out=amsEncodeCanonicalEnvelope_({domain:f[0],schemaVersion:1,fields:f[1]});
    eq(out.canonicalText,f[2],'fixture '+i+' text');
    eq(out.utf8Hex,f[3],'fixture '+i+' bytes');
    eq(out.sha256Hex,f[4],'fixture '+i+' digest');
  });
  throws(function(){var a=new Array(2);a[1]=['x','y'];amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:1,fields:a});},'sparse fields');
  throws(function(){amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:1,fields:[['__proto__','a'],['__proto__','b']]});},'duplicate field');
  throws(function(){amsEncodeCanonicalEnvelope_({domain:'',schemaVersion:1,fields:[]});},'empty domain');
  throws(function(){amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:0,fields:[]});},'schema version');
  throws(function(){amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:1,fields:[['x',NaN]]});},'NaN');
  var lone=amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:1,fields:[['value','\uD800']]});
  if(lone.canonicalText.indexOf('\\ud800')===-1) throw new Error('lone surrogate was not escaped');
  count++;
  var hashes=[null,'',0].map(function(v){return amsEncodeCanonicalEnvelope_({domain:'x',schemaVersion:1,fields:[['value',v]]}).sha256Hex;});
  eq(Object.keys(hashes.reduce(function(o,h){o[h]=1;return o;},{})).length,3,'null/empty/zero');
  return {ok:true,assertions:count,fixtures:fixtures.length,note:'No AMS resources accessed.'};
}
