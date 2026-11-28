const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createAppServer } = require('../server');
const { createUser, saveAppState } = require('../server/db');
const { hashPassword } = require('../server/auth');

const initialData = {
  branches: ['North', 'South'],
  branchAddresses: { North: '1 Main St', South: '2 Main St' },
  products: [{
    id: 'product-1',
    name: 'Phone',
    category: 'Phones',
    price: 100,
    reorder: 2,
    specifications: { brand: 'Apple', model: 'Phone', variant: '128GB', ram: '8GB', color: 'Black' },
    stock: { North: 5, South: 20 }
  }],
  events: [],
  sales: [],
  transfers: [],
  receipts: []
};

async function startTestServer() {
  const server = createAppServer({ dbPath: ':memory:', production: false });
  createUser(server.database, {
    id: crypto.randomUUID(),
    username: 'admin',
    displayName: 'Store Admin',
    passwordHash: hashPassword('admin-password-123'),
    role: 'admin',
    branch: null,
    createdAt: new Date().toISOString()
  });
  saveAppState(server.database, 0, initialData);
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  return {
    server: server,
    baseUrl: 'http://127.0.0.1:' + server.address().port
  };
}

async function signIn(baseUrl, username, password) {
  const response = await fetch(baseUrl + '/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: baseUrl
    },
    body: JSON.stringify({ username: username, password: password })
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
  const anonymousData = await fetch(context.baseUrl + '/api/data');
  assert.equal(anonymousData.status, 401);

  const admin = await signIn(context.baseUrl, 'admin', 'admin-password-123');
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
      username: 'north.staff',
      displayName: 'North Staff',
      password: 'staff-password-123',
      role: 'staff',
      branch: 'North'
    })
  });
  assert.equal(createStaff.status, 201);
  const createdStaff = await createStaff.json();

  const staffLogin = await signIn(context.baseUrl, 'north.staff', 'staff-password-123');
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
  assert.deepEqual(staffState.data.products[0].stock, { North: 5 });
  assert.deepEqual(staffState.data.branchAddresses, { North: '1 Main St' });

  const sale = {
    id: 'sale-1',
    productId: 'product-1',
    productName: 'Phone',
    category: 'Phones',
    soldBy: 'North Staff',
    quantity: 1,
    price: 100,
    total: 100,
    date: '2025-01-01T10:00:00.000Z',
    branch: 'North'
  };
  staffState.data.sales.unshift(sale);
  staffState.data.products[0].stock.North = 4;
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
  assert.equal(adminState.data.products[0].stock.North, 4);
  assert.equal(adminState.data.products[0].stock.South, 20);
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
  assert.deepEqual(renamedStaffState.data.products[0].stock, { Uptown: 4 });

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
});
