-- A curator's corrections to a report (decision 154, bd salish-i1a.3.17.11), kept with its
-- state in review_reports and so in `earlier`, for undo: {"place": …} now, with room for the
-- time, the animals and the group. The place is kept whole, as an approval keeps one, and
-- holds no words of a member's. src/review-decision.ts has its shape (PlaceCorrection).
ALTER TABLE review_reports ADD COLUMN corrections TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(corrections));
