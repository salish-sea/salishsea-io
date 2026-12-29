-- The Darwin Core archive's relations, derived in the build (decision 061, salish-xv35.9):
-- ported from Postgres's dwc views, written as tables into an `archive` catalog under the
-- names scripts/dwca/build.ts reads. Each names the Postgres object it was ported from.
-- derive-occurrences.test.ts checks them row for row against the fixture's expected rows
-- (fixtures/twins/), which began as Postgres's answers and now record what this should
-- derive, so a change to what it derives changes them too, as a reviewed edit.
--
-- Run by scripts/read-path/dwca.ts after derive/sources.sql, derive/shared.sql,
-- derive/inaturalist-names.sql and derive/lookups.sql, and after
-- memory.maplify_entity is written, as for derive/occurrences.sql. The archive's
-- publication date is the variable pub_date.

ATTACH ':memory:' AS archive;
CREATE SCHEMA archive.dwc;
CREATE SCHEMA archive.maplify;
CREATE SCHEMA archive.public;

-- --- How Postgres renders a jsonb as text --------------------------------------------------
-- Keys shorter first, then bytewise; ", " between members and ": " after a key. Each entry
-- is a member already rendered, NULL to leave it out (jsonb_strip_nulls); no members at all
-- is NULL, as NULLIF(…, '{}') makes it.
CREATE OR REPLACE TEMP MACRO pg_jsonb_member(k, v) AS
  CASE WHEN v IS NULL THEN NULL ELSE CAST(to_json(k) AS VARCHAR) || ': ' || CAST(to_json(v) AS VARCHAR) END;
CREATE OR REPLACE TEMP MACRO pg_jsonb_list_member(k, l) AS
  CASE WHEN l IS NULL THEN NULL
       ELSE CAST(to_json(k) AS VARCHAR) || ': ['
            || array_to_string(list_transform(l, lambda x: CAST(to_json(x) AS VARCHAR)), ', ') || ']' END;
CREATE OR REPLACE TEMP MACRO pg_jsonb_object(members) AS
  CASE WHEN len(list_filter(members, lambda m: m IS NOT NULL)) = 0 THEN NULL
       ELSE '{' || array_to_string(list_filter(members, lambda m: m IS NOT NULL), ', ') || '}' END;

-- --- dwc.taxa_classification ---------------------------------------------------------------
-- iNaturalist's own ancestry, resolving retired taxa on the way up, as the fallback; the
-- register's lineage, reached through the species, preferred below kingdom.
CREATE OR REPLACE TEMP VIEW dwc_taxa_classification AS
  WITH RECURSIVE ancestors AS (
    SELECT t_recorded.id AS leaf_id, t.id AS ancestor_id, t.parent_id, t.rank,
           t.scientific_name, 0 AS depth
    FROM source_inaturalist_taxa t_recorded
    JOIN source_inaturalist_taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
    UNION ALL
    SELECT a.leaf_id, p.id, p.parent_id, p.rank, p.scientific_name, a.depth + 1
    FROM ancestors a
    JOIN source_inaturalist_taxa p_recorded ON p_recorded.id = a.parent_id
    JOIN source_inaturalist_taxa p ON p.id = coalesce(p_recorded.current_taxon_id, p_recorded.id)
    WHERE a.depth < 50
  ), inat AS (
    SELECT leaf_id AS taxon_id,
           max(CASE WHEN rank = 'kingdom' THEN scientific_name END) AS kingdom,
           max(CASE WHEN rank = 'phylum'  THEN scientific_name END) AS phylum,
           max(CASE WHEN rank = 'class'   THEN scientific_name END) AS class,
           max(CASE WHEN rank = 'order'   THEN scientific_name END) AS order_,
           max(CASE WHEN rank = 'family'  THEN scientific_name END) AS family,
           max(CASE WHEN rank = 'genus'   THEN scientific_name END) AS genus
    FROM ancestors GROUP BY leaf_id
  ), reg AS (
    SELECT t.id AS taxon_id, c.phylum, c.class, c."order" AS order_, c.family, c.genus
    FROM taxa t
    JOIN inaturalist_taxon_name x ON x.inat_taxon_id = coalesce(t.species_id, coalesce(t.current_taxon_id, t.id))
    JOIN register.classification c ON c.entity_id = x.entity_id
  )
  SELECT t_recorded.id AS taxon_id,
         t.rank AS taxon_rank,
         t.scientific_name,
         p.kingdom,
         coalesce(r.phylum, p.phylum) AS phylum,
         coalesce(r.class, p.class) AS class,
         coalesce(r.order_, p.order_) AS order_,
         coalesce(r.family, p.family) AS family,
         CASE WHEN t.rank IN ('genus', 'genushybrid', 'subgenus', 'species', 'complex', 'section',
                              'subsection', 'hybrid', 'subspecies', 'variety', 'form', 'infrahybrid')
              THEN coalesce(r.genus, p.genus) END AS genus
  FROM source_inaturalist_taxa t_recorded
  JOIN source_inaturalist_taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
  JOIN inat p ON p.taxon_id = t_recorded.id
  LEFT JOIN reg r ON r.taxon_id = t_recorded.id;

