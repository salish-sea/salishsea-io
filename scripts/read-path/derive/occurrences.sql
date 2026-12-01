-- The occurrences, derived in the build (decision 061, salish-xv35.2): ported from the
-- five per-source views behind Postgres's derived.occurrences
-- (supabase/migrations/20260928120000_occurrences_stored.sql@6898775), and from the
-- register functions and views they call, reading the snapshot's typed copies of the same
-- tables. Each piece below names the Postgres object it was ported from.
--
-- derive-occurrences.test.ts checks the result row for row against the fixture's expected
-- occurrences (fixtures/twins/), which began as Postgres's answers and now record what the
-- build should derive, so a change to what this derives changes them too, as a reviewed
-- edit.
--
-- Run by derive-occurrences.ts, which first sets TimeZone to UTC, loads ICU (text sorts
-- as Postgres's en-US ICU collation does: COLLATE en_us — verified on production
-- 2026-10-04, pg_database says datlocprovider 'i', datcollate en_US.UTF-8, so a tie
-- like 'J pod' before 'J27' orders the same on both sides; salish-xv35.20), runs
-- derive/shared.sql and
-- derive/lookups.sql (the register's and iNaturalist's lookups, and Maplify's collection
-- rule, which the Darwin Core export reads too), writes
-- memory.maplify_entity (each Maplify name pair's register entity, and with it
-- memory.maplify_out_of_scope, derive/maplify-entities.ts) and
-- memory.inaturalist_out_of_scope (derive/inaturalist-scope.ts). What a sighting's text
-- says, which Postgres read with two regular expressions, is read in node by
-- src/sighting-text.ts, the module the browser runs, into memory.reading
-- (derive/readings.ts), and joined here (decision 105); reading_direction and
-- reading_identifiers, in the shared part below, take a view's columns from it, in place of
-- Postgres's regular expressions.

-- --- The five sources --------------------------------------------------------------------
-- Each the same columns as public.occurrences, in its order; the document is built from
-- them at the end. The `-- arm: <source>` and `-- shared` lines are read by
-- derive-occurrences.ts, which runs the shared part first and then only the arms it
-- re-derives (Stelis ADR 0015): a view binds the tables it names when it is CREATEd, so
-- an arm's view is created after the memory tables its arm resolves into, and not at all
-- for an arm left as it was. `location` is never NULL: Postgres builds it as ROW(st_x, st_y), which
-- is a composite of NULLs, not a NULL, when the geography is missing. Its doubles are
-- exact here; the document rounds them (pg_lon_lat).

