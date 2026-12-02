const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const EMPTY_DATA = {
  branches: [],
  branchAddresses: {},
  categories: [],
  brands: [],
  products: [],
  events: [],
  sales: [],
  transfers: [],
  receipts: []
};

function openDatabase(filename) {
  const resolved = filename === ':memory:' ? ':memory:' :
    path.resolve(filename || path.join(__dirname, '..', 'data', 'inventory.sqlite'));
  if (resolved !== ':memory:') fs.mkdirSync(path.dirname(resolved), { recursive: true });

  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT,
      firebase_uid TEXT,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'staff', 'branch_manager')),
      branch TEXT,
      disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
  `);
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map(function (column) {
    return column.name;
  });
  if (!userColumns.includes('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!userColumns.includes('firebase_uid')) db.exec('ALTER TABLE users ADD COLUMN firebase_uid TEXT');
  migrateBranchManagerRole(db);
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email COLLATE NOCASE)
      WHERE email IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS users_firebase_uid_unique ON users(firebase_uid)
      WHERE firebase_uid IS NOT NULL;
  `);
  db.prepare('INSERT OR IGNORE INTO app_state (id, revision, data_json) VALUES (1, 0, ?)').run(JSON.stringify(EMPTY_DATA));
  return db;
}

function migrateBranchManagerRole(db) {
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (!schema || schema.sql.includes("'branch_manager'")) return;

  db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;');
  try {
    db.exec(`
      CREATE TABLE users_replacement (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        email TEXT,
        firebase_uid TEXT,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'staff', 'branch_manager')),
        branch TEXT,
        disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
        created_at TEXT NOT NULL
      );
      INSERT INTO users_replacement
        (id, username, email, firebase_uid, display_name, password_hash, role, branch, disabled, created_at)
      SELECT id, username, email, firebase_uid, display_name, password_hash, role, branch, disabled, created_at
      FROM users;
      DROP TABLE users;
      ALTER TABLE users_replacement RENAME TO users;
    `);
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function getAppState(db) {
  const row = db.prepare('SELECT revision, data_json FROM app_state WHERE id = 1').get();
  return { revision: row.revision, data: JSON.parse(row.data_json) };
}

function saveAppState(db, expectedRevision, data) {
  const result = db.prepare(
    'UPDATE app_state SET revision = revision + 1, data_json = ? WHERE id = 1 AND revision = ?'
  ).run(JSON.stringify(data), expectedRevision);
  return Number(result.changes) === 1;
}

function findUserByUsername(db, username) {
  return db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
}

function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function findUserByFirebaseUid(db, uid) {
  return db.prepare(`
    SELECT id, username, email, firebase_uid AS firebaseUid,
      display_name AS displayName, role, branch, disabled, created_at AS createdAt
    FROM users WHERE firebase_uid = ?
  `).get(uid);
}

function createUser(db, user) {
  db.prepare(`
    INSERT INTO users (id, username, email, firebase_uid, display_name, password_hash, role, branch, disabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    user.id,
    user.email,
    user.email,
    user.firebaseUid,
    user.displayName,
    user.passwordHash || '',
    user.role,
    user.branch,
    user.createdAt
  );
}

function listUsers(db) {
  return db.prepare(`
    SELECT id, COALESCE(email, username) AS email,
      (firebase_uid IS NOT NULL) AS authLinked,
      display_name AS displayName, role, branch, disabled, created_at AS createdAt
    FROM users ORDER BY email COLLATE NOCASE
  `).all();
}

function createSession(db, tokenHash, userId, expiresAt) {
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash, userId, expiresAt
  );
}

function getSessionUser(db, tokenHash, now = Date.now()) {
  return db.prepare(`
    SELECT users.id, users.username, users.email, users.display_name AS displayName, users.role, users.branch
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.disabled = 0
  `).get(tokenHash, now);
}

function deleteSession(db, tokenHash) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function deleteExpiredSessions(db, now = Date.now()) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
}

function updateUser(db, id, updates) {
  db.prepare('UPDATE users SET branch = ?, disabled = ? WHERE id = ?').run(
    updates.branch, updates.disabled ? 1 : 0, id
  );
}

function deleteUser(db, id) {
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

module.exports = {
  EMPTY_DATA,
  openDatabase,
  getAppState,
  saveAppState,
  findUserByUsername,
  findUserById,
  findUserByFirebaseUid,
  createUser,
  listUsers,
  createSession,
  getSessionUser,
  deleteSession,
  deleteExpiredSessions,
  updateUser,
  deleteUser
};
