const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../server');
const { openDatabase, createUser, saveAppState } = require('../server/db');

const initialData = {
  branches: ['North', 'South'],
  branchAddresses: { North: '1 Main St', South: '2 Main St' },
  products: [{
    id: 'product-1',
    name: 'Phone',
    category: 'Phones',
    imeis: ['111111111111111', '111111111111112'],
    price: 100,
    reorder: 2,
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

async function startTestServer() {
  const db = openDatabase(':memory:');
  const firebase = createFirebaseMock();
  const adminIdentity = await firebase.auth.createUser({
    email: 'admin@example.com',
    password: 'admin-password-123',
    displayName: 'Store Admin'
  });
  createUser(db, {
    id: adminIdentity.uid,
    firebaseUid: adminIdentity.uid,
    email: adminIdentity.email,
    displayName: 'Store Admin',
    role: 'admin',
    branch: null,
    createdAt: new Date().toISOString()
  });
  saveAppState(db, 0, initialData);
  const stateStore = createMemoryStateStore();
  const server = createAppServer({
    db: db,
    production: false,
    firebase: firebase,
    stateStore: stateStore
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  return {
    server: server,
    baseUrl: 'http://127.0.0.1:' + server.address().port,
    firebase: firebase
  };
}

function createFirebaseMock() {
  const usersByEmail = new Map();
  const usersByUid = new Map();
  let nextId = 1;
  return {
    auth: {
      async createUser(properties) {
        if (usersByEmail.has(properties.email)) {
          throw Object.assign(new Error('Email already exists.'), { code: 'auth/email-already-exists' });
        }
        const user = Object.assign({ uid: 'firebase-user-' + nextId++, disabled: false }, properties);
        usersByEmail.set(user.email, user);
        usersByUid.set(user.uid, user);
        return { uid: user.uid, email: user.email };
      },
      async verifyIdToken(token) {
        const uid = String(token).replace(/^id-token:/, '');
        const user = usersByUid.get(uid);
        if (!user || user.disabled || token !== 'id-token:' + uid) {
          throw Object.assign(new Error('Invalid token.'), { code: 'auth/invalid-id-token' });
        }
        return { uid: uid, email: user.email };
      },
      async updateUser(uid, updates) {
        const user = usersByUid.get(uid);
        if (!user) throw new Error('Firebase user not found.');
        Object.assign(user, updates);
      },
      async deleteUser(uid) {
        const user = usersByUid.get(uid);
        if (!user) return;
        usersByUid.delete(uid);
        usersByEmail.delete(user.email);
      },
      async signIn(email, password) {
        const user = usersByEmail.get(email);
        if (!user || user.password !== password || user.disabled) return null;
        return 'id-token:' + user.uid;
      }
    },
    firestore: {}
  };
}

function createMemoryStateStore() {
  let state;
  function copy(value) {
    return JSON.parse(JSON.stringify(value));
  }
  return {
    async initialize(legacyState) {
      if (!state) state = copy(legacyState);
    },
    async get() {
      return copy(state);
    },
    async save(expectedRevision, data) {
      if (state.revision !== expectedRevision) return false;
      state = { revision: expectedRevision + 1, data: copy(data) };
      return true;
    }
  };
}

async function signIn(context, email, password) {
  const idToken = await context.firebase.auth.signIn(email, password);
  const response = await fetch(context.baseUrl + '/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: context.baseUrl
    },
    body: JSON.stringify({ idToken: idToken })
  });
  const result = await response.json();
  return { response: response, result: result, cookie: (response.headers.get('set-cookie') || '').split(';')[0] };
}

function authorizedHeaders(origin, cookie, extra) {
  return Object.assign({
    Origin: origin,
    Cookie: cookie
  }, extra || {});
}

test('login protects pages and exposes only the assigned branch to staff', async function (t) {
  const context = await startTestServer();
  t.after(async function () {
    await new Promise(function (resolve, reject) {
      context.server.close(function (error) { if (error) reject(error); else resolve(); });
    });
    context.server.database.close();
  });

  const protectedPage = await fetch(context.baseUrl + '/pages/users.html', { redirect: 'manual' });
  assert.equal(protectedPage.status, 302);
  assert.equal(protectedPage.headers.get('location'), '/login.html');
  const serviceWorker = await fetch(context.baseUrl + '/service-worker.js');
  assert.equal(serviceWorker.status, 200);
  assert.match(serviceWorker.headers.get('content-type'), /javascript/);
  assert.match(await serviceWorker.text(), /kates-gadgets-offline-v3/);
  const anonymousData = await fetch(context.baseUrl + '/api/data');
  assert.equal(anonymousData.status, 401);

  const admin = await signIn(context, 'admin@example.com', 'admin-password-123');
  assert.equal(admin.response.status, 200);
  const dashboardPage = await fetch(context.baseUrl + '/', {
    headers: { Cookie: admin.cookie }
  });
  assert.equal(dashboardPage.status, 200);
  assert.match(await dashboardPage.text(), /assets\/css\/dashboard\.css/);
  const loginPageAfterSignIn = await fetch(context.baseUrl + '/login.html', {
    headers: { Cookie: admin.cookie },
    redirect: 'manual'
  });
  assert.equal(loginPageAfterSignIn.status, 302);
  assert.equal(loginPageAfterSignIn.headers.get('location'), '/main.html');

  const createStaff = await fetch(context.baseUrl + '/api/users', {
    method: 'POST',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      email: 'north.staff@example.com',
      displayName: 'North Staff',
      password: 'staff-password-123',
      role: 'staff',
      branch: 'North'
    })
  });
  assert.equal(createStaff.status, 201);
  const createdStaff = await createStaff.json();

  const createManager = await fetch(context.baseUrl + '/api/users', {
    method: 'POST',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      email: 'north.manager@example.com',
      displayName: 'North Manager',
      password: 'manager-password-123',
      role: 'branch_manager',
      branch: 'North'
    })
  });
  assert.equal(createManager.status, 201);
  const createdManager = await createManager.json();
  assert.equal(createdManager.user.role, 'branch_manager');

  const managerLogin = await signIn(context, 'north.manager@example.com', 'manager-password-123');
  assert.equal(managerLogin.response.status, 200);
  const managerDataResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: managerLogin.cookie }
  });
  const managerData = await managerDataResponse.json();
  assert.deepEqual(managerData.data.products[0].stock, { North: 1 });
  const managerAccountsResponse = await fetch(context.baseUrl + '/api/users', {
    headers: { Cookie: managerLogin.cookie }
  });
  assert.equal(managerAccountsResponse.status, 403);

  const staffLogin = await signIn(context, 'north.staff@example.com', 'staff-password-123');
  assert.equal(staffLogin.response.status, 200);
  const staffAccountsPage = await fetch(context.baseUrl + '/pages/users.html', {
    headers: { Cookie: staffLogin.cookie },
    redirect: 'manual'
  });
  assert.equal(staffAccountsPage.status, 302);
  assert.equal(staffAccountsPage.headers.get('location'), '/main.html');

  const staffDataResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: staffLogin.cookie }
  });
  const staffState = await staffDataResponse.json();
  assert.deepEqual(staffState.data.products[0].stock, { North: 1 });
  assert.deepEqual(staffState.data.branchAddresses, { North: '1 Main St' });

  const sale = {
    id: 'sale-1',
    productId: 'product-1',
    productName: 'Phone',
    category: 'Phones',
    condition: 'Brand New',
    imeis: ['111111111111111', '111111111111112'],
    soldBy: 'North Staff',
    quantity: 1,
    price: 100,
    total: 100,
    date: '2025-01-01T10:00:00.000Z',
    branch: 'North'
  };
  staffState.data.sales.unshift(sale);
  staffState.data.products[0].stock.North = 0;
  staffState.data.events.unshift({
    id: 'event-1',
    type: 'sale',
    title: 'Sale recorded',
    detail: 'Phone',
    branch: 'North',
    date: '2025-01-01T10:00:00.000Z'
  });
  const saveResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, staffLogin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: staffState.revision, data: staffState.data })
  });
  assert.equal(saveResponse.status, 200);

  const adminDataResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: admin.cookie }
  });
  const adminState = await adminDataResponse.json();
  assert.equal(adminState.data.products[0].stock.North, 0);
  assert.equal(adminState.data.products[0].stock.South, 0);
  assert.equal(adminState.data.sales[0].soldBy, 'North Staff');

  const renamedData = adminState.data;
  renamedData.branches[0] = 'Uptown';
  renamedData.branchAddresses.Uptown = renamedData.branchAddresses.North;
  delete renamedData.branchAddresses.North;
  renamedData.products[0].stock.Uptown = renamedData.products[0].stock.North;
  delete renamedData.products[0].stock.North;
  renamedData.sales.forEach(function (item) { if (item.branch === 'North') item.branch = 'Uptown'; });
  renamedData.events.forEach(function (item) { if (item.branch === 'North') item.branch = 'Uptown'; });
  const renameResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: adminState.revision, data: renamedData })
  });
  assert.equal(renameResponse.status, 200);
  const renamedStaffResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: staffLogin.cookie }
  });
  const renamedStaffState = await renamedStaffResponse.json();
  assert.deepEqual(renamedStaffState.data.products[0].stock, { Uptown: 0 });

  const disableResponse = await fetch(context.baseUrl + '/api/users/' + createdStaff.user.id, {
    method: 'PATCH',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ disabled: true, branch: 'Uptown' })
  });
  assert.equal(disableResponse.status, 200);
  const revokedResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: staffLogin.cookie }
  });
  assert.equal(revokedResponse.status, 401);

  const deleteResponse = await fetch(context.baseUrl + '/api/users/' + createdStaff.user.id, {
    method: 'DELETE',
    headers: authorizedHeaders(context.baseUrl, admin.cookie)
  });
  assert.equal(deleteResponse.status, 200);
  const usersResponse = await fetch(context.baseUrl + '/api/users', {
    headers: { Cookie: admin.cookie }
  });
  const usersResult = await usersResponse.json();
  assert.equal(usersResult.users.some(function (account) {
    return account.id === createdStaff.user.id;
  }), false);
});