-- arm: maplify
-- derived.maplify_occurrences. Its entity and collection are resolved here, not read from
-- the mirror: the entity by the ingest's own resolveEntity, run first over each distinct
-- (name, scientific name) pair into memory.maplify_entity (derive/maplify-entities.ts),
-- and the collection by maplify_collection (derive/lookups.sql).
CREATE OR REPLACE TEMP VIEW maplify_occurrences AS
  SELECT 'maplify:' || s.source || ':' || s.id AS id,
         CAST(NULL AS VARCHAR) AS url,
         s.usernm || ' on ' || s.source AS attribution,
         s.comments AS body,
         CASE WHEN s.number_sighted >= 1 AND s.number_sighted <= 1000 THEN s.number_sighted END AS count,
         reading_direction(r.direction) AS direction,
         {'lat': s.location_lat, 'lon': s.location_lon} AS location,
         -- Maplify and the reporter state none. Ours comes in beside the row, from who placed
         -- the point (`maplify_placement` below) and where it is (derive-occurrences.ts,
         -- uncertainty-floor.ts, salish-quqf.10); it is occurrence_doc's last argument, and
         -- the map draws no ring for it (decision 077's rule is by provider).
         CAST(NULL AS INTEGER) AS accuracy,
         col.maplify_placement AS maplify_placement,
         -- a cetacean by iNaturalist's taxonomy, as the iNaturalist arm decides it: only these are
         -- placed seaward of a point on shore (derive-occurrences.ts, seaward.ts)
         coalesce(t.id IN (SELECT id FROM memory.main.cetacean_taxon), false) AS cetacean,
         CASE WHEN s.photo_url IS NOT NULL
              THEN [{'src': s.photo_url, 'thumb': CAST(NULL AS VARCHAR), 'license': CAST(NULL AS VARCHAR),
                     'mimetype': CAST(NULL AS VARCHAR), 'attribution': CAST(NULL AS VARCHAR)}]
              ELSE [] END AS photos,
         timezone('UTC', s.created_at) AS observed_at,
         CAST(NULL AS STRUCT(lat DOUBLE, lon DOUBLE)) AS observed_from,
         {'entity_id': me.entity_id,
          'species_id': t.species_id,
          'scientific_name': coalesce(t.scientific_name, s.scientific_name),
          'vernacular_name': coalesce(cn.name, t.vernacular_name)} AS taxon,
         reading_identifiers(r.claims) AS identifiers,
         CAST(NULL AS INTEGER) AS contributor_id,
         CAST(NULL AS VARCHAR) AS observer,
         col.name AS collection,
         s.source_url,
         org.name AS organization,
         org.url AS organization_url,
         prov.name AS provider,
         prov.slug AS provider_slug,
         CAST(NULL AS TIMESTAMPTZ) AS observed_until,
         CAST(NULL AS VARCHAR) AS certainty,
         -- Maplify's trusted flag read as an input to ours, as 008 allows (decision 080)
         CASE WHEN s.trusted THEN 'confirmed' ELSE 'unconfirmed' END AS confirmation,
         CAST(NULL AS BIGINT) AS disagreements,
         CAST(NULL AS VARCHAR) AS vitality,
         -- only an iNaturalist observation has comments and identifications to show (decision 107)
         CAST([] AS STRUCT(kind VARCHAR, id BIGINT, "at" VARCHAR, author VARCHAR, by_observer BOOLEAN, taxon VARCHAR, body VARCHAR)[]) AS activity,
         CAST([] AS STRUCT(taxon VARCHAR, people BIGINT)[]) AS identified_as,
         -- what the text says the animals were doing, and which part of a spread group the
         -- position is (decision 116)
         coalesce(r.behaviour, []) AS behaviour,
         r.group_part AS group_part,
         reading_absent(r.claims) AS absent,
         report_claims(r.claims) AS claims
  FROM source_maplify_sightings s
  LEFT JOIN memory.reading r ON r.id = 'maplify:' || s.source || ':' || s.id
  LEFT JOIN memory.maplify_entity me
    ON me.name IS NOT DISTINCT FROM s.name AND me.scientific_name = s.scientific_name
  LEFT JOIN maplify_collection mc ON mc.source = s.source AND mc.id = s.id
  LEFT JOIN inaturalist_taxon xw ON xw.entity_id = me.entity_id
  LEFT JOIN taxa t_recorded ON t_recorded.id = xw.inaturalist_taxon_id
  LEFT JOIN taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
  LEFT JOIN entity_common_name cn ON cn.entity_id = me.entity_id
  LEFT JOIN public.providers prov ON prov.id = s.provider_id
  LEFT JOIN public.collections col ON col.id = mc.collection_id
  LEFT JOIN public.organizations org ON org.id = col.organization_id
  WHERE NOT s.is_test AND me.entity_id IS NOT NULL
    -- Out of the map's scope by the ingest's isIngestable, decided in the build because
    -- the mirror keeps all Maplify returned (salish-xv35.7). Against Postgres's store,
    -- which the ingest already filtered, nothing is: 0 of 28,611 on 2026-10-02.
    AND NOT EXISTS (SELECT 1 FROM memory.maplify_out_of_scope o WHERE o.source = s.source AND o.id = s.id);

-- arm: inaturalist
-- Whether people other than the observer agree with what an observation is shown as
-- (decision 080): not a twin, since Postgres never decided it. The taxon shown is the
-- species, or the taxon itself when it is above species. Only other people's current
-- identifications vote; the observer's is the claim being checked. One of the taxon shown,
-- or of a taxon within it, agrees; one of a taxon above it, such as "toothed whales", says
-- nothing; one anywhere else disagrees. Confirmed when someone agrees and at least two
-- thirds of the votes that take a side agree, so three to one is settled; disputed when
-- someone disagrees and it isn't; otherwise unconfirmed. How many disagreed is kept
-- either way, since a confirmed sighting someone disagreed with is still worth saying so
-- about. A taxon the mirror doesn't hold can't be placed, so says nothing; the ingest
-- fetches every taxon an identification names (danglingTaxonIds), so that lasts a run at
-- most.
-- Written to a table once, so the INSERT below holds only the photos' joins.
CREATE OR REPLACE TABLE memory.main.inaturalist_confirmation AS
  WITH RECURSIVE lineage(taxon_id, ancestor_id) AS (
    -- each taxon with itself and everything above it
    SELECT id, id FROM source_inaturalist_taxa
    UNION
    SELECT l.taxon_id, p.parent_id
    FROM lineage l JOIN source_inaturalist_taxa p ON p.id = l.ancestor_id
    WHERE p.parent_id IS NOT NULL
  ),
  shown AS (
    SELECT o.id, coalesce(t.species_id, t.id) AS taxon_id
    FROM source_inaturalist_observations o
    JOIN taxa t_recorded ON o.taxon_id = t_recorded.id
    JOIN taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
  ),
  claim AS (
    SELECT s.id,
           within.taxon_id IS NOT NULL AS agrees,
           named.id IS NOT NULL AND within.taxon_id IS NULL AND above.taxon_id IS NULL AS disagrees
    FROM shown s
    JOIN source_inaturalist_identifications i ON i.observation_id = s.id AND NOT i.own_observation
    LEFT JOIN source_inaturalist_taxa recorded ON recorded.id = i.taxon_id
    LEFT JOIN source_inaturalist_taxa named ON named.id = coalesce(recorded.current_taxon_id, recorded.id)
    LEFT JOIN lineage within ON within.taxon_id = named.id AND within.ancestor_id = s.taxon_id
    LEFT JOIN lineage above ON above.taxon_id = s.taxon_id AND above.ancestor_id = named.id
  )
  SELECT id,
         CASE WHEN agreeing > 0 AND 3 * agreeing >= 2 * (agreeing + disagreements) THEN 'confirmed'
              WHEN disagreements > 0 THEN 'disputed'
              ELSE 'unconfirmed' END AS confirmation,
         disagreements
  FROM (SELECT id, count_if(agrees) AS agreeing, count_if(disagrees) AS disagreements
        FROM claim GROUP BY id);

-- Whether the animal was alive, from iNaturalist's "Alive or Dead" annotation (attribute
-- 17: Alive 18, Dead 19, Cannot Be Determined 20; salish-1y8), read as iNaturalist reads
-- it: an annotation counts unless its votes' net score is negative. The one with the
-- highest score says; two counting annotations that disagree at the same score leave it
-- undetermined. No counting annotation is no answer, NULL, not "alive".
CREATE OR REPLACE TABLE memory.main.inaturalist_vitality AS
  WITH counted AS (
    SELECT id, a.value, a.voteScore AS score
    FROM (SELECT o.id, unnest(o.annotations) AS a FROM source_inaturalist_observations o)
    WHERE a.attribute = 17 AND a.voteScore >= 0
    QUALIFY rank() OVER (PARTITION BY id ORDER BY a.voteScore DESC) = 1
  )
  SELECT id,
         CASE WHEN min(value) <> max(value) THEN 'undetermined'
              WHEN min(value) = 18 THEN 'alive'
              WHEN min(value) = 19 THEN 'dead'
              ELSE 'undetermined' END AS vitality
  FROM counted
  GROUP BY id;

