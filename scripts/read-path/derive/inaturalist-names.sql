-- The register's crosswalk to iNaturalist, and its name for an iNaturalist taxon (decision
-- 061): twins of the Postgres objects each names. Apart from derive/lookups.sql because the
-- profile links read only these, and from derive/shared.sql because the animals pages load
-- that and read no mappings. Run before derive/lookups.sql and derive/profile-links.sql.

-- A mapping to an iNaturalist taxon, with the taxon id it names.
CREATE OR REPLACE TEMP VIEW inaturalist_mapping AS
  SELECT subject_id, predicate_id, object_id,
         CAST(split_part(object_id, ':', 2) AS INTEGER) AS inaturalist_taxon_id,
         predicate_id = 'skos:exactMatch' AS exact
  FROM register.mappings
  WHERE predicate_id IN ('skos:exactMatch', 'skos:closeMatch')
    AND regexp_full_match(object_id, 'inaturalist\.taxon:[0-9]{1,9}');

-- register.inaturalist_taxon_name: for each iNaturalist taxon an entity maps to, that
-- entity and its preferred common name. Only entities that have one.
CREATE OR REPLACE TEMP VIEW inaturalist_taxon_name AS
  SELECT m.inaturalist_taxon_id AS inat_taxon_id, e.entity_id, e.label AS entity_label, n.name AS common_name
  FROM inaturalist_mapping m
  JOIN register.entities e ON e.entity_id = m.subject_id
  JOIN register.names n ON n.entity_id = e.entity_id AND n.type = 'common'
  QUALIFY row_number() OVER (
    PARTITION BY m.inaturalist_taxon_id
    ORDER BY m.exact DESC, (n.language = 'en') DESC NULLS LAST, length(n.name), n.name COLLATE en_us) = 1;
