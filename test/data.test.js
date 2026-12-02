const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeStaffData, normalizeData, projectDataForUser } = require('../server/data');

function fixture() {
  return {
    branches: ['North', 'South'],
    branchAddresses: { North: '1 Main St', South: '2 Main St' },
    products: [{
      id: 'product-1',
      name: 'Phone',
      category: 'Phones',
      price: 100,
      conditionPrices: { 'Brand New': 100, 'Refurbished': 80, 'Secondhand': 60 },
      reorder: 2,
      specifications: { brand: 'Apple', model: 'Phone', variant: '128GB', ram: '8GB', color: 'Black' },
      stock: { North: 5, South: 20 }
    }],
    events: [],
    sales: [],
    transfers: [],
    receipts: []
  };
}

const staff = { id: 'staff-1', displayName: 'Alex Staff', role: 'staff', branch: 'North' };

test('product region codes are retained and validated', function () {
  const input = fixture();
  input.products[0].regionCode = 'LL/A';
  assert.equal(normalizeData(input).products[0].regionCode, 'LL/A');

  input.products[0].regionCode = 'invalid';
  assert.throws(function () {
    normalizeData(input);
  }, /Product region code is not recognized/);
});

function validSale() {
  return {
    id: 'sale-1',
    productId: 'product-1',
    productName: 'Phone',
    category: 'Phones',
    soldBy: 'Alex Staff',
    quantity: 1,
    price: 100,
    total: 100,
    date: '2025-01-01T10:00:00.000Z',
    branch: 'North'
  };
}

test('staff updates are merged to the shared branch-scoped data', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  submitted.sales.unshift(validSale());
  submitted.products[0].stock.North = 4;
  submitted.events.unshift({
    id: 'event-1',
    type: 'sale',
    title: 'Sale recorded',
    detail: 'Phone',
    branch: 'North',
    date: '2025-01-01T10:00:00.000Z'
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.products[0].stock.North, 4);
  assert.equal(merged.products[0].stock.South, 20);
  assert.equal(merged.sales[0].soldBy, 'Alex Staff');
});

test('staff cannot change another branch stock or impersonate a seller', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  submitted.products[0].stock.South = 500;
  assert.throws(function () {
    mergeStaffData(current, submitted, staff);
  }, /only access stock at their assigned branch/);

  const saleSubmission = projectDataForUser(current, staff);
  const sale = validSale();
  sale.soldBy = 'Another Person';
  saleSubmission.sales.unshift(sale);
  saleSubmission.products[0].stock.North = 4;
  assert.throws(function () {
    mergeStaffData(current, saleSubmission, staff);
  }, /signed-in account name/);
});

test('staff cannot override the catalog unit price for a sale', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  const sale = validSale();
  sale.price = 50;
  sale.total = 50;
  submitted.sales.unshift(sale);
  submitted.products[0].stock.North = 4;

  assert.throws(function () {
    mergeStaffData(current, submitted, staff);
  }, /Sale details do not match an available product/);
});

test('sale unit price follows the selected product condition', function () {
  const current = fixture();
  current.products[0].condition = 'Refurbished';
  current.products[0].price = 80;
  const submitted = projectDataForUser(current, staff);
  const sale = validSale();
  sale.condition = 'Refurbished';
  sale.price = 80;
  sale.total = 80;
  submitted.sales.unshift(sale);
  submitted.products[0].stock.North = 4;

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.sales[0].condition, 'Refurbished');
  assert.equal(merged.sales[0].price, 80);
});

test('staff can request another branch stock without seeing its quantity', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  const date = '2025-01-01T10:00:00.000Z';
  submitted.transfers.unshift({
    id: 'request-1',
    kind: 'request',
    status: 'pending',
    productId: 'product-1',
    productName: 'Phone',
    fromBranch: 'South',
    toBranch: 'North',
    quantity: 2,
    note: '',
    requestedBy: 'Alex Staff',
    transferredBy: '',
    receivedBy: '',
    requestedAt: date,
    dispatchedAt: '',
    receivedAt: ''
  });
  submitted.events.unshift({
    id: 'event-1',
    type: 'transfer',
    title: 'Stock requested',
    detail: 'Phone',
    branch: 'North',
    date: date
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.transfers[0].status, 'pending');
  assert.equal(merged.products[0].stock.South, 20);
});

test('only the source branch can dispatch and the destination can confirm receipt', function () {
  const current = fixture();
  const date = '2025-01-01T10:00:00.000Z';
  current.transfers.push({
    id: 'request-1',
    kind: 'request',
    status: 'pending',
    productId: 'product-1',
    productName: 'Phone',
    fromBranch: 'South',
    toBranch: 'North',
    quantity: 2,
    note: '',
    requestedBy: 'Alex Staff',
    transferredBy: '',
    receivedBy: '',
    requestedAt: date,
    dispatchedAt: '',
    receivedAt: ''
  });
  const sourceStaff = { id: 'staff-2', displayName: 'Sam Staff', role: 'staff', branch: 'South' };
  const dispatch = projectDataForUser(current, sourceStaff);
  dispatch.transfers[0].status = 'outgoing';
  dispatch.transfers[0].transferredBy = 'Sam Staff';
  dispatch.transfers[0].dispatchedAt = date;
  dispatch.products[0].stock.South = 18;
  dispatch.events.unshift({
    id: 'dispatch-event',
    type: 'transfer',
    title: 'Transfer dispatched',
    detail: 'Phone',
    branch: 'South',
    date: date
  });

  const outgoing = mergeStaffData(current, dispatch, sourceStaff);
  assert.equal(outgoing.products[0].stock.South, 18);
  assert.equal(outgoing.transfers[0].status, 'outgoing');

  const receipt = projectDataForUser(outgoing, staff);
  receipt.transfers[0].status = 'received';
  receipt.transfers[0].receivedBy = 'Alex Staff';
  receipt.transfers[0].receivedAt = date;
  receipt.products[0].stock.North = 7;
  receipt.events.unshift({
    id: 'receipt-event',
    type: 'transfer',
    title: 'Transfer received',
    detail: 'Phone',
    branch: 'North',
    date: date
  });
  const completed = mergeStaffData(outgoing, receipt, staff);
  assert.equal(completed.products[0].stock.North, 7);
  assert.equal(completed.transfers[0].status, 'received');
});
