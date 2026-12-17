-- Dummy data for admin and coordinator users
-- This creates 1 admin and 2 event coordinators (safe to re-run).
-- Everyone logs in to the admin page with their username and the
-- ADMIN_PASSWORD the server was started with.

INSERT OR IGNORE INTO users (username, email, role, active) VALUES
('admin_sarah', 'sarah.admin@fishing.org', 'admin', 1),
('coord_james', 'james.coordinator@fishing.org', 'coordinator', 1),
('coord_michelle', 'michelle.coordinator@fishing.org', 'coordinator', 1);
