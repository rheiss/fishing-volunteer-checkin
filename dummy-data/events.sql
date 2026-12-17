-- Dummy data for fishing events
-- This script adds 12 events, with 2 scheduled for today

-- Dates are relative to today's LOCAL date, so the 2 "today" events match the kiosk.
-- Safe to run more than once: events that already exist (same name + date) are skipped.

CREATE TEMP TABLE new_events (name, event_date, description, season, active);

INSERT INTO new_events (name, event_date, description, season, active) VALUES
-- TODAY'S EVENTS (2 events)
('Fall River Cleanup - Morning Shift', date('now', 'localtime'), 'Morning cleanup and assessment of fishing areas. Gear provided.', 'Fall 2024', 1),
('Fall River Cleanup - Afternoon Shift', date('now', 'localtime'), 'Afternoon maintenance and habitat restoration. Tools provided.', 'Fall 2024', 1),

-- UPCOMING EVENTS (10 more)
('Weekly Stream Restoration', date('now', 'localtime', '+1 day'), 'Regular maintenance of the main stream habitat.', 'Fall 2024', 1),
('Lake Park Maintenance', date('now', 'localtime', '+2 days'), 'Dock repair and shoreline cleanup at Lake Park.', 'Fall 2024', 1),
('Fish Stocking Day', date('now', 'localtime', '+3 days'), 'Assist with native fish species stocking in upper reach.', 'Fall 2024', 1),
('Invasive Species Removal', date('now', 'localtime', '+7 days'), 'Remove invasive aquatic plants from the lower pond.', 'Fall 2024', 1),
('Bridge & Trail Repair', date('now', 'localtime', '+8 days'), 'Repair access bridges and hiking trails around the fishery.', 'Fall 2024', 1),
('Water Quality Testing', date('now', 'localtime', '+14 days'), 'Collect and document water samples for testing. Training provided.', 'Winter 2024', 1),
('Year-End Celebration & Potluck', date('now', 'localtime', '+21 days'), 'Thank you event for all volunteers. Fishing stories and food!', 'Winter 2024', 1),
('Spring Prep Planning Meeting', date('now', 'localtime', '+28 days'), 'Planning session for spring events and volunteer recruitment.', 'Winter 2024', 1),
('Off-Season Equipment Maintenance', date('now', 'localtime', '+30 days'), 'Service and maintenance of fishing equipment in storage.', 'Winter 2024', 1),
('Spring Season Kickoff', date('now', 'localtime', '+45 days'), 'First event of spring season with orientation for new volunteers.', 'Spring 2025', 1);

INSERT INTO events (name, event_date, description, season, active)
SELECT n.name, n.event_date, n.description, n.season, n.active
FROM new_events n
WHERE NOT EXISTS (
  SELECT 1 FROM events e WHERE e.name = n.name AND e.event_date = n.event_date
);

DROP TABLE new_events;
