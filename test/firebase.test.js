const test = require('node:test');
const assert = require('node:assert/strict');
const { getCredential } = require('../server/firebase');

test('invalid Firebase service account JSON produces a clear configuration error', function () {
  const previous = process.env.FIREBASE_SERVICE_ACCOUNT;
  process.env.FIREBASE_SERVICE_ACCOUNT = '{invalid';
  try {
    assert.throws(getCredential, /FIREBASE_SERVICE_ACCOUNT must contain valid JSON/);
  } finally {
    if (previous === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT;
    else process.env.FIREBASE_SERVICE_ACCOUNT = previous;
  }
});
