const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeOfflineSnapshots } = require('../assets/js/offline-merge');

const base = {
  branches: ['North', 'South'],
  branchAddresses: { North: '1 Main St', South: '2 Main St' },
  categories: ['Phones'],
  brands: ['Acme'],
  products: [{
    id: 'product-1',
    name: 'Phone',
    price: 100,
    stock: { North: 1, South: 0 }
  }],
  events: [],
  sales: [],
  transfers: [],
  receipts: []
};

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

test('merges independent offline and shared inventory additions', function () {
  const local = copy(base);
  local.categories.push('Audio');
  local.products.push({ id: 'offline-product', name: 'Speaker', stock: { North: 1, South: 0 } });
  local.events.push({ id: 'offline-event', title: 'Added speaker', branch: 'North' });
  const remote = copy(base);
  remote.brands.push('Other');
  remote.products.push({ id: 'shared-product', name: 'Tablet', stock: { North: 0, South: 1 } });

  const merged = mergeOfflineSnapshots(base, local, remote);

  assert.deepEqual(merged.categories, ['Phones', 'Audio']);
  assert.deepEqual(merged.brands, ['Acme', 'Other']);
  assert.deepEqual(merged.products.map(function (product) { return product.id; }),
    ['offline-product', 'shared-product', 'product-1']);
  assert.equal(merged.events[0].id, 'offline-event');
});

test('rejects concurrent edits to the same product field', function () {
  const local = copy(base);
  const remote = copy(base);
  local.products[0].name = 'Local name';
  remote.products[0].name = 'Shared name';

  assert.throws(function () {
    mergeOfflineSnapshots(base, local, remote);
  }, /Conflicting offline change at products\.product-1\.name/);
});

test('keeps server-verified metadata when a previously synced item is retried', function () {
  const local = copy(base);
  local.products.push({
    id: 'offline-product',
    name: 'Speaker',
    stock: { North: 1, South: 0 },
    offlinePending: true
  });
  const remote = copy(base);
  remote.products.push({
    id: 'offline-product',
    name: 'Speaker',
    stock: { North: 1, South: 0 },
    registeredBy: 'Store Admin',
    registeredAt: '2025-01-01T10:00:00.000Z',
    syncStatus: 'successful',
    syncedAt: '2025-01-01T10:00:00.000Z'
  });

  const merged = mergeOfflineSnapshots(base, local, remote);

  assert.deepEqual(merged.products.find(function (product) {
    return product.id === 'offline-product';
  }), remote.products[1]);
});

test('clears stale pending state after a retry finds its saved record', function () {
  const sent = copy(base);
  sent.products[0].stock.North = 0;
  sent.products[0].offlinePending = true;
  const server = copy(sent);
  server.products[0].syncStatus = 'successful';
  server.products[0].syncedAt = '2025-01-01T10:00:00.000Z';
  delete server.products[0].offlinePending;

  const merged = mergeOfflineSnapshots(base, sent, server);

  assert.deepEqual(merged.products[0], server.products[0]);
});

test('keeps newer local edits pending when an earlier snapshot has synced', function () {
  const sent = copy(base);
  sent.products[0].stock.North = 0;
  sent.products[0].offlinePending = true;
  const newerLocal = copy(sent);
  newerLocal.products[0].name = 'Updated phone';
  const server = copy(sent);
  server.products[0].syncStatus = 'successful';
  server.products[0].syncedAt = '2025-01-01T10:00:00.000Z';
  delete server.products[0].offlinePending;

  const merged = mergeOfflineSnapshots(sent, newerLocal, server);

  assert.equal(merged.products[0].name, 'Updated phone');
  assert.equal(merged.products[0].offlinePending, true);
  assert.equal(merged.products[0].syncStatus, undefined);
});