-- --- Maplify's sightings as Postgres stored them -------------------------------------------
-- Postgres's ingest kept only what is in the map's scope, with its entity and collection
-- resolved; the mirror keeps everything Maplify returned, so the same rules apply here
-- (memory.maplify_entity, maplify_collection, memory.maplify_out_of_scope).
CREATE OR REPLACE TABLE archive.maplify.sightings AS
  SELECT s.id, s.name, s.scientific_name, s.location_lon, s.location_lat, s.number_sighted,
         s.created_at, s.comments, s.is_test, s.trusted, s.source,
         me.entity_id, mc.collection_id
  FROM source_maplify_sightings s
  LEFT JOIN memory.maplify_entity me
    ON me.name IS NOT DISTINCT FROM s.name AND me.scientific_name = s.scientific_name
  LEFT JOIN maplify_collection mc ON mc.source = s.source AND mc.id = s.id
  WHERE NOT EXISTS (SELECT 1 FROM memory.maplify_out_of_scope o WHERE o.source = s.source AND o.id = s.id);

CREATE OR REPLACE TABLE archive.public.observations AS SELECT * FROM public.observations;
CREATE OR REPLACE TABLE archive.public.collections AS SELECT * FROM public.collections;
CREATE OR REPLACE TABLE archive.public.organizations AS SELECT * FROM public.organizations;

-- Each record's locality: the water region its point is in, as the occurrences step named
-- it (decision 099; place in build.occurrences), from the basemap's government data (rights
-- policy §7.4, D-25). A native occurrence's id there is its bare uuid. Never the landmark,
-- whose names are partly OpenStreetMap's (decision 100). And what its text says, as the
-- occurrences step read it (decision 105): the codes it names as present, and for a
-- Maplify report the direction, so the archive and the map never disagree on either.
CREATE OR REPLACE TEMP VIEW occurrence_locality AS
  SELECT id, json_extract_string(doc, '$.place') AS locality,
         identifiers, json_extract_string(doc, '$.direction') AS direction,
         -- A Maplify record's uncertainty is the occurrence's, as the occurrences step derived
         -- it from who placed the point and where it is, with the case that gave it
         -- (uncertainty-floor.ts, decision 124): the archive does not apply the rule again.
         CAST(json_extract(doc, '$.accuracy') AS INTEGER) AS accuracy, accuracy_basis,
         -- where the animals are, as the occurrences step placed them seaward of a point on shore
         -- (salish-quqf.12), and the point that was reported, the observer's: both null for a record
         -- the step did not move
         CASE WHEN accuracy_basis IN ('near-shore-seaward', 'no-collection-seaward')
              THEN CAST(json_extract(doc, '$.location.lat') AS DOUBLE) END AS placed_lat,
         CASE WHEN accuracy_basis IN ('near-shore-seaward', 'no-collection-seaward')
              THEN CAST(json_extract(doc, '$.location.lon') AS DOUBLE) END AS placed_lon,
         CASE WHEN accuracy_basis IN ('near-shore-seaward', 'no-collection-seaward')
              THEN CAST(json_extract(doc, '$.observed_from.lat') AS DOUBLE) END AS reported_lat,
         CASE WHEN accuracy_basis IN ('near-shore-seaward', 'no-collection-seaward')
              THEN CAST(json_extract(doc, '$.observed_from.lon') AS DOUBLE) END AS reported_lon,
         -- how far the animals were placed from the reported point, to the 100 m, since the rule places
         -- them 400 to 1,100 m out and the remarks must not say a distance that is not true
         CASE WHEN accuracy_basis IN ('near-shore-seaward', 'no-collection-seaward')
              THEN CAST(round(2 * 6371008.8 * asin(sqrt(
                     pow(sin(radians(CAST(json_extract(doc, '$.location.lat') AS DOUBLE) - CAST(json_extract(doc, '$.observed_from.lat') AS DOUBLE)) / 2), 2)
                     + cos(radians(CAST(json_extract(doc, '$.observed_from.lat') AS DOUBLE))) * cos(radians(CAST(json_extract(doc, '$.location.lat') AS DOUBLE)))
                       * pow(sin(radians(CAST(json_extract(doc, '$.location.lon') AS DOUBLE) - CAST(json_extract(doc, '$.observed_from.lon') AS DOUBLE)) / 2), 2))) / 100) * 100 AS INTEGER) END AS placed_m
  FROM build.occurrences;

