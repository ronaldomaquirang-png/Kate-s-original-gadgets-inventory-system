const readline = require('node:readline');
const { openDatabase, createUser } = require('./db');
const { initializeFirebase } = require('./firebase');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(function (resolve) {
    rl.question(question, function (answer) {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function askHidden(question) {
  return new Promise(function (resolve, reject) {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== 'function') {
      reject(new Error('Run this command from an interactive terminal so the password can be entered privately.'));
      return;
    }
    readline.emitKeypressEvents(input);
    input.setRawMode(true);
    input.resume();
    process.stdout.write(question);
    let value = '';

    function finish(error) {
      input.removeListener('keypress', onKeypress);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    }

    function onKeypress(character, key) {
      if (key && key.ctrl && key.name === 'c') {
        finish(new Error('Admin setup cancelled.'));
      } else if (key && key.name === 'return') {
        finish();
      } else if (key && key.name === 'backspace') {
        if (value.length) {
          value = value.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else if (character && !key.ctrl && !key.meta) {
        value += character;
        process.stdout.write('*');
      }
    }

    input.on('keypress', onKeypress);
  });
}

async function main() {
  const db = openDatabase(process.env.DATABASE_PATH);
  try {
    const firebase = initializeFirebase();
    const linkedAdmins = db.prepare(`
      SELECT id, firebase_uid AS firebaseUid
      FROM users
      WHERE role = 'admin' AND firebase_uid IS NOT NULL
      ORDER BY created_at
    `).all();
    let activeFirebaseAdmin = false;
    for (const admin of linkedAdmins) {
      try {
        await firebase.auth.getUser(admin.firebaseUid);
        activeFirebaseAdmin = true;
      } catch (error) {
        if (error.code !== 'auth/user-not-found') throw error;
      }
    }
    if (activeFirebaseAdmin) {
      throw new Error('A Firebase admin account already exists. Sign in and create additional accounts from User accounts.');
    }
    if (linkedAdmins.length > 1) {
      throw new Error('Multiple deleted admin profiles were found. Ask an administrator to reconcile them before creating another admin.');
    }
    const deletedFirebaseAdmin = linkedAdmins[0] || null;
    const legacyAdmin = db.prepare(
      "SELECT id FROM users WHERE role = 'admin' AND firebase_uid IS NULL AND disabled = 0 ORDER BY created_at LIMIT 1"
    ).get();
    const profileToLink = deletedFirebaseAdmin || legacyAdmin;

    const email = (await ask('Admin email: ')).toLowerCase();
    const displayName = await ask('Admin display name: ');
    const password = await askHidden('Admin password (minimum 12 characters): ');
    const confirmation = await askHidden('Confirm password: ');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (displayName.length < 2 || displayName.length > 80) throw new Error('Display name must be between 2 and 80 characters.');
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 128) {
      throw new Error('Password must be at least 12 characters and no more than 128 bytes.');
    }
    if (password !== confirmation) throw new Error('Passwords do not match.');

    const identity = await firebase.auth.createUser({
      email: email,
      password: password,
      displayName: displayName
    });
    try {
      if (profileToLink) {
        db.prepare(`
          UPDATE users SET username = ?, email = ?, firebase_uid = ?, display_name = ?, password_hash = '', disabled = 0
          WHERE id = ?
        `).run(email, email, identity.uid, displayName, profileToLink.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(profileToLink.id);
      } else {
        createUser(db, {
          id: identity.uid,
          firebaseUid: identity.uid,
          email: email,
          displayName: displayName,
          role: 'admin',
          branch: null,
          createdAt: new Date().toISOString()
        });
      }
    } catch (error) {
      try {
        await firebase.auth.deleteUser(identity.uid);
      } catch (cleanupError) {
        throw new Error('The local admin profile could not be created, and its Firebase account could not be removed. Remove that account in Firebase Authentication. ' + cleanupError.message);
      }
      throw error;
    }
    console.log('Firebase admin account created. Start the server with npm start.');
  } finally {
    db.close();
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});
