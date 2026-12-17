// Set or reset a coordinator's password from the server.
// Usage: npm run set-password -- <username> [new-password]
// With no password given, a random one is generated and printed.
// Admins have no stored password: they use ADMIN_PASSWORD in .env.

const sqlite3 = require('sqlite3');
const path = require('path');
const fs = require('fs');
const { hashPassword, checkPasswordRules, generatePassword } = require('../lib/password');

const dbPath = path.join(__dirname, '..', 'data', 'checkin.db');
const [username, given] = process.argv.slice(2);

if (!username) {
  console.error('Usage: npm run set-password -- <username> [new-password]');
  process.exit(1);
}
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}. Run: npm run init-db`);
  process.exit(1);
}

const db = new sqlite3.Database(dbPath);
const run = (sql, params = []) =>
  new Promise((resolve, reject) => db.run(sql, params, function (e) { e ? reject(e) : resolve(this); }));
const get = (sql, params = []) =>
  new Promise((resolve, reject) => db.get(sql, params, (e, r) => (e ? reject(e) : resolve(r))));
const all = (sql, params = []) =>
  new Promise((resolve, reject) => db.all(sql, params, (e, r) => (e ? reject(e) : resolve(r))));

(async () => {
  const cols = await all(`PRAGMA table_info(users)`);
  if (!cols.some((c) => c.name === 'password_hash')) {
    await run(`ALTER TABLE users ADD COLUMN password_hash TEXT`);
  }

  const user = await get(`SELECT id, username, role FROM users WHERE username = ?`, [username]);
  if (!user) throw new Error(`No user named "${username}". Add one with: npm run add-user -- ${username}`);
  if (user.role === 'admin') {
    throw new Error('Admins log in with ADMIN_PASSWORD from .env; edit .env and restart the app to change it.');
  }

  const password = given || generatePassword();
  const problem = checkPasswordRules(password);
  if (problem) throw new Error(problem);

  await run(`UPDATE users SET password_hash = ? WHERE id = ?`, [await hashPassword(password), user.id]);
  console.log(`Password set for "${user.username}".`);
  if (!given) console.log(`New password: ${password}`);
  console.log('If they are logged in somewhere, restart the app to log them out: sudo systemctl restart fishing-checkin');
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