-- What people wrote on an observation besides its description (salish-4s42, decision
-- 106): each comment and each identification's remark, read by derive/readings.ts into
-- memory.remark_claims. `codes` holds each name a remark says was present, once, with the
-- first remark that names it and how sure that remark was: the observer's own remarks
-- first, then comments before identifications, each kind in the order iNaturalist
-- numbered them. `absent` holds the codes the observer's own remarks say were absent,
-- likewise with the first remark that says so, which count as the description's do
-- (salish-uh38). A remark's pods and populations are among its `codes`, each with its
-- `kind` (decision 121). The view below adds them to the observer's. Written to a table
-- once, as the confirmations are.
CREATE OR REPLACE TABLE memory.main.inaturalist_remarks AS
  WITH named AS (
    SELECT id, origin, origin_id, by_observer,
           (CASE WHEN by_observer THEN 0 ELSE 2 END) + (CASE origin WHEN 'comment' THEN 0 ELSE 1 END) AS rank,
           unnest(claims) AS claim, generate_subscripts(claims, 1) AS i
    FROM memory.remark_claims
  ),
  first AS (
    SELECT id, claim.code AS code, claim.certainty AS certainty, claim.kind AS kind, origin, origin_id, by_observer, rank, i
    FROM named
    WHERE claim.presence = 'present'
    QUALIFY row_number() OVER (PARTITION BY id, claim.code ORDER BY rank, origin_id, i) = 1
  ),
  codes AS (
    SELECT id, list({'code': code, 'certainty': certainty, 'kind': kind, 'origin': origin, 'origin_id': origin_id, 'by_observer': by_observer}
                    ORDER BY rank, origin_id, i) AS codes
    FROM first GROUP BY id
  ),
  first_absent AS (
    SELECT id, claim.code AS code, origin, origin_id, rank, i
    FROM named
    WHERE by_observer AND claim.presence = 'absent'
    QUALIFY row_number() OVER (PARTITION BY id, claim.code ORDER BY rank, origin_id, i) = 1
  ),
  absent AS (
    SELECT id, list({'code': code, 'origin': origin, 'origin_id': origin_id} ORDER BY rank, origin_id, i) AS absent
    FROM first_absent GROUP BY id
  ),
  -- every observation a remark was read on has a row, even one whose remarks name nothing present
  remarked AS (
    SELECT DISTINCT id FROM memory.remark_claims
  )
  SELECT id, codes.codes, absent.absent
  FROM remarked LEFT JOIN codes USING (id) LEFT JOIN absent USING (id);

