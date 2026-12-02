const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDatabase } = require('../server/db');

test('database migration enables branch managers without losing users or sessions', function () {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kog-role-migration-'));
  const filename = path.join(directory, 'inventory.sqlite');
  const legacyDb = new DatabaseSync(filename);
  legacyDb.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
      branch TEXT,
      disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    INSERT INTO users (id, username, display_name, password_hash, role, branch, created_at)
      VALUES ('staff-1', 'staff@example.com', 'Existing Staff', '', 'staff', 'North', '2026-01-01T00:00:00Z');
    INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('session-1', 'staff-1', 9999999999999);
  `);
  legacyDb.close();

  let db;
  try {
    db = openDatabase(filename);
    db.prepare("UPDATE users SET role = 'branch_manager' WHERE id = 'staff-1'").run();
    assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get('staff-1').role, 'branch_manager');
    assert.equal(db.prepare('SELECT user_id FROM sessions WHERE token_hash = ?').get('session-1').user_id, 'staff-1');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    if (db) db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
