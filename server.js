const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sqlite3 = require('sqlite3').verbose();
const { stringify } = require('csv-stringify/sync');
const Fuse = require('fuse.js');
const { hashPin, hashPins, verifyPin, isHashed, isPeppered, hasPepper } = require('./lib/pin');
const {
  hashPassword,
  verifyPassword,
  dummyHash,
  checkPasswordRules,
  generatePassword,
} = require('./lib/password');

const app = express();
const PORT = process.env.PORT || 3000;
// Set HOST=127.0.0.1 when behind a reverse proxy so the app isn't reachable directly
const HOST = process.env.HOST || undefined;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const dbPath = path.join(__dirname, 'data', 'checkin.db');

const MAX_PIN_ATTEMPTS = 5;
const CHECKIN_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes to pick an event after PIN
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

// Behind a reverse proxy on the same machine (Caddy/nginx), use the client's real IP from
// X-Forwarded-For so per-IP login rate limiting works. Only trusts proxies on localhost.
app.set('trust proxy', 'loopback');

// Middleware (same-origin app, so no CORS)
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}. Run: npm run init-db`);
  process.exit(1);
}

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Database connection error:', err.message);
    process.exit(1);
  }
  console.log('Connected to SQLite database');
});
db.run('PRAGMA foreign_keys = ON');

function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// === HELPERS ===

// Today's date in the server's local time zone (YYYY-MM-DD).
// Set the TZ environment variable if the server runs somewhere other than the event's time zone.
function localToday() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// Accepts YYYY-MM-DD or M/D/YYYY (also M/D/YY, as spreadsheets often export) and returns
// YYYY-MM-DD, or null if it isn't a real calendar date (e.g. 2027-02-30).
function normalizeDate(raw) {
  const s = String(raw ?? '').trim();
  let y, m, d;
  let match;
  if ((match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    [, y, m, d] = match;
  } else if ((match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) {
    [, m, d, y] = match;
    if (y.length === 2) y = `20${y}`;
  } else {
    return null;
  }
  y = Number(y);
  m = Number(m);
  d = Number(d);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && normalizeDate(s) === s;
}

function randomToken() {
  return crypto.randomBytes(24).toString('hex');
}

function randomPin() {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

// Last 4 digits of a phone number, ignoring dashes/spaces/etc.
function pinFromPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

// Accepts 1-4 digits; pads with leading zeros (spreadsheets often strip them).
function normalizePin(raw) {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  return s.padStart(4, '0');
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Minimal RFC 4180 CSV parser (handles quoted fields, commas and quotes inside quotes, CRLF).
function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((f) => f.trim()))
    .filter((r) => r.some((f) => f !== ''));
}

function isUniqueViolation(err) {
  return err && err.code === 'SQLITE_CONSTRAINT' && /UNIQUE/.test(err.message);
}

// In-memory token stores (cleared on restart, which is fine for this app).
const checkinTokens = new Map(); // token -> { volunteerId, expires }
const adminSessions = new Map(); // token -> { userId, username, role, expires }
const loginFailures = new Map(); // ip -> { count, first }

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of checkinTokens) if (v.expires < now) checkinTokens.delete(k);
  for (const [k, v] of adminSessions) if (v.expires < now) adminSessions.delete(k);
  for (const [k, v] of loginFailures) if (now - v.first > LOGIN_WINDOW_MS) loginFailures.delete(k);
}, 60 * 1000).unref();

function requireAdmin(req, res, next) {
  const header = req.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = token && adminSessions.get(token);
  if (!session || session.expires < Date.now()) {
    if (session) adminSessions.delete(token);
    return res.status(401).json({ error: 'Please log in' });
  }
  req.user = session;
  req.token = token;
  next();
}

async function audit(action, volunteerId, eventId, userId, details) {
  await dbRun(
    `INSERT INTO audit_log (action, volunteer_id, event_id, changed_by_user_id, details)
     VALUES (?, ?, ?, ?, ?)`,
    [action, volunteerId ?? null, eventId ?? null, userId ?? null, details ?? null]
  );
}

// === PUBLIC (KIOSK) ENDPOINTS ===

// Today's events
app.get('/api/events/today', async (req, res) => {
  try {
    const events = await dbAll(
      `SELECT id, name, event_date FROM events
       WHERE event_date = ? AND active = 1
       ORDER BY name`,
      [localToday()]
    );
    res.json(events);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

// Search volunteers by name (fuzzy). Returns names only, never phones or PINs,
// and nothing at all for an empty/1-character query.
app.get('/api/volunteers/search', async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (query.length < 2) return res.json([]);

    const volunteers = await dbAll(`SELECT id, name FROM volunteers WHERE active = 1`);
    const fuse = new Fuse(volunteers, { keys: ['name'], threshold: 0.3 });
    const results = fuse.search(query, { limit: 10 }).map((r) => r.item);
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// Verify PIN. On success returns a short-lived token that is required to check in.
app.post('/api/volunteers/:id/verify-pin', async (req, res) => {
  try {
    const volunteerId = Number(req.params.id);
    const pin = String((req.body && req.body.pin) || '');

    const volunteer = await dbGet(
      `SELECT id, name, pin FROM volunteers WHERE id = ? AND active = 1`,
      [volunteerId]
    );
    if (!volunteer) {
      return res.status(404).json({ error: 'Volunteer not found' });
    }

    // SQLite stores CURRENT_TIMESTAMP as 'YYYY-MM-DD HH:MM:SS' (UTC), so compare in SQLite's format.
    const { count } = await dbGet(
      `SELECT COUNT(*) AS count FROM pin_attempts
       WHERE volunteer_id = ? AND attempt_time > datetime('now', '-1 hour')`,
      [volunteerId]
    );

    if (count >= MAX_PIN_ATTEMPTS) {
      return res.status(429).json({
        error: 'Too many incorrect PINs. Please see a staff member.',
        lockout: true,
      });
    }

    const { ok, needsRehash } = await verifyPin(pin, volunteer.pin);

    if (!ok) {
      await dbRun(`INSERT INTO pin_attempts (volunteer_id) VALUES (?)`, [volunteerId]);
      const remaining = MAX_PIN_ATTEMPTS - count - 1;
      if (remaining <= 0) {
        return res.status(429).json({
          error: 'Too many incorrect PINs. Please see a staff member.',
          lockout: true,
        });
      }
      return res.status(401).json({
        error: `Incorrect PIN. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        attemptsRemaining: remaining,
      });
    }

    await dbRun(`DELETE FROM pin_attempts WHERE volunteer_id = ?`, [volunteerId]);

    // Upgrade a plain-text or outdated hash now that we know the correct PIN
    if (needsRehash) {
      await dbRun(`UPDATE volunteers SET pin = ? WHERE id = ?`, [await hashPin(pin), volunteerId]);
    }

    const token = randomToken();
    checkinTokens.set(token, { volunteerId, expires: Date.now() + CHECKIN_TOKEN_TTL_MS });

    res.json({ success: true, token, volunteer: { id: volunteer.id, name: volunteer.name } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'PIN verification failed' });
  }
});