-- What people said on an observation, as its card shows it (salish-065b, decision 107):
-- `identified_as`, how many people identified it as each taxon, most first, without what
-- they wrote; and `activity`, each comment and each identification that has a remark,
-- oldest first, with its author, when they wrote it and, for an identification, its
-- taxon. A taxon is named as the observation's own is: as the taxon iNaturalist now calls
-- it (decision 032), by the register's common name where it has one. Written to a table
-- once, as the remarks are.
CREATE OR REPLACE TABLE memory.main.inaturalist_activity AS
  WITH said AS (
    SELECT a.*, coalesce(reg.common_name, t.vernacular_name, t.scientific_name) AS taxon
    FROM source_inaturalist_activity a
    LEFT JOIN taxa t_recorded ON t_recorded.id = a.taxon_id
    LEFT JOIN taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
    LEFT JOIN inaturalist_taxon_name reg ON reg.inat_taxon_id = t.id
  ),
  per_taxon AS (
    SELECT observation_id, taxon, count(*) AS people, min(created_at) AS first
    FROM said WHERE kind = 'identification' AND taxon IS NOT NULL
    GROUP BY observation_id, taxon
  ),
  identified AS (
    SELECT observation_id, list({'taxon': taxon, 'people': people} ORDER BY people DESC, first, taxon) AS identified_as
    FROM per_taxon GROUP BY observation_id
  ),
  activity AS (
    SELECT observation_id,
           list({'kind': kind, 'id': id, 'at': pg_ts(created_at), 'author': author, 'by_observer': by_observer,
                 'taxon': CASE WHEN kind = 'identification' THEN taxon END, 'body': body}
                ORDER BY created_at, id) AS activity
    FROM said WHERE body IS NOT NULL GROUP BY observation_id
  )
  SELECT observation_id, coalesce(a.activity, []) AS activity, coalesce(i.identified_as, []) AS identified_as
  FROM identified i FULL JOIN activity a USING (observation_id);

