-- Dummy data for fishing events
-- This script adds 12 events, with 2 scheduled for today

-- Get today's date (you'll need to update this or use the actual date)
-- For now we'll use 2024-12-16 as "today" - replace with actual date as needed

INSERT INTO events (name, event_date, description, season, active) VALUES
-- TODAY'S EVENTS (2 events)
('Fall River Cleanup - Morning Shift', date('now'), 'Morning cleanup and assessment of fishing areas. Gear provided.', 'Fall 2024', 1),
('Fall River Cleanup - Afternoon Shift', date('now'), 'Afternoon maintenance and habitat restoration. Tools provided.', 'Fall 2024', 1),

-- UPCOMING EVENTS (10 more)
('Weekly Stream Restoration', date('now', '+1 day'), 'Regular maintenance of the main stream habitat.', 'Fall 2024', 1),
('Lake Park Maintenance', date('now', '+2 days'), 'Dock repair and shoreline cleanup at Lake Park.', 'Fall 2024', 1),
('Fish Stocking Day', date('now', '+3 days'), 'Assist with native fish species stocking in upper reach.', 'Fall 2024', 1),
('Invasive Species Removal', date('now', '+7 days'), 'Remove invasive aquatic plants from the lower pond.', 'Fall 2024', 1),
('Bridge & Trail Repair', date('now', '+8 days'), 'Repair access bridges and hiking trails around the fishery.', 'Fall 2024', 1),
('Water Quality Testing', date('now', '+14 days'), 'Collect and document water samples for testing. Training provided.', 'Winter 2024', 1),
('Year-End Celebration & Potluck', date('now', '+21 days'), 'Thank you event for all volunteers. Fishing stories and food!', 'Winter 2024', 1),
('Spring Prep Planning Meeting', date('now', '+28 days'), 'Planning session for spring events and volunteer recruitment.', 'Winter 2024', 1),
('Off-Season Equipment Maintenance', date('now', '+30 days'), 'Service and maintenance of fishing equipment in storage.', 'Winter 2024', 1),
('Spring Season Kickoff', date('now', '+45 days'), 'First event of spring season with orientation for new volunteers.', 'Spring 2025', 1);
