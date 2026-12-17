# System Architecture

## High-Level Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                      Fishing Volunteer Check-in System               │
└─────────────────────────────────────────────────────────────────────┘

                     ┌──────────────────────────┐
                     │   Volunteer Mobile      │
                     │   (Portrait only)       │
                     │                          │
                     │  - Search name          │
                     │  - Enter PIN            │
                     │  - Confirm event        │
                     │  - See success          │
                     └───────────┬──────────────┘
                                 │
                    QR Code (generic landing page)
                                 │
                     ┌───────────▼──────────────┐
                     │   Express API Server    │
                     │   (Node.js, localhost:3000)
                     │                          │
                     ├──────────────────────────┤
                     │   Routes:                │
                     │                          │
                     │  GET /api/volunteers     │
                     │      /search             │
                     │  POST /api/volunteers    │
                     │       /:id/verify-pin    │
                     │  POST /api/checkins      │
                     │  POST /api/checkins/     │
                     │       manual             │
                     │  GET /api/events/today   │
                     │  GET /api/export/        │
                     │      checkins            │
                     │  POST /api/import/       │
                     │       volunteers         │
                     └───────────┬──────────────┘
                                 │
                     ┌───────────▼──────────────┐
                     │   SQLite Database       │
                     │  (data/checkin.db)      │
                     │                          │
                     ├──────────────────────────┤
                     │   Tables:                │
                     │                          │
                     │  • volunteers            │
                     │  • events                │
                     │  • checkins              │
                     │  • pin_attempts          │
                     │  • audit_log             │
                     │  • users (future)        │
                     └──────────────────────────┘

                     ┌──────────────────────────┐
                     │   Admin Dashboard       │
                     │  (/admin.html)          │
                     │                          │
                     │  - Export check-ins     │
                     │  - Import volunteers    │
                     │  - Add events           │
                     │  - Manual check-ins     │
                     │  - Corrections          │
                     └──────────────────────────┘
```

## Data Flow: Volunteer Check-in

```
START
  │
  ├─→ [GET /] Load check-in page (Vue.js SPA)
  │
  ├─→ User searches name
  │   └─→ [GET /api/volunteers/search?q=john]
  │       └─→ Fuse.js fuzzy match on name column
  │           └─→ Return matching volunteers
  │
  ├─→ Select volunteer
  │   └─→ Show PIN entry screen
  │
  ├─→ Enter PIN (4 digits)
  │   └─→ [POST /api/volunteers/:id/verify-pin]
  │       ├─→ Check pin_attempts (last 1 hour)
  │       │   ├─→ Count >= 5? → LOCKED OUT (error)
  │       │   └─→ Count < 5? → Continue
  │       ├─→ Compare provided PIN with database
  │       │   ├─→ Match? → Clear pin_attempts, continue
  │       │   └─→ No match? → Log pin_attempt, error
  │       └─→ Return volunteer object
  │
  ├─→ Fetch today's events
  │   └─→ [GET /api/events/today]
  │       └─→ WHERE event_date = TODAY()
  │           └─→ Show event selection
  │
  ├─→ Select event (or auto-select if only one)
  │   └─→ Show confirmation
  │
  ├─→ Click "Check In"
  │   └─→ [POST /api/checkins]
  │       ├─→ Check for existing check-in
  │       │   ├─→ Exists? → ERROR (already checked in)
  │       │   └─→ Not exists? → Continue
  │       ├─→ INSERT into checkins table
  │       │   ├─→ volunteer_id
  │       │   ├─→ event_id
  │       │   ├─→ checked_in_at (CURRENT_TIMESTAMP)
  │       │   └─→ checked_in_by_user_id (NULL for self check-in)
  │       └─→ Return success + checkinId
  │
  ├─→ Show success screen with:
  │   ├─→ ✓ Checked In!
  │   ├─→ Volunteer name
  │   ├─→ Event name
  │   ├─→ Date
  │   └─→ Time
  │
  └─→ [Ready for next volunteer] OR [Go home]
```

## Data Flow: Manual Check-in (Staff)

```
START (Admin Dashboard)
  │
  ├─→ Select "Manual Check-in" tab
  │
  ├─→ Search & select volunteer
  │   └─→ [GET /api/volunteers/search]
  │       └─→ Return volunteers
  │
  ├─→ Select event from dropdown
  │   └─→ Events loaded on page init
  │
  ├─→ Optional: Add notes (why corrected?)
  │
  ├─→ Click "Check In"
  │   └─→ [POST /api/checkins/manual]
  │       ├─→ Check if already checked in
  │       │   ├─→ Yes? → UPDATE existing check-in
  │       │   └─→ No? → INSERT new check-in
  │       ├─→ Set checked_in_by_user_id = staff user ID
  │       ├─→ INSERT into audit_log:
  │       │   ├─→ action: 'manual_checkin' or 'corrected_checkin'
  │       │   ├─→ volunteer_id
  │       │   ├─→ event_id
  │       │   ├─→ changed_by_user_id
  │       │   └─→ details (notes)
  │       └─→ Return success + action
  │
  └─→ Show success message