-- derived.inaturalist_occurrences
CREATE OR REPLACE TEMP VIEW inaturalist_occurrences AS
  SELECT 'inaturalist:' || o.id AS id,
         o.uri AS url,
         o.username || ' on iNaturalist' AS attribution,
         o.description AS body,
         CAST(NULL AS INTEGER) AS count,
         reading_direction(r.direction) AS direction,
         {'lat': o.location_lat, 'lon': o.location_lon} AS location,
         -- what iNaturalist states: how well the observer's phone knew where the observer was.
         -- For a cetacean the document carries the larger of this and a floor by distance from
         -- land (occurrence_doc's last argument; uncertainty-floor.ts, salish-quqf.2).
         o.public_positional_accuracy AS accuracy,
         coalesce((
           SELECT list({'src': p.url, 'thumb': CAST(NULL AS VARCHAR), 'license': p.license,
                        'mimetype': CAST(NULL AS VARCHAR), 'attribution': p.attribution} ORDER BY p.seq)
           FROM source_inaturalist_observation_photos p
           -- A photo its moderators hid keeps `hidden` false, but iNaturalist points its URL
           -- at a placeholder of its own, which it doesn't let other sites load
           -- (Photo#sized_url in iNaturalist's app/models/photo.rb). Its copyright and
           -- AI-generated placeholders take the whole observation out, below (decision 081).
           WHERE p.observation_id = o.id AND NOT p.hidden AND p.license IS NOT NULL
             AND NOT regexp_matches(p.url, '/assets/media-hidden-')
         ), []) AS photos,
         o.observed_at,
         CAST(NULL AS STRUCT(lat DOUBLE, lon DOUBLE)) AS observed_from,
         -- read by derive-occurrences.ts, which looks up the floor for these only
         -- a cetacean by iNaturalist's taxonomy (memory.cetacean_taxon, inaturalist-scope.ts), so a
         -- taxon the register has no entity for counts too
         t.id IN (SELECT id FROM memory.main.cetacean_taxon) AS cetacean,
         {'entity_id': coalesce(reg.entity_id, par.entity_id),
          'species_id': t.species_id,
          'scientific_name': t.scientific_name,
          'vernacular_name': coalesce(reg.common_name, par.common_name, t.vernacular_name)} AS taxon,
         -- the observer's codes, then any a comment or an identification adds (decision 106)
         reading_identifiers(r.claims)
           || list_transform(remark_codes(rm.codes, r.claims, rm.absent), lambda remark: identifier_label(remark.code, remark.certainty)) AS identifiers,
         CAST(NULL AS INTEGER) AS contributor_id,
         o.username AS observer,
         col.name AS collection,
         o.source_url,
         org.name AS organization,
         org.url AS organization_url,
         prov.name AS provider,
         prov.slug AS provider_slug,
         CAST(NULL AS TIMESTAMPTZ) AS observed_until,
         CAST(NULL AS VARCHAR) AS certainty,
         -- no identification at all is nobody else agreeing
         coalesce(c.confirmation, 'unconfirmed') AS confirmation,
         -- how many other people's identifications name another branch (decision 080)
         coalesce(c.disagreements, 0) AS disagreements,
         v.vitality,
         -- what people said on it, shown on its card (decision 107)
         coalesce(ac.activity, []) AS activity,
         coalesce(ac.identified_as, []) AS identified_as,
         -- what the description says the animals were doing, and which part of a spread group the
         -- position is (decision 116)
         coalesce(r.behaviour, []) AS behaviour,
         r.group_part AS group_part,
         -- the observer's absent codes: the description's, then their remarks' (salish-uh38)
         reading_absent(r.claims)
           || list_transform(remark_absent(rm.absent, r.claims), lambda remark: remark.code) AS absent,
         -- every claim, with where it was read (decision 106): the description's, then the
         -- codes remarks add, then the absences the observer's remarks add
         report_claims(r.claims)
           || list_transform(remark_codes(rm.codes, r.claims, rm.absent),
                             lambda remark: {'code': remark.code, 'presence': 'present', 'certainty': remark.certainty, 'kind': remark.kind,
                                             'origin': remark.origin, 'origin_id': remark.origin_id, 'by_observer': remark.by_observer})
           || list_transform(remark_absent(rm.absent, r.claims),
                             lambda remark: {'code': remark.code, 'presence': 'absent', 'certainty': 'certain', 'kind': 'code',
                                             'origin': remark.origin, 'origin_id': remark.origin_id, 'by_observer': true}) AS claims
  FROM source_inaturalist_observations o
  LEFT JOIN memory.inaturalist_activity ac ON ac.observation_id = o.id
  LEFT JOIN memory.reading r ON r.id = 'inaturalist:' || o.id
  LEFT JOIN memory.inaturalist_remarks rm ON rm.id = 'inaturalist:' || o.id
  LEFT JOIN memory.inaturalist_confirmation c ON c.id = o.id
  LEFT JOIN memory.inaturalist_vitality v ON v.id = o.id
  JOIN taxa t_recorded ON o.taxon_id = t_recorded.id
  JOIN taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
  LEFT JOIN inaturalist_taxon_name reg ON reg.inat_taxon_id = t.id
  LEFT JOIN inaturalist_taxon_name par
    ON par.inat_taxon_id = t.parent_id AND t.rank = 'subspecies'
   AND t.scientific_name NOT LIKE 'Orcinus orca %' AND t.scientific_name NOT LIKE 'Delphinus delphis %'
  LEFT JOIN public.providers prov ON prov.id = o.provider_id
  LEFT JOIN public.collections col ON col.id = o.collection_id
  LEFT JOIN public.organizations org ON org.id = col.organization_id
  -- Out of the map's scope by the ingest's isIngestable, decided in the build because the
  -- mirror keeps the whole fetch box (salish-xv35.8, derive/inaturalist-scope.ts).
  WHERE o.id NOT IN (SELECT id FROM memory.inaturalist_out_of_scope)
    -- A photo iNaturalist took down as a copyright infringement or as AI-generated means
    -- the observer showed someone else's evidence, or made it, so the sighting it backs
    -- can't be trusted either. The observation itself stays up there, often without even
    -- a flag of its own (decision 081).
    AND NOT EXISTS (
      SELECT 1 FROM source_inaturalist_observation_photos p
      WHERE p.observation_id = o.id
        AND regexp_matches(p.url, '/assets/(copyright-infringement|artificially-generated-content)-'))
    -- Nor is one whose community said it isn't a wild animal (iNaturalist's "captive"), or
    -- that its location, date or evidence is wrong: any data-quality question on which fewer
    -- than half the votes agree, a tie passing, as iNaturalist's own rule has it
    -- (Observation#passes_quality_metric?). A missing photo, which also makes an observation
    -- Casual there, doesn't take it out here (decision 081).
    AND NOT EXISTS (
      SELECT 1 FROM (SELECT unnest(o.quality_metrics) AS v)
      GROUP BY v.metric
      HAVING 2 * count_if(v.agree) < count(*));

-- arm: native
-- derived.native_occurrences: what our own contributors reported.
CREATE OR REPLACE TEMP VIEW native_occurrences AS
  SELECT CAST(o.id AS VARCHAR) AS id,
         o.url,
         con.name || ' on SalishSea.io' AS attribution,
         o.body,
         o.count,
         o.direction,
         {'lat': o.subject_location_lat, 'lon': o.subject_location_lon} AS location,
         -- How far the animal may have been from that point, as its author said (077).
         o.accuracy,
         coalesce((
           SELECT list({'src': p.href, 'thumb': CAST(NULL AS VARCHAR), 'license': p.license_code,
                        'mimetype': CAST(NULL AS VARCHAR), 'attribution': 'someone'} ORDER BY p.seq)
           FROM public.observation_photos p WHERE p.observation_id = o.id
         ), []) AS photos,
         o.observed_at,
         CASE WHEN o.observer_location_lon IS NOT NULL OR o.observer_location_lat IS NOT NULL
              THEN {'lat': o.observer_location_lat, 'lon': o.observer_location_lon} END AS observed_from,
         {'entity_id': o.entity_id,
          'species_id': t.species_id,
          'scientific_name': t.scientific_name,
          'vernacular_name': coalesce(cn.name, t.vernacular_name)} AS taxon,
         reading_identifiers(r.claims) AS identifiers,
         o.contributor_id,
         con.name AS observer,
         col.name AS collection,
         o.source_url,
         org.name AS organization,
         org.url AS organization_url,
         prov.name AS provider,
         prov.slug AS provider_slug,
         CAST(NULL AS TIMESTAMPTZ) AS observed_until,
         CAST(NULL AS VARCHAR) AS certainty,
         -- our own sightings are shown as confirmed until decided otherwise (decision 080)
         'confirmed' AS confirmation,
         CAST(NULL AS BIGINT) AS disagreements,
         CAST(NULL AS VARCHAR) AS vitality,
         -- only an iNaturalist observation has comments and identifications to show (decision 107)
         CAST([] AS STRUCT(kind VARCHAR, id BIGINT, "at" VARCHAR, author VARCHAR, by_observer BOOLEAN, taxon VARCHAR, body VARCHAR)[]) AS activity,
         CAST([] AS STRUCT(taxon VARCHAR, people BIGINT)[]) AS identified_as,
         -- what the text says the animals were doing, and which part of a spread group the
         -- position is (decision 116)
         coalesce(r.behaviour, []) AS behaviour,
         r.group_part AS group_part,
         reading_absent(r.claims) AS absent,
         report_claims(r.claims) AS claims
  FROM public.observations o
  LEFT JOIN memory.reading r ON r.id = CAST(o.id AS VARCHAR)
  JOIN public.contributors con ON con.id = o.contributor_id
  LEFT JOIN inaturalist_taxon xw ON xw.entity_id = o.entity_id
  LEFT JOIN taxa t_recorded ON t_recorded.id = xw.inaturalist_taxon_id
  LEFT JOIN taxa t ON t.id = coalesce(t_recorded.current_taxon_id, t_recorded.id)
  LEFT JOIN entity_common_name cn ON cn.entity_id = o.entity_id
  LEFT JOIN public.providers prov ON prov.id = o.provider_id
  LEFT JOIN public.collections col ON col.id = o.collection_id
  LEFT JOIN public.organizations org ON org.id = col.organization_id;

-- arm: orcasound
-- derived.orcasound_occurrences: one occurrence per bout per species the moderators'
-- tags reach. A species' identifiers are its tags' labels below the species, a
-- 'possible' one marked with '?' (decision 054); its certainty is the strongest claim
-- reaching it, where an unhedged claim (NULL) counts as strongest.
CREATE OR REPLACE TEMP VIEW orcasound_occurrences AS
  WITH claim AS (
    SELECT e.bout_id,
           te.taxon_entity_id,
           e.certainty,
           cp.position AS certainty_position,
           ent.kind,
           ent.label || CASE WHEN e.certainty = 'possible' THEN '?' ELSE '' END AS label
    FROM source_acoustic_bout_entities e
    JOIN register.entities ent ON ent.entity_id = e.entity_id
    LEFT JOIN taxon_entity te ON te.entity_id = e.entity_id
    LEFT JOIN certainty_position cp ON cp.certainty = e.certainty
  ),
  per_species AS (
    SELECT bout_id, taxon_entity_id,
           list(DISTINCT label ORDER BY label COLLATE en_us) FILTER (WHERE kind <> 'taxon') AS identifiers,
           list(certainty ORDER BY certainty_position DESC NULLS FIRST)[1] AS certainty,
           -- The species itself only possibly heard makes the bout unconfirmed; a pod or an
           -- animal possibly heard keeps its '?' and doesn't (decision 080). A species tag
           -- a surer one below it implies was dropped already (source_acoustic_bout_entities).
           (list(certainty ORDER BY certainty_position DESC NULLS FIRST) FILTER (WHERE kind = 'taxon'))[1] AS species_certainty
    FROM claim
    GROUP BY bout_id, taxon_entity_id
  )
  SELECT 'orcasound:' || b.id || ':' || tx.taxon_entity_id AS id,
         'https://live.orcasound.net/bouts/' || b.id AS url,
         'Orcasound moderators at ' || b.feed_name AS attribution,
         b.title AS body,
         CAST(NULL AS INTEGER) AS count,
         CAST(NULL AS VARCHAR) AS direction,
         {'lat': b.location_lat, 'lon': b.location_lon} AS location,
         -- How far the hydrophone can hear: where the animals may have been, which the
         -- map rings (decision 077). Our estimate, until orcasite states one per bout.
         h.hearing_range_m AS accuracy,
         CAST([] AS STRUCT(src VARCHAR, thumb VARCHAR, license VARCHAR, mimetype VARCHAR, attribution VARCHAR)[]) AS photos,
         b.started_at AS observed_at,
         CAST(NULL AS STRUCT(lat DOUBLE, lon DOUBLE)) AS observed_from,
         CASE WHEN tf.entity_id IS NOT NULL THEN
           {'entity_id': tf.entity_id,
            'species_id': tf.species_id,
            'scientific_name': tf.scientific_name,
            'vernacular_name': tf.vernacular_name} END AS taxon,
         coalesce(tx.identifiers, []) AS identifiers,
         CAST(NULL AS INTEGER) AS contributor_id,
         CAST(NULL AS VARCHAR) AS observer,
         col.name AS collection,
         'https://live.orcasound.net/bouts/' || b.id AS source_url,
         org.name AS organization,
         org.url AS organization_url,
         prov.name AS provider,
         prov.slug AS provider_slug,
         b.ended_at AS observed_until,
         tx.certainty,
         CASE WHEN tx.species_certainty = 'possible' THEN 'unconfirmed' ELSE 'confirmed' END AS confirmation,
         CAST(NULL AS BIGINT) AS disagreements,
         CAST(NULL AS VARCHAR) AS vitality,
         -- only an iNaturalist observation has comments and identifications to show (decision 107)
         CAST([] AS STRUCT(kind VARCHAR, id BIGINT, "at" VARCHAR, author VARCHAR, by_observer BOOLEAN, taxon VARCHAR, body VARCHAR)[]) AS activity,
         CAST([] AS STRUCT(taxon VARCHAR, people BIGINT)[]) AS identified_as,
         -- a bout has no text to say a behaviour or a part of the group (decision 116)
         CAST([] AS VARCHAR[]) AS behaviour,
         CAST(NULL AS VARCHAR) AS group_part,
         -- a bout's claims are its tags (public.acoustic_identifications), not text
         CAST([] AS VARCHAR[]) AS absent,
         CAST(NULL AS STRUCT(code VARCHAR, presence VARCHAR, certainty VARCHAR, kind VARCHAR, origin VARCHAR, origin_id BIGINT, by_observer BOOLEAN)[]) AS claims
  FROM source_acoustic_bouts b
  JOIN per_species tx ON tx.bout_id = b.id
  LEFT JOIN public.hydrophones h ON h.feed_id = b.feed_id
  LEFT JOIN taxon_for tf ON tf.entity_id = tx.taxon_entity_id
  LEFT JOIN public.providers prov ON prov.id = b.provider_id
  LEFT JOIN public.collections col ON col.id = b.collection_id
  LEFT JOIN public.organizations org ON org.id = col.organization_id
  WHERE tx.taxon_entity_id IS NOT NULL;

-- shared
-- --- What the text says ---------------------------------------------------------------
-- From memory.reading (derive/readings.ts; decision 105). A direction is one of the
-- eight compass points the document's enum holds. The reader's `milling` is a behaviour,
-- not a direction (it is a behaviour tag, decision 116), and its `unknown` is no direction, so
-- both are null. The identifiers are the
-- codes, pods and populations the text says were present, hedged or not, in the order it
-- names them (decision 121), one the reporter only says was possibly there marked with a
-- '?' as a bout's tag is ("T65A?", "J pod?", decision 054); `absent` holds the codes it says were absent ("T46s (-D)" makes T46D
-- absent), unless it also names them as present; and `claims` is every code with its
-- presence and the reporter's certainty, which the identifier candidates read (decision
-- 109). No reading is none of them.
CREATE OR REPLACE TEMP MACRO reading_direction(direction) AS
  CASE WHEN direction IN ('north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest')
       THEN direction END;
