# 002 — Static SPA on S3/CloudFront, with Lambda@Edge for crawler-facing behavior

**Status:** accepted in part; **hosting superseded by [061](061-ingest-and-derivation-move-into-the-build.md)**, **backend by [065](065-the-store-and-write-api.md)** · **Decided:** project inception; Lambda@Edge validated v1.0 Phase 02

*Amended 2026-10-05 by [065](065-the-store-and-write-api.md) (`salish-9uu.3.8`):* Supabase is no longer the backend. What users write goes to a write API on the Fly app that serves the site, which keeps it in a SQLite store; the site reads static files the read-path build publishes ([056](056-the-logged-out-read-path-is-built-as-static-files.md)). So there is a backend, ours, at `salishsea.io/api/`. What this record says about Supabase describes the arrangement as it was.

*Amended 2026-10-12 ([061](061-ingest-and-derivation-move-into-the-build.md)):* the site is no longer served from S3. Since 2026-10-03 CloudFront sends every request to the `salishsea-io` Fly app except `/cards/*` (the preview-card renderer) and `/media/*` (users' photos, from their own bucket, [065](065-the-store-and-write-api.md)), and nothing it answers comes from the S3 site bucket. The Lambda@Edge function still answers crawlers, but only on the map page (`/`), and it looks a sighting up in the build's files and the write API, so the bullet below about baking Supabase's settings into its bundle describes the arrangement as it was. What stands: the app is a static SPA, crawler previews fail open, and a share link carries only the occurrence id. Peter plans to retire the edge function too (bd `salish-2ljo`); the record that chooses its replacement will amend this one.

*Amended 2026-12-03 by [129](129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md):* the Lambda@Edge function is deleted. The Fly app writes a map link's tags into the map page itself, and crawlers get the same page as people. Previews still fail open: when the handler is down, the page has the generic tags.

## Decision

The app is a static SPA (Lit + Vite) on S3 + CloudFront with a Supabase backend. ~~Server-side behavior is added only at the edge: a Lambda@Edge function intercepts crawler requests to serve OG meta tags for rich link previews.~~ *Superseded 2026-12-03 by [129](129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md).* The Fly app writes a map link's tags into the page for everyone.

## Rationale

- Static hosting: low ops overhead, fast global CDN — right-sized for a solo-maintained project.
- Crawler bots don't execute JavaScript, so rich previews require server-side rendering of meta tags. ~~**Lambda@Edge, not CloudFront Functions:** CloudFront Functions lack `fetch()`; Lambda@Edge can look up the occurrence in Supabase per request.~~ *Superseded 2026-12-03 by [129](129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md).*
- **Fail-open:** ~~the edge function passes requests through on any error~~ (since 129, Caddy serves the static page when the preview handler fails) — never serve a 500 for a preview optimization.
- ~~**`/dwca/*` carve-out at handler line 1:** binary archive downloads bypass the OG-meta interceptor.~~ *Superseded 2026-12-03 by [129](129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md).*
- ~~**SSM credentials managed outside CDK:** CDK can't create SecureStrings; the Lambda reads SSM with a module-scope cache (one call per cold start).~~ *Superseded 2026-07-22 by the bullet below.*
- ~~**Supabase config baked into the edge bundle at synth** (2026-07-22, bd `salish-srg`; supersedes the SSM-parameter approach above): Lambda@Edge forbids env vars, but neither value is secret — the anon key ships in every browser bundle — and the deploy already passes it via `--context supabaseAnonKey`. Baking removes the SSM client, IAM grant, and a cross-region call from the 5s viewer-request cold-start budget. A synth without the context bakes empty values and the handler fails open. The handler also fires a fire-and-forget warmup fetch at module init: init runs at full CPU while the 128MB handler (the viewer-request hard cap) runs at ~1/13 vCPU, and the lazy undici load + DNS + TLS otherwise cost the first fetch per container ~2.5s (measured; the DB query itself is ~4ms).~~ *Superseded 2026-12-03 by [129](129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md).*
- **Occurrence links encode only the occurrence ID** (`?o=<id>`); date and map position derive from the occurrence on load — cleaner URLs, one source of truth.

## Rejected

- CloudFront Functions (no fetch); SSR/framework change (against the static constraint); encoding date+position in share links (duplicates what the occurrence already knows).
