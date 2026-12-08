const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const {
  openDatabase,
  getAppState,
  findUserById,
  findUserByFirebaseUid,
  createSession,
  getSessionUser,
  deleteSession,
  deleteExpiredSessions,
  listUsers,
  createUser,
  updateUser,
  deleteUser
} = require('./server/db');
const {
  SESSION_DURATION_MS,
  createSessionToken,
  hashSessionToken,
  publicUser,
  validateNewUser
} = require('./server/auth');
const { normalizeData, projectDataForUser, mergeStaffData } = require('./server/data');
const { initializeFirebase } = require('./server/firebase');
const { FirestoreStateStore } = require('./server/firestore-store');

const ROOT = __dirname;
const COOKIE_NAME = 'kog_session';
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const loginAttempts = new Map();
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value, headers) {
  response.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, headers || {}));
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    request.on('data', function (chunk) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Request body is too large.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', function () {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Request body must be valid JSON.'));
      }
    });
    request.on('error', reject);
  });
}

function getCookies(request) {
  const result = {};
  String(request.headers.cookie || '').split(';').forEach(function (part) {
    const separator = part.indexOf('=');
    if (separator < 0) return;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try { result[key] = decodeURIComponent(value); } catch { result[key] = ''; }
  });
  return result;
}

function getCurrentUser(request, db) {
  const token = getCookies(request)[COOKIE_NAME];
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  return getSessionUser(db, hashSessionToken(token));
}

function requestIsSecure(request) {
  if (request.socket.encrypted) return true;
  return String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
}

function setSessionCookie(response, token, secure) {
  response.setHeader('Set-Cookie',
    COOKIE_NAME + '=' + encodeURIComponent(token) +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + Math.floor(SESSION_DURATION_MS / 1000) +
    (secure ? '; Secure' : ''));
}

function clearSessionCookie(response, secure) {
  response.setHeader('Set-Cookie',
    COOKIE_NAME + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + (secure ? '; Secure' : ''));
}

function assertSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) throw new HttpError(403, 'Request origin is not allowed.');
  let parsed;
  try { parsed = new URL(origin); } catch { throw new HttpError(403, 'Request origin is not allowed.'); }
  const host = String(request.headers.host || '').toLowerCase();
  const forwardedProto = String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto || (request.socket.encrypted ? 'https' : 'http');
  if (parsed.host.toLowerCase() !== host || parsed.protocol !== protocol + ':') {
    throw new HttpError(403, 'Request origin is not allowed.');
  }
}

function recordLoginFailure(key) {
  const now = Date.now();
  const existing = loginAttempts.get(key);
  const current = !existing || now - existing.startedAt > 15 * 60 * 1000 ?
    { startedAt: now, count: 0 } : existing;
  current.count += 1;
  loginAttempts.set(key, current);
  if (loginAttempts.size > 10000) {
    loginAttempts.forEach(function (attempt, entryKey) {
      if (now - attempt.startedAt > 15 * 60 * 1000) loginAttempts.delete(entryKey);
    });
    while (loginAttempts.size > 10000) {
      loginAttempts.delete(loginAttempts.keys().next().value);
    }
  }
  return current.count;
}

function loginIsLimited(key) {
  const attempt = loginAttempts.get(key);
  if (!attempt) return false;
  if (Date.now() - attempt.startedAt > 15 * 60 * 1000) {
    loginAttempts.delete(key);
    return false;
  }
  return attempt.count >= 10;
}

function safeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function securityHeaders(response, production) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; " +
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebasedatabase.app; object-src 'none'; " +
    "base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  if (production) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function normalizePublicUser(user) {
  return {
    id: user.id,
    email: user.email || '',
    username: user.email || user.username || '',
    displayName: user.displayName,
    role: user.role,
    branch: user.branch || null
  };
}

function isEmptyData(data) {
  return data.branches.length === 0 &&
    data.products.length === 0 &&
    data.events.length === 0 &&
    data.sales.length === 0 &&
    data.transfers.length === 0 &&
    data.receipts.length === 0;
}

function productDetailsChanged(previous, next) {
  const previousDetails = JSON.parse(JSON.stringify(previous));
  const nextDetails = JSON.parse(JSON.stringify(next));
  ['stock', 'registeredBy', 'registeredAt', 'modifiedBy', 'modifiedAt'].forEach(function (field) {
    delete previousDetails[field];
    delete nextDetails[field];
  });
  return !isDeepStrictEqual(previousDetails, nextDetails);
}

