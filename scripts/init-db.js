const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, '..', 'data', 'checkin.db');

function initDb() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error(err.message);
      process.exit(1);
    }
    console.log('Connected to SQLite database at', dbPath);
  });

  db.serialize(() => {
    // Volunteers table
    db.run(`
      CREATE TABLE IF NOT EXISTS volunteers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT,
        pin TEXT NOT NULL,
        active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Events table
    db.run(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        event_date DATE NOT NULL,
        description TEXT,
        season TEXT,
        active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Check-ins table
    db.run(`
      CREATE TABLE IF NOT EXISTS checkins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        volunteer_id INTEGER NOT NULL,
        event_id INTEGER NOT NULL,
        checked_in_by_user_id INTEGER,
        checked_in_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        notes TEXT,
        FOREIGN KEY (volunteer_id) REFERENCES volunteers(id),
        FOREIGN KEY (event_id) REFERENCES events(id),
        UNIQUE(volunteer_id, event_id)
      )
    `);

    // Failed PIN attempts log
    db.run(`
      CREATE TABLE IF NOT EXISTS pin_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        volunteer_id INTEGER NOT NULL,
        attempt_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (volunteer_id) REFERENCES volunteers(id)
      )
    `);

    // Admin/coordinator users
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT,
        role TEXT DEFAULT 'coordinator',
        active INTEGER DEFAULT 1,
        password_hash TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Audit log for corrections/manual check-ins
    db.run(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        volunteer_id INTEGER,
        event_id INTEGER,
        changed_by_user_id INTEGER,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (volunteer_id) REFERENCES volunteers(id),
        FOREIGN KEY (event_id) REFERENCES events(id),
        FOREIGN KEY (changed_by_user_id) REFERENCES users(id)
      )
    `);

    db.run(`CREATE INDEX IF NOT EXISTS idx_pin_attempts_volunteer ON pin_attempts (volunteer_id, attempt_time)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_events_date ON events (event_date)`);

    console.log('Database tables created successfully');
  });

  // Older databases: add the staff password column, then close once that's done
  db.all(`PRAGMA table_info(users)`, (err, cols) => {
    if (err) {
      console.error(err.message);
      process.exit(1);
    }
    const finish = () => {
      db.close((err) => {
        if (err) {
          console.error(err.message);
          process.exit(1);
        }
        console.log('Database initialization complete');
      });
    };
    if (!cols.some((c) => c.name === 'password_hash')) {
      db.run(`ALTER TABLE users ADD COLUMN password_hash TEXT`, (e) => {
        if (e) {
          console.error(e.message);
          process.exit(1);
        }
        console.log('Added password_hash column to users table');
        finish();
      });
    } else {
      finish();
    }
  });
}

initDb();
