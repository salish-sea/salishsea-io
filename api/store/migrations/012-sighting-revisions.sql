-- A number on each sighting that changes whenever the sighting does (decision 158). The
-- build copies it into the day files, and a page compares it with the store's to tell
-- whether the file's row is out of date.
--
-- The database raises it, by trigger, so that no writer can forget to. It is drawn from one
-- counter for the whole store, not counted per sighting, so a number never comes back: a
-- sighting deleted and saved again under the same id (the id comes from the browser) gets a
-- higher one. The counter is also kept no lower than the time in milliseconds, because a
-- store restored from its replica has an older counter, which would hand out again numbers
-- that the published files already carry. (`julianday`, not `unixepoch`, so that an older
-- sqlite3 at a shell can still write.)
-- The read of one day's sightings, which every open map page makes, is by this column.
CREATE INDEX observations_observed_at ON observations (observed_at);

CREATE TABLE sighting_revision (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  last INTEGER NOT NULL
) STRICT;

ALTER TABLE observations ADD COLUMN revision INTEGER;
UPDATE observations SET revision = rowid;
INSERT INTO sighting_revision (id, last) SELECT 1, coalesce(max(revision), 0) FROM observations;

CREATE TRIGGER observations_revision_insert AFTER INSERT ON observations BEGIN
  UPDATE sighting_revision SET last = max(last + 1, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
  UPDATE observations SET revision = (SELECT last FROM sighting_revision) WHERE rowid = new.rowid;
END;

-- `WHEN` keeps the update that sets the number from firing this again, whatever the
-- connection's recursive_triggers says, and any column added later is covered.
CREATE TRIGGER observations_revision_update AFTER UPDATE ON observations
WHEN new.revision IS old.revision BEGIN
  UPDATE sighting_revision SET last = max(last + 1, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
  UPDATE observations SET revision = (SELECT last FROM sighting_revision) WHERE rowid = new.rowid;
END;

-- A sighting's photos are part of what it shows. Each change to one counts as a change to
-- its sighting, by an update that the trigger above answers. A photo removed because its
-- sighting was deleted matches no row here.
CREATE TRIGGER observation_photos_revision_insert AFTER INSERT ON observation_photos BEGIN
  UPDATE observations SET revision = revision WHERE id = new.observation_id;
END;
CREATE TRIGGER observation_photos_revision_update AFTER UPDATE ON observation_photos BEGIN
  UPDATE observations SET revision = revision WHERE id IN (old.observation_id, new.observation_id);
END;
CREATE TRIGGER observation_photos_revision_delete AFTER DELETE ON observation_photos BEGIN
  UPDATE observations SET revision = revision WHERE id = old.observation_id;
END;
