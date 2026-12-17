# Quick Start Guide

Get the fishing volunteer check-in system running in 5 minutes.

> **Easiest:** run `./install.sh` after cloning. It walks you through everything below
> (and, on an Ubuntu/Debian server, HTTPS, auto-start, firewall and backups). The manual steps follow.

## 1. Install Dependencies

```bash
cd fishing-volunteer-checkin
npm install
```

**Output:** You should see `added X packages` (around 50+ packages including Express, SQLite, Vue).

## 2. Initialize Database

```bash
npm run init-db
```

**Output:** 
```
Connected to SQLite database at [path]/data/checkin.db
Database tables created successfully
Database initialization complete
```

This creates 7 tables: `volunteers`, `events`, `checkins`, `pin_attempts`, `users`, `audit_log`.

## 3. Start the Server

```bash
npm run setup-demo                     # optional: demo volunteers, events, staff users
ADMIN_PASSWORD=choose-a-password npm start
```

**Output:**
```
Server running on http://localhost:3000
Using local date YYYY-MM-DD for "today's events"
```

Without `ADMIN_PASSWORD` the check-in page works but the admin dashboard is disabled.

## 4. Access the App

### Volunteer Check-in Page
```
http://localhost:3000
```

Landing page where volunteers:
- Search for their name (fuzzy match)
- Enter PIN (defaults to last 4 digits of phone)
- Confirm event
- Get success confirmation

### Admin Dashboard
```
http://localhost:3000/admin.html
```

Log in with a staff username (e.g. `admin_sarah` from the demo data) and the `ADMIN_PASSWORD`.

Staff-only features:
- **Export Check-ins:** Download CSV with date range filter
- **Import Volunteers:** Paste CSV data from your members DB
- **Add Event:** Create a new fishing event
- **Manual Check-in:** Correct a check-in or add one for someone who forgot

## 5. Sample Data (Optional)

To test the app, add some sample volunteers and an event:

### Option A: CSV Import
1. Go to **Admin Dashboard** → **Import Volunteers**
2. Paste this into the textarea:

```
name,phone,pin
John Doe,555-1234,
Jane Smith,555-5678,
Alice Johnson,555-9999,9999
Bob Wilson,555-5555,
```

3. Click **Import** → You should see "✓ Imported 4 volunteer(s)"

### Option B: Direct Database Entry
```bash
sqlite3 data/checkin.db
```

```sql
INSERT INTO volunteers (name, phone, pin) VALUES
  ('John Doe', '555-1234', '1234'),
  ('Jane Smith', '555-5678', '5678'),
  ('Alice Johnson', '555-9999', '9999');

INSERT INTO events (name, event_date, description, season) VALUES
  ('Fall Cleanup 2024', date('now'), 'Main fishing cleanup event', 'Fall 2024');

SELECT * FROM volunteers;
SELECT * FROM events;
```

## 6. Test a Check-in Flow

1. **Go to check-in page:** http://localhost:3000
2. **Search** for "john" → should find "John Doe"
3. **Click** "John Doe"
4. **Enter PIN:** `1234` (or last 4 of his phone: `1234`)
5. **Click** "Verify PIN"
6. **Select event:** "Fall Cleanup 2024"
7. **Click** "Check In for Fall Cleanup 2024"
8. **Success!** See "✓ Checked In!" with timestamp

## 7. Export Check-ins

1. Go to **Admin Dashboard** → **Export Check-ins**
2. Set date range (defaults to today)
3. Click **Download CSV**
4. File downloads as `checkins-YYYY-MM-DD.csv`

Open in Excel or Google Sheets to see:
- Volunteer Name
- Event
- Event Date
- Check-in Time
- Check-in Type (Self or Staff)

## 8. Stop the Server

Press `Ctrl+C` in the terminal where the server is running.

---

## Troubleshooting

### "npm: command not found"
You need to install Node.js. Visit https://nodejs.org and install LTS version.

### "Error: SQLITE_CANTOPEN"
Run `npm run init-db` to create the database directory and tables.

### "Cannot find module 'express'"
Run `npm install` to download dependencies.

### PIN doesn't work
- Default PIN is last 4 digits of phone number
- Double-check the phone number in the database
- Try the sample data first (use phone `555-1234`, PIN `1234`)

### No events showing
- Create an event via Admin Dashboard → Add Event
- Event date must be **today's date** for check-in
- Event must have `active = 1` in database

---

## Next Steps

1. **Add your volunteers:** Import CSV from your members database
2. **Schedule events:** Add fishing events via admin dashboard
3. **Share the QR code:** Generate a QR code pointing to `http://your-domain:3000`
4. **Train staff:** Show them the manual check-in and export features
5. **Backup regularly:** Copy `data/checkin.db` before each event

## Development

To run with auto-reload on file changes:

```bash
npm install -g nodemon  # one time
npm run dev
```

---

**Questions?** Check [README.md](./README.md) for full API docs and schema details.
