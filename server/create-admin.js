const readline = require('node:readline');
const { openDatabase, createUser } = require('./db');
const { hashPassword, normalizeUsername } = require('./auth');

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
    const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
    if (adminCount) throw new Error('An admin account already exists. Sign in and create additional accounts from User accounts.');

    const username = normalizeUsername(await ask('Admin username: '));
    const displayName = await ask('Admin display name: ');
    const password = await askHidden('Admin password (minimum 12 characters): ');
    const confirmation = await askHidden('Confirm password: ');
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.');
    if (displayName.length < 2 || displayName.length > 80) throw new Error('Display name must be between 2 and 80 characters.');
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 128) {
      throw new Error('Password must be at least 12 characters and no more than 128 bytes.');
    }
    if (password !== confirmation) throw new Error('Passwords do not match.');

    createUser(db, {
      id: require('node:crypto').randomUUID(),
      username: username,
      displayName: displayName,
      passwordHash: hashPassword(password),
      role: 'admin',
      branch: null,
      createdAt: new Date().toISOString()
    });
    console.log('Admin account created. Start the server with npm start.');
  } finally {
    db.close();
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});
