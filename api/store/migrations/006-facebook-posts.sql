-- What the posts sent from Facebook say, merged over every send of the same post (decision
-- 117, bd salish-i1a.3.5). The store keeps every comment, including those that report
-- nothing, so long as none is published, or visible to anyone but a curator, before it is
-- approved: of the write API's routes only GET /api/review/posts returns what these tables
-- hold, to curators (008), and the build's snapshot doesn't take them. Only
-- api/facebook-merge.ts reads or writes them, which facebook-merge.test.ts checks.
--
-- A time here is when a send took the post from Facebook, ISO 8601, UTC, always with six
-- decimals so that text order is time order. first_seen_at is the earliest such time and
-- last_seen_at the latest. The time is the sender's clock's, which may be up to ten minutes
-- slow: what only such a send saw can look gone until the next send. Not WITHOUT ROWID: fly/restore-drill.sh orders every table by rowid.
CREATE TABLE facebook_posts (
  post_id          TEXT PRIMARY KEY,
  group_id         TEXT NOT NULL,
  media            TEXT NOT NULL CHECK (json_valid(media)),  -- links to its photos and videos on Facebook, never copies
  first_seen_at    TEXT NOT NULL,
  last_seen_at     TEXT NOT NULL,
  lines_seen_at    TEXT,    -- the latest send with nothing cut short: a line not seen since then is gone from the post
  comments_seen_at TEXT     -- the latest send with every comment open: a comment not seen since then is gone from the post
) STRICT;

-- The post's own text, which the group's staff edit during the day. A line is known by its
-- text, so a reworded line is a new one; nth tells identical lines of one post apart.
CREATE TABLE facebook_lines (
  post_id       TEXT    NOT NULL REFERENCES facebook_posts(post_id) ON DELETE CASCADE,
  text          TEXT    NOT NULL,
  nth           INTEGER NOT NULL CHECK (nth >= 0),
  position      INTEGER NOT NULL CHECK (position >= 0),   -- in the latest send that carried it
  first_seen_at TEXT    NOT NULL,
  last_seen_at  TEXT    NOT NULL,
  PRIMARY KEY (post_id, text, nth)
) STRICT;

CREATE TABLE facebook_comments (
  comment_id    TEXT    PRIMARY KEY,                      -- Facebook's; a reply's own id
  post_id       TEXT    NOT NULL REFERENCES facebook_posts(post_id) ON DELETE CASCADE,
  reply_to      TEXT,                                     -- the comment at the head of its thread, which may not have been sent
  reply_to_name TEXT    NOT NULL,                         -- whose comment or reply it answers; '' if none, or not known
  author        TEXT    NOT NULL,
  position      INTEGER NOT NULL CHECK (position >= 0),   -- in the latest send that carried it: Facebook's times are too coarse to order by
  posted_at     TEXT    NOT NULL,                         -- by the earliest send, whose "20 minutes ago" is finer than a later "a day ago"
  ago           TEXT    NOT NULL,                         -- what that send showed, which says how fine posted_at is; '' if not known
  media         TEXT    NOT NULL CHECK (json_valid(media)),
  first_seen_at TEXT    NOT NULL,
  last_seen_at  TEXT    NOT NULL
) STRICT;
CREATE INDEX facebook_comments_post ON facebook_comments (post_id);

-- Every wording a comment has had: someone who edits an earlier report into a later one
-- doesn't erase the first. The current wording is the one seen last, but one that may have
-- been cut short by "See more" is current only if there is no whole one.
CREATE TABLE facebook_comment_texts (
  comment_id    TEXT    NOT NULL REFERENCES facebook_comments(comment_id) ON DELETE CASCADE,
  text          TEXT    NOT NULL,                         -- '' for a comment that is only a photo
  cut_short     INTEGER NOT NULL CHECK (cut_short IN (0, 1)),  -- 1: seen only in sends where something was cut short
  first_seen_at TEXT    NOT NULL,
  last_seen_at  TEXT    NOT NULL,
  PRIMARY KEY (comment_id, text)
) STRICT;
