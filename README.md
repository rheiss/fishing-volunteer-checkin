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

## Quick Install

```bash
git clone https://github.com/rheiss/fishing-volunteer-checkin.git
cd fishing-volunteer-checkin
./install.sh
```

The installer asks a few questions (press Enter to accept the defaults) and sets everything up:

- Installs Node.js 22 and other requirements if they're missing (Ubuntu/Debian)
- Creates your settings file (`.env`): admin password, PIN protection secret, time zone, port
- Creates the database and your admin login; optionally loads demo data for testing
- **On an Ubuntu/Debian server** it can also:
  - set up HTTPS for your domain automatically (Caddy + free Let's Encrypt certificate)
  - run the app as a service that starts on boot and restarts if it crashes
  - turn on the firewall (SSH + web only)
  - back up the database every night (keeps 30 days)

On a Mac or other system it does a local setup; start the app with `npm start`.

**For a server**: any small Ubuntu 24.04 VM works (1 CPU / 1 GB RAM is plenty). For HTTPS, first point
a domain or subdomain (e.g. `checkin.yourclub.org`) at the VM's IP with a DNS "A" record. Run the
installer as a normal user with sudo rights, not root.

**To update later**: `git pull && ./install.sh` (your settings and data are kept).

**Moving an existing install**: copy `data/checkin.db` into the new `data/` folder before running the
installer, and have the old `.env`'s `PIN_PEPPER` ready; the installer will ask for it.

## Manual Setup

### Prerequisites

- Node.js 14+ and npm
- SQLite3 (bundled with npm package)

### Installation

```bash
cd fishing-volunteer-checkin

# Install dependencies
npm install

# Initialize database
npm run init-db

# (Optional) load demo volunteers, events and staff users
npm run setup-demo

# Start server (ADMIN_PASSWORD is required for the admin dashboard)
ADMIN_PASSWORD=choose-a-password npm start
```

Staff log in to the admin dashboard with a username from the `users` table:
- **Admins** use the shared `ADMIN_PASSWORD` from `.env` (it can only be changed there).
- **Coordinators** each have their own password (see [Staff logins and passwords](#staff-logins-and-passwords)).

"Today" is based on the server's local time zone. If the server runs in a different time zone
from the event, set `TZ`, e.g. `TZ=America/Los_Angeles ADMIN_PASSWORD=... npm start`.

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

### `users` table (staff logins)
```sql
id (PRIMARY KEY)
username (TEXT, UNIQUE, NOT NULL)
email (TEXT, optional)
role (TEXT: 'admin', 'coordinator')
active (INTEGER, 1=active, 0=inactive)
created_at (DATETIME)
```

## API Endpoints

### Public (check-in kiosk)

**GET /api/events/today**
- Today's active events (server's local date)

**GET /api/volunteers/search?q=<query>**
- Fuzzy name search, up to 10 results
- Returns only `id` and `name` (never phone or PIN); returns nothing for queries under 2 characters

**POST /api/volunteers/:id/verify-pin**
- Request: `{ pin: "1234" }`
- Response: `{ success: true, token, volunteer: { id, name } }`
- 5 wrong PINs in an hour locks the volunteer out until staff reset it

**POST /api/checkins**
- Request: `{ token, eventId }` (token comes from verify-pin, valid 10 minutes, single use)
- Only events dated today can be checked in to
- 409 if already checked in

### Admin (require `Authorization: Bearer <token>` from login)

**POST /api/admin/login** `{ username, password }` → `{ token, user }`
(admins: `ADMIN_PASSWORD`; coordinators: their own password)
**POST /api/admin/logout**, **GET /api/admin/me**

**GET /api/admin/staff** — staff list (no passwords)
**POST /api/admin/staff** `{ username, email?, password? }` — add a coordinator (password generated if blank)
**POST /api/admin/staff/:id** `{ username?, email? }` — edit a coordinator (not admins)
**POST /api/admin/staff/:id/password** `{ password? }` — set/reset a coordinator's password (not admins)
**POST /api/admin/staff/:id/active** `{ active }` — deactivate/reactivate a coordinator (not admins, not yourself)
**POST /api/admin/me/password** `{ currentPassword, newPassword }` — coordinator changes their own password

**GET /api/admin/events** — all active events, newest first
**GET /api/admin/volunteers/search?q=** — search by name or phone; includes phone and lockout status
**POST /api/admin/volunteers** `{ name, phone?, pin? }` — add one volunteer; returns their PIN
**POST /api/admin/volunteers/:id/reset-pin** `{ pin? }` — set (or randomize) PIN and clear lockout

**POST /api/import/volunteers**
- Content-Type: `text/plain` (CSV text with header row `name,phone,pin`)
- Quoted fields are supported; duplicates (same name + phone) are skipped
- Response: `{ inserted, skipped: [{ line, name, reason }], generatedPins: [{ name, pin }] }`

**POST /api/checkins/manual** `{ volunteerId, eventId, notes }`
- Manual check-in or correction for any event date; logged to audit_log with the logged-in staff member

**GET /api/events/:eventId/checkins** — check-ins for one event

**POST /api/events** `{ name, eventDate, description, season }`

**POST /api/import/events**
- Content-Type: `text/plain` (CSV text with header row `name,date,description,season`)
- Dates as `YYYY-MM-DD` or `M/D/YYYY`; same name + date is skipped as a duplicate
- Response: `{ inserted, skipped: [{ line, name, reason }] }`

**GET /api/export/checkins?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD**
- CSV columns: Volunteer Name, Event, Event Date, Check-in Time (local), Check-in Type, Staff, Notes

## Workflow

### For Volunteers (Mobile)

1. Scan QR code → lands on http://localhost:3000
2. **Search** for name (fuzzy match); if not listed, staff add them in the admin dashboard
3. **Enter PIN** (last 4 digits of phone, or custom if set by staff)
4. **Confirm event** (defaults to today's event if only one)
5. **Success!** See confirmation with timestamp; the kiosk returns to the start after 10 seconds
   (or after 90 seconds of no activity at any step)

### For Staff (Admin Dashboard)

1. Navigate to http://localhost:3000/admin.html and log in
2. **Export Check-ins:** Select date range, download CSV
3. **Import Volunteers:** Paste CSV data from members database
4. **Add Volunteer / Reset PIN:** Add a walk-up, or reset a forgotten PIN / unlock a locked-out volunteer
5. **Add Event:** Create a new fishing event date
6. **Import Events:** Paste or upload a CSV of events (`name,date,description,season`) for a whole season
7. **Manual Check-in:** Correct a check-in or add one for someone who forgot (any event date)

## Security Considerations

### PIN Management
- PINs default to last 4 digits of phone (simple to remember); volunteers with no phone get a random PIN
- PINs are never sent to the browser
- Stored hashed (see **PIN hashing** below)

### PIN hashing
- PINs are hashed with **scrypt** (built into Node) with a random salt per PIN: see `lib/pin.js`
- On startup the server hashes any plain-text PINs it finds (e.g. from `npm run setup-demo`)
- Because there are only 10,000 possible 4-digit PINs, a salted hash alone can still be brute-forced by
  someone who steals the database file. Set **`PIN_PEPPER`** (a long random secret, kept outside the
  database) to prevent that:
  ```bash
  PIN_PEPPER=$(openssl rand -hex 32)   # generate once, store it somewhere safe
  ```
- **Set `PIN_PEPPER` before the first start if you can.** PINs hashed earlier are upgraded one by one
  as each volunteer next checks in.
- **Never lose or change `PIN_PEPPER`.** If it is missing, the server refuses to start; if it is lost,
  every PIN must be reset by staff.
- Staff can no longer look up a PIN, only reset it (Admin -> Add Volunteer / Reset PIN)

### Lockout
- After 5 failed PIN attempts, volunteer is locked out for 1 hour
- Prevents brute-force attacks
- Staff can unlock with **Reset PIN**, or check the person in with Manual Check-in

### Audit Log
- Self check-ins, manual check-ins, corrections, PIN resets, imports and new events are logged with who did it and when
- Use for dispute resolution and accountability

### Offline Support
- Needs a network connection to the server; Vue is bundled locally in `public/vendor/`, so no internet/CDN is required
- **Future:** Add service worker for offline mode with sync

## Staff logins and passwords

| | Admin | Coordinator |
|---|---|---|
| Password | Shared `ADMIN_PASSWORD` in `.env` | Their own, stored hashed (scrypt) |
| Change it | Edit `.env` on the server, then `sudo systemctl restart fishing-checkin` (logs everyone out) | **Staff & Passwords** tab → *Change My Password* |
| Reset it | — | Any staff member: **Staff & Passwords** → *Set password*, or on the server: `npm run set-password -- <username>` |
| Add | On the server: `npm run add-user -- <username> admin` | **Staff & Passwords** → *Add Coordinator*, or `npm run add-user -- <username> coordinator` |
| Edit username / email | On the server (`sqlite3 data/checkin.db "UPDATE users ..."`) | **Staff & Passwords** → *Edit* |
| Deactivate | On the server (`UPDATE users SET active = 0 ...`) | **Staff & Passwords** → *Deactivate* (logs them out immediately) |

Coordinators can do everything in the dashboard except change the admin password or admin accounts.
Passwords must be at least 8 characters; leave the password blank anywhere to have one generated.
Changing your own password logs out your other devices. The demo coordinators (`coord_james`,
`coord_michelle`) start with no password: set one in the Staff tab before they can log in.

## Deployment

Use `./install.sh` (see [Quick Install](#quick-install)). On a server it sets up:

| Piece | Where |
|---|---|
| Settings | `.env` in the app folder (private; **back it up**, it holds `PIN_PEPPER`) |
| Service | `/etc/systemd/system/fishing-checkin.service` |
| HTTPS | `/etc/caddy/Caddyfile` (Caddy proxies to the app; app listens on 127.0.0.1 only) |
| Backups | nightly cron job -> `~/checkin-backups/` (30 days) |

Useful commands:
```bash
sudo systemctl status fishing-checkin     # is it running?
sudo systemctl restart fishing-checkin    # restart (after editing .env)
sudo journalctl -u fishing-checkin -f     # live logs
npm run add-user -- <username> [admin|coordinator]   # add a staff login (coordinators get a printed password)
npm run set-password -- <username>                   # reset a coordinator's password
```

Settings in `.env` (see `.env.example`):

| Setting | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password for **admin** users (coordinators have their own) |
| `PIN_PEPPER` | Secret mixed into PIN hashes. **Never change or lose it** |
| `TZ` | Time zone of your events, e.g. `America/New_York` (decides "today") |
| `PORT` | Port the app listens on (default 3000) |
| `HOST` | `127.0.0.1` when behind Caddy/nginx; unset to listen on all interfaces |

Only run **one** copy of the app per database (logins are kept in memory, data is one SQLite file).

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
- [x] Hashed PIN storage (scrypt + optional pepper)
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