```

## Data Flow: Export

```
START (Admin Dashboard)
  │
  ├─→ Select "Export Check-ins" tab
  │
  ├─→ Set date range (defaults to today)
  │
  ├─→ Click "Download CSV"
  │   └─→ [GET /api/export/checkins?startDate=...&endDate=...]
  │       ├─→ Query: SELECT volunteers, events, checkins
  │       │       WHERE event_date BETWEEN startDate AND endDate
  │       │       ORDER BY event_date DESC, checked_in_at DESC
  │       ├─→ CSV columns:
  │       │   ├─→ Volunteer Name
  │       │   ├─→ Event
  │       │   ├─→ Event Date
  │       │   ├─→ Check-in Time
  │       │   └─→ Check-in Type (Self or Staff)
  │       ├─→ Stringify to CSV using csv-stringify
  │       └─→ Stream to browser as download
  │
  └─→ File saved: checkins-YYYY-MM-DD.csv
```

## Component Architecture

### Frontend (Vue.js 3)

**Check-in App (`/js/app.js`)**
- State: `currentStep`, `selectedVolunteer`, `selectedEvent`, `pinEntry`
- Methods: `searchVolunteers()`, `verifyPin()`, `selectEvent()`, `completeCheckin()`
- Lifecycle: mounted → initApp()

**Admin App (`/js/admin.js`)**
- Tabs: Export, Import, Events, Manual Check-in
- Methods: `exportCSV()`, `importVolunteers()`, `addEvent()`, `manualCheckIn()`

### Backend (Express.js + SQLite3)

**Utilities:**
- `dbRun()` — promise wrapper for INSERT/UPDATE/DELETE
- `dbGet()` — promise wrapper for single row SELECT
- `dbAll()` — promise wrapper for multi-row SELECT

**Middleware:**
- JSON body parsing (same-origin only, no CORS)
- `requireAdmin` — bearer-token check on all admin endpoints
- Static file serving (`/public`)

**Key Dependencies:**
- `sqlite3` — database driver
- `express` — web framework
- `fuse.js` — fuzzy name search
- `csv-stringify` — CSV generation

## Security Considerations

### Current Implementation (MVP)
- PINs hashed with scrypt + per-PIN salt, optional PIN_PEPPER secret (lib/pin.js)
- Admin endpoints require login (admins: ADMIN_PASSWORD from .env; coordinators: own hashed password); kiosk check-in requires a PIN-verified token
- PINs and phone numbers are never sent to the kiosk
- No HTTPS (local dev only)
- Relies on "air gap" security (not public internet)

### For Production Deployment
- [x] Authentication on admin endpoints (shared password)
- [x] Per-user passwords for coordinators
- [x] Hash PINs (scrypt + optional pepper)
- [ ] Use HTTPS with valid certificate
- [ ] Implement role-based access control (admin vs. coordinator)
- [x] PIN lockout after 5 failures per hour; admin login rate limit
- [ ] SQL injection prevention (use parameterized queries — already done)
- [x] CORS removed (same-origin only)
- [ ] Database backup encryption

## Performance Notes

- **Name search:** O(n) with Fuse.js fuzzy matching (fast for <1000 volunteers)
- **PIN lockout:** O(1) query on pin_attempts with time-based index
- **Check-in creation:** O(1) with UNIQUE constraint (prevents duplicates)
- **CSV export:** O(n) where n = number of check-ins (can be slow with 10k+ records)

For scaling to thousands of volunteers/events:
- Add database indexes on `volunteers.name`, `events.event_date`, `checkins.created_at`
- Paginate search results
- Compress exported CSV or split by date range

## Database Relationships

```
volunteers (1) ─── * checkins ─── (1) events
    ├─ id                 ├─ id
    └─ name              ├─ volunteer_id (FK)
                         ├─ event_id (FK)
                         └─ checked_in_at

pin_attempts (n) ─→ (1) volunteers
    ├─ volunteer_id (FK)
    └─ attempt_time

audit_log (n) ─→ (1) volunteers
audit_log (n) ─→ (1) events
audit_log (n) ─→ (1) users
    ├─ action
    ├─ volunteer_id (FK)
    ├─ event_id (FK)
    ├─ changed_by_user_id (FK)
    └─ details
```

## Deployment Diagram

```
┌──────────────────────────────────────────────────────┐
│          Volunteer at Fishing Event (Mobile)         │
│  - Scans QR code or visits http://your-domain:3000  │
└────────────────────┬─────────────────────────────────┘
                     │ HTTPS
                     │
         ┌───────────▼──────────────┐
         │   Your Web Server        │
         │  (nginx reverse proxy)    │
         │  :80/:443                │
         └───────────┬──────────────┘
                     │
                     │ HTTP (local)
                     │
         ┌───────────▼──────────────┐
         │   Node.js App Server     │
         │  (PM2 managed)           │
         │  :3000                   │
         │                          │
         │  - Express API           │
         │  - Static files          │
         └───────────┬──────────────┘
                     │
         ┌───────────▼──────────────┐
         │   SQLite Database        │
         │  /var/data/checkin.db    │
         │                          │
         │  Backups: daily at 2 AM  │
         └──────────────────────────┘

Staff accesses admin.html with authentication:
  ├─→ Login (username/password)
  ├─→ Session token stored in browser
  └─→ All API calls include Authorization header
```

---

**Key Design Principles:**
- ✅ **Stateless API** — no session affinity required, easy to scale
- ✅ **Mobile-first** — works on any browser, offline fallback possible
- ✅ **Audit trail** — every staff action logged
- ✅ **Fail-safe check-in** — UNIQUE constraint prevents duplicates even with race conditions
- ✅ **Data integrity** — foreign keys enforced, cascading deletes prevented
