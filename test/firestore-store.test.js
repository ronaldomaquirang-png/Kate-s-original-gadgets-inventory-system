const test = require('node:test');
const assert = require('node:assert/strict');
const { FirestoreStateStore, MAX_DOCUMENT_BYTES } = require('../server/firestore-store');
const { EMPTY_DATA } = require('../server/db');

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function createFirestore(initialDocument) {
  let document = initialDocument ? copy(initialDocument) : null;
  const reference = {
    async get() {
      return {
        exists: Boolean(document),
        data: function () { return copy(document); }
      };
    }
  };
  return {
    collection: function () {
      return { doc: function () { return reference; } };
    },
    async runTransaction(callback) {
      const writes = [];
      const transaction = {
        get: function () { return reference.get(); },
        create: function (_reference, value) { writes.push({ operation: 'create', value: copy(value) }); },
        set: function (_reference, value) { writes.push({ operation: 'set', value: copy(value) }); }
      };
      const result = await callback(transaction);
      writes.forEach(function (write) {
        if (write.operation === 'create' && document) throw new Error('Document already exists.');
        document = write.value;
      });
      return result;
    }
  };
}

test('Firestore initialization migrates legacy state only when the document is missing', async function () {
  const existing = { revision: 4, data: copy(EMPTY_DATA), updatedAt: '2025-01-01T00:00:00.000Z' };
  const firestore = createFirestore(existing);
  const store = new FirestoreStateStore(firestore);
  const oversizedLegacyData = copy(EMPTY_DATA);
  oversizedLegacyData.events.push({ id: 'legacy', note: 'x'.repeat(MAX_DOCUMENT_BYTES) });

  await store.initialize({ revision: 100, data: oversizedLegacyData });

  const result = await store.get();
  assert.equal(result.revision, 4);
  assert.deepEqual(result.data.events, []);
});

test('Firestore state saves use optimistic revisions and enforce the document-size limit', async function () {
  const store = new FirestoreStateStore(createFirestore());
  await store.initialize({ revision: 0, data: EMPTY_DATA });

  const nextData = copy(EMPTY_DATA);
  nextData.branches.push('North');
  nextData.branchAddresses.North = '1 Main St';
  assert.equal(await store.save(0, nextData), true);
  assert.equal(await store.save(0, EMPTY_DATA), false);

  const oversizedData = copy(EMPTY_DATA);
  oversizedData.events.push({ id: 'large', note: 'x'.repeat(MAX_DOCUMENT_BYTES) });
  await assert.rejects(store.save(1, oversizedData), function (error) {
    return error.status === 413;
  });
});