function validateNewProductDetails(product, submittedProduct) {
  const specifications = product.specifications || {};
  const submittedCategory = submittedProduct && typeof submittedProduct.category === 'string' ?
    submittedProduct.category.trim() : '';
  const hasRequiredDetails = submittedCategory &&
    specifications.brand && specifications.model && specifications.color &&
    specifications.countryOfOrigin;
  if (!hasRequiredDetails) {
    throw new HttpError(400, 'New products need a category, brand, model, color, and country of origin.');
  }
  if (!product.usesImei || product.imeis.length < 1 || product.imeis.length > 2) {
    throw new HttpError(400, 'New products need one or two unique IMEIs.');
  }
}

function markOfflineRecordsSuccessful(records, syncedAt) {
  records.forEach(function (record) {
    if (record.offlinePending !== true) return;
    record.syncStatus = 'successful';
    record.syncedAt = syncedAt;
    delete record.offlinePending;
  });
}

async function getSharedState(options) {
  const initializationError = await options.stateReady;
  if (initializationError) throw initializationError;
  return options.stateStore.get();
}

function handleApi(request, response, url, db, options) {
  return (async function () {
    const method = request.method;
    const pathname = url.pathname;
    const secure = options.production || requestIsSecure(request);

    if (pathname === '/api/login' && method === 'POST') {
      assertSameOrigin(request);
      const body = await readJson(request);
      const remoteAddress = String(request.socket.remoteAddress || 'unknown');
      const rateLimitKey = 'ip:' + remoteAddress;
      if (loginIsLimited(rateLimitKey)) {
        throw new HttpError(429, 'Too many sign-in attempts. Try again later.');
      }
      const idToken = typeof body.idToken === 'string' ? body.idToken : '';
      if (!idToken || idToken.length > 8192) {
        recordLoginFailure(rateLimitKey);
        throw new HttpError(401, 'Email or password is incorrect.');
      }
      let decodedToken;
      try {
        decodedToken = await options.firebaseAuth.verifyIdToken(idToken, true);
      } catch (error) {
        const invalidTokenCodes = [
          'auth/argument-error',
          'auth/id-token-expired',
          'auth/id-token-revoked',
          'auth/invalid-id-token',
          'auth/invalid-argument',
          'auth/user-disabled'
        ];
        if (!invalidTokenCodes.includes(error.code)) throw error;
        if (recordLoginFailure(rateLimitKey) >= 10) {
          throw new HttpError(429, 'Too many sign-in attempts. Try again later.');
        }
        throw new HttpError(401, 'Email or password is incorrect.');
      }
      const user = findUserByFirebaseUid(db, decodedToken.uid);
      if (!user || user.disabled) {
        if (recordLoginFailure(rateLimitKey) >= 10) {
          throw new HttpError(429, 'Too many sign-in attempts. Try again later.');
        }
        throw new HttpError(401, 'Email or password is incorrect.');
      }
      loginAttempts.delete(rateLimitKey);
      const token = createSessionToken();
      const tokenHash = hashSessionToken(token);
      createSession(db, tokenHash, user.id, Date.now() + SESSION_DURATION_MS);
      setSessionCookie(response, token, secure);
      return sendJson(response, 200, { user: normalizePublicUser(user) });
    }

    if (pathname === '/api/logout' && method === 'POST') {
      assertSameOrigin(request);
      const token = getCookies(request)[COOKIE_NAME];
      if (token) deleteSession(db, hashSessionToken(token));
      clearSessionCookie(response, secure);
      return sendJson(response, 200, { ok: true });
    }

    const user = getCurrentUser(request, db);
    if (!user) throw new HttpError(401, 'Please sign in again.');

    if (pathname === '/api/me' && method === 'GET') {
      return sendJson(response, 200, { user: normalizePublicUser(user) });
    }

    if (pathname === '/api/data' && method === 'GET') {
      const state = await getSharedState(options);
      const data = projectDataForUser(state.data, user);
      return sendJson(response, 200, {
        data: data,
        revision: state.revision,
        isEmpty: isEmptyData(state.data)
      });
    }

    if (pathname === '/api/data/import' && method === 'POST') {
      assertSameOrigin(request);
      if (user.role !== 'admin') throw new HttpError(403, 'Only an admin can import existing records.');
      const state = await getSharedState(options);
      if (state.revision !== 0 || state.data.branches.length || state.data.products.length) {
        throw new HttpError(409, 'The shared database already contains records.');
      }
      const body = await readJson(request);
      const data = normalizeData(body.data);
      if (!await options.stateStore.save(state.revision, data)) throw new HttpError(409, 'The database changed. Reload and try again.');
      return sendJson(response, 200, { data: data, revision: state.revision + 1 });
    }

    if (pathname === '/api/data' && method === 'PUT') {
      assertSameOrigin(request);
      const body = await readJson(request);
      const state = await getSharedState(options);
      if (!Number.isSafeInteger(body.revision) || body.revision !== state.revision) {
        throw new HttpError(409, 'The inventory changed in another session. Reload the page before saving.');
      }
      let updated;
      if (user.role === 'admin') {
        try {
          updated = normalizeData(body.data);
        } catch (error) {
          throw new HttpError(400, error.message);
        }
        const previousProducts = new Map(state.data.products.map(function (product) {
          return [String(product.id), product];
        }));
        const productRegistrationTime = new Date().toISOString();
        updated.products.forEach(function (product) {
          const previous = previousProducts.get(String(product.id));
          const previousImeis = previous ?
            (Array.isArray(previous.imeis) ? previous.imeis : (previous.imei ? [previous.imei] : [])) : [];
          const quantity = Object.keys(product.stock).reduce(function (sum, branch) {
            return sum + Number(product.stock[branch] || 0);
          }, 0);
          if (!previous) {
            if (!product.usesImei || product.imeis.length < 1 || product.imeis.length > 2 || quantity !== 1 ||
                !product.registeredBranch || product.stock[product.registeredBranch] !== 1) {
              throw new HttpError(400, 'A new product must have one or two IMEIs and be assigned to one branch.');
            }
            const submittedProduct = body.data.products.find(function (item) {
              return item && String(item.id || '') === String(product.id);
            });
            validateNewProductDetails(product, submittedProduct);
            product.registeredBy = user.displayName;
            product.registeredAt = productRegistrationTime;
            product.modifiedBy = '';
            product.modifiedAt = '';
          } else {
            product.registeredBy = previous.registeredBy || '';
            product.registeredAt = previous.registeredAt || '';
            if (previous.registeredBranch && product.registeredBranch !== previous.registeredBranch) {
              throw new HttpError(400, 'A registered product branch cannot be changed.');
            }
            if (productDetailsChanged(previous, product)) {
              product.modifiedBy = user.displayName;
              product.modifiedAt = productRegistrationTime;
            } else {
              product.modifiedBy = previous.modifiedBy || '';
              product.modifiedAt = previous.modifiedAt || '';
            }
          }
          if (previousImeis.length && JSON.stringify(product.imeis) !== JSON.stringify(previousImeis)) {
            throw new HttpError(400, 'Registered IMEIs cannot be changed.');
          }
          if (previous && !previousImeis.length && product.imeis.length && quantity !== 1) {
            throw new HttpError(400, 'An IMEI must be assigned to one branch when registering a phone.');
          }
        });
        const previousBranches = state.data.branches;
        const removedBranches = previousBranches.filter(function (branch) { return !updated.branches.includes(branch); });
        const addedBranches = updated.branches.filter(function (branch) { return !previousBranches.includes(branch); });
        if (removedBranches.length && (removedBranches.length !== 1 || addedBranches.length !== 1)) {
          throw new HttpError(409, 'Branches cannot be removed. Rename one branch at a time instead.');
        }
      } else {
        try {
          updated = normalizeData(mergeStaffData(state.data, body.data, user));
        } catch (error) {
          throw new HttpError(400, error.message);
        }
        const productRegistrationTime = new Date().toISOString();
        const previousProductIds = new Set(state.data.products.map(function (product) {
          return String(product.id);
        }));
        updated.products.forEach(function (product) {
          if (previousProductIds.has(String(product.id))) return;
          product.registeredBy = user.displayName;
          product.registeredAt = productRegistrationTime;
          product.modifiedBy = '';
          product.modifiedAt = '';
        });
      }
      const previousSaleIds = new Set(state.data.sales.map(function (sale) { return String(sale.id); }));
      const previouslySoldProductIds = new Set(state.data.sales.map(function (sale) {
        return String(sale.productId);
      }));
      const newSaleIds = new Set();
      const newlySoldProductIds = new Set();
      const serverSaleTime = new Date().toISOString();
      const productById = new Map(updated.products.map(function (product) { return [String(product.id), product]; }));
      const previousProductById = new Map(state.data.products.map(function (product) {
        return [String(product.id), product];
      }));
      updated.sales.forEach(function (sale) {
        const saleId = String(sale.id || '');
        if (previousSaleIds.has(saleId)) return;
        if (!saleId || newSaleIds.has(saleId)) {
          throw new HttpError(400, 'New sales must have unique IDs.');
        }
        newSaleIds.add(saleId);

        const productId = String(sale.productId || '');
        const product = productById.get(productId);
        const previousProduct = previousProductById.get(productId);
        const branch = String(sale.branch || '');
        const saleImeis = Array.isArray(sale.imeis) ? sale.imeis : [];
        const productImeis = product && Array.isArray(product.imeis) ? product.imeis : [];
        if (!product || !previousProduct || !state.data.branches.includes(branch) ||
            Number(sale.quantity) !== 1 || previouslySoldProductIds.has(productId) ||
            newlySoldProductIds.has(productId) ||
            Number(previousProduct.stock[branch] || 0) !== 1 ||
            Number(product.stock[branch] || 0) !== 0 ||
            !isDeepStrictEqual(saleImeis, productImeis)) {
          throw new HttpError(400, 'Sale must match one available product and its unique IMEI.');
        }
        newlySoldProductIds.add(productId);
        const condition = String(sale.condition || 'Brand New');
        if (sale.productName !== product.name || sale.category !== product.category) {
          throw new HttpError(400, 'Sale details do not match the selected product.');
        }
        if (!['Brand New', 'Secondhand'].includes(condition)) {
          throw new HttpError(400, 'Sale has an invalid product condition.');
        }
        if (condition !== (product.condition || 'Brand New')) {
          throw new HttpError(400, 'Sale condition does not match the product condition.');
        }
        sale.productRegionCode = product.regionCode || '';
        sale.productSnapshot = {
          name: product.name,
          category: product.category,
          specifications: Object.assign({}, product.specifications || {})
        };
        const catalogPrice = Number(product.conditionPrices ? product.conditionPrices[condition] : product.price);
        sale.price = catalogPrice;
        sale.total = Number(catalogPrice.toFixed(2));
        if (sale.offlineRecorded === true) {
          const recordedTime = Date.parse(sale.date);
          if (!Number.isFinite(recordedTime) || recordedTime > Date.now() + 5 * 60 * 1000) {
            throw new HttpError(400, 'Offline sale must include a valid device-recorded time.');
          }
          sale.date = new Date(recordedTime).toISOString();
          sale.syncedAt = serverSaleTime;
          sale.syncStatus = 'successful';
          delete sale.offlinePending;
        } else {
          sale.date = serverSaleTime;
          delete sale.offlineRecorded;
          sale.syncedAt = serverSaleTime;
          sale.syncStatus = 'successful';
          delete sale.offlinePending;
        }
      });
      markOfflineRecordsSuccessful(updated.products, serverSaleTime);
      markOfflineRecordsSuccessful(updated.events, serverSaleTime);
      markOfflineRecordsSuccessful(updated.transfers, serverSaleTime);
      markOfflineRecordsSuccessful(updated.receipts, serverSaleTime);
      if (!await options.stateStore.save(state.revision, updated)) throw new HttpError(409, 'The inventory changed. Reload before saving.');
      if (user.role === 'admin') {
        const previousBranches = state.data.branches;
        const removedBranches = previousBranches.filter(function (branch) { return !updated.branches.includes(branch); });
        if (removedBranches.length === 1) {
          const addedBranch = updated.branches.find(function (branch) { return !previousBranches.includes(branch); });
          db.prepare("UPDATE users SET branch = ? WHERE role IN ('staff', 'branch_manager') AND branch = ?").run(
            addedBranch, removedBranches[0]
          );
        }
      }
      return sendJson(response, 200, {
        data: projectDataForUser(updated, user),
        revision: state.revision + 1
      });
    }

    if (pathname === '/api/users' && method === 'GET') {
      if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required.');
      return sendJson(response, 200, {
        users: listUsers(db).map(function (account) {
          return Object.assign({}, account, { disabled: Boolean(account.disabled) });
        })
      });
    }

    if (pathname === '/api/users' && method === 'POST') {
      assertSameOrigin(request);
      if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required.');
      const body = await readJson(request);
      const state = await getSharedState(options);
      let newUser;
      try {
        newUser = validateNewUser(body, state.data.branches);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
      let identity;
      try {
        identity = await options.firebaseAuth.createUser({
          email: newUser.email,
          password: newUser.password,
          displayName: newUser.displayName
        });
      } catch (error) {
        if (error.code === 'auth/email-already-exists') {
          throw new HttpError(409, 'That email address is already in use.');
        }
        if (error.code === 'auth/invalid-email') throw new HttpError(400, 'Enter a valid email address.');
        if (error.code === 'auth/invalid-password') {
          throw new HttpError(400, 'Password does not meet the Firebase project password policy.');
        }
        if (error.code === 'auth/operation-not-allowed') {
          throw new HttpError(503, 'Enable email/password sign-in in Firebase Authentication.');
        }
        if (error.code === 'auth/too-many-requests') {
          throw new HttpError(429, 'Too many account requests. Try again later.');
        }
        throw error;
      }
      newUser.id = identity.uid;
      newUser.firebaseUid = identity.uid;
      try {
        createUser(db, newUser);
      } catch (error) {
        try {
          await options.firebaseAuth.deleteUser(identity.uid);
        } catch (cleanupError) {
          throw new Error('The local user profile could not be created, and its Firebase account could not be removed. Remove that account in Firebase Authentication. ' + cleanupError.message);
        }
        if (String(error.message).includes('UNIQUE constraint failed')) {
          throw new HttpError(409, 'That email address is already in use.');
        }
        throw error;
      }
      return sendJson(response, 201, { user: publicUser(newUser) });
    }

    const userMatch = pathname.match(/^\/api\/users\/([A-Za-z0-9_-]+)$/);
    if (userMatch && method === 'PATCH') {
      assertSameOrigin(request);
      if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required.');
      const target = findUserById(db, userMatch[1]);
      if (!target) throw new HttpError(404, 'User account not found.');
      const body = await readJson(request);
      const state = await getSharedState(options);
      const branch = target.role === 'admin' ? null : String(body.branch || '');
      if (target.role !== 'admin' && !state.data.branches.includes(branch)) {
        throw new HttpError(400, 'Choose an existing branch for this staff account.');
      }
      const disabled = typeof body.disabled === 'boolean' ? body.disabled : Boolean(target.disabled);
      if (target.id === user.id && disabled) throw new HttpError(400, 'You cannot disable your own admin account.');
      if (target.role === 'admin' && disabled) {
        const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND disabled = 0").get().count;
        if (activeAdmins <= 1) throw new HttpError(400, 'The last active admin cannot be disabled.');
      }
      if (target.firebase_uid && Boolean(target.disabled) !== disabled) {
        await options.firebaseAuth.updateUser(target.firebase_uid, { disabled: disabled });
      }
      updateUser(db, target.id, { branch: branch, disabled: disabled });
      if (disabled || branch !== (target.branch || null)) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
      }
      return sendJson(response, 200, { ok: true });
    }

    if (userMatch && method === 'DELETE') {
      assertSameOrigin(request);
      if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required.');
      const target = findUserById(db, userMatch[1]);
      if (!target) throw new HttpError(404, 'User account not found.');
      if (target.id === user.id) throw new HttpError(400, 'You cannot delete your own admin account.');
      if (target.role === 'admin') {
        const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND disabled = 0").get().count;
        if (activeAdmins <= 1) throw new HttpError(400, 'The last active admin cannot be deleted.');
      }
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
      deleteUser(db, target.id);
      if (target.firebase_uid) {
        try {
          await options.firebaseAuth.deleteUser(target.firebase_uid);
        } catch (error) {
          if (error.code !== 'auth/user-not-found') {
            console.error('Local account deleted but Firebase cleanup failed:', error);
          }
        }
      }
      return sendJson(response, 200, { ok: true });
    }

    throw new HttpError(404, 'API endpoint not found.');
  })().catch(function (error) {
    if (error instanceof HttpError) return sendJson(response, error.status, { error: error.message });
    if (error && Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
      return sendJson(response, error.status, { error: error.message });
    }
    console.error('Request failed:', error);
    return sendJson(response, 500, { error: 'The server could not complete the request.' });
  });
}