test('admin can register custom IMEI products and new products require an IMEI', async function (t) {
  const context = await startTestServer();
  t.after(async function () {
    await new Promise(function (resolve, reject) {
      context.server.close(function (error) { if (error) reject(error); else resolve(); });
    });

    context.server.database.close();
  });

  const admin = await signIn(context, 'admin@example.com', 'admin-password-123');
  const stateResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: admin.cookie }
  });
  const state = await stateResponse.json();
  const newPhone = Object.assign({}, state.data.products[0], {
    id: 'product-2',
    imeis: ['111111111111111', '111111111111112'],
    offlinePending: true,
    stock: { North: 1, South: 0 }
  });
  state.data.products.push(newPhone);

  const duplicateResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: state.revision, data: state.data })
  });
  assert.equal(duplicateResponse.status, 400);
  assert.match((await duplicateResponse.json()).error, /IMEIs must be unique/);

  state.data.products[1].imeis = ['222222222222222'];
  const saveResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: state.revision, data: state.data })
  });
  assert.equal(saveResponse.status, 200);
  const saved = await saveResponse.json();
  assert.equal(saved.data.products[1].stock.North, 1);
  assert.equal(saved.data.products[1].registeredBy, 'Store Admin');
  assert.ok(saved.data.products[1].registeredAt);
  assert.equal(saved.data.products[1].syncStatus, 'successful');
  assert.equal(saved.data.products[1].offlinePending, undefined);
  assert.ok(saved.data.categories.includes('Phones'));
  assert.ok(saved.data.brands.includes('Apple'));

  const gadgetData = saved.data;
  gadgetData.categories.push('Audio', 'audio');
  gadgetData.brands.push('Acme', 'acme');
  gadgetData.products.push(Object.assign({}, gadgetData.products[0], {
    id: 'gadget-1',
    name: 'Acme Speaker',
    category: 'Audio',
    imeis: ['333333333333333'],
    usesImei: true,
    registeredBranch: 'South',
    price: 2500,
    conditionPrices: { 'Brand New': 2500, Secondhand: 2500 },
    stock: { North: 0, South: 1 },
    specifications: {
      brand: 'Acme', model: 'Bluetooth Speaker', variant: '', ram: '',
      color: 'Black', countryOfOrigin: 'Vietnam', other: ''
    }
  }));
  const gadgetResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: saved.revision, data: gadgetData })
  });
  assert.equal(gadgetResponse.status, 200);
  const gadgetSaved = await gadgetResponse.json();
  const gadget = gadgetSaved.data.products.find(function (product) { return product.id === 'gadget-1'; });
  assert.equal(gadget.usesImei, true);
  assert.equal(gadget.stock.South, 1);
  assert.equal(gadget.registeredBranch, 'South');
  assert.equal(gadget.registeredBy, 'Store Admin');
  assert.equal(gadgetSaved.data.categories.filter(function (value) { return value.toLowerCase() === 'audio'; }).length, 1);
  assert.equal(gadgetSaved.data.brands.filter(function (value) { return value.toLowerCase() === 'acme'; }).length, 1);

  const nonImeiData = JSON.parse(JSON.stringify(gadgetSaved.data));
  nonImeiData.products.push(Object.assign({}, gadget, {
    id: 'gadget-no-imei',
    name: 'Acme Cable',
    imeis: [],
    usesImei: false,
    stock: { North: 0, South: 0 }
  }));
  const nonImeiResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: gadgetSaved.revision, data: nonImeiData })
  });
  assert.equal(nonImeiResponse.status, 400);
  assert.match((await nonImeiResponse.json()).error, /one or two IMEIs/);

  gadget.specifications.color = 'Blue';
  const updatedResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: gadgetSaved.revision, data: gadgetSaved.data })
  });
  assert.equal(updatedResponse.status, 200);
  const updated = await updatedResponse.json();
  const updatedGadget = updated.data.products.find(function (product) { return product.id === 'gadget-1'; });
  assert.equal(updatedGadget.registeredBy, 'Store Admin');
  assert.equal(updatedGadget.modifiedBy, 'Store Admin');
  assert.ok(updatedGadget.modifiedAt);
});

