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
      imei: '111111111111111',
      price: 100,
      condition: 'Brand New',
      conditionPrices: { 'Brand New': 100, Secondhand: 60 },
      reorder: 0,
      specifications: { brand: 'Apple', model: 'Phone', variant: '128GB', ram: '8GB', color: 'Black' },
      stock: { North: 1, South: 0 }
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

test('legacy quantity-only inventory is cleared and IMEIs must be unique', function () {
  const input = fixture();
  delete input.products[0].imei;
  assert.deepEqual(normalizeData(input).products[0].stock, { North: 0, South: 0 });

  const duplicate = fixture();
  duplicate.products.push(Object.assign({}, duplicate.products[0], {
    id: 'product-2',
    stock: { North: 0, South: 0 }
  }));
  assert.throws(function () { normalizeData(duplicate); }, /IMEIs must be unique/);
});

function validSale() {
  return {
    id: 'sale-1',
    productId: 'product-1',
    productName: 'Phone',
    category: 'Phones',
    condition: 'Brand New',
    imei: '111111111111111',
    soldBy: 'Alex Staff',
    quantity: 1,
    price: 100,
    total: 100,
    date: '2025-01-01T10:00:00.000Z',
    branch: 'North'
  };
}

test('staff sale consumes the exact IMEI at their assigned branch', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  submitted.sales.unshift(validSale());
  submitted.products[0].stock.North = 0;
  submitted.events.unshift({
    id: 'event-1',
    type: 'sale',
    title: 'Sale recorded',
    detail: 'Phone',
    branch: 'North',
    date: '2025-01-01T10:00:00.000Z'
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.products[0].stock.North, 0);
  assert.equal(merged.products[0].stock.South, 0);
  assert.equal(merged.sales[0].imei, '111111111111111');
});

test('staff cannot change another branch stock or impersonate a seller', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  submitted.products[0].stock.South = 1;
  assert.throws(function () {
    mergeStaffData(current, submitted, staff);
  }, /only access stock at their assigned branch/);

  const saleSubmission = projectDataForUser(current, staff);
  const sale = validSale();
  sale.soldBy = 'Another Person';
  saleSubmission.sales.unshift(sale);
  saleSubmission.products[0].stock.North = 0;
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
  submitted.products[0].stock.North = 0;

  assert.throws(function () {
    mergeStaffData(current, submitted, staff);
  }, /Sale details do not match an available product/);
});

test('refurbished products normalize to the supported condition list', function () {
  const current = fixture();
  current.products[0].condition = 'Refurbished';
  current.products[0].conditionPrices.Refurbished = 80;
  assert.equal(normalizeData(current).products[0].condition, 'Brand New');
  assert.deepEqual(Object.keys(normalizeData(current).products[0].conditionPrices), ['Brand New', 'Secondhand']);
});

test('staff can request another branch phone by IMEI without changing stock', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  const date = '2025-01-01T10:00:00.000Z';
  submitted.transfers.unshift({
    id: 'request-1',
    kind: 'request',
    status: 'pending',
    productId: 'product-1',
    productName: 'Phone',
    imei: '111111111111111',
    fromBranch: 'South',
    toBranch: 'North',
    quantity: 1,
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
    title: 'Phone requested',
    detail: 'Phone',
    branch: 'North',
    date: date
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.transfers[0].status, 'pending');
  assert.equal(merged.products[0].stock.North, 1);
});

test('supplier restocks add one new phone with a unique IMEI', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  const template = submitted.products[0];
  const phone = Object.assign({}, JSON.parse(JSON.stringify(template)), {
    id: 'product-2',
    imei: '222222222222222',
    stock: { North: 1 }
  });
  submitted.products.push(phone);
  submitted.receipts.unshift({
    id: 'receipt-1',
    productId: 'product-2',
    templateProductId: 'product-1',
    productName: 'Phone',
    imei: '222222222222222',
    branch: 'North',
    quantity: 1,
    supplier: 'Supplier',
    receivedBy: 'Alex Staff',
    note: '',
    date: '2025-01-01T10:00:00.000Z'
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.products.length, 2);
  assert.equal(merged.products[1].stock.North, 1);
  assert.equal(merged.receipts[0].imei, '222222222222222');
});

test('source branch dispatch and destination receipt move the same IMEI', function () {
  const current = fixture();
  current.products[0].stock = { North: 0, South: 1 };
  const date = '2025-01-01T10:00:00.000Z';
  current.transfers.push({
    id: 'request-1',
    kind: 'request',
    status: 'pending',
    productId: 'product-1',
    productName: 'Phone',
    imei: '111111111111111',
    fromBranch: 'South',
    toBranch: 'North',
    quantity: 1,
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
  dispatch.products[0].stock.South = 0;
  dispatch.events.unshift({
    id: 'dispatch-event',
    type: 'transfer',
    title: 'Transfer dispatched',
    detail: 'Phone',
    branch: 'South',
    date: date
  });

  const outgoing = mergeStaffData(current, dispatch, sourceStaff);
  assert.equal(outgoing.products[0].stock.South, 0);
  assert.equal(outgoing.transfers[0].status, 'outgoing');

  const receipt = projectDataForUser(outgoing, staff);
  receipt.transfers[0].status = 'received';
  receipt.transfers[0].receivedBy = 'Alex Staff';
  receipt.transfers[0].receivedAt = date;
  receipt.products[0].stock.North = 1;
  receipt.events.unshift({
    id: 'receipt-event',
    type: 'transfer',
    title: 'Transfer received',
    detail: 'Phone',
    branch: 'North',
    date: date
  });
  const completed = mergeStaffData(outgoing, receipt, staff);
  assert.equal(completed.products[0].stock.North, 1);
  assert.equal(completed.products[0].stock.South, 0);
  assert.equal(completed.transfers[0].imei, '111111111111111');
});
