#!/bin/bash
# Setup script to import dummy data into the database.
# Safe to run more than once: existing volunteers, events and users are skipped.

set -e

# Run from the project root no matter where the script is called from
cd "$(dirname "$0")/.."

DB_PATH="data/checkin.db"

# Use the app's time zone from .env, so the demo "today" events match the app's idea of today
# (servers usually run in UTC, which is already tomorrow in the US evening).
if [ -f .env ]; then
    ENV_TZ="$(grep -E '^TZ=' .env | tail -1 | cut -d= -f2- || true)"
    if [ -n "$ENV_TZ" ]; then export TZ="$ENV_TZ"; fi
fi

echo "🎣 Fishing Volunteer Check-in - Dummy Data Setup"
echo "=================================================="
echo ""

if [ ! -f "$DB_PATH" ]; then
    echo "❌ Database not found at $DB_PATH"
    echo "   Run: npm run init-db"
    exit 1
fi

echo "📥 Importing volunteers..."
sqlite3 "$DB_PATH" << 'SQL'
DROP TABLE IF EXISTS temp_volunteers;
.mode csv
.import dummy-data/volunteers.csv temp_volunteers
.mode list
INSERT INTO volunteers (name, phone, pin)
SELECT t.name, NULLIF(t.phone, ''),
       CASE WHEN t.pin = '' THEN SUBSTR(REPLACE(REPLACE(t.phone, '-', ''), ' ', ''), -4)
            ELSE SUBSTR('0000' || t.pin, -4) END
FROM temp_volunteers t
WHERE t.name <> ''
  AND NOT EXISTS (
    SELECT 1 FROM volunteers v
    WHERE lower(v.name) = lower(t.name) AND IFNULL(v.phone, '') = t.phone
  );
SELECT '✓ Added ' || changes() || ' new volunteer(s)';
DROP TABLE temp_volunteers;
SQL

echo ""
echo "📅 Creating events..."
sqlite3 "$DB_PATH" < dummy-data/events.sql
echo "✓ Events ready (2 for today; existing ones skipped)"

echo ""
echo "👥 Creating users..."
sqlite3 "$DB_PATH" < dummy-data/users.sql
echo "✓ Users ready: admin_sarah (admin password from .env), coord_james, coord_michelle"
echo "  (coordinators need a password first: admin page -> Staff & Passwords -> Set password)"

echo ""
echo "=================================================="
echo "✅ Setup complete!"
echo ""
echo "Quick test:"
echo "  $ ADMIN_PASSWORD=changeme npm start"
echo "  Then visit: http://localhost:3000"
echo ""
echo "To test check-in:"
echo "  1. Search for 'John Anderson' (or any name from the list)"
echo "  2. Enter PIN: 0101 (last 4 digits of phone)"
echo "  3. Select today's event"
echo "  4. See success confirmation"
echo ""
echo "To test admin:"
echo "  1. Visit: http://localhost:3000/admin.html"
echo "  2. Log in as admin_sarah with the ADMIN_PASSWORD you started the server with"
echo "  3. Export Check-ins tab -> Download CSV (empty until someone checks in)"
echo ""
echo "Database stats:"
sqlite3 "$DB_PATH" << 'SQL'
SELECT 'Volunteers:' as stat, COUNT(*) as count FROM volunteers
UNION ALL
SELECT 'Events:', COUNT(*) FROM events
UNION ALL
SELECT 'Users:', COUNT(*) FROM users;
SQL
