-- A curator's decision about a report already published (decision 160, bd salish-i1a.3.17.19),
-- kept in the same table as those about Facebook's. review_reports is rebuilt, because SQLite
-- can't relax a column's NOT NULL or a CHECK; review_changes is too, because it refers to it
-- and foreign keys stay on. Each row keeps its rowid, by which both are read in order.
CREATE TABLE review_reports_new (
  id            TEXT    PRIMARY KEY,                  -- our own, a UUID made at the first decision (152)
  post_id       TEXT,                                 -- of a Facebook report
  source        TEXT    NOT NULL CHECK (source IN ('comment', 'line', 'published')),
  comment_id    TEXT,                                 -- for a comment or a reply
  line_text     TEXT,                                 -- for a line of the post's own text, which staff and members write
  line_nth      INTEGER CHECK (line_nth >= 0),        -- which of identical lines
  published_id  TEXT,                                 -- a published report's id on the site, such as maplify:whale_alert:264558
  published_day TEXT,                                 -- the day it was shown on when last changed here, 2026-12-31
  version       INTEGER NOT NULL CHECK (version > 0), -- 1 at the first decision, one more with each change
  -- That a comment has gone from Facebook is not kept here: it is worked out when read (154).
  -- A published report is always 'waiting', which for one means only that nobody has decided
  -- its status: it is on the map already, and the API takes no other status for it (160).
  status        TEXT    NOT NULL CHECK (status IN ('waiting', 'approved', 'withheld', 'not_sighting')),
  note          TEXT,                                 -- the curators' own words
  -- {place, time, animals, group}, each only where corrected (154, 159): src/review-decision.ts has the shapes.
  corrections   TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(corrections)),
  -- Only while approved: {format, wordings, reading, release, by, at}, what the curator saw, who approved and when (154).
  approval      TEXT    CHECK (approval IS NULL OR json_valid(approval)),
  -- The states before the last 20 changes not yet undone, newest last: [{by, status, note, corrections, approval}],
  -- `by` being who made the change that followed. Undo puts the last one back (154).
  earlier       TEXT    NOT NULL CHECK (json_valid(earlier)),
  -- {comment id: when first found missing} for comments whose words are held here; after
  -- seven days missing, the words are erased (154).
  missing       TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(missing)),
  changed_by    INTEGER NOT NULL REFERENCES contributors(id),  -- who made the current version
  changed_at    TEXT    NOT NULL,
  CHECK ((source = 'comment' AND post_id IS NOT NULL AND comment_id IS NOT NULL AND line_text IS NULL AND line_nth IS NULL
          AND published_id IS NULL AND published_day IS NULL)
      OR (source = 'line' AND post_id IS NOT NULL AND comment_id IS NULL AND line_text IS NOT NULL AND line_nth IS NOT NULL
          AND published_id IS NULL AND published_day IS NULL)
      OR (source = 'published' AND post_id IS NULL AND comment_id IS NULL AND line_text IS NULL AND line_nth IS NULL
          AND published_id IS NOT NULL AND published_day IS NOT NULL)),
  CHECK ((status = 'approved') = (approval IS NOT NULL))
) STRICT;
INSERT INTO review_reports_new (rowid, id, post_id, source, comment_id, line_text, line_nth, version, status, note,
    corrections, approval, earlier, missing, changed_by, changed_at)
  SELECT rowid, id, post_id, source, comment_id, line_text, line_nth, version, status, note,
    corrections, approval, earlier, missing, changed_by, changed_at
  FROM review_reports ORDER BY rowid;

-- Every change, kept for good: the labelled data of decision 124. No words of a member's.
CREATE TABLE review_changes_new (
  report_id   TEXT    NOT NULL REFERENCES review_reports_new(id),
  version     INTEGER NOT NULL CHECK (version > 0),  -- the version the change made
  changed_by  INTEGER NOT NULL REFERENCES contributors(id),
  changed_at  TEXT    NOT NULL,
  change      TEXT    NOT NULL CHECK (json_valid(change)),  -- {status?, note?, place?, time?, animals?, group?, undo_of?}
  -- What the reader made of it, or for a published report what its source said: no text.
  reader_said TEXT    CHECK (reader_said IS NULL OR json_valid(reader_said)),
  PRIMARY KEY (report_id, version)
) STRICT;
INSERT INTO review_changes_new (rowid, report_id, version, changed_by, changed_at, change, reader_said)
  SELECT rowid, report_id, version, changed_by, changed_at, change, reader_said FROM review_changes ORDER BY rowid;

-- The one that refers to the other goes first. Renaming a table renames it in what refers to it.
DROP TABLE review_changes;
DROP TABLE review_reports;
ALTER TABLE review_reports_new RENAME TO review_reports;
ALTER TABLE review_changes_new RENAME TO review_changes;

CREATE UNIQUE INDEX review_reports_comment ON review_reports (post_id, comment_id) WHERE source = 'comment';
CREATE UNIQUE INDEX review_reports_line ON review_reports (post_id, line_text, line_nth) WHERE source = 'line';
CREATE UNIQUE INDEX review_reports_published ON review_reports (published_id) WHERE source = 'published';
CREATE INDEX review_reports_published_day ON review_reports (published_day) WHERE source = 'published';