function createAppServer(configuration) {
  const config = configuration || {};
  const db = config.db || openDatabase(config.dbPath || process.env.DATABASE_PATH);
  const root = path.resolve(config.root || ROOT);
  const production = config.production === undefined ? process.env.NODE_ENV === 'production' : config.production;
  const firebase = config.firebase || initializeFirebase();
  const stateStore = config.stateStore || new FirestoreStateStore(firebase.firestore);
  const stateReady = Promise.resolve()
    .then(function () { return stateStore.initialize(getAppState(db)); })
    .then(function () { return null; }, function (error) { return error; });
  const services = {
    production: production,
    firebaseAuth: firebase.auth,
    stateStore: stateStore,
    stateReady: stateReady
  };
  deleteExpiredSessions(db);

  const handler = function (request, response) {
    securityHeaders(response, production);
    let url;
    try { url = new URL(request.url, 'http://localhost'); } catch {
      return sendJson(response, 400, { error: 'Invalid request URL.' });
    }
    if (url.pathname.startsWith('/api/')) return handleApi(request, response, url, db, services);
    if (request.method !== 'GET' && request.method !== 'HEAD') return sendJson(response, 405, { error: 'Method not allowed.' });

    let pathname;
    try { pathname = decodeURIComponent(url.pathname === '/' ? '/main.html' : url.pathname); } catch {
      return sendJson(response, 400, { error: 'Invalid path.' });
    }
    if (pathname.includes('\0') || pathname.includes('\\') || pathname.includes('/.git') ||
        pathname.startsWith('/server/') || pathname.startsWith('/data/')) {
      return sendJson(response, 404, { error: 'Not found.' });
    }
    const filename = path.resolve(root, '.' + pathname);
    if (!filename.startsWith(root + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
      return sendJson(response, 404, { error: 'Not found.' });
    }
    const extension = path.extname(filename).toLowerCase();
    if (!MIME_TYPES[extension]) return sendJson(response, 404, { error: 'Not found.' });

    const isLoginPage = pathname === '/login.html';
    const user = getCurrentUser(request, db);
    if (!isLoginPage && extension === '.html' && !user) {
      response.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' });
      return response.end();
    }
    if (pathname === '/pages/users.html' && (!user || user.role !== 'admin')) {
      response.writeHead(302, { Location: user ? '/main.html' : '/login.html', 'Cache-Control': 'no-store' });
      return response.end();
    }
    if (isLoginPage && user) {
      response.writeHead(302, { Location: '/main.html', 'Cache-Control': 'no-store' });
      return response.end();
    }

    let content;
    try { content = fs.readFileSync(filename); } catch (error) {
      console.error('Could not read static file:', error);
      return sendJson(response, 500, { error: 'The requested file could not be read.' });
    }

    if (extension === '.html' && !isLoginPage) {
      return getSharedState(services).then(function (state) {
        let projected;
        try { projected = projectDataForUser(state.data, user); } catch {
          response.writeHead(403, { Location: '/login.html', 'Cache-Control': 'no-store' });
          return response.end();
        }
        const bootstrap = {
          user: normalizePublicUser(user),
          data: projected,
          revision: state.revision,
          isEmpty: isEmptyData(state.data)
        };
        const html = content.toString('utf8').replace('</head>',
          '<script>window.__APP_BOOTSTRAP__=' + safeInlineJson(bootstrap) + ';</script></head>');
        response.writeHead(200, {
          'Content-Type': MIME_TYPES[extension],
          'Cache-Control': 'no-store'
        });
        if (request.method === 'HEAD') return response.end();
        response.end(html);
      }).catch(function (error) {
        console.error('Could not load shared inventory state:', error);
        return sendJson(response, 500, { error: 'The shared inventory could not be loaded.' });
      });
    }

    response.writeHead(200, {
      'Content-Type': MIME_TYPES[extension],
      'Cache-Control': extension === '.html' ? 'no-store' : 'private, max-age=300'
    });
    if (request.method === 'HEAD') return response.end();
    response.end(content);
  };

  const keyFile = config.keyFile || process.env.HTTPS_KEY_FILE;
  const certFile = config.certFile || process.env.HTTPS_CERT_FILE;
  if (Boolean(keyFile) !== Boolean(certFile)) throw new Error('Set both HTTPS_KEY_FILE and HTTPS_CERT_FILE to enable HTTPS.');
  const server = keyFile && certFile ?
    https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, handler) :
    http.createServer(handler);
  server.database = db;
  server.stateStore = stateStore;
  return server;
}

if (require.main === module) {
  const server = createAppServer();
  const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || 5501);
  server.listen(port, host, function () {
    console.log('Inventory system listening on ' + (process.env.NODE_ENV === 'production' ? 'HTTPS' : 'HTTP') +
      '://' + host + ':' + port);
  });
}

module.exports = { createAppServer };
