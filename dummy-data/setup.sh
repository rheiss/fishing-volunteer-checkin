#!/bin/bash
# Setup script to import dummy data into the database

set -e

DB_PATH="data/checkin.db"

echo "🎣 Fishing Volunteer Check-in - Dummy Data Setup"
echo "=================================================="
echo ""

if [ ! -f "$DB_PATH" ]; then
    echo "❌ Database not found at $DB_PATH"
    echo "   Run: npm run init-db"
    exit 1
fi

echo "📥 Importing volunteers..."
sqlite3 "$DB_PATH" << EOF
.mode csv
.import dummy-data/volunteers.csv temp_volunteers
INSERT INTO volunteers (name, phone, pin)
SELECT name, phone, 
       CASE WHEN pin = '' THEN SUBSTR(phone, -4) ELSE pin END
FROM temp_volunteers;
DROP TABLE temp_volunteers;
EOF
echo "✓ Imported 36 volunteers"

echo ""
echo "📅 Creating events..."
sqlite3 "$DB_PATH" < dummy-data/events.sql
echo "✓ Created 12 events (2 for today)"

echo ""
echo "👥 Creating users..."
sqlite3 "$DB_PATH" < dummy-data/users.sql
echo "✓ Created 1 admin + 2 coordinators"

echo ""
echo "=================================================="
echo "✅ Setup complete!"
echo ""
echo "Quick test:"
echo "  $ npm start"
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
echo "  2. Go to Export Check-ins tab"
echo "  3. Download CSV (will be empty until someone checks in)"
echo ""
echo "Database stats:"
sqlite3 "$DB_PATH" << EOF
SELECT 'Volunteers:' as stat, COUNT(*) as count FROM volunteers
UNION ALL
SELECT 'Events:', COUNT(*) FROM events
UNION ALL
SELECT 'Users:', COUNT(*) FROM users;
EOF
