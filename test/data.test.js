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
      imeis: ['111111111111111', '111111111111112'],
      price: 100,
      condition: 'Brand New',
      conditionPrices: { 'Brand New': 100, Secondhand: 60 },
      reorder: 0,
      specifications: {
        brand: 'Apple', model: 'Phone', variant: '128GB', ram: '8GB', color: 'Black',
        countryOfOrigin: 'China'
      },
      stock: { North: 1, South: 0 }
    }],
    events: [],
    sales: [],
    transfers: [],
    receipts: []
  };
}

const staff = { id: 'staff-1', displayName: 'Alex Staff', role: 'staff', branch: 'North' };

test('staff and branch managers only receive history for their assigned branch', function () {
  const current = fixture();
  current.events = [
    { id: 'north-event', branch: 'North' },
    { id: 'south-event', branch: 'South' }
  ];

  [staff, { id: 'manager-1', role: 'branch_manager', branch: 'North' }].forEach(function (user) {
    const projected = projectDataForUser(current, user);
    assert.deepEqual(projected.events, [{ id: 'north-event', branch: 'North' }]);
  });
});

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
  delete input.products[0].imeis;
  assert.deepEqual(normalizeData(input).products[0].stock, { North: 0, South: 0 });

  const legacySingleImei = fixture();
  legacySingleImei.products[0].imei = legacySingleImei.products[0].imeis[0];
  delete legacySingleImei.products[0].imeis;
  const migratedSingleImei = normalizeData(legacySingleImei).products[0];
  assert.deepEqual(migratedSingleImei.imeis, ['111111111111111']);
  assert.deepEqual(migratedSingleImei.stock, { North: 1, South: 0 });

  const duplicate = fixture();
  duplicate.products.push(Object.assign({}, duplicate.products[0], {
    id: 'product-2',
    stock: { North: 0, South: 0 }
  }));
  assert.throws(function () { normalizeData(duplicate); }, /IMEIs must be unique/);
});

test('legacy sales, transfers, and restocks without IMEIs remain readable', function () {
  const input = fixture();
  input.sales.push({ id: 'legacy-sale', productId: 'product-1', quantity: 1 });
  input.transfers.push({ id: 'legacy-transfer', productId: 'product-1', quantity: 1 });
  input.receipts.push({ id: 'legacy-receipt', productId: 'product-1', quantity: 1 });

  const normalized = normalizeData(input);
  assert.deepEqual(normalized.sales[0].imeis, []);
  assert.deepEqual(normalized.transfers[0].imeis, []);
  assert.deepEqual(normalized.receipts[0].imeis, []);

  input.sales[0].imeis = ['not-an-imei'];
  assert.throws(function () { normalizeData(input); }, /15-digit IMEIs/);
});

test('custom catalog entries and legacy non-IMEI devices are retained', function () {
  const input = fixture();
  input.categories = ['Audio', 'audio'];
  input.brands = ['Acme Audio', 'acme audio'];
  input.products.push({
    id: 'gadget-1',
    name: 'Acme Speaker',
    category: 'Audio',
    imeis: [],
    usesImei: false,
    registeredBranch: 'South',
    price: 2500,
    condition: 'Brand New',
    conditionPrices: { 'Brand New': 2500, Secondhand: 1200 },
    stock: { North: 0, South: 1 },
    specifications: {
      brand: 'Acme Audio',
      model: 'Portable Speaker',
      variant: '',
      ram: '',
      color: 'Black',
      countryOfOrigin: 'Vietnam',
      other: 'Bluetooth'
    }
  });

  const normalized = normalizeData(input);
  assert.equal(normalized.products[1].stock.South, 1);
  assert.equal(normalized.products[1].usesImei, false);
  assert.equal(normalized.categories.filter(function (value) { return value.toLowerCase() === 'audio'; }).length, 1);
  assert.equal(normalized.brands.filter(function (value) { return value.toLowerCase() === 'acme audio'; }).length, 1);
});

test('catalogs remove old preset suggestions and retain user-entered values', function () {
  const input = fixture();
  input.categories = ['iPhone', 'Android Phone', 'Audio'];
  input.brands = ['Apple', 'Samsung', 'Acme'];
  const normalized = normalizeData(input);
  assert.ok(normalized.categories.includes('Phones'));
  assert.ok(normalized.categories.includes('Audio'));
  assert.ok(!normalized.categories.includes('Android Phone'));
  assert.ok(normalized.brands.includes('Apple'));
  assert.ok(normalized.brands.includes('Acme'));
  assert.ok(!normalized.brands.includes('Samsung'));
});

