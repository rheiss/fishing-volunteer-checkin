// Add a staff user who can log in to the admin dashboard.
// Usage: npm run add-user -- <username> [admin|coordinator] [email]
// Staff log in with this username and the shared ADMIN_PASSWORD from .env.

const sqlite3 = require('sqlite3');
const path = require('path');
const fs = require('fs');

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
db.run(
  `INSERT OR IGNORE INTO users (username, email, role, active) VALUES (?, ?, ?, 1)`,
  [username, email, role],
  function (err) {
    if (err) {
      console.error('Failed to add user:', err.message);
      process.exit(1);
    }
    console.log(
      this.changes
        ? `Added ${role} "${username}".`
        : `User "${username}" already exists (unchanged).`
    );
    db.close();
  }
);