CREATE OR REPLACE TEMP MACRO identifier_label(code, certainty) AS
  code || CASE WHEN certainty = 'possible' THEN '?' ELSE '' END;
CREATE OR REPLACE TEMP MACRO reading_identifiers(claims) AS
  coalesce(list_transform(list_filter(claims, lambda claim: claim.presence = 'present'),
                          lambda claim: identifier_label(claim.code, claim.certainty)), []);
CREATE OR REPLACE TEMP MACRO reading_absent(claims) AS
  coalesce(list_transform(
    list_filter(claims, lambda claim: claim.presence = 'absent'
      AND NOT list_contains(list_transform(list_filter(claims, lambda named: named.presence = 'present'), lambda named: named.code), claim.code)),
    lambda claim: claim.code), []);
CREATE OR REPLACE TEMP MACRO report_claims(claims) AS
  coalesce(list_transform(
    list_filter(claims, lambda claim: claim.presence = 'present' OR list_contains(reading_absent(claims), claim.code)),
    lambda claim: {'code': claim.code, 'presence': claim.presence, 'certainty': claim.certainty, 'kind': claim.kind,
                   'origin': 'report', 'origin_id': CAST(NULL AS BIGINT), 'by_observer': true}), []);
-- The codes a comment or an identification adds to an iNaturalist observation's own
-- (decision 106), from memory.inaturalist_remarks's `codes`: those the observer doesn't
-- name either way, in the description (`claims`) or as absent in a remark of their own
-- (`absent`). One the observer says was present is the report's, and one the observer says
-- was absent ("T46s (-D)") stays out, since the observer was there. The lambdas' parameter
-- names are ones no view aliases a table as: a qualified name binds to the table first.
CREATE OR REPLACE TEMP MACRO remark_codes(codes, claims, absent) AS
  list_filter(coalesce(codes, []),
              lambda remark: NOT list_contains(coalesce(list_transform(claims, lambda claim: claim.code), []), remark.code)
                    AND NOT list_contains(coalesce(list_transform(absent, lambda gone: gone.code), []), remark.code));