function validSale() {
  return {
    id: 'sale-1',
    productId: 'product-1',
    productName: 'Phone',
    category: 'Phones',
    condition: 'Brand New',
    imeis: ['111111111111111', '111111111111112'],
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

  test('staff can sell an available product that does not use IMEI', function () {
    const current = fixture();
    current.products[0].usesImei = false;
    current.products[0].imeis = [];
    const submitted = projectDataForUser(current, staff);
    const sale = validSale();
    sale.imeis = [];
    submitted.sales.unshift(sale);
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
    assert.deepEqual(merged.sales[0].imeis, []);
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.products[0].stock.North, 0);
  assert.equal(merged.products[0].stock.South, 0);
  assert.deepEqual(merged.sales[0].imeis, ['111111111111111', '111111111111112']);
});

test('staff offline sale sync metadata does not count as a product edit', function () {
  const current = fixture();
  const submitted = projectDataForUser(current, staff);
  const sale = validSale();
  sale.offlineRecorded = true;
  sale.offlinePending = true;
  submitted.sales.unshift(sale);
  submitted.products[0].stock.North = 0;
  submitted.products[0].offlinePending = true;
  submitted.events.unshift({
    id: 'event-1',
    type: 'sale',
    title: 'Sale recorded',
    detail: 'Phone',
    branch: 'North',
    date: sale.date,
    offlinePending: true
  });

  const merged = mergeStaffData(current, submitted, staff);

  assert.equal(merged.products[0].stock.North, 0);
  assert.equal(merged.sales[0].offlineRecorded, true);
  assert.equal(merged.sales[0].offlinePending, true);
  assert.equal(merged.events[0].offlinePending, true);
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
    imeis: ['111111111111111', '111111111111112'],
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
    imeis: ['222222222222222', '222222222222223'],
    registeredBranch: 'North',
    stock: { North: 1 }
  });
  submitted.products.push(phone);
  submitted.receipts.unshift({
    id: 'receipt-1',
    productId: 'product-2',
    templateProductId: 'product-1',
    productName: 'Phone',
    imeis: ['222222222222222', '222222222222223'],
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
  assert.deepEqual(merged.receipts[0].imeis, ['222222222222222', '222222222222223']);
});

test('staff can restock a product that does not use IMEI', function () {
  const current = fixture();
  current.products[0].usesImei = false;
  current.products[0].imeis = [];
  const submitted = projectDataForUser(current, staff);
  const phone = Object.assign({}, JSON.parse(JSON.stringify(submitted.products[0])), {
    id: 'product-2',
    registeredBranch: 'North',
    stock: { North: 1 }
  });
  submitted.products.push(phone);
  submitted.receipts.unshift({
    id: 'receipt-1',
    productId: 'product-2',
    templateProductId: 'product-1',
    productName: 'Phone',
    imeis: [],
    branch: 'North',
    quantity: 1,
    supplier: 'Supplier',
    receivedBy: 'Alex Staff',
    note: '',
    date: '2025-01-01T10:00:00.000Z'
  });

  const merged = mergeStaffData(current, submitted, staff);
  assert.equal(merged.products[1].stock.North, 1);
  assert.deepEqual(merged.receipts[0].imeis, []);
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
    imeis: ['111111111111111', '111111111111112'],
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
  assert.deepEqual(completed.transfers[0].imeis, ['111111111111111', '111111111111112']);
});

test('staff can transfer a non-IMEI gadget between branches', function () {
  const current = fixture();
  current.products[0].usesImei = false;
  current.products[0].imeis = [];
  current.products[0].stock = { North: 1, South: 0 };
  const date = '2025-01-01T10:00:00.000Z';
  const dispatch = projectDataForUser(current, staff);
  dispatch.products[0].stock.North = 0;
  dispatch.transfers.unshift({
    id: 'transfer-1',
    kind: 'direct',
    status: 'outgoing',
    productId: 'product-1',
    productName: 'Phone',
    imeis: [],
    fromBranch: 'North',
    toBranch: 'South',
    quantity: 1,
    note: '',
    requestedBy: '',
    transferredBy: 'Alex Staff',
    receivedBy: '',
    requestedAt: date,
    dispatchedAt: date,
    receivedAt: ''
  });
  dispatch.events.unshift({
    id: 'dispatch-event',
    type: 'transfer',
    title: 'Product dispatched',
    detail: 'Phone',
    branch: 'North',
    date: date
  });
  const outgoing = mergeStaffData(current, dispatch, staff);

  const destinationStaff = { id: 'staff-2', displayName: 'Sam Staff', role: 'staff', branch: 'South' };
  const receipt = projectDataForUser(outgoing, destinationStaff);
  receipt.transfers[0].status = 'received';
  receipt.transfers[0].receivedBy = 'Sam Staff';
  receipt.transfers[0].receivedAt = date;
  receipt.products[0].stock.South = 1;
  receipt.events.unshift({
    id: 'receive-event',
    type: 'transfer',
    title: 'Product received',
    detail: 'Phone',
    branch: 'South',
    date: date
  });
  const completed = mergeStaffData(outgoing, receipt, destinationStaff);
  assert.equal(completed.products[0].stock.South, 1);
  assert.deepEqual(completed.transfers[0].imeis, []);
});
