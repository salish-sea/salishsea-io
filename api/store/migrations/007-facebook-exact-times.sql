-- Whether a comment's posted_at is the time Facebook gives when you point at its "2h", good
-- to the minute, or is counted back from the "2 hours ago" of the earliest send (117, bd
-- salish-i1a.3.37). An exact time replaces an estimate whichever came first, and then ago
-- is '': nothing is left for it to say.
ALTER TABLE facebook_comments ADD COLUMN exact INTEGER NOT NULL DEFAULT 0 CHECK (exact IN (0, 1));

-- The sender's browser's time zone, which those dates and times are read in; null for a
-- send before 2026-12-23, read as Pacific.
ALTER TABLE facebook_sends ADD COLUMN time_zone TEXT;
