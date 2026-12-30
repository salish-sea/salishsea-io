-- The profile pages' links to sightings, derived in the build (decision 061,
-- salish-xv35.13): ported from the four Postgres views a page read to place its
-- subject's sightings, as supabase/migrations/20260928120000_occurrences_stored.sql@6898775
-- (group_, individual_ and ecotype_occurrences) and 20260919010000_haulouts.sql
-- (haulout_occurrences) last define them, and from public.acoustic_identifications, which
-- three of them read.
--
-- derive-occurrences.test.ts checks each relation against the fixture's expected rows
-- (fixtures/twins/), which began as Postgres's answers and now record what this should
-- derive, so a change to what it derives changes them too, as a reviewed edit.
-- Each relation is written as Postgres's view gave it: one `doc` per row, the
-- document to_jsonb makes of it, keys in jsonb's order (shorter first, then bytewise).
--
-- Reads build.occurrences and build.occurrence_identifier_candidates, which the build
-- derived; the identifications our users assert, and Orcasound's bout entities, as the
-- snapshot copied them; and the catalogue as the snapshot holds it (documents). Run by
-- derive-profile-links.ts after derive/shared.sql, derive/inaturalist-names.sql and
-- derive/haulout-nearby.sql, and
-- after memory.haulout_distance has been written (derive/haulout-distance.ts).

-- --- What the views read ----------------------------------------------------------------

CREATE OR REPLACE TEMP VIEW occurrence AS
  SELECT id, observed_at, location, json_extract_string(doc, '$.vitality') AS vitality,
         json_extract_string(doc, '$.taxon.entity_id') AS taxon_entity_id
  FROM build.occurrences;

-- derived.occurrence_identifier_candidates. Its location is a lon_lat there, never NULL.
-- With whether the text says the animal was there and how sure the writer was, which
-- Postgres never read (decision 109): a hedge reaches the page as 054 says, and an
-- absence keeps the animal off the sighting, below.
CREATE OR REPLACE TEMP VIEW candidate AS
  SELECT occurrence_id, code, individual_id, social_group_id, observed_at,
         {'lat': location_lat, 'lon': location_lon} AS location, is_present, certainty
  FROM build.occurrence_identifier_candidates;

CREATE OR REPLACE TEMP VIEW identification AS
  SELECT occurrence_id, individual_id, social_group_id, is_present, status, evidence, code, certainty
  FROM public.identifications;

CREATE OR REPLACE TEMP VIEW individual AS
  SELECT CAST(doc->>'id' AS INTEGER) AS id, doc->>'entity_id' AS entity_id, doc->>'life_status' AS life_status,
         CAST(doc->>'born_earliest' AS INTEGER) AS born_earliest, doc->>'primary_designation' AS designation
  FROM snapshot.individuals;

CREATE OR REPLACE TEMP VIEW social_group AS
  SELECT CAST(doc->>'id' AS INTEGER) AS id, doc->>'entity_id' AS entity_id, doc->>'kind' AS kind,
         doc->>'designation' AS designation
  FROM snapshot.social_groups;

