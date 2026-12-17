// Add a staff user who can log in to the admin dashboard.
// Usage: npm run add-user -- <username> [admin|coordinator] [email]
//   admin:       logs in with the shared ADMIN_PASSWORD from .env
//   coordinator: gets their own password (generated and printed here; change it with
//                npm run set-password, or from the admin page)

const sqlite3 = require('sqlite3');
const path = require('path');
const fs = require('fs');
const { hashPassword, generatePassword } = require('../lib/password');

const dbPath = path.join(__dirname, '..', 'data', 'checkin.db');
const [username, role = 'admin', email = null] = process.argv.slice(2);

if (!username || !/^[A-Za-z0-9_.-]{2,40}$/.test(username)) {
  console.error('Usage: npm run add-user -- <username> [admin|coordinator] [email]');
  console.error('Username: 2-40 characters, letters, numbers, dot, dash or underscore.');
  process.exit(1);
}
if (!['admin', 'coordinator'].includes(role)) {
  console.error('Role must be "admin" or "coordinator".');
  process.exit(1);
}
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}. Run: npm run init-db`);
  process.exit(1);
}

const db = new sqlite3.Database(dbPath);
const run = (sql, params = []) =>
  new Promise((resolve, reject) => db.run(sql, params, function (e) { e ? reject(e) : resolve(this); }));
const all = (sql, params = []) =>
  new Promise((resolve, reject) => db.all(sql, params, (e, r) => (e ? reject(e) : resolve(r))));

(async () => {
  const cols = await all(`PRAGMA table_info(users)`);
  if (!cols.some((c) => c.name === 'password_hash')) {
    await run(`ALTER TABLE users ADD COLUMN password_hash TEXT`);
  }

  const password = role === 'coordinator' ? generatePassword() : null;
  const result = await run(
    `INSERT OR IGNORE INTO users (username, email, role, active, password_hash) VALUES (?, ?, ?, 1, ?)`,
    [username, email, role, password ? await hashPassword(password) : null]
  );

  if (!result.changes) {
    console.log(`User "${username}" already exists (unchanged).`);
  } else if (role === 'admin') {
    console.log(`Added admin "${username}". They log in with ADMIN_PASSWORD from .env.`);
  } else {
    console.log(`Added coordinator "${username}".`);
    console.log(`Password: ${password}`);
  }
})()
  .catch((e) => {
    console.error('Failed to add user:', e.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
