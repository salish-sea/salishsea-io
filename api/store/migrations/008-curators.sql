-- A curator judges the day's reports (decisions 014 and 120). The mark lets its holder
-- read, through GET /api/review/posts, every post, line and comment the store has kept
-- from Facebook, with the commenters' names: what members wrote and nobody has approved
-- for publication (decision 117). So it is granted narrowly, by hand on the machine
-- (docs/runbook/read-path-build.md), as facebook_sender is, and nothing grants it to
-- someone for becoming a contributor, an editor or a sender.
ALTER TABLE contributors ADD COLUMN curator INTEGER NOT NULL DEFAULT 0 CHECK (curator IN (0, 1));