-- --- dwc._native_occurrences --------------------------------------------------------------
CREATE OR REPLACE TEMP VIEW dwc_native_occurrences AS
  SELECT 'salishsea:' || CAST(o.id AS VARCHAR) AS "occurrenceID",
         'HumanObservation' AS "basisOfRecord",
         strftime(timezone('UTC', o.observed_at), '%Y-%m-%dT%H:%M:%SZ') AS "eventDate",
         tc.scientific_name AS "scientificName",
         tc.taxon_rank AS "taxonRank",
         tc.kingdom, tc.phylum, tc.class, tc.order_ AS "order", tc.family, tc.genus,
         -- six decimal places, about 10 cm: GBIF rounds finer positions and flags them (salish-aglv)
         round(o.subject_location_lat, 6) AS "decimalLatitude",
         round(o.subject_location_lon, 6) AS "decimalLongitude",
         'WGS84' AS "geodeticDatum",
         nullif(o.accuracy, 0) AS "coordinateUncertaintyInMeters",
         CAST(o.count AS INTEGER) AS "individualCount",
         'present' AS "occurrenceStatus",
         nullif(trim(regexp_replace(o.body, '<[^>]+>', '', 'g')), '') AS "occurrenceRemarks",
         c.name AS "recordedBy",
         'SalishSea' AS "institutionCode",
         'SalishSea.io' AS "rightsHolder",
         'SalishSea.io — ' || c_coll.name AS "datasetName",
         'https://w3id.org/salish-sea/datasets/occurrences-v1' AS "datasetID",
         -- the terms of use the contributor agreed to (decision 086, #739)
         'https://creativecommons.org/licenses/by/4.0/legalcode' AS license,
         pg_jsonb_object([
           pg_jsonb_member('travelDirection', o.direction),
           pg_jsonb_list_member('unvalidatedIdentifiers', nullif(loc.identifiers, []))
         ]) AS "dynamicProperties",
         CAST(NULL AS VARCHAR) AS "informationWithheld",
         c.orcid AS "recordedByID",
         loc.locality AS "locality",
         -- a native record's value is stated by its author, so there is no estimate of ours to
         -- explain (decision 124, salish-quqf.1)
         CAST(NULL AS VARCHAR) AS "georeferenceProtocol",
         CAST(NULL AS VARCHAR) AS "georeferenceRemarks",
         CAST(NULL AS VARCHAR) AS "verbatimLatitude",
         CAST(NULL AS VARCHAR) AS "verbatimLongitude",
         CAST(NULL AS VARCHAR) AS "verbatimCoordinateSystem",
         CAST(NULL AS VARCHAR) AS "verbatimSRS",
         CAST(NULL AS VARCHAR) AS "georeferencedBy"
  FROM public.observations o
  LEFT JOIN occurrence_locality loc ON loc.id = CAST(o.id AS VARCHAR)
  JOIN public.contributors c ON c.id = o.contributor_id
  JOIN inaturalist_taxon xw ON xw.entity_id = o.entity_id
  JOIN dwc_taxa_classification tc ON tc.taxon_id = xw.inaturalist_taxon_id
  JOIN public.collections c_coll ON c_coll.id = o.collection_id
  -- published beyond the site only once its contributor has agreed to the terms (#739)
  WHERE c.terms_version >= 1;

-- --- dwc._maplify_occurrences -------------------------------------------------------------
-- recordedBy: the observer in the parenthetical of the comments' first <br> segment,
-- '[Collection] text (Observer Name)'. Postgres takes a regular expression's greediness
-- from its first quantifier, so its `.+?` behaves greedily here and the match is the LAST
-- parenthetical in the segment; RE2 needs `.+` to say the same. Postgres's `.` also
-- matches a newline, and a segment before the first '<br>' can hold several lines, so RE2
-- needs (?s) as well.
CREATE OR REPLACE TEMP MACRO maplify_recorded_by(comments) AS (
  WITH first_line AS (SELECT split_part(comments, '<br>', 1) AS line),
       hit AS (SELECT CASE WHEN regexp_matches(line, '(?s)^\[[^\]]+\]\s+.+\(([^()]+)\)')
                           THEN regexp_extract(line, '(?s)^\[[^\]]+\]\s+.+\(([^()]+)\)', 1) END AS who
               FROM first_line)
  SELECT CASE WHEN regexp_matches(who, '[,]') OR regexp_matches(who, '^IDs?\s') THEN NULL ELSE who END
  FROM hit
);

CREATE OR REPLACE TEMP VIEW dwc_maplify_occurrences AS
  SELECT 'maplify:' || s.source || ':' || CAST(s.id AS VARCHAR) AS "occurrenceID",
         'HumanObservation' AS "basisOfRecord",
         -- The time the entry form held when the report was saved, to the second, in UTC as for
         -- native records: created_at is a UTC time without a zone. It is the reporter's or
         -- transcriber's stated time of the sighting, so it can be approximate (staff round it);
         -- the provenance doc says so (rights policy ALIGN-05, amended 2026-11-29, salish-5ds0,
         -- and 2026-12-01, salish-8g4w). A time the report's text states is to replace it (salish-w0cw).
         strftime(s.created_at, '%Y-%m-%dT%H:%M:%SZ') AS "eventDate",
         tc.scientific_name AS "scientificName",
         tc.taxon_rank AS "taxonRank",
         tc.kingdom, tc.phylum, tc.class, tc.order_ AS "order", tc.family, tc.genus,
         -- six decimal places, as for native records above. Where the occurrences step placed the
         -- animals seaward of a point on shore (salish-quqf.12), that placed position; the point the
         -- reporter gave is then in verbatimLatitude and verbatimLongitude, below.
         round(coalesce(loc.placed_lat, s.location_lat), 6) AS "decimalLatitude",
         round(coalesce(loc.placed_lon, s.location_lon), 6) AS "decimalLongitude",
         'WGS84' AS "geodeticDatum",
         -- SalishSea.io's estimate, the occurrence's own `accuracy` (never zero), by who placed
         -- the point and where it is, for every Maplify record
         -- (decision 124, salish-quqf.10; data/README.md says how it was chosen)
         nullif(loc.accuracy, 0) AS "coordinateUncertaintyInMeters",
         s.number_sighted AS "individualCount",
         'present' AS "occurrenceStatus",
         nullif(trim(regexp_replace(s.comments, '<[^>]+>', '', 'g')), '') AS "occurrenceRemarks",
         maplify_recorded_by(s.comments) AS "recordedBy",
         'SalishSea' AS "institutionCode",
         'SalishSea.io' AS "rightsHolder",
         'SalishSea.io — ' || coalesce(c_coll.name, 'Whale Alert (Global)') AS "datasetName",
         'https://w3id.org/salish-sea/datasets/occurrences-v1' AS "datasetID",
         'https://creativecommons.org/licenses/by/4.0/legalcode' AS license,
         pg_jsonb_object([
           pg_jsonb_member('aggregatorChain', 'Whale Alert / Maplify (WASEAK) > ' || coalesce(c_coll.name, 'Whale Alert (Global)')),
           pg_jsonb_member('travelDirection', loc.direction),
           pg_jsonb_member('aggregatorSource', coalesce(c_coll.name, 'Whale Alert (Global)')),
           pg_jsonb_list_member('unvalidatedIdentifiers', nullif(loc.identifiers, []))
         ]) AS "dynamicProperties",
         CAST(NULL AS VARCHAR) AS "informationWithheld",
         CAST(NULL AS VARCHAR) AS "recordedByID",
         loc.locality AS "locality",
         -- said only where there is an uncertainty to explain; no forecast here, and no number,
         -- which is the value beside it and would go stale if this text repeated it
         CASE WHEN loc.placed_lat IS NOT NULL
              THEN 'The position was placed by SalishSea.io, about ' || CAST(loc.placed_m AS VARCHAR) || ' m seaward of the point the reporter gave. Neither was measured to the animals.'
              WHEN loc.accuracy > 0
              THEN 'The position is as the reporter or the reporting organization''s staff gave it, and was not measured to the animals.' END AS "georeferenceProtocol",
         CASE WHEN loc.accuracy > 0
              THEN 'coordinateUncertaintyInMeters is SalishSea.io''s estimate, not a value the reporter or Maplify stated: the radius we expect to hold the animals nine times in ten, '
                   || CASE loc.accuracy_basis
                        WHEN 'staff' THEN 'for a point ' || c_coll.name || '''s staff placed.'
                        WHEN 'near-shore-seaward' THEN 'for the position given here, which is about ' || CAST(loc.placed_m AS VARCHAR) || ' m seaward of a point from a reporter''s phone on or near the shore. That point is likely the observer''s position, and is in verbatimLatitude and verbatimLongitude.'
                        WHEN 'near-shore' THEN 'for a point from a reporter''s phone on or near the shore, which is likely the observer''s position.'
                        WHEN 'open-water' THEN 'for a point from a reporter''s phone well out on the water.'
                        WHEN 'position-unknown' THEN 'for a point from a reporter''s phone whose distance from the shore we could not tell.'
                        WHEN 'no-collection-seaward' THEN 'for the position given here, which is about ' || CAST(loc.placed_m AS VARCHAR) || ' m seaward of the point of a report that names no collection. We treat that point as we do one from a reporter''s phone: on or near the shore, it is likely the observer''s position, and it is in verbatimLatitude and verbatimLongitude.'
                        WHEN 'no-collection' THEN 'for a report that names no collection, so we treat its point as we do one from a reporter''s phone.' END
              END AS "georeferenceRemarks",
         -- the point the reporter gave, as text, only where the position above is placed seaward of it
         CAST(round(loc.reported_lat, 6) AS VARCHAR) AS "verbatimLatitude",
         CAST(round(loc.reported_lon, 6) AS VARCHAR) AS "verbatimLongitude",
         -- how the verbatim values are written, and who placed the position, only for a record placed seaward
         CASE WHEN loc.placed_lat IS NOT NULL THEN 'decimal degrees' END AS "verbatimCoordinateSystem",
         CASE WHEN loc.placed_lat IS NOT NULL THEN 'WGS84' END AS "verbatimSRS",
         CASE WHEN loc.placed_lat IS NOT NULL THEN 'SalishSea.io' END AS "georeferencedBy"
  FROM archive.maplify.sightings s
  LEFT JOIN occurrence_locality loc ON loc.id = 'maplify:' || s.source || ':' || CAST(s.id AS VARCHAR)
  JOIN inaturalist_taxon xw ON xw.entity_id = s.entity_id
  JOIN dwc_taxa_classification tc ON tc.taxon_id = xw.inaturalist_taxon_id
  LEFT JOIN public.collections c_coll ON c_coll.id = s.collection_id
  WHERE NOT s.is_test AND s.number_sighted BETWEEN 1 AND 1000 AND s.source <> 'rwsas' AND s.trusted;

-- dwc.occurrences: the union, in a fixed order so the archive is the same bytes for the
-- same data (Postgres left it to the plan).
CREATE OR REPLACE TABLE archive.dwc.occurrences AS
  SELECT * FROM (SELECT * FROM dwc_native_occurrences UNION ALL SELECT * FROM dwc_maplify_occurrences)
  ORDER BY "occurrenceID";

-- --- dwc.multimedia -----------------------------------------------------------------------
CREATE OR REPLACE TABLE archive.dwc.multimedia AS
  SELECT 'salishsea:' || CAST(op.observation_id AS VARCHAR) AS "coreId",
         'StillImage' AS "type",
         op.href AS "identifier",
         CASE op.license_code
           WHEN 'cc0'         THEN 'https://creativecommons.org/publicdomain/zero/1.0/legalcode'
           WHEN 'cc-by'       THEN 'https://creativecommons.org/licenses/by/4.0/legalcode'
           WHEN 'cc-by-nc'    THEN 'https://creativecommons.org/licenses/by-nc/4.0/legalcode'
           WHEN 'cc-by-sa'    THEN 'https://creativecommons.org/licenses/by-sa/4.0/legalcode'
           WHEN 'cc-by-nd'    THEN 'https://creativecommons.org/licenses/by-nd/4.0/legalcode'
           WHEN 'cc-by-nc-sa' THEN 'https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode'
           WHEN 'cc-by-nc-nd' THEN 'https://creativecommons.org/licenses/by-nc-nd/4.0/legalcode'
         END AS "license",
         c.name AS "rightsHolder",
         c.name AS "creator"
  FROM public.observation_photos op
  JOIN public.observations o ON o.id = op.observation_id
  JOIN public.contributors c ON c.id = o.contributor_id
  WHERE op.license_code IS NOT NULL AND op.license_code <> 'none'
    -- only the photos of records the archive holds: none of a contributor who hasn't
    -- agreed to the terms (#739), nor of a record dropped for its taxon or collection
    AND EXISTS (SELECT 1 FROM dwc_native_occurrences n WHERE n."occurrenceID" = 'salishsea:' || CAST(o.id AS VARCHAR))
  ORDER BY op.observation_id, op.seq;

-- --- dwc.export_coverage ------------------------------------------------------------------
CREATE OR REPLACE TABLE archive.dwc.export_coverage AS
  WITH native AS (
    SELECT count(*) AS source_rows,
           count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.contributors c WHERE c.id = o.contributor_id)) AS no_contributor,
           count(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM dwc_taxa_classification tc
             WHERE tc.taxon_id = (SELECT xw.inaturalist_taxon_id FROM inaturalist_taxon xw WHERE xw.entity_id = o.entity_id))) AS no_taxon,
           count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.collections cc WHERE cc.id = o.collection_id)) AS no_collection,
           -- withheld rather than dropped: the contributor hasn't agreed to the terms (#739)
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.contributors c
                                          WHERE c.id = o.contributor_id AND coalesce(c.terms_version, 0) < 1)) AS no_agreement
    FROM public.observations o
  ), maplify AS (
    SELECT count(*) AS source_rows,
           count(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM dwc_taxa_classification tc
             WHERE tc.taxon_id = (SELECT xw.inaturalist_taxon_id FROM inaturalist_taxon xw WHERE xw.entity_id = s.entity_id))) AS no_taxon
    FROM archive.maplify.sightings s
    WHERE NOT s.is_test AND s.number_sighted BETWEEN 1 AND 1000 AND s.source <> 'rwsas' AND s.trusted
  )
  SELECT 'native' AS branch, source_rows, (SELECT count(*) FROM dwc_native_occurrences) AS exported_rows,
         no_contributor, no_taxon, no_collection, no_agreement
  FROM native
  UNION ALL
  SELECT 'maplify', source_rows, (SELECT count(*) FROM dwc_maplify_occurrences),
         CAST(NULL AS BIGINT), no_taxon, CAST(NULL AS BIGINT), CAST(NULL AS BIGINT)
  FROM maplify;

-- --- dwc.datasets -------------------------------------------------------------------------
-- The one row (decision 027's text), dated by the build rather than CURRENT_DATE.
-- dataset_id is the dataset's w3id.org address, which redirects to its page at
-- https://salishsea.io/datasets/occurrences-v1 (decision 104).
CREATE OR REPLACE TABLE archive.dwc.datasets AS
  SELECT 'https://w3id.org/salish-sea/datasets/occurrences-v1' AS dataset_id,
         CAST(NULL AS VARCHAR) AS parent_dataset_id,
         'SalishSea.io Marine Mammal Occurrences (v1.3)' AS title,
         'Native and Maplify/Whale Alert marine mammal sighting records from the Salish Sea region. Authored from observation tables in the SalishSea.io database, expressed as DarwinCore-aligned columns. In practice the archive is overwhelmingly cetacean; see the taxonomic coverage statement for why.' AS abstract,
         CAST(getvariable('pub_date') AS VARCHAR) AS pub_date,
         'en' AS language,
         -- every record is CC BY 4.0: ours under the terms of use (#739), Maplify's through Acartia
         'https://creativecommons.org/licenses/by/4.0/legalcode' AS intellectual_rights,
         'SalishSea.io' AS creator_name,
         'rainhead@gmail.com' AS creator_email,
         'originator' AS creator_role,
         'SalishSea.io' AS metadata_provider_name,
         'rainhead@gmail.com' AS metadata_provider_email,
         'Peter Abrahamsen' AS contact_name,
         'rainhead@gmail.com' AS contact_email,
         'pointOfContact' AS contact_role,
         CAST(NULL AS VARCHAR) AS geographic_coverage,
         CAST(NULL AS VARCHAR) AS temporal_coverage,
         'Salish Sea marine mammals, following the remit of the PSEMP Marine Mammal Working Group: Cetacea (whales, dolphins, porpoises), Pinnipedia (seals and sea lions), and Lutrinae (otters). The realized archive is overwhelmingly cetacean. Records sourced from iNaturalist and HappyWhale are excluded from this export because those platforms publish to GBIF themselves and re-export would duplicate them; they carry nearly all of the pinniped and otter observations SalishSea.io holds. Consumers seeking Salish Sea pinniped or otter records should consult those publishers directly.' AS taxonomic_coverage,
         CAST(NULL AS VARCHAR) AS methods;