// Self check-in. Requires the token from verify-pin, and only allows today's events.
app.post('/api/checkins', async (req, res) => {
  try {
    const { token, eventId } = req.body || {};
    const entry = token && checkinTokens.get(token);
    if (!entry || entry.expires < Date.now()) {
      if (entry) checkinTokens.delete(token);
      return res.status(401).json({
        error: 'Your session expired. Please enter your PIN again.',
        expired: true,
      });
    }

    const event = await dbGet(
      `SELECT id, name, event_date FROM events WHERE id = ? AND active = 1`,
      [eventId]
    );
    if (!event || event.event_date !== localToday()) {
      return res.status(400).json({ error: 'That event is not open for check-in today.' });
    }

    try {
      const result = await dbRun(
        `INSERT INTO checkins (volunteer_id, event_id, checked_in_by_user_id)
         VALUES (?, ?, NULL)`,
        [entry.volunteerId, event.id]
      );
      checkinTokens.delete(token);
      await audit('self_checkin', entry.volunteerId, event.id, null, null);
      res.json({ success: true, checkinId: result.lastID });
    } catch (e) {
      if (isUniqueViolation(e)) {
        checkinTokens.delete(token);
        return res.status(409).json({
          error: 'You are already checked in for this event.',
          alreadyCheckedIn: true,
        });
      }
      throw e;
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Check-in failed' });
  }
});

// === ADMIN AUTH ===

// Admins log in with ADMIN_PASSWORD from .env (it can't be changed from the website).
// Coordinators log in with their own password, stored hashed in the users table.
app.post('/api/admin/login', async (req, res) => {
  try {
    const ip = req.ip;
    const failures = loginFailures.get(ip);
    if (failures && failures.count >= MAX_LOGIN_FAILURES && Date.now() - failures.first < LOGIN_WINDOW_MS) {
      return res.status(429).json({ error: 'Too many failed logins. Try again in 15 minutes.' });
    }

    const { username, password } = req.body || {};
    const user = await dbGet(
      `SELECT id, username, role, password_hash FROM users WHERE username = ? AND active = 1`,
      [String(username || '').trim()]
    );

    let ok = false;
    if (user && user.role === 'admin') {
      if (!ADMIN_PASSWORD) {
        return res.status(503).json({
          error: 'Admin login is disabled. Set ADMIN_PASSWORD in the server\'s .env file.',
        });
      }
      ok = safeEqual(password || '', ADMIN_PASSWORD);
    } else if (user && user.password_hash) {
      ok = await verifyPassword(password || '', user.password_hash);
    } else {
      // Unknown user, or a coordinator with no password set yet: same work, same answer
      await verifyPassword(password || '', await dummyHash());
    }

    if (!ok) {
      const f = loginFailures.get(ip);
      if (!f || Date.now() - f.first > LOGIN_WINDOW_MS) {
        loginFailures.set(ip, { count: 1, first: Date.now() });
      } else {
        f.count++;
      }
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    loginFailures.delete(ip);
    const token = randomToken();
    adminSessions.set(token, {
      userId: user.id,
      username: user.username,
      role: user.role,
      expires: Date.now() + ADMIN_SESSION_TTL_MS,
    });
    res.json({ success: true, token, user: { id: user.id, username: user.username, role: user.role } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Log a user out everywhere (after a password reset or deactivation), optionally keeping one session
function endSessions(userId, exceptToken) {
  for (const [token, session] of adminSessions) {
    if (session.userId === userId && token !== exceptToken) adminSessions.delete(token);
  }
}

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = (req.get('Authorization') || '').slice(7);
  adminSessions.delete(token);
  res.json({ success: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({ id: req.user.userId, username: req.user.username, role: req.user.role });
});

// === STAFF ACCOUNTS ===
// Any logged-in staff member can manage coordinator accounts. Admin accounts can't be changed
// here: their password is ADMIN_PASSWORD in .env, and new admins are added on the server with
// `npm run add-user -- <name> admin`.

const USERNAME_RE = /^[A-Za-z0-9_.-]{2,40}$/;
const USERNAME_RULE = 'Username must be 2-40 letters, numbers, dots, dashes or underscores';

// '' -> null (no email); otherwise a simple sanity check, or undefined if invalid
function cleanEmail(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 200 ? s : undefined;
}

app.get('/api/admin/staff', requireAdmin, async (req, res) => {
  try {
    const staff = await dbAll(
      `SELECT id, username, email, role, active,
              CASE WHEN password_hash IS NULL THEN 0 ELSE 1 END AS has_password
       FROM users ORDER BY role, username`
    );
    res.json(staff);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load staff' });
  }
});

// Add a coordinator (password optional: one is generated and returned once)
app.post('/api/admin/staff', requireAdmin, async (req, res) => {
  try {
    const username = String((req.body && req.body.username) || '').trim();
    let password = String((req.body && req.body.password) || '');
    if (!USERNAME_RE.test(username)) return res.status(400).json({ error: USERNAME_RULE });
    const email = cleanEmail(req.body && req.body.email);
    if (email === undefined) return res.status(400).json({ error: "That email address doesn't look right" });
    const generated = !password;
    if (generated) password = generatePassword();
    const problem = checkPasswordRules(password);
    if (problem) return res.status(400).json({ error: problem });

    const existing = await dbGet(`SELECT id FROM users WHERE lower(username) = lower(?)`, [username]);
    if (existing) return res.status(409).json({ error: 'That username is already taken' });

    const result = await dbRun(
      `INSERT INTO users (username, email, role, active, password_hash) VALUES (?, ?, 'coordinator', 1, ?)`,
      [username, email, await hashPassword(password)]
    );
    await audit('add_staff', null, null, req.user.userId, username);
    res.json({ success: true, id: result.lastID, username, password: generated ? password : undefined });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to add staff member' });
  }
});

// Edit a coordinator's username and/or email
app.post('/api/admin/staff/:id', requireAdmin, async (req, res) => {
  try {
    const target = await dbGet(`SELECT id, username, email, role FROM users WHERE id = ?`, [Number(req.params.id)]);
    if (!target) return res.status(404).json({ error: 'Staff member not found' });
    if (target.role === 'admin') {
      return res.status(403).json({ error: 'Admin accounts are managed on the server' });
    }

    const body = req.body || {};
    const username = body.username === undefined ? target.username : String(body.username).trim();
    const email = body.email === undefined ? target.email : cleanEmail(body.email);
    if (!USERNAME_RE.test(username)) return res.status(400).json({ error: USERNAME_RULE });
    if (email === undefined) return res.status(400).json({ error: "That email address doesn't look right" });

    if (username.toLowerCase() !== target.username.toLowerCase()) {
      const taken = await dbGet(`SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?`, [
        username,
        target.id,
      ]);
      if (taken) return res.status(409).json({ error: 'That username is already taken' });
    }

    await dbRun(`UPDATE users SET username = ?, email = ? WHERE id = ?`, [username, email, target.id]);

    // Keep logged-in sessions showing the new name
    for (const session of adminSessions.values()) {
      if (session.userId === target.id) session.username = username;
    }

    const changes = [];
    if (username !== target.username) changes.push(`username ${target.username} -> ${username}`);
    if ((email || '') !== (target.email || '')) changes.push(`email ${target.email || '(none)'} -> ${email || '(none)'}`);
    if (changes.length) await audit('edit_staff', null, null, req.user.userId, changes.join('; '));

    res.json({ success: true, user: { id: target.id, username, email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update staff member' });
  }
});

// Set or reset a coordinator's password (blank = generate one)
app.post('/api/admin/staff/:id/password', requireAdmin, async (req, res) => {
  try {
    const target = await dbGet(`SELECT id, username, role FROM users WHERE id = ?`, [Number(req.params.id)]);
    if (!target) return res.status(404).json({ error: 'Staff member not found' });
    if (target.role === 'admin') {
      return res.status(403).json({
        error: "The admin password can't be changed here. It is ADMIN_PASSWORD in the server's .env file.",
      });
    }

    let password = String((req.body && req.body.password) || '');
    const generated = !password;
    if (generated) password = generatePassword();
    const problem = checkPasswordRules(password);
    if (problem) return res.status(400).json({ error: problem });

    await dbRun(`UPDATE users SET password_hash = ? WHERE id = ?`, [await hashPassword(password), target.id]);
    endSessions(target.id, target.id === req.user.userId ? req.token : undefined);
    await audit('reset_staff_password', null, null, req.user.userId, target.username);
    res.json({ success: true, password: generated ? password : undefined });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to set password' });
  }
});

// Deactivate / reactivate a coordinator
app.post('/api/admin/staff/:id/active', requireAdmin, async (req, res) => {
  try {
    const target = await dbGet(`SELECT id, username, role FROM users WHERE id = ?`, [Number(req.params.id)]);
    if (!target) return res.status(404).json({ error: 'Staff member not found' });
    if (target.role === 'admin') {
      return res.status(403).json({ error: 'Admin accounts are managed on the server' });
    }
    if (target.id === req.user.userId) {
      return res.status(400).json({ error: "You can't deactivate your own account" });
    }
    const active = req.body && req.body.active ? 1 : 0;
    await dbRun(`UPDATE users SET active = ? WHERE id = ?`, [active, target.id]);
    if (!active) endSessions(target.id);
    await audit(active ? 'reactivate_staff' : 'deactivate_staff', null, null, req.user.userId, target.username);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update staff member' });
  }
});

// Change your own password (coordinators only; admins use .env)
app.post('/api/admin/me/password', requireAdmin, async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      return res.status(403).json({
        error: "The admin password can't be changed here. It is ADMIN_PASSWORD in the server's .env file.",
      });
    }
    const { currentPassword, newPassword } = req.body || {};
    const me = await dbGet(`SELECT id, password_hash FROM users WHERE id = ?`, [req.user.userId]);
    if (!me || !(await verifyPassword(currentPassword || '', me.password_hash))) {
      return res.status(400).json({ error: 'Current password is incorrect' }); // not 401: that logs the page out
    }
    const problem = checkPasswordRules(newPassword);
    if (problem) return res.status(400).json({ error: problem });

    await dbRun(`UPDATE users SET password_hash = ? WHERE id = ?`, [await hashPassword(newPassword), me.id]);
    endSessions(me.id, req.token); // log out other devices, keep this one
    await audit('change_own_password', null, null, me.id, req.user.username);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

// === ADMIN ENDPOINTS ===

// All active events, newest first (for manual check-ins/corrections on any date)
app.get('/api/admin/events', requireAdmin, async (req, res) => {
  try {
    const events = await dbAll(
      `SELECT id, name, event_date, season FROM events
       WHERE active = 1
       ORDER BY event_date DESC, name`
    );
    res.json(events);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

// Volunteer search for staff (includes phone, and lockout status)
app.get('/api/admin/volunteers/search', requireAdmin, async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (!query) return res.json([]);

    const volunteers = await dbAll(
      `SELECT v.id, v.name, v.phone,
              (SELECT COUNT(*) FROM pin_attempts p
               WHERE p.volunteer_id = v.id AND p.attempt_time > datetime('now', '-1 hour')) AS recent_failed_pins
       FROM volunteers v WHERE v.active = 1`
    );
    const fuse = new Fuse(volunteers, { keys: ['name', 'phone'], threshold: 0.3 });
    const results = fuse.search(query, { limit: 15 }).map((r) => ({
      ...r.item,
      locked: r.item.recent_failed_pins >= MAX_PIN_ATTEMPTS,
    }));
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// Add a single volunteer (e.g. a walk-up who isn't on the list)
app.post('/api/admin/volunteers', requireAdmin, async (req, res) => {
  try {
    const name = String((req.body && req.body.name) || '').trim();
    const phone = String((req.body && req.body.phone) || '').trim() || null;
    const pinRaw = String((req.body && req.body.pin) || '').trim();

    if (!name) return res.status(400).json({ error: 'Name is required' });

    let pin = null;
    if (pinRaw) {
      pin = normalizePin(pinRaw);
      if (!pin) return res.status(400).json({ error: 'PIN must be 4 digits' });
    } else {
      pin = pinFromPhone(phone) || randomPin();
    }

    const dupe = await dbGet(
      `SELECT id FROM volunteers
       WHERE lower(name) = lower(?) AND IFNULL(phone, '') = IFNULL(?, '') AND active = 1`,
      [name, phone]
    );
    if (dupe) {
      return res.status(409).json({ error: 'A volunteer with that name and phone already exists' });
    }

    const result = await dbRun(
      `INSERT INTO volunteers (name, phone, pin) VALUES (?, ?, ?)`,
      [name, phone, await hashPin(pin)]
    );
    await audit('add_volunteer', result.lastID, null, req.user.userId, name);
    res.json({ success: true, volunteer: { id: result.lastID, name, phone }, pin });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to add volunteer' });
  }
});

// Reset a volunteer's PIN and clear any lockout
app.post('/api/admin/volunteers/:id/reset-pin', requireAdmin, async (req, res) => {
  try {
    const volunteerId = Number(req.params.id);
    const volunteer = await dbGet(`SELECT id, name, phone FROM volunteers WHERE id = ?`, [volunteerId]);
    if (!volunteer) return res.status(404).json({ error: 'Volunteer not found' });

    const pinRaw = String((req.body && req.body.pin) || '').trim();
    let pin;
    if (pinRaw) {
      pin = normalizePin(pinRaw);
      if (!pin) return res.status(400).json({ error: 'PIN must be 4 digits' });
    } else {
      pin = randomPin();
    }

    await dbRun(
      `UPDATE volunteers SET pin = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [await hashPin(pin), volunteerId]
    );
    await dbRun(`DELETE FROM pin_attempts WHERE volunteer_id = ?`, [volunteerId]);
    await audit('reset_pin', volunteerId, null, req.user.userId, null);
    res.json({ success: true, pin });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to reset PIN' });
  }
});

// Check-ins for one event (dashboard)
app.get('/api/events/:eventId/checkins', requireAdmin, async (req, res) => {
  try {
    const checkins = await dbAll(
      `SELECT v.name, datetime(c.checked_in_at, 'localtime') AS checked_in_at
       FROM checkins c
       JOIN volunteers v ON c.volunteer_id = v.id
       WHERE c.event_id = ?
       ORDER BY c.checked_in_at DESC`,
      [req.params.eventId]
    );
    res.json(checkins);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch check-ins' });
  }
});

// Export check-ins as CSV
app.get('/api/export/checkins', requireAdmin, async (req, res) => {
  try {
    const startDate = isValidDate(req.query.startDate) ? req.query.startDate : '2000-01-01';
    const endDate = isValidDate(req.query.endDate) ? req.query.endDate : '2099-12-31';

    const data = await dbAll(
      `SELECT
         v.name,
         e.name AS event_name,
         e.event_date,
         datetime(c.checked_in_at, 'localtime') AS checked_in_at,
         CASE WHEN c.checked_in_by_user_id IS NOT NULL THEN 'Staff' ELSE 'Self' END AS checkin_type,
         u.username AS staff,
         c.notes
       FROM checkins c
       JOIN volunteers v ON c.volunteer_id = v.id
       JOIN events e ON c.event_id = e.id
       LEFT JOIN users u ON c.checked_in_by_user_id = u.id
       WHERE DATE(e.event_date) >= ? AND DATE(e.event_date) <= ?
       ORDER BY e.event_date DESC, c.checked_in_at DESC`,
      [startDate, endDate]
    );

    const csv = stringify(data, {
      header: true,
      columns: [
        { key: 'name', header: 'Volunteer Name' },
        { key: 'event_name', header: 'Event' },
        { key: 'event_date', header: 'Event Date' },
        { key: 'checked_in_at', header: 'Check-in Time' },
        { key: 'checkin_type', header: 'Check-in Type' },
        { key: 'staff', header: 'Staff' },
        { key: 'notes', header: 'Notes' },
      ],
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=checkins-${localToday()}.csv`);
    res.send(csv);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Export failed' });
  }
});

// Import volunteers from CSV (columns: name, phone, pin — pin optional)
app.post('/api/import/volunteers', requireAdmin, express.text({ limit: '2mb' }), async (req, res) => {
  try {
    const rows = parseCsv(typeof req.body === 'string' ? req.body : '');
    if (rows.length < 2) {
      return res.status(400).json({ error: 'CSV needs a header row and at least one volunteer' });
    }

    const headers = rows[0].map((h) => h.toLowerCase());
    const nameIdx = headers.indexOf('name');
    const phoneIdx = headers.indexOf('phone');
    const pinIdx = headers.indexOf('pin');
    if (nameIdx === -1) {
      return res.status(400).json({ error: 'CSV must have a "name" column in the header row' });
    }

    const skipped = [];
    const generatedPins = [];
    const toInsert = []; // { name, phone, pin }
    const seen = new Set(); // catches the same person twice within one CSV

    for (let i = 1; i < rows.length; i++) {
      const values = rows[i];
      const line = i + 1;
      const name = (values[nameIdx] || '').trim();
      const phone = phoneIdx >= 0 ? (values[phoneIdx] || '').trim() || null : null;
      const pinRaw = pinIdx >= 0 ? (values[pinIdx] || '').trim() : '';

      if (!name) {
        skipped.push({ line, name: '', reason: 'missing name' });
        continue;
      }

      let pin = null;
      if (pinRaw) {
        pin = normalizePin(pinRaw);
        if (!pin) {
          skipped.push({ line, name, reason: `invalid PIN "${pinRaw}"` });
          continue;
        }
      } else {
        pin = pinFromPhone(phone);
        if (!pin) {
          pin = randomPin();
          generatedPins.push({ name, pin });
        }
      }

      const key = `${name.toLowerCase()}|${phone || ''}`;
      const dupe =
        seen.has(key) ||
        (await dbGet(
          `SELECT id FROM volunteers
           WHERE lower(name) = lower(?) AND IFNULL(phone, '') = IFNULL(?, '') AND active = 1`,
          [name, phone]
        ));
      if (dupe) {
        skipped.push({ line, name, reason: 'already exists' });
        continue;
      }
      seen.add(key);
      toInsert.push({ name, phone, pin });
    }

    // Hash in parallel (~50ms each), then insert
    const hashes = await hashPins(toInsert.map((v) => v.pin));
    for (let i = 0; i < toInsert.length; i++) {
      await dbRun(`INSERT INTO volunteers (name, phone, pin) VALUES (?, ?, ?)`, [
        toInsert[i].name,
        toInsert[i].phone,
        hashes[i],
      ]);
    }
    const inserted = toInsert.length;

    if (inserted) {
      await audit('import_volunteers', null, null, req.user.userId, `${inserted} imported`);
    }
    res.json({ success: true, inserted, skipped, generatedPins });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Import failed' });
  }
});

// Import events from CSV (columns: name, date, description, season; description/season optional)
app.post('/api/import/events', requireAdmin, express.text({ limit: '2mb' }), async (req, res) => {
  try {
    const rows = parseCsv(typeof req.body === 'string' ? req.body : '');
    if (rows.length < 2) {
      return res.status(400).json({ error: 'CSV needs a header row and at least one event' });
    }

    const headers = rows[0].map((h) => h.toLowerCase().replace(/[\s_]/g, ''));
    const nameIdx = headers.findIndex((h) => h === 'name' || h === 'eventname' || h === 'event');
    const dateIdx = headers.findIndex((h) => h === 'date' || h === 'eventdate');
    const descIdx = headers.indexOf('description');
    const seasonIdx = headers.indexOf('season');
    if (nameIdx === -1 || dateIdx === -1) {
      return res
        .status(400)
        .json({ error: 'CSV must have "name" and "date" columns in the header row' });
    }

    const skipped = [];
    const toInsert = [];
    const seen = new Set();

    for (let i = 1; i < rows.length; i++) {
      const values = rows[i];
      const line = i + 1;
      const name = (values[nameIdx] || '').trim();
      const dateRaw = (values[dateIdx] || '').trim();
      const description = descIdx >= 0 ? (values[descIdx] || '').trim() || null : null;
      const season = seasonIdx >= 0 ? (values[seasonIdx] || '').trim() || null : null;

      if (!name) {
        skipped.push({ line, name: '', reason: 'missing name' });
        continue;
      }
      const eventDate = normalizeDate(dateRaw);
      if (!eventDate) {
        skipped.push({
          line,
          name,
          reason: dateRaw ? `invalid date "${dateRaw}" (use YYYY-MM-DD or M/D/YYYY)` : 'missing date',
        });
        continue;
      }

      const key = `${name.toLowerCase()}|${eventDate}`;
      const dupe =
        seen.has(key) ||
        (await dbGet(`SELECT id FROM events WHERE lower(name) = lower(?) AND event_date = ?`, [
          name,
          eventDate,
        ]));
      if (dupe) {
        skipped.push({ line, name, reason: `already exists on ${eventDate}` });
        continue;
      }
      seen.add(key);
      toInsert.push([name, eventDate, description, season]);
    }

    for (const params of toInsert) {
      await dbRun(
        `INSERT INTO events (name, event_date, description, season) VALUES (?, ?, ?, ?)`,
        params
      );
    }

    if (toInsert.length) {
      await audit('import_events', null, null, req.user.userId, `${toInsert.length} imported`);
    }
    res.json({ success: true, inserted: toInsert.length, skipped });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Import failed' });
  }
});

// Manual check-in / correction by staff (any event date)
app.post('/api/checkins/manual', requireAdmin, async (req, res) => {
  try {
    const { volunteerId, eventId } = req.body || {};
    const notes = String((req.body && req.body.notes) || '').trim();
    const userId = req.user.userId;

    const volunteer = await dbGet(`SELECT id FROM volunteers WHERE id = ?`, [volunteerId]);
    const event = await dbGet(`SELECT id FROM events WHERE id = ?`, [eventId]);
    if (!volunteer || !event) {
      return res.status(400).json({ error: 'Unknown volunteer or event' });
    }

    const existing = await dbGet(
      `SELECT id FROM checkins WHERE volunteer_id = ? AND event_id = ?`,
      [volunteerId, eventId]
    );

    if (existing) {
      await dbRun(
        `UPDATE checkins SET notes = ?, checked_in_by_user_id = ? WHERE id = ?`,
        [notes || 'Corrected by staff', userId, existing.id]
      );
      await audit('corrected_checkin', volunteerId, eventId, userId, notes || null);
      return res.json({ success: true, action: 'updated' });
    }

    await dbRun(
      `INSERT INTO checkins (volunteer_id, event_id, checked_in_by_user_id, notes)
       VALUES (?, ?, ?, ?)`,
      [volunteerId, eventId, userId, notes || 'Manually added by staff']
    );
    await audit('manual_checkin', volunteerId, eventId, userId, notes || null);
    res.json({ success: true, action: 'created' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Manual check-in failed' });
  }
});

// Add event
app.post('/api/events', requireAdmin, async (req, res) => {
  try {
    const { name, eventDate, description, season } = req.body || {};
    if (!String(name || '').trim() || !isValidDate(eventDate)) {
      return res.status(400).json({ error: 'Event name and a valid date (YYYY-MM-DD) are required' });
    }

    const result = await dbRun(
      `INSERT INTO events (name, event_date, description, season)
       VALUES (?, ?, ?, ?)`,
      [String(name).trim(), eventDate, description || null, season || null]
    );
    await audit('add_event', null, result.lastID, req.user.userId, String(name).trim());
    res.json({ success: true, eventId: result.lastID });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create event' });
  }
});

// Convert any plain-text PINs (e.g. from dummy-data/setup.sh or an older version) to hashes,
// and refuse to start if PINs were hashed with a pepper we no longer have.
async function migratePins() {
  // Older databases: add the staff password column
  const userCols = await dbAll(`PRAGMA table_info(users)`);
  if (!userCols.some((c) => c.name === 'password_hash')) {
    await dbRun(`ALTER TABLE users ADD COLUMN password_hash TEXT`);
    console.log('Added password_hash column to users table.');
  }

  const rows = await dbAll(`SELECT id, pin FROM volunteers`);

  if (!hasPepper() && rows.some((r) => isPeppered(r.pin))) {
    throw new Error(
      'Some PINs were hashed with PIN_PEPPER, but PIN_PEPPER is not set. ' +
        'Start the server with the same PIN_PEPPER as before.'
    );
  }

  const plain = rows.filter((r) => !isHashed(r.pin));
  if (!plain.length) return;

  console.log(`Hashing ${plain.length} plain-text PIN(s)...`);
  const hashes = await hashPins(plain.map((r) => r.pin));
  await dbRun('BEGIN');
  try {
    for (let i = 0; i < plain.length; i++) {
      await dbRun(`UPDATE volunteers SET pin = ? WHERE id = ?`, [hashes[i], plain[i].id]);
    }
    await dbRun('COMMIT');
  } catch (e) {
    await dbRun('ROLLBACK');
    throw e;
  }
  console.log('PINs hashed.');
}

// Start server
migratePins()
  .then(() => app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST || 'localhost'}:${PORT}`);
  console.log(`Using local date ${localToday()} for "today's events"`);
  if (!ADMIN_PASSWORD) {
    console.warn('WARNING: ADMIN_PASSWORD is not set, so admin users cannot log in');
    console.warn('         (coordinators with their own password still can). Set it in .env.');
  }
  if (!hasPepper()) {
    console.warn('NOTE: PIN_PEPPER is not set. PINs are hashed, but a stolen database could still be');
    console.warn('      brute-forced (only 10,000 possible PINs). See README "PIN hashing".');
  }
}))
  .catch((err) => {
    console.error('Startup failed:', err.message);
    process.exit(1);
  });
