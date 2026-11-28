const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const {
  openDatabase,
  getAppState,
  saveAppState,
  findUserByUsername,
  findUserById,
  createSession,
  getSessionUser,
  deleteSession,
  deleteExpiredSessions,
  listUsers,
  createUser,
  updateUser
} = require('./server/db');
const {
  SESSION_DURATION_MS,
  normalizeUsername,
  hashPassword,
  verifyPassword,
  createSessionToken,
  hashSessionToken,
  publicUser,
  validateNewUser
} = require('./server/auth');
const { normalizeData, projectDataForUser, mergeStaffData } = require('./server/data');

const ROOT = __dirname;
const COOKIE_NAME = 'kog_session';
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const loginAttempts = new Map();
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));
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
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; " +
    "base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  if (production) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function normalizePublicUser(user) {
  return {
    id: user.id,
    username: user.username,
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

function handleApi(request, response, url, db, options) {
  return (async function () {
    const method = request.method;
    const pathname = url.pathname;
    const secure = options.production || requestIsSecure(request);

    if (pathname === '/api/login' && method === 'POST') {
      assertSameOrigin(request);
      const body = await readJson(request);
      const username = normalizeUsername(body.username);
      const password = String(body.password || '');
      const remoteAddress = String(request.socket.remoteAddress || 'unknown');
      const rateLimitKey = 'ip:' + remoteAddress;
      if (loginIsLimited(rateLimitKey)) {
        throw new HttpError(429, 'Too many sign-in attempts. Try again later.');
      }
      const user = username.length <= 30 && /^[a-z0-9._-]{3,30}$/.test(username) &&
        Buffer.byteLength(password, 'utf8') <= 128 ?
        findUserByUsername(db, username) : null;
      const storedHash = user ? user.password_hash : DUMMY_PASSWORD_HASH;
      const passwordMatches = Buffer.byteLength(password, 'utf8') <= 128 && verifyPassword(password, storedHash);
      if (!user || user.disabled || !passwordMatches) {
        if (recordLoginFailure(rateLimitKey) >= 10) {
          throw new HttpError(429, 'Too many sign-in attempts. Try again later.');
        }
        throw new HttpError(401, 'Username or password is incorrect.');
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
      const state = getAppState(db);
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
      const state = getAppState(db);
      if (state.revision !== 0 || state.data.branches.length || state.data.products.length) {
        throw new HttpError(409, 'The shared database already contains records.');
      }
      const body = await readJson(request);
      const data = normalizeData(body.data);
      if (!saveAppState(db, state.revision, data)) throw new HttpError(409, 'The database changed. Reload and try again.');
      return sendJson(response, 200, { data: data, revision: state.revision + 1 });
    }

    if (pathname === '/api/data' && method === 'PUT') {
      assertSameOrigin(request);
      const body = await readJson(request);
      const state = getAppState(db);
      if (!Number.isSafeInteger(body.revision) || body.revision !== state.revision) {
        throw new HttpError(409, 'The inventory changed in another session. Reload the page before saving.');
      }
      let updated;
      if (user.role === 'admin') {
        updated = normalizeData(body.data);
        const previousBranches = state.data.branches;
        const removedBranches = previousBranches.filter(function (branch) { return !updated.branches.includes(branch); });
        const addedBranches = updated.branches.filter(function (branch) { return !previousBranches.includes(branch); });
        if (removedBranches.length && (removedBranches.length !== 1 || addedBranches.length !== 1)) {
          throw new HttpError(409, 'Branches cannot be removed. Rename one branch at a time instead.');
        }
      } else {
        updated = normalizeData(mergeStaffData(state.data, body.data, user));
      }
      if (!saveAppState(db, state.revision, updated)) throw new HttpError(409, 'The inventory changed. Reload before saving.');
      if (user.role === 'admin') {
        const previousBranches = state.data.branches;
        const removedBranches = previousBranches.filter(function (branch) { return !updated.branches.includes(branch); });
        if (removedBranches.length === 1) {
          const addedBranch = updated.branches.find(function (branch) { return !previousBranches.includes(branch); });
          db.prepare("UPDATE users SET branch = ? WHERE role = 'staff' AND branch = ?").run(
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
      const state = getAppState(db);
      let newUser;
      try {
        newUser = validateNewUser(body, state.data.branches);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
      try {
        createUser(db, newUser);
      } catch (error) {
        if (String(error.message).includes('UNIQUE constraint failed')) {
          throw new HttpError(409, 'That username is already in use.');
        }
        throw error;
      }
      return sendJson(response, 201, { user: publicUser(newUser) });
    }

    const userMatch = pathname.match(/^\/api\/users\/([0-9a-f-]+)$/i);
    if (userMatch && method === 'PATCH') {
      assertSameOrigin(request);
      if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required.');
      const target = findUserById(db, userMatch[1]);
      if (!target) throw new HttpError(404, 'User account not found.');
      const body = await readJson(request);
      const state = getAppState(db);
      const branch = target.role === 'staff' ? String(body.branch || '') : null;
      if (target.role === 'staff' && !state.data.branches.includes(branch)) {
        throw new HttpError(400, 'Choose an existing branch for this staff account.');
      }
      const disabled = typeof body.disabled === 'boolean' ? body.disabled : Boolean(target.disabled);
      if (target.id === user.id && disabled) throw new HttpError(400, 'You cannot disable your own admin account.');
      if (target.role === 'admin' && disabled) {
        const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND disabled = 0").get().count;
        if (activeAdmins <= 1) throw new HttpError(400, 'The last active admin cannot be disabled.');
      }
      updateUser(db, target.id, { branch: branch, disabled: disabled });
      if (disabled || branch !== (target.branch || null)) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
      }
      return sendJson(response, 200, { ok: true });
    }

    throw new HttpError(404, 'API endpoint not found.');
  })().catch(function (error) {
    if (error instanceof HttpError) return sendJson(response, error.status, { error: error.message });
    console.error('Request failed:', error);
    return sendJson(response, 500, { error: 'The server could not complete the request.' });
  });
}

function createAppServer(configuration) {
  const config = configuration || {};
  const db = openDatabase(config.dbPath || process.env.DATABASE_PATH);
  const root = path.resolve(config.root || ROOT);
  const production = config.production === undefined ? process.env.NODE_ENV === 'production' : config.production;
  deleteExpiredSessions(db);

  const handler = function (request, response) {
    securityHeaders(response, production);
    let url;
    try { url = new URL(request.url, 'http://localhost'); } catch {
      return sendJson(response, 400, { error: 'Invalid request URL.' });
    }
    if (url.pathname.startsWith('/api/')) return handleApi(request, response, url, db, { production: production });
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
      const state = getAppState(db);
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
      content = Buffer.from(html);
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
  return server;
}

if (require.main === module) {
  const server = createAppServer();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5500);
  server.listen(port, host, function () {
    console.log('Inventory system listening on ' + (process.env.NODE_ENV === 'production' ? 'HTTPS' : 'HTTP') +
      '://' + host + ':' + port);
  });
}

module.exports = { createAppServer };