-- A matriline's living members: `matriline_members mm JOIN individuals mi ON ... AND
-- mi.life_status NOT IN ('deceased', 'presumed_deceased')`, the parenthesised join the
-- individual view hangs a group's sighting on. A NULL life_status is not NOT IN anything,
-- so it is left out here as there.
CREATE OR REPLACE TEMP VIEW living_member AS
  SELECT CAST(mm.doc->>'group_id' AS INTEGER) AS group_id, mi.id AS individual_id
  FROM snapshot.matriline_members mm
  JOIN individual mi ON mi.id = CAST(mm.doc->>'individual_id' AS INTEGER)
                    AND mi.life_status NOT IN ('deceased', 'presumed_deceased');

-- public.acoustic_identifications: one claim per (bout, cited entity) that has a subject
-- here, with the moderator's certainty, on the occurrence the Orcasound view derives for
-- that entity's taxon.
CREATE OR REPLACE TEMP VIEW acoustic_identification AS
  SELECT 'orcasound:' || e.bout_id || ':' || te.taxon_entity_id AS occurrence_id,
         i.id AS individual_id,
         CASE WHEN i.id IS NULL THEN g.id END AS social_group_id,
         ent.label AS code,
         e.certainty
  FROM source_acoustic_bout_entities e
  JOIN register.entities ent ON ent.entity_id = e.entity_id
  LEFT JOIN individual i ON i.entity_id = e.entity_id
  LEFT JOIN social_group g ON g.entity_id = e.entity_id
  JOIN taxon_entity te ON te.entity_id = e.entity_id
  WHERE (i.id IS NOT NULL OR g.id IS NOT NULL)
    AND te.taxon_entity_id IS NOT NULL;

CREATE SCHEMA IF NOT EXISTS build;

-- --- public.individual_occurrences -------------------------------------------------------
-- A sighting of a matriline is a sighting of each of its living members, named via_group;
-- but not a dead animal's (decision 088): a carcass is one animal, and naming its matriline
-- doesn't say which, so a dead record links only to an individual it names. Nor an animal
-- the same sighting says was absent (decision 109): "T46s (-D)" is a sighting of T46s'
-- living members but T46D, whose own claim, absent, is the one row it has. Nor a member
-- not yet born (salish-fwyt.4.2): a matriline's report from before the earliest year the
-- register says the member could have been born, on the Pacific clock, isn't a report of
-- it. The register gives a year, not a date, so a report from earlier in the birth year
-- still reaches the calf.

-- Each claim's row, before the birth-year and absence rules below; the group rows read
-- its direct claims too, for a matriline's members.
CREATE OR REPLACE TEMP TABLE individual_link AS
  SELECT coalesce(s.individual_id, mm.individual_id) AS individual_id,
         s.occurrence_id, o.observed_at, o.location, s.is_present, s.status, s.evidence, s.code,
         CASE WHEN s.individual_id IS NULL THEN g.designation END AS via_group,
         s.certainty, o.vitality
  FROM identification s
  LEFT JOIN living_member mm ON s.individual_id IS NULL AND mm.group_id = s.social_group_id
  LEFT JOIN social_group g ON g.id = s.social_group_id
  JOIN occurrence o ON o.id = s.occurrence_id
  WHERE coalesce(s.individual_id, mm.individual_id) IS NOT NULL
    AND (s.individual_id IS NOT NULL OR o.vitality IS DISTINCT FROM 'dead')
  UNION ALL
  SELECT coalesce(c.individual_id, mm.individual_id),
         c.occurrence_id, c.observed_at, c.location, c.is_present, 'candidate', 'text_mention', c.code,
         CASE WHEN c.individual_id IS NULL THEN g.designation END,
         c.certainty, o.vitality
  FROM candidate c
  LEFT JOIN living_member mm ON c.individual_id IS NULL AND mm.group_id = c.social_group_id
  LEFT JOIN social_group g ON g.id = c.social_group_id
  LEFT JOIN occurrence o ON o.id = c.occurrence_id
  WHERE (c.individual_id IS NOT NULL OR c.social_group_id IS NOT NULL)
    AND coalesce(c.individual_id, mm.individual_id) IS NOT NULL
    AND (c.individual_id IS NOT NULL OR o.vitality IS DISTINCT FROM 'dead')
    AND NOT EXISTS (
      SELECT 1 FROM identification s
      WHERE s.occurrence_id = c.occurrence_id
        AND s.individual_id IS NOT DISTINCT FROM c.individual_id
        AND s.social_group_id IS NOT DISTINCT FROM c.social_group_id)
  UNION ALL
  SELECT coalesce(a.individual_id, mm.individual_id),
         a.occurrence_id, o.observed_at, o.location, true, 'candidate', 'acoustic', a.code,
         CASE WHEN a.individual_id IS NULL THEN g.designation END,
         a.certainty, o.vitality
  FROM acoustic_identification a
  LEFT JOIN living_member mm ON a.individual_id IS NULL AND mm.group_id = a.social_group_id
  LEFT JOIN social_group g ON g.id = a.social_group_id
  JOIN occurrence o ON o.id = a.occurrence_id
  WHERE coalesce(a.individual_id, mm.individual_id) IS NOT NULL
    AND (a.individual_id IS NOT NULL OR o.vitality IS DISTINCT FROM 'dead')
    AND NOT EXISTS (
      SELECT 1 FROM identification s
      WHERE s.occurrence_id = a.occurrence_id
        AND s.individual_id IS NOT DISTINCT FROM a.individual_id
        AND s.social_group_id IS NOT DISTINCT FROM a.social_group_id);

CREATE OR REPLACE TABLE build.individual_occurrences AS
  SELECT CAST(to_json({
           'code': code,
           'status': status,
           'evidence': evidence,
           'location': pg_lon_lat(location),
           -- whether the animal was dead (salish-1y8): its earliest such record is its last sighting
           'vitality': vitality,
           'certainty': certainty,
           'via_group': via_group,
           'is_present': is_present,
           'observed_at': pg_ts(observed_at),
           'individual_id': individual_id,
           'occurrence_id': occurrence_id
         }) AS VARCHAR) AS doc
  FROM individual_link link
  LEFT JOIN individual born ON born.id = link.individual_id
  WHERE via_group IS NULL
     OR ((born.born_earliest IS NULL OR year(timezone('America/Los_Angeles', link.observed_at)) >= born.born_earliest)
         AND (NOT is_present
              OR NOT EXISTS (SELECT 1 FROM individual_link gone
                             WHERE gone.occurrence_id = link.occurrence_id AND gone.individual_id = link.individual_id
                               AND gone.via_group IS NULL AND NOT gone.is_present)));

-- --- public.group_occurrences ------------------------------------------------------------
-- A group's reports, and a matriline's sub-lineages' and members' too (salish-fwyt.7,
-- decision 110): the register's membership is genealogical, and reporters write T65As or
-- T65A5 far more often than T65s, so a page holding only the reports that name T65s
-- showed 5 encounters where there were about 460. A report of a matriline under it (T65As,
-- at any depth) is a row with `via_group`, that matriline's designation; a report naming
-- one of its members (T65A5, a direct claim, not one reached through a group) is a row
-- with `via_member`, the member's designation. A report can reach a matriline more than
-- one way; the page keeps the most direct (src/catalog.ts's dedupeOccurrenceLinks), so
-- a report naming T65s and T65A5 is one of T65s's own.

-- Each matriline and the matrilines under it, at any depth.
CREATE OR REPLACE TEMP VIEW sub_lineage AS
  SELECT m.id AS group_id, d.id AS sub_lineage_id, d.designation
  FROM social_group m
  JOIN register.ancestor a ON a.ancestor_id = m.entity_id
  JOIN social_group d ON d.entity_id = a.entity_id AND d.kind = 'matriline'
  WHERE m.kind = 'matriline';

CREATE OR REPLACE TABLE build.group_occurrences AS
  WITH own AS (
    SELECT s.social_group_id, s.occurrence_id, o.observed_at, o.location,
           s.is_present, s.status, s.evidence, s.code, s.certainty
    FROM identification s
    JOIN occurrence o ON o.id = s.occurrence_id
    WHERE s.social_group_id IS NOT NULL
    UNION ALL
    SELECT c.social_group_id, c.occurrence_id, c.observed_at, c.location,
           c.is_present, 'candidate', 'text_mention', c.code, c.certainty
    FROM candidate c
    WHERE c.social_group_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = c.occurrence_id AND s.social_group_id = c.social_group_id)
    UNION ALL
    SELECT a.social_group_id, a.occurrence_id, o.observed_at, o.location,
           true, 'candidate', 'acoustic', a.code, a.certainty
    FROM acoustic_identification a
    JOIN occurrence o ON o.id = a.occurrence_id
    WHERE a.social_group_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = a.occurrence_id AND s.social_group_id = a.social_group_id)
  ),
  link AS (
    SELECT *, NULL::VARCHAR AS via_group, NULL::VARCHAR AS via_member, NULL::VARCHAR AS vitality FROM own
    UNION ALL
    SELECT sl.group_id, own.occurrence_id, own.observed_at, own.location,
           own.is_present, own.status, own.evidence, own.code, own.certainty, sl.designation, NULL, NULL
    FROM own
    JOIN sub_lineage sl ON sl.sub_lineage_id = own.social_group_id
    UNION ALL
    -- Only a member's direct claims: one reached through a group is that group's report.
    -- Every member the register lists, the dead too: the matriline is genealogical (050),
    -- so a member's reports from while it lived are the matriline's. With the report's
    -- vitality, so a member's carcass reads as one on the matriline's page.
    SELECT mm.group_id, il.occurrence_id, il.observed_at, il.location,
           il.is_present, il.status, il.evidence, il.code, il.certainty, NULL, i.designation, il.vitality
    FROM individual_link il
    JOIN individual i ON i.id = il.individual_id
    JOIN (SELECT CAST(doc->>'group_id' AS INTEGER) AS group_id, CAST(doc->>'individual_id' AS INTEGER) AS individual_id
          FROM snapshot.matriline_members) mm ON mm.individual_id = il.individual_id
    WHERE il.via_group IS NULL
  )
  SELECT CAST(to_json({
           'code': code,
           'status': status,
           'evidence': evidence,
           'location': pg_lon_lat(location),
           -- a member's report only: whether the animal was dead (salish-1y8)
           'vitality': vitality,
           'certainty': certainty,
           'via_group': via_group,
           'is_present': is_present,
           'via_member': via_member,
           'observed_at': pg_ts(observed_at),
           'occurrence_id': occurrence_id,
           'social_group_id': social_group_id
         }) AS VARCHAR) AS doc
  FROM link;

-- --- public.ecotype_occurrences ----------------------------------------------------------
-- A sighting of any group or individual under a population, an ecotype or a community
-- (decision 070), or under a Southern Resident pod, by the register's ancestry: what a
-- population's page and a pod's pool. Named for the ecotype, which it was first, and
-- unlike the view, which never had a pod to roll up to, it has the pods' rows too.
-- And a sighting filed as the population itself, whether or not it names an animal or a
-- group (salish-ho99): an iNaturalist observation of Orcinus orca rectipinnus is a report
-- of Bigg's, and a Maplify report tagged Southern Resident is one of the Southern Residents.
-- Unless its text names animals or groups and none of them is of that population: then the
-- text is believed over the filing, so "Biggs westbound" tagged Southern Resident is a report
-- of Bigg's only (decision 017).
-- UNION, not UNION ALL, as the view: the same sighting reached twice is one row.

CREATE OR REPLACE TABLE build.ecotype_occurrences AS
  WITH group_to_ecotype AS (
    SELECT g.id AS group_id, e.id AS ecotype_id
    FROM social_group g
    JOIN register.ancestor a ON a.entity_id = g.entity_id
    JOIN social_group e ON e.entity_id = a.ancestor_id AND e.kind IN ('ecotype', 'community', 'pod')
    UNION ALL
    SELECT e.id, e.id FROM social_group e WHERE e.kind IN ('ecotype', 'community', 'pod')
  ),
  individual_to_ecotype AS (
    SELECT i.id AS individual_id, e.id AS ecotype_id
    FROM individual i
    JOIN register.ancestor a ON a.entity_id = i.entity_id
    JOIN social_group e ON e.entity_id = a.ancestor_id AND e.kind IN ('ecotype', 'community', 'pod')
  ),
  -- Each entity a sighting can be filed as that is one of these groups or lies beneath one,
  -- a deprecated entity through its replacement. With the group the entity is, if it has one.
  filed_as AS (
    SELECT r.asked AS entity_id, e.id AS ecotype_id, own.id AS filed_group_id
    FROM entity_replacement r
    LEFT JOIN social_group own ON own.entity_id = r.entity_id
    JOIN (SELECT entity_id, entity_id AS ancestor_id FROM register.entities
          UNION ALL
          SELECT entity_id, ancestor_id FROM register.ancestor) a ON a.entity_id = r.entity_id
    JOIN social_group e ON e.entity_id = a.ancestor_id AND e.kind IN ('ecotype', 'community', 'pod')
  ),
  -- The populations and pods a report's text names, itself or through an animal or group
  -- beneath it, leaving out what the text says was absent and what a person has ruled out.
  named_in_text AS (
    SELECT c.occurrence_id, coalesce(gte.ecotype_id, ite.ecotype_id) AS ecotype_id
    FROM candidate c
    LEFT JOIN group_to_ecotype gte ON gte.group_id = c.social_group_id
    LEFT JOIN individual_to_ecotype ite ON ite.individual_id = c.individual_id
    WHERE c.is_present AND coalesce(gte.ecotype_id, ite.ecotype_id) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = c.occurrence_id AND (NOT s.is_present OR s.status = 'rejected')
                        AND (s.social_group_id = c.social_group_id OR s.individual_id = c.individual_id))
  ),
  -- The filed reports whose text names only animals of other populations.
  text_disagrees AS (
    SELECT o.id AS occurrence_id
    FROM occurrence o
    JOIN named_in_text n ON n.occurrence_id = o.id
    LEFT JOIN filed_as f ON f.entity_id = o.taxon_entity_id AND f.ecotype_id = n.ecotype_id
    GROUP BY o.id
    HAVING count(f.ecotype_id) = 0
  ),
  link AS (
    -- Not when a person has said whether that group, or the one it is filed as, was there:
    -- their claim is the row.
    SELECT f.ecotype_id, o.id AS occurrence_id, o.observed_at, o.location,
           true AS is_present, 'candidate' AS status, NULL::VARCHAR AS certainty
    FROM occurrence o
    JOIN filed_as f ON f.entity_id = o.taxon_entity_id
    WHERE NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = o.id AND s.social_group_id IN (f.ecotype_id, f.filed_group_id))
      AND o.id NOT IN (SELECT occurrence_id FROM text_disagrees)
    UNION
    -- A text's absent animal or group says nothing about its population (decision 109).
    SELECT gte.ecotype_id, c.occurrence_id, c.observed_at, c.location,
           true, 'candidate', c.certainty
    FROM candidate c
    JOIN group_to_ecotype gte ON gte.group_id = c.social_group_id
    WHERE c.social_group_id IS NOT NULL AND c.is_present
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = c.occurrence_id AND s.social_group_id = c.social_group_id)
    UNION
    SELECT ite.ecotype_id, c.occurrence_id, c.observed_at, c.location,
           true, 'candidate', c.certainty
    FROM candidate c
    JOIN individual_to_ecotype ite ON ite.individual_id = c.individual_id
    WHERE c.individual_id IS NOT NULL AND c.is_present
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = c.occurrence_id AND s.individual_id = c.individual_id)
    UNION
    SELECT gte.ecotype_id, a.occurrence_id, o.observed_at, o.location,
           true, 'candidate', a.certainty
    FROM acoustic_identification a
    JOIN occurrence o ON o.id = a.occurrence_id
    JOIN group_to_ecotype gte ON gte.group_id = a.social_group_id
    WHERE a.social_group_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = a.occurrence_id AND s.social_group_id = a.social_group_id)
    UNION
    SELECT ite.ecotype_id, a.occurrence_id, o.observed_at, o.location,
           true, 'candidate', a.certainty
    FROM acoustic_identification a
    JOIN occurrence o ON o.id = a.occurrence_id
    JOIN individual_to_ecotype ite ON ite.individual_id = a.individual_id
    WHERE a.individual_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM identification s
                      WHERE s.occurrence_id = a.occurrence_id AND s.individual_id = a.individual_id)
    UNION
    SELECT gte.ecotype_id, s.occurrence_id, o.observed_at, o.location, s.is_present, s.status, s.certainty
    FROM identification s
    JOIN occurrence o ON o.id = s.occurrence_id
    JOIN group_to_ecotype gte ON gte.group_id = s.social_group_id
    WHERE s.social_group_id IS NOT NULL
    UNION
    SELECT ite.ecotype_id, s.occurrence_id, o.observed_at, o.location, s.is_present, s.status, s.certainty
    FROM identification s
    JOIN occurrence o ON o.id = s.occurrence_id
    JOIN individual_to_ecotype ite ON ite.individual_id = s.individual_id
    WHERE s.individual_id IS NOT NULL
  )
  SELECT CAST(to_json({
           'status': status,
           'location': pg_lon_lat(location),
           'certainty': certainty,
           'ecotype_id': ecotype_id,
           'is_present': is_present,
           'observed_at': pg_ts(observed_at),
           'occurrence_id': occurrence_id
         }) AS VARCHAR) AS doc
  FROM link;

-- --- public.haulout_occurrences ----------------------------------------------------------
-- The pairs derive/haulout-nearby.sql found, kept within the site's radius by the distance
-- derive/haulout-distance.ts measured. Everything else a row shows is the occurrence's own,
-- so it is taken from the occurrence's document, already rendered as to_jsonb renders it.
-- The species a report resolves to groups a subspecies with its species, under the name the
-- register gives the species, as the rest of the site does, or iNaturalist's where the
-- register has none; a report filed at genus or family rank keeps its own name. The register
-- gives a genus of one species, such as Steller sea lions', that species' name, so its reports
-- group with the species' (salish-4pr.7).

CREATE OR REPLACE TABLE build.haulout_occurrences AS
  -- Each kept report's fields taken out of its document in one parse, as a list in the
  -- order the paths are named. Taken one `->` at a time instead, DuckDB runs a 128 MB
  -- budget out on these two thousand rows.
  WITH kept AS (
    SELECT d.haulout_id, d.distance_m, o.id AS occurrence_id,
           json_extract(o.doc, ['$.url', '$.body', '$.taxon', '$.photos', '$.accuracy', '$.location',
                                '$.observer', '$.attribution', '$.observed_at', '$.confirmation', '$.provider_slug']) AS f
    FROM memory.haulout_distance d
    JOIN build.occurrences o ON o.id = d.occurrence_id
    WHERE d.distance_m <= d.radius_m
  )
  SELECT CAST(to_json({
           'url': f[1],
           'body': f[2],
           'taxon': f[3],
           'photos': f[4],
           -- A Maplify report's accuracy is our estimate, by who placed its point and where it is,
           -- not one the report states, so a haul-out page reads it as none stated (decision 124, salish-quqf.1).
           'accuracy': CASE WHEN f[11] = '"maplify"' THEN NULL ELSE f[5] END,
           'location': f[6],
           'observer': f[7],
           'distance_m': distance_m,
           'haulout_id': haulout_id,
           'attribution': f[8],
           'observed_at': f[9],
           'confirmation': f[10],
           'species_name': coalesce(reg.common_name, sp.vernacular_name, sp.scientific_name,
                                    f[3]->>'vernacular_name', f[3]->>'scientific_name'),
           'occurrence_id': occurrence_id
         }) AS VARCHAR) AS doc
  FROM kept
  LEFT JOIN source_inaturalist_taxa sp ON sp.id = CAST(f[3]->>'species_id' AS INTEGER)
  LEFT JOIN inaturalist_taxon_name reg ON reg.inat_taxon_id = CAST(f[3]->>'species_id' AS INTEGER);
