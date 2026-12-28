-- A contributor's page of figures is private until that person makes it public
-- (decision 153). Both columns are null for a private page. The person sets them with
-- PUT /api/me/page, and GET /api/contributors/<id> reads them on every request, so either
-- change takes effect at once. The build's snapshot doesn't take them: the build never
-- learns who has published.
--
-- Several accounts can share one contributor, so the account that made the page public is
-- kept beside when it did, as terms_agreements keeps which account agreed. The CHECK keeps
-- the two together, so making a page private by hand has to clear both
-- (docs/runbook/read-path-build.md).
ALTER TABLE contributors ADD COLUMN page_published_at TEXT;
ALTER TABLE contributors ADD COLUMN page_published_by TEXT REFERENCES users(id) ON DELETE RESTRICT
  CHECK ((page_published_by IS NULL) = (page_published_at IS NULL));
