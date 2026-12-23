-- Whether a comment's posted_at is the time Facebook gives when you point at its "2h", good
-- to the minute, or is counted back from the "2 hours ago" of the earliest send (117, bd
-- salish-i1a.3.37). An exact time replaces an estimate whichever came first, and then ago
-- is '': nothing is left for it to say.
ALTER TABLE facebook_comments ADD COLUMN exact INTEGER NOT NULL DEFAULT 0 CHECK (exact IN (0, 1));
