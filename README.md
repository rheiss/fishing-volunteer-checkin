# Fishing Volunteer Check-in System

A mobile-first web application for managing volunteer check-ins at fishing events, with real-time CSV exports and staff management capabilities.

## Features

✅ **Mobile-optimized check-in flow**
- QR code landing page (generic, not event-specific)
- Fuzzy name search
- PIN verification with lockout (5 failed attempts)
- Event confirmation (always required)
- Real-time success feedback

✅ **Volunteer Management**
- Bulk import from CSV
- PIN defaults to last 4 digits of phone
- Staff can override PIN / perform manual check-ins
- One check-in per person per event (no duplicates)

✅ **Event Management**
- Only today's events available for check-in
- Check-in available any day of the event
- Reusable across seasons
- Single location support

✅ **Admin Dashboard**
- Real-time CSV export (with date range filter)
- Bulk volunteer import
- Manual check-in and corrections
- Event creation
- Audit logging (who checked in whom, when)

## Setup & Installation

### Prerequisites

- Node.js 14+ and npm
- SQLite3 (bundled with npm package)

### Installation

```bash
cd /Users/rickheiss/development/fishing-volunteer-checkin

# Install dependencies
npm install

# Initialize database
npm run init-db

# Start server
npm start
```

The application will be available at:
- **Check-in page:** http://localhost:3000
- **Admin dashboard:** http://localhost:3000/admin.html

## Project Structure

```
fishing-volunteer-checkin/
├── server.js                      # Express API backend
├── scripts/init-db.js             # Database initialization
├── data/checkin.db                # SQLite database (created on init)
├── package.json                   # Dependencies
├── public/
│   ├── index.html                 # Check-in landing page
│   ├── admin.html                 # Admin dashboard
│   ├── js/
│   │   ├── app.js                 # Check-in Vue app
│   │   └── admin.js               # Admin dashboard Vue app
│   └── css/
│       ├── style.css              # Check-in styles (mobile-optimized)
│       └── admin.css              # Admin styles
└── README.md                       # This file
```

## Database Schema

### `volunteers` table
```sql
id (PRIMARY KEY)
name (TEXT, NOT NULL)
phone (TEXT, optional)
pin (TEXT, NOT NULL)
active (INTEGER, 1=active, 0=inactive)
created_at (DATETIME)
updated_at (DATETIME)
```

### `events` table
```sql
id (PRIMARY KEY)
name (TEXT, NOT NULL)
event_date (DATE, NOT NULL)
description (TEXT, optional)
season (TEXT, e.g., "Fall 2024")
active (INTEGER, 1=active, 0=inactive)
created_at (DATETIME)
updated_at (DATETIME)
```

### `checkins` table
```sql
id (PRIMARY KEY)
volunteer_id (INTEGER, FOREIGN KEY)
event_id (INTEGER, FOREIGN KEY)
checked_in_by_user_id (INTEGER, optional — NULL if self check-in)
checked_in_at (DATETIME, default: CURRENT_TIMESTAMP)
notes (TEXT, optional)
UNIQUE(volunteer_id, event_id) — prevents duplicate check-ins
```

### `pin_attempts` table
```sql
id (PRIMARY KEY)
volunteer_id (INTEGER, FOREIGN KEY)
attempt_time (DATETIME)
— tracks failed PIN attempts for lockout (5+ in 1 hour)
```

### `audit_log` table
```sql
id (PRIMARY KEY)
action (TEXT: 'manual_checkin', 'corrected_checkin')
volunteer_id (INTEGER, FOREIGN KEY)
event_id (INTEGER, FOREIGN KEY)
changed_by_user_id (INTEGER, FOREIGN KEY)
details (TEXT)
created_at (DATETIME)
```

### `users` table (for future auth)
```sql
id (PRIMARY KEY)
username (TEXT, UNIQUE, NOT NULL)
email (TEXT, optional)
role (TEXT: 'admin', 'coordinator')
active (INTEGER, 1=active, 0=inactive)
created_at (DATETIME)
```

## API Endpoints

### Volunteer Management

**GET /api/volunteers/search?q=<query>**
- Search volunteers with fuzzy matching
- Returns array of matching volunteers

**GET /api/volunteers/:id**
- Get volunteer details (name, PIN)
- Returns volunteer object

**POST /api/volunteers/:id/verify-pin**
- Verify PIN for a volunteer
- Request: `{ pin: "1234" }`
- Response: `{ success: true, volunteer: {...} }` or error
- Tracks failed attempts; locks out after 5 failures

**POST /api/import/volunteers**
- Bulk import volunteers from CSV
- Content-Type: `text/plain` (CSV text)
- CSV format: `name,phone,pin` (pin optional, defaults to last 4 phone digits)