test('admin sale must match the unique phone IMEI and consume it only once', async function (t) {
  const context = await startTestServer();
  t.after(async function () {
    await new Promise(function (resolve, reject) {
      context.server.close(function (error) { if (error) reject(error); else resolve(); });
    });
    context.server.database.close();
  });

  const admin = await signIn(context, 'admin@example.com', 'admin-password-123');
  const stateResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: admin.cookie }
  });
  const state = await stateResponse.json();

  async function saveSale(source, saleId, imeis, quantity) {
    const submission = JSON.parse(JSON.stringify(source));
    const product = submission.data.products[0];
    product.stock.North = 0;
    submission.data.sales.unshift({
      id: saleId,
      productId: product.id,
      productName: product.name,
      category: product.category,
      condition: product.condition,
      imeis: imeis,
      soldBy: 'Store Admin',
      quantity: quantity,
      price: product.price,
      total: product.price,
      date: new Date().toISOString(),
      branch: 'North'
    });
    return fetch(context.baseUrl + '/api/data', {
      method: 'PUT',
      headers: authorizedHeaders(context.baseUrl, admin.cookie, {
        'Content-Type': 'application/json'
      }),
      body: JSON.stringify({ revision: submission.revision, data: submission.data })
    });
  }

  const mismatchedImeis = await saveSale(state, 'bad-imei', ['222222222222222'], 1);
  assert.equal(mismatchedImeis.status, 400);

  const invalidQuantity = await saveSale(state, 'bad-quantity', state.data.products[0].imeis, 2);
  assert.equal(invalidQuantity.status, 400);

  const validSale = await saveSale(state, 'sale-admin-1', state.data.products[0].imeis, 1);
  assert.equal(validSale.status, 200);
  const saved = await validSale.json();
  assert.deepEqual(saved.data.sales[0].imeis, state.data.products[0].imeis);
  assert.equal(saved.data.sales[0].productSnapshot.name, state.data.products[0].name);
  assert.equal(saved.data.sales[0].productSnapshot.specifications.model,
    state.data.products[0].specifications.model);
  assert.equal(saved.data.sales[0].productSnapshot.specifications.brand,
    state.data.products[0].specifications.brand);
  assert.equal(saved.data.products[0].stock.North, 0);
  assert.equal(saved.data.sales[0].syncStatus, 'successful');
  assert.ok(saved.data.sales[0].syncedAt);
  assert.equal(saved.data.sales[0].offlinePending, undefined);

  const duplicateResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: admin.cookie }
  });
  const savedState = await duplicateResponse.json();
  const duplicateSale = await saveSale(savedState, 'sale-admin-2', state.data.products[0].imeis, 1);
  assert.equal(duplicateSale.status, 400);
});

