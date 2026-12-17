const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { stringify } = require('csv-stringify/sync');
const Fuse = require('fuse.js');

const app = express();
const PORT = process.env.PORT || 3000;
const dbPath = path.join(__dirname, 'data', 'checkin.db');

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public'));

// Database
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Database connection error:', err.message);
    process.exit(1);
  }
  console.log('Connected to SQLite database');
});

// Utility: promisify database calls
function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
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

// === API ENDPOINTS ===

// 1. Get today's events
app.get('/api/events/today', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const events = await dbAll(
      `SELECT id, name, event_date FROM events 
       WHERE event_date = ? AND active = 1`,
      [today]
    );
    res.json(events);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

// 2. Search volunteers (fuzzy match)
app.get('/api/volunteers/search', async (req, res) => {
  try {
    const query = req.query.q || '';
    const volunteers = await dbAll(
      `SELECT id, name, phone FROM volunteers WHERE active = 1`
    );

    if (!query.trim()) {
      return res.json(volunteers);
    }

    // Fuzzy search using Fuse.js
    const fuse = new Fuse(volunteers, {
      keys: ['name'],
      threshold: 0.3,
    });

    const results = fuse.search(query).map((result) => result.item);
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// 3. Get volunteer by ID (for PIN verification)
app.get('/api/volunteers/:id', async (req, res) => {
  try {
    const volunteer = await dbGet(
      `SELECT id, name, pin FROM volunteers WHERE id = ? AND active = 1`,
      [req.params.id]
    );
    if (!volunteer) {
      return res.status(404).json({ error: 'Volunteer not found' });
    }
    res.json(volunteer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch volunteer' });
  }
});

// 4. Verify PIN and check for failed attempts
app.post('/api/volunteers/:id/verify-pin', async (req, res) => {
  try {
    const volunteerId = req.params.id;
    const { pin } = req.body;

    // Check if volunteer is locked out (5+ failed attempts in last hour)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
      .toISOString();
    const failedAttempts = await dbGet(
      `SELECT COUNT(*) as count FROM pin_attempts 
       WHERE volunteer_id = ? AND attempt_time > ?`,
      [volunteerId, oneHourAgo]
    );

    if (failedAttempts.count >= 5) {
      return res.status(429).json({
        error: 'Too many failed attempts. Please contact staff.',
        lockout: true,
      });
    }

    const volunteer = await dbGet(
      `SELECT id, name, pin FROM volunteers WHERE id = ? AND active = 1`,
      [volunteerId]
    );

    if (!volunteer) {
      return res.status(404).json({ error: 'Volunteer not found' });
    }

    if (volunteer.pin !== pin) {
      // Log failed attempt
      await dbRun(
        `INSERT INTO pin_attempts (volunteer_id) VALUES (?)`,
        [volunteerId]
      );

      const remaining = 5 - failedAttempts.count - 1;
      return res.status(401).json({
        error: `Incorrect PIN. ${remaining} attempts remaining.`,
        attemptsRemaining: remaining,
      });
    }

    // Clear failed attempts on success
    await dbRun(
      `DELETE FROM pin_attempts WHERE volunteer_id = ?`,
      [volunteerId]
    );

    res.json({ success: true, volunteer });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'PIN verification failed' });
  }
});

// 5. Check in a volunteer
app.post('/api/checkins', async (req, res) => {
  try {
    const { volunteerId, eventId, checkedInByUserId } = req.body;

    // Check if already checked in
    const existing = await dbGet(
      `SELECT id FROM checkins WHERE volunteer_id = ? AND event_id = ?`,
      [volunteerId, eventId]
    );

    if (existing) {
      return res.status(409).json({
        error: 'Volunteer already checked in for this event',
      });
    }

    // Insert check-in
    const result = await dbRun(
      `INSERT INTO checkins (volunteer_id, event_id, checked_in_by_user_id) 
       VALUES (?, ?, ?)`,
      [volunteerId, eventId, checkedInByUserId || null]
    );

    res.json({ success: true, checkinId: result.lastID });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Check-in failed' });
  }
});

// 6. Get check-in status for event (for dashboard)
app.get('/api/events/:eventId/checkins', async (req, res) => {
  try {
    const checkins = await dbAll(
      `SELECT v.name, c.checked_in_at 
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

// 7. Export data as CSV (admin/coordinator only)
app.get('/api/export/checkins', async (req, res) => {
  try {
    const startDate = req.query.startDate || '2000-01-01';
    const endDate = req.query.endDate || '2099-12-31';

    const data = await dbAll(
      `SELECT 
         v.name,
         e.name as event_name,
         e.event_date,
         c.checked_in_at,
         CASE WHEN c.checked_in_by_user_id IS NOT NULL THEN 'Staff' ELSE 'Self' END as checkin_type
       FROM checkins c
       JOIN volunteers v ON c.volunteer_id = v.id
       JOIN events e ON c.event_id = e.id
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
      ],
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=checkins-${new Date().toISOString().split('T')[0]}.csv`
    );
    res.send(csv);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Export failed' });
  }
});

// 8. Import volunteers from CSV (admin only)
app.post('/api/import/volunteers', express.text(), async (req, res) => {
  try {
    const lines = req.body.trim().split('\n');
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());

    let inserted = 0;
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map((v) => v.trim());
      if (!values[0]) continue; // Skip empty lines

      const name = values[headers.indexOf('name')];
      const phone = values[headers.indexOf('phone')];
      const pinFromCsv = values[headers.indexOf('pin')];

      // Default PIN: last 4 digits of phone
      let pin = pinFromCsv;
      if (!pin && phone) {
        pin = phone.slice(-4);
      }
      if (!pin) {
        pin = '0000'; // Fallback
      }

      try {
        await dbRun(
          `INSERT INTO volunteers (name, phone, pin) VALUES (?, ?, ?)`,
          [name, phone || null, pin]
        );
        inserted++;
      } catch (e) {
        // Ignore duplicates or errors
        console.warn(`Skipped: ${name}`);
      }
    }

    res.json({ success: true, inserted });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Import failed' });
  }
});

// 9. Manual check-in (staff override)
app.post('/api/checkins/manual', async (req, res) => {
  try {
    const { volunteerId, eventId, checkedInByUserId, notes } = req.body;

    // Allow override even if already checked in
    const existing = await dbGet(
      `SELECT id FROM checkins WHERE volunteer_id = ? AND event_id = ?`,
      [volunteerId, eventId]
    );

    if (existing) {
      // Update existing
      await dbRun(
        `UPDATE checkins SET notes = ?, checked_in_by_user_id = ? 
         WHERE volunteer_id = ? AND event_id = ?`,
        [notes || 'Corrected by staff', checkedInByUserId, volunteerId, eventId]
      );

      // Log audit
      await dbRun(
        `INSERT INTO audit_log (action, volunteer_id, event_id, changed_by_user_id, details)
         VALUES ('corrected_checkin', ?, ?, ?, ?)`,
        [volunteerId, eventId, checkedInByUserId, notes]
      );

      return res.json({ success: true, action: 'updated' });
    }

    // Insert new
    await dbRun(
      `INSERT INTO checkins (volunteer_id, event_id, checked_in_by_user_id, notes) 
       VALUES (?, ?, ?, ?)`,
      [volunteerId, eventId, checkedInByUserId, notes || 'Manually added by staff']
    );

    // Log audit
    await dbRun(
      `INSERT INTO audit_log (action, volunteer_id, event_id, changed_by_user_id, details)
       VALUES ('manual_checkin', ?, ?, ?, ?)`,
      [volunteerId, eventId, checkedInByUserId, notes]
    );

    res.json({ success: true, action: 'created' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Manual check-in failed' });
  }
});

// 10. Add event (admin)
app.post('/api/events', async (req, res) => {
  try {
    const { name, eventDate, description, season } = req.body;

    const result = await dbRun(
      `INSERT INTO events (name, event_date, description, season) 
       VALUES (?, ?, ?, ?)`,
      [name, eventDate, description || null, season || null]
    );

    res.json({ success: true, eventId: result.lastID });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create event' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