### Check-in Management

**GET /api/events/today**
- Get today's events (by date)
- Returns array of events

**POST /api/checkins**
- Record a check-in
- Request: `{ volunteerId, eventId, checkedInByUserId }`
- Response: `{ success: true, checkinId }`
- Prevents duplicate check-ins (UNIQUE constraint)

**POST /api/checkins/manual**
- Manual check-in or correction (staff only)
- Request: `{ volunteerId, eventId, checkedInByUserId, notes }`
- Response: `{ success: true, action: 'created' | 'updated' }`
- Logs action to audit_log table

**GET /api/events/:eventId/checkins**
- Get all check-ins for an event
- Returns array of check-ins with volunteer names and times

### Events

**POST /api/events**
- Create a new event
- Request: `{ name, eventDate, description, season }`
- Response: `{ success: true, eventId }`

### Exports

**GET /api/export/checkins?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD**
- Export check-ins as CSV (with optional date range)
- Returns CSV file download
- Columns: Volunteer Name, Event, Event Date, Check-in Time, Check-in Type

## Workflow

### For Volunteers (Mobile)

1. Scan QR code → lands on http://localhost:3000
2. **Search** for name (fuzzy match) or ask staff for manual entry
3. **Enter PIN** (last 4 digits of phone, or custom if set by staff)
4. **Confirm event** (defaults to today's event if only one)
5. **Success!** See confirmation with timestamp

### For Staff (Admin Dashboard)

1. Navigate to http://localhost:3000/admin.html
2. **Export Check-ins:** Select date range, download CSV
3. **Import Volunteers:** Paste CSV data from members database
4. **Add Event:** Create a new fishing event date
5. **Manual Check-in:** Correct a check-in or add one for someone who forgot

## Security Considerations

### PIN Management
- PINs default to last 4 digits of phone (simple to remember)
- Stored in plain text in database (not hashed) for MVP
- **Future:** Hash pins with bcrypt or similar for production

### Lockout
- After 5 failed PIN attempts, volunteer is locked out for 1 hour
- Prevents brute-force attacks
- Staff can override via manual check-in

### Audit Log
- Every manual check-in and correction logs who did it and when
- Use for dispute resolution and accountability

### Offline Support
- Currently requires internet (hits API)
- **Future:** Add service worker for offline mode with sync

## Deployment

### Local Development
```bash
npm start
```

### Production
1. Set `NODE_ENV=production`
2. Use a process manager (PM2, systemd)
3. Add authentication middleware for `/admin.html` endpoints
4. Use HTTPS with valid certificate
5. Database backups before season end
6. Implement user authentication (see `users` table)

Example PM2 config:
```bash
pm2 start server.js --name fishing-checkin
pm2 save
pm2 startup
```

## CSV Import Format

**Example volunteer list (from your members DB):**

```
name,phone,pin
John Doe,555-1234,
Jane Smith,555-5678,5678
Alice Johnson,555-9999,
```

Headers required: `name` and `phone`. `pin` is optional (will default to last 4 phone digits).

## Data Management

### Season Cleanup
1. After final event of season, export all check-ins to CSV
2. Store CSV backup safely
3. Delete old records: `DELETE FROM checkins WHERE event_id IN (SELECT id FROM events WHERE season = '...');`
4. Delete old volunteers: `DELETE FROM volunteers WHERE active = 0;`
5. Deactivate old events: `UPDATE events SET active = 0 WHERE season = '...';`

### Regular Backups
```bash
cp data/checkin.db data/checkin.db.backup.$(date +%Y%m%d)
```

## Troubleshooting

### "PIN verification failed"
- Check that volunteer exists in database
- Verify PIN is correct (default: last 4 phone digits)
- Check for lockout (5+ failed attempts)

### "Volunteer already checked in"
- One person per event check-in rule is enforced
- Staff can correct via Manual Check-in if needed

### "No events scheduled for today"
- Verify event date is set to today in database
- Check `events` table: `SELECT * FROM events WHERE event_date = DATE('now');`

### Export returns empty CSV
- Verify date range includes check-ins
- Check that check-ins were logged: `SELECT * FROM checkins;`

## Future Enhancements

- [ ] User authentication & role-based access
- [ ] Hashed PIN storage (bcrypt)
- [ ] Multi-location support
- [ ] Mobile app (native iOS/Android)
- [ ] QR code generation (event-specific or volunteer-specific)
- [ ] Offline mode with service workers
- [ ] Email notifications
- [ ] Real-time dashboard (live headcount)
- [ ] Check-in/check-out times (hours calculation)
- [ ] Integration with volunteer scheduling system

## Support

For questions or issues, contact the admin team or check the deployment notes.

---

**Last Updated:** December 16, 2024
**Version:** 1.0.0