test('offline-recorded sale keeps its device time and records its sync time', async function (t) {
  const context = await startTestServer();
  t.after(async function () {
    await new Promise(function (resolve, reject) {
      context.server.close(function (error) { if (error) reject(error); else resolve(); });
    });
    context.server.database.close();
  });

  const admin = await signIn(context, 'admin@example.com', 'admin-password-123');
  const stateResponse = await fetch(context.baseUrl + '/api/data', {
    headers: { Cookie: admin.cookie }
  });
  const state = await stateResponse.json();
  const recordedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const product = state.data.products[0];
  product.stock.North = 0;
  state.data.sales.unshift({
    id: 'offline-sale-1',
    productId: product.id,
    productName: product.name,
    category: product.category,
    condition: product.condition,
    imeis: product.imeis,
    soldBy: 'Store Admin',
    quantity: 1,
    price: product.price,
    total: product.price,
    date: recordedAt,
    offlineRecorded: true,
    offlinePending: true,
    branch: 'North'
  });
  state.data.events.unshift({
    id: 'offline-sale-event-1',
    type: 'sale',
    title: 'Sale recorded',
    detail: 'Phone',
    branch: 'North',
    date: recordedAt,
    offlinePending: true
  });
  const saveResponse = await fetch(context.baseUrl + '/api/data', {
    method: 'PUT',
    headers: authorizedHeaders(context.baseUrl, admin.cookie, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ revision: state.revision, data: state.data })
  });

  assert.equal(saveResponse.status, 200);
  const saved = await saveResponse.json();
  assert.equal(saved.data.sales[0].date, recordedAt);
  assert.equal(saved.data.sales[0].offlineRecorded, true);
  assert.ok(Date.parse(saved.data.sales[0].syncedAt) >= Date.parse(recordedAt));
  assert.equal(saved.data.sales[0].syncStatus, 'successful');
  assert.equal(saved.data.sales[0].offlinePending, undefined);
  assert.equal(saved.data.events[0].syncStatus, 'successful');
  assert.equal(saved.data.events[0].offlinePending, undefined);
});