-- The codes the observer's own remarks say were absent and the description doesn't name
-- either way (salish-uh38), from memory.inaturalist_remarks's `absent`.
CREATE OR REPLACE TEMP MACRO remark_absent(absent, claims) AS
  list_filter(coalesce(absent, []),
              lambda gone: NOT list_contains(coalesce(list_transform(claims, lambda claim: claim.code), []), gone.code));

-- --- The store ---------------------------------------------------------------------------
-- As snapshot.occurrences holds Postgres's: id, observed_at, and the document; and, as
-- derived.occurrences holds them, the source, the identifiers and the exact location,
-- which the identifier candidates read (derive/identifier-candidates.sql). The
-- document's keys are in jsonb's order (shorter keys first, then bytewise), which is the
-- order Postgres stores them in, so the files built from it keep their key order.
-- One source at a time rather than one UNION ALL, so only one source's joins and photo
-- lists are held at once: on the 1 GB Fly machine that is the difference between fitting
-- DuckDB in 128 MB and needing 256. The table and its one INSERT per source are written
-- by derive-occurrences.ts, which chooses the sources: all of them, or, when the build
-- says which inputs changed (Stelis ADR 0015), only the arms that read one.
CREATE SCHEMA IF NOT EXISTS build;
-- `place`, the water region its point is in (salish-fwyt.2), and `landmark`, the name
-- reporters use nearest it (decision 100), are the keys Postgres never derived: looked up
-- in node, they come in beside the row (derive-occurrences.ts), as does the floor on an
-- iNaturalist cetacean's accuracy (uncertainty-floor.ts); `placed`, where the animals are
-- when the rule placed them seaward of a point on shore, and `observed_from`, the observer's
-- point (the occurrence's own, or the reported point the rule moved the animals from).
CREATE OR REPLACE TEMP MACRO occurrence_doc(o, place, landmark, accuracy_floor, placed, observed_from) AS CAST(to_json({
           'id': o.id,
           'url': o.url,
           'body': o.body,
           'count': o.count,
           'place': place,
           'landmark': landmark,
           'taxon': o.taxon,
           'absent': o.absent,
           'photos': o.photos,
           -- the larger of what the source states and our floor; greatest skips a missing one
           'accuracy': greatest(o.accuracy, accuracy_floor),
           'activity': o.activity,
           -- where the rule placed the animals, when it did (seaward.ts); else the reported point
           'location': pg_lon_lat(coalesce(placed, o.location)),
           'observer': o.observer,
           'provider': o.provider,
           'vitality': o.vitality,
           'behaviour': o.behaviour,
           'certainty': o.certainty,
           'direction': o.direction,
           'collection': o.collection,
           'group_part': o.group_part,
           'source_url': o.source_url,
           'attribution': o.attribution,
           'identifiers': o.identifiers,
           'observed_at': pg_ts(o.observed_at),
           'confirmation': o.confirmation,
           'organization': o.organization,
           'disagreements': o.disagreements,
           'identified_as': o.identified_as,
           'observed_from': pg_lon_lat(observed_from),
           'provider_slug': o.provider_slug,
           'contributor_id': o.contributor_id,
           'observed_until': pg_ts(o.observed_until),
           'organization_url': o.organization_url
         }) AS VARCHAR);
