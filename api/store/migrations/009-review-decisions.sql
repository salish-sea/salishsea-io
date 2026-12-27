-- What curators decide about the reports of a day (decisions 152 and 154, bd
-- salish-i1a.3.17): whether each is approved, withheld or not a sighting, with a note, and
-- every change kept beside it. api/review-store.ts reads and writes them, and only the
-- curators' routes return them. The build's snapshot doesn't take them: nothing publishes yet.
--
-- A decision is kept with its post, not with a day, and has no foreign key to the posts'
-- tables (154): the repair of a wrongly read send deletes the post's rows and merges its
-- sends again, and the decisions must outlive that.
--
-- What members wrote is in two places only: line_text, and the wordings an approval names
-- (in `approval` and in `earlier`). Never in review_changes. A time here is ISO 8601, UTC,
-- with six decimals. Not WITHOUT ROWID: fly/restore-drill.sh orders every table by rowid.

-- A report's current state, one row for each report a curator has decided about.
CREATE TABLE review_reports (
  id          TEXT    PRIMARY KEY,                  -- our own, a UUID made at the first decision (152)
  post_id     TEXT    NOT NULL,
  source      TEXT    NOT NULL CHECK (source IN ('comment', 'line')),  -- which of the post's parts the report is
  comment_id  TEXT,                                 -- for a comment or a reply
  line_text   TEXT,                                 -- for a line of the post's own text, which staff and members write
  line_nth    INTEGER CHECK (line_nth >= 0),        -- which of identical lines
  version     INTEGER NOT NULL CHECK (version > 0), -- 1 at the first decision, one more with each change
  -- That a comment has gone from Facebook is not kept here: it is worked out when read (154).
  status      TEXT    NOT NULL CHECK (status IN ('waiting', 'approved', 'withheld', 'not_sighting')),
  note        TEXT,                                 -- the curators' own words
  -- Only while approved: {format, wordings, reading, release, by, at}, what the curator saw, who approved and when (154).
  approval    TEXT    CHECK (approval IS NULL OR json_valid(approval)),
  -- The states before the last 20 changes not yet undone, newest last: [{by, status, note, approval}],
  -- `by` being who made the change that followed. Undo puts the last one back (154).
  earlier     TEXT    NOT NULL CHECK (json_valid(earlier)),
  -- {comment id: when first found missing} for comments whose words are held here; after
  -- seven days missing, the words are erased (154).
  missing     TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(missing)),
  changed_by  INTEGER NOT NULL REFERENCES contributors(id),  -- who made the current version
  changed_at  TEXT    NOT NULL,
  CHECK ((source = 'comment' AND comment_id IS NOT NULL AND line_text IS NULL AND line_nth IS NULL)
      OR (source = 'line' AND comment_id IS NULL AND line_text IS NOT NULL AND line_nth IS NOT NULL)),
  CHECK ((status = 'approved') = (approval IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX review_reports_comment ON review_reports (post_id, comment_id) WHERE source = 'comment';
CREATE UNIQUE INDEX review_reports_line ON review_reports (post_id, line_text, line_nth) WHERE source = 'line';

-- Every change, kept for good: the labelled data of decision 124. No words of a member's.
CREATE TABLE review_changes (
  report_id   TEXT    NOT NULL REFERENCES review_reports(id),
  version     INTEGER NOT NULL CHECK (version > 0),  -- the version the change made
  changed_by  INTEGER NOT NULL REFERENCES contributors(id),
  changed_at  TEXT    NOT NULL,
  change      TEXT    NOT NULL CHECK (json_valid(change)),  -- {status?, note?, undo_of?}
  reader_said TEXT    CHECK (reader_said IS NULL OR json_valid(reader_said)),  -- the reader's time, places and animals, no text
  PRIMARY KEY (report_id, version)
) STRICT;
