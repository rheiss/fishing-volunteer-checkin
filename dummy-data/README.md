# Dummy Data for Testing

This directory contains sample data for testing the fishing volunteer check-in system.

## Contents

- **volunteers.csv** — 36 volunteer names with phone numbers
- **events.sql** — 12 fishing events (2 for today, 10 for upcoming)
- **users.sql** — 1 admin + 2 event coordinators
- **setup.sh** — Automated import script

## Quick Setup

```bash
# After running: npm run init-db

cd /path/to/fishing-volunteer-checkin
./dummy-data/setup.sh
```

This will:
1. Import 36 volunteers
2. Create 12 events (2 for today)
3. Add 1 admin + 2 coordinators

## What You Get

### Volunteers (36 total)
- Names with realistic first/last combinations
- Phone numbers (555-01XX format)
- PINs auto-generated from last 4 digits of phone

**Example:**
- Name: John Anderson
- Phone: 555-0101
- PIN: 0101

### Events (12 total)

**Today's Events (2):**
- Fall River Cleanup - Morning Shift
- Fall River Cleanup - Afternoon Shift

**Upcoming Events (10):**
- Weekly Stream Restoration (tomorrow)
- Lake Park Maintenance (in 2 days)
- Fish Stocking Day (in 3 days)
- Invasive Species Removal (in 7 days)
- Bridge & Trail Repair (in 8 days)
- Water Quality Testing (in 14 days)
- Year-End Celebration & Potluck (in 21 days)
- Spring Prep Planning Meeting (in 28 days)
- Off-Season Equipment Maintenance (in 30 days)
- Spring Season Kickoff (in 45 days)

### Users (3 total)

**Admin:**
- Username: admin_sarah
- Email: sarah.admin@fishing.org
- Role: admin

**Coordinators:**
- Username: coord_james
- Email: james.coordinator@fishing.org
- Role: coordinator

- Username: coord_michelle
- Email: michelle.coordinator@fishing.org
- Role: coordinator

## Testing the System

### 1. Test Volunteer Check-in

```bash
npm start
```

Visit http://localhost:3000

**Try checking in:**
1. Search for "John" → finds "John Anderson"
2. Click to select
3. Enter PIN: **0101** (last 4 of 555-0101)
4. Select "Fall River Cleanup - Morning Shift"
5. See success confirmation!

**Other volunteers to try:**
- Sarah Mitchell (PIN: 0102)
- Michael Chen (PIN: 0103)
- Emily Rodriguez (PIN: 0104)

### 2. Test Wrong PIN (Lockout)

Same volunteer, try PIN: 9999 (wrong)
- After 5 wrong attempts, they're locked out for 1 hour
- See error: "Too many failed attempts. Please contact staff."

### 3. Test Admin Dashboard

Visit http://localhost:3000/admin.html

**Export Check-ins:**
- Set date range (defaults to today)
- Click "Download CSV"
- Opens in Excel/Google Sheets

**Import Volunteers:**
- Paste CSV data
- Click Import
- See message: "✓ Imported X volunteer(s)"

**Add Event:**
- Enter event name
- Select event date
- Click Add Event
- Now available for check-in

**Manual Check-in:**
- Search & select volunteer
- Select event
- Add optional notes
- Click Check In
- Logged to audit_log with staff user ID

### 4. Test CSV Workflow

1. Have volunteers check in
2. Export to CSV from admin dashboard
3. Open in Excel/Google Sheets
4. See columns: Volunteer Name, Event, Event Date, Check-in Time, Check-in Type

## Manual Data Entry

If you prefer to load data manually instead of using the script:

### Via Admin Dashboard (Slower, Visual)

1. http://localhost:3000/admin.html
2. Import Volunteers tab
3. Copy/paste contents of `volunteers.csv`
4. Click Import
5. Add Event tab
6. Create today's events

### Via Direct Database (Faster)

```bash
sqlite3 data/checkin.db < dummy-data/events.sql
sqlite3 data/checkin.db < dummy-data/users.sql
```

Then import volunteers via admin dashboard.

## Customizing the Data

### Add More Volunteers

Edit `volunteers.csv`:
```
name,phone,pin
Your Name,555-1234,1234
Another Name,555-5678,
```

(PIN is optional — defaults to last 4 digits of phone)

### Add More Events

Edit `events.sql`:
```sql
INSERT INTO events (name, event_date, description, season, active) VALUES
('Your Event Name', date('now', '+5 days'), 'Description here', 'Season 2025', 1);
```

### Add More Users

Edit `users.sql`:
```sql
INSERT INTO users (username, email, role, active) VALUES
('new_user', 'email@example.com', 'coordinator', 1);
```

## Database Verification

After setup, verify data was imported:

```bash
sqlite3 data/checkin.db

sqlite> SELECT COUNT(*) as volunteers FROM volunteers;
sqlite> SELECT COUNT(*) as events FROM events;
sqlite> SELECT COUNT(*) as users FROM users;
sqlite> SELECT * FROM events WHERE event_date = date('now');

sqlite> .quit
```

## Resetting the Database

To start fresh:

```bash
# Delete the database
rm data/checkin.db

# Reinitialize
npm run init-db

# Re-import dummy data
./dummy-data/setup.sh
```

## Real-World Usage

Once you're happy with the system, replace dummy data with real data:

1. Export your volunteer list from your members database as CSV
2. Update `volunteers.csv` with real data
3. Update `events.sql` with real event schedule
4. Update `users.sql` with real admin/coordinator accounts
5. Run `./dummy-data/setup.sh` to load

---

**Ready to test?** Run:
```bash
npm run init-db
./dummy-data/setup.sh
npm start
```

Then visit http://localhost:3000 🎣
