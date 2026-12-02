const crypto = require('node:crypto');

const SESSION_LENGTH = 32;
const SESSION_DURATION_MS = 12 * 60 * 60 * 1000;

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return salt.toString('hex') + ':' + hash.toString('hex');
}

function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2 || !/^[a-f0-9]{32}$/.test(parts[0]) || !/^[a-f0-9]{128}$/.test(parts[1])) {
    return false;
  }
  const salt = Buffer.from(parts[0], 'hex');
  const expected = Buffer.from(parts[1], 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(actual, expected);
}

function createSessionToken() {
  return crypto.randomBytes(SESSION_LENGTH).toString('base64url');
}

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email || '',
    username: user.email || user.username || '',
    displayName: user.displayName,
    role: user.role,
    branch: user.branch || null
  };
}

function validateNewUser(input, branches) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Account details are required.');
  }
  const email = String(input.email || '').trim().toLowerCase();
  const displayName = String(input.displayName || '').trim();
  const role = input.role;
  const branch = role === 'admin' ? null : String(input.branch || '');
  const password = String(input.password || '');

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid email address.');
  }
  if (displayName.length < 2 || displayName.length > 80) {
    throw new Error('Enter a display name between 2 and 80 characters.');
  }
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 128) {
    throw new Error('Password must be at least 12 characters and no more than 128 bytes.');
  }
  if (role !== 'admin' && role !== 'staff' && role !== 'branch_manager') throw new Error('Choose a valid account role.');
  if (role !== 'admin' && !branches.includes(branch)) throw new Error('Choose an existing branch for this account.');
  return {
    id: '',
    email,
    firebaseUid: '',
    displayName,
    password,
    passwordHash: '',
    role,
    branch,
    createdAt: new Date().toISOString()
  };
}

module.exports = {
  SESSION_DURATION_MS,
  normalizeUsername,
  hashPassword,
  verifyPassword,
  createSessionToken,
  hashSessionToken,
  publicUser,
  validateNewUser
};
