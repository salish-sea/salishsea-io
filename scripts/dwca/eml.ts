/**
 * EML 2.1.1 metadata document generator — pure function.
 *
 * Generates the `eml.xml` document that accompanies the DarwinCore Archive
 * zip, per the GBIF EML profile. Includes title, creator, metadata provider,
 * pubDate, language, abstract, keyword set, intellectual rights, three-axis
 * coverage (geographic / temporal / taxonomic), contact, a two-paragraph
 * methods description, and the citation we recommend for the dataset.
 *
 * Inputs:
 *   - `datasets`: a row from the `dwc.datasets` view (19 columns mirroring
 *     the migration's VALUES literal — see
 *     `supabase/migrations/20260617203900_dwc_schema.sql@6898775`).
 *   - `temporalCoverage.begin` / `.end`: ISO date strings (`YYYY-MM-DD`)
 *     computed by `build.ts` from `MIN(eventDate)` / `MAX(eventDate)` over
 *     `dwc.occurrences`. These are passed as a separate parameter (not read
 *     from `datasets.temporal_coverage`) because the view sets that column
 *     to NULL today — Phase 6 owns the runtime derivation per POLICY §6.5.
 *
 * Source-of-truth references:
 *   - RESEARCH §T5 — authoritative EML skeleton; the two `<para>` blocks
 *     inside `<methods>` are reproduced verbatim from this section.
 *   - CONTEXT.md E-01 (free text lives here), E-02 (Acartia bbox 36–54°N,
 *     -136 to -120°W), E-03 (two-paragraph methods), E-04 (`pub_date`
 *     sourced from `dwc.datasets`).
 *   - POLICY §6.4 (publisher identity: SalishSea.io = creator,
 *     Peter Abrahamsen = contact, rainhead@gmail.com).
 *   - POLICY §6.5 (geographic / temporal / taxonomic coverage authoring).
 *
 * Threat model (T-06-03-XML): every free-text DatasetsRow value (abstract,
 * methods, title, license URI, contact email, taxonomic_coverage) is passed
 * through `xmlEsc` before interpolation. Tests assert `&`, `<`, `>`, `"`
 * round-trip to their XML-entity encodings.
 */

/**
 * Mirrors the 19-column `dwc.datasets` view in
 * `supabase/migrations/20260617203900_dwc_schema.sql@6898775` (lines 568..613).
 *
 * Field naming follows the snake_case SQL column aliases. Three columns are
 * typed nullable here because the migration sets them to `NULL::text` and
 * Phase 6 (this module) owns their authored content via the internal
 * template — `geographic_coverage`, `temporal_coverage`, `methods`. When
 * the row carries NULL for any of these, `buildEml` uses the internal
 * canonical text (Acartia bbox description, the methods paragraphs) and
 * the explicitly-passed `EmlInput.temporalCoverage` values.
 */
export interface DatasetsRow {
    readonly dataset_id: string;
    readonly parent_dataset_id: string | null;
    readonly title: string;
    readonly abstract: string;
    readonly pub_date: string;
    readonly language: string;
    readonly intellectual_rights: string;
    readonly creator_name: string;
    readonly creator_email: string;
    readonly creator_role: string;
    readonly metadata_provider_name: string;
    readonly metadata_provider_email: string;
    readonly contact_name: string;
    readonly contact_email: string;
    readonly contact_role: string;
    readonly geographic_coverage: string | null;
    readonly temporal_coverage: string | null;
    readonly taxonomic_coverage: string;
    readonly methods: string | null;
}

/**
 * Represents an upstream organization credited as a data provider in the
 * EML `<associatedParty>` element (ATTR-04 / D-07/D-09). Orgs appear here
 * only when they have exported rows (D-08 — data-driven, not all seeded orgs).
 * They are NEVER credited via `institutionCode` (which stays 'SalishSea').
 *
 * Threat model (T-12-03-XML): both `name` and `url` are passed through
 * `xmlEsc` before interpolation.
 */
export interface AssociatedParty {
    readonly name: string;
    readonly url: string;
    readonly role: 'contentProvider';
}

/**
 * Input envelope for `buildEml`. `datasets` is a single row from the view;
 * `temporalCoverage.begin` / `.end` are ISO date strings computed at gen
 * time from `dwc.occurrences` (eventDate MIN / MAX), passed in by `build.ts`.
 * `associatedParties` is a data-driven list of upstream organizations with
 * exported rows (empty list → no `<associatedParty>` element emitted).
 */
export interface EmlInput {
    readonly datasets: DatasetsRow;
    readonly temporalCoverage: {
        readonly begin: string;
        readonly end: string;
    };
    readonly associatedParties: readonly AssociatedParty[];
}

/**
 * Escape the five XML-significant characters in text destined for an
 * element body or an attribute value. Returns the empty string for null
 * / undefined to keep the templating call sites short.
 *
 * Order matters: `&` MUST be replaced first, otherwise the entity refs
 * introduced by the other replacements would themselves get re-escaped.
 */
const xmlEsc = (s: string | null | undefined): string => {
    if (s === null || s === undefined) return '';
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
};

/**
 * The archive's geographic coverage, Acartia's box (CONTEXT.md E-02), in degrees.
 * The dataset's page (dataset.html) gives the same box to search engines;
 * src/dataset.test.ts holds the two together.
 */
export const BOUNDING_BOX = {west: -136, east: -120, north: 54, south: 36} as const;

/**
 * The citation we recommend for the dataset (decision 104), as it stood on the day
 * this archive was built: the archive is rewritten as sightings arrive, so the
 * date says which version was used. The address is the datasetID every record
 * carries, a w3id.org address that redirects to the dataset's page (dataset.html,
 * served at https://salishsea.io/datasets/occurrences-v1). That page gives the
 * same citation for a reader to complete with the day they downloaded it;
 * src/dataset.test.ts holds the two to the same title and address.
 */
export function datasetCitation(d: DatasetsRow): string {
    return `${d.creator_name} (${d.pub_date.slice(0, 4)}). ${d.title}. ` +
        `Darwin Core Archive, version of ${d.pub_date}. ${d.dataset_id}`;
}

/**
 * Build the EML 2.1.1 metadata document as a UTF-8 string.
 *
 * Deterministic: identical input yields byte-identical output. No `Date.now()`
 * or other ambient state — `pubDate` is sourced from `input.datasets.pub_date`
 * (per CONTEXT.md E-04), and the temporal coverage dates come from
 * `input.temporalCoverage` (per CONTEXT.md E-02).
 */
export function buildEml(input: EmlInput): string {
    const d = input.datasets;
    const tc = input.temporalCoverage;

    // ATTR-04: Build the associatedParty XML block from the data-driven list.
    // Empty list → empty string → no element emitted (D-08: only orgs with
    // exported rows are credited). Placement: after <metadataProvider>, before
    // <pubDate> per GBIF EML 2.1.1 schema sequence (Pitfall 7).
    // T-12-03-XML: xmlEsc applied to both name and url.
    const associatedPartyXml = input.associatedParties
        .map(
            (p) =>
                `    <associatedParty>\n` +
                `      <organizationName>${xmlEsc(p.name)}</organizationName>\n` +
                `      <onlineUrl>${xmlEsc(p.url)}</onlineUrl>\n` +
                `      <role>contentProvider</role>\n` +
                `    </associatedParty>`,
        )
        .join('\n');

    // E-02 geographic coverage prose (verbatim from CONTEXT.md / RESEARCH §T5).
    // The geographic scope is inherited from the upstream Acartia data
    // cooperative. The bbox literals below are the source-of-truth values
    // for archive metadata. Wave 5 (assertions.ts) cross-checks occurrence
    // coordinates against these bounds — keep them in sync.
    // TODO: link Acartia cooperative boundary doc once published URL is confirmed
    // The bounding box is the Acartia fetch extent because killer whales are
    // held across all of it; every other taxon is held only inside the Salish
    // Sea + Strait of Juan de Fuca, so the prose has to say which is which. The
    // rule is stated for Maplify/Whale Alert, the source it is applied to
    // (decision 036); native records are Salish Sea submissions by nature.
    const geographicDescription =
        'The Salish Sea and the Strait of Juan de Fuca (approximately 47-50.5N, ' +
        '122-126W) for all taxa, plus killer whales (Orcinus orca) throughout the ' +
        'bounding box - the Southern Resident range, inherited from the Acartia data ' +
        "cooperative's boundaries, the upstream aggregator for the Maplify/Whale Alert " +
        'records included in this archive. Maplify/Whale Alert records of other ' +
        'species outside the Salish Sea and the Strait of Juan de Fuca are not held.';

    // E-03 methods two-paragraph factual draft — reproduced verbatim from
    // RESEARCH §T5 lines 532..549. The two-paragraph shape is asserted by
    // eml.test.ts (T-06-03-METHODS-DRIFT mitigation).
    const methodsPara1 =
        'Native observations are submitted directly through the SalishSea.io web application ' +
        'by authenticated contributors using Google Sign-In. Each record includes a species ' +
        'identification, geographic location (WGS84 coordinate pair), observation timestamp ' +
        '(full UTC precision), optional individual count, optional free-text body, and ' +
        'optional photographs. Contributors publish their observations under CC-BY 4.0 by ' +
        "agreeing to the platform's terms of use (https://salishsea.io/terms.html), and only " +
        "observations from contributors who have agreed are included; each photo carries the " +
        'license its contributor chose for it.';

    const methodsPara2 =
        'Maplify/Whale Alert records are ingested from the WASEAK API operated by ' +
        'Conserve.IO on the Acartia data cooperative (acartia.io) platform. Records ' +
        'include species identification, geographic location, a time (full UTC precision — ' +
        'the time the reporter or transcriber gave for the sighting, which can be approximate), ' +
        'individual count, source attribution, and optional comments. Sub-source ' +
        'organizations feeding into the Acartia cooperative include Orca Network and ' +
        'Cascadia Research Collective. Records are published under CC-BY 4.0 as asserted ' +
        'by contributors to the Acartia cooperative at registration.';

    // The package is the dataset with its metadata, so it takes the dataset's own
    // identifier, whose -v1 is the version. It used to append /eml-1.xml, an address
    // that would land on the animals register's README under w3id (decision 104).
    const packageId = d.dataset_id;

    // Hardcoded contact individual name parts per POLICY §6.4 D-18.
    const contactGivenName = 'Peter';
    const contactSurName = 'Abrahamsen';

    return `<?xml version="1.0" encoding="UTF-8"?>
<eml:eml xmlns:eml="eml://ecoinformatics.org/eml-2.1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="eml://ecoinformatics.org/eml-2.1.1 http://rs.gbif.org/schema/eml-gbif-profile/1.1/eml.xsd" packageId="${xmlEsc(packageId)}" system="gbif" scope="system" xml:lang="en">
  <dataset>
    <title>${xmlEsc(d.title)}</title>
    <creator>
      <organizationName>${xmlEsc(d.creator_name)}</organizationName>
      <electronicMailAddress>${xmlEsc(d.creator_email)}</electronicMailAddress>
    </creator>
    <metadataProvider>
      <organizationName>${xmlEsc(d.metadata_provider_name)}</organizationName>
      <electronicMailAddress>${xmlEsc(d.metadata_provider_email)}</electronicMailAddress>
    </metadataProvider>${associatedPartyXml ? '\n' + associatedPartyXml : ''}
    <pubDate>${xmlEsc(d.pub_date)}</pubDate>
    <language>${xmlEsc(d.language)}</language>
    <abstract>
      <para>${xmlEsc(d.abstract)}</para>
    </abstract>
    <keywordSet>
      <keyword>marine mammals</keyword>
      <keyword>cetaceans</keyword>
      <keyword>pinnipeds</keyword>
      <keyword>Salish Sea</keyword>
      <keyword>whale sightings</keyword>
      <keyword>occurrence</keyword>
      <keywordThesaurus>n/a</keywordThesaurus>
    </keywordSet>
    <!-- One <para>: the GBIF profile's schema allows no more here. -->
    <intellectualRights>
      <para>This work is licensed under a <ulink url="${xmlEsc(d.intellectual_rights)}"><citetitle>Creative Commons Attribution (CC-BY) 4.0 License</citetitle></ulink>. Per-record license is encoded in the occurrence data file (native records: CC-BY 4.0 under the SalishSea.io terms of use; Maplify/Whale Alert records: CC-BY 4.0 via the Acartia data cooperative). Each record's locality is the name of the water region its position is in, from the SalishSea.io basemap's water regions (https://github.com/salish-sea/basemap). Contains information licensed under the Open Government Licence – Canada and the Open Government Licence – British Columbia.</para>
    </intellectualRights>
    <coverage>
      <geographicCoverage>
        <geographicDescription>${xmlEsc(geographicDescription)}</geographicDescription>
        <boundingCoordinates>
          <westBoundingCoordinate>${BOUNDING_BOX.west}</westBoundingCoordinate>
          <eastBoundingCoordinate>${BOUNDING_BOX.east}</eastBoundingCoordinate>
          <northBoundingCoordinate>${BOUNDING_BOX.north}</northBoundingCoordinate>
          <southBoundingCoordinate>${BOUNDING_BOX.south}</southBoundingCoordinate>
        </boundingCoordinates>
      </geographicCoverage>
      <temporalCoverage>
        <rangeOfDates>
          <beginDate><calendarDate>${xmlEsc(tc.begin)}</calendarDate></beginDate>
          <endDate><calendarDate>${xmlEsc(tc.end)}</calendarDate></endDate>
        </rangeOfDates>
      </temporalCoverage>
      <taxonomicCoverage>
        <generalTaxonomicCoverage>${xmlEsc(d.taxonomic_coverage)}</generalTaxonomicCoverage>
        <taxonomicClassification>
          <taxonRankName>Order</taxonRankName>
          <taxonRankValue>Cetacea</taxonRankValue>
        </taxonomicClassification>
        <!--
          Pinnipeds are declared as the two accepted families we actually hold
          rather than as Pinnipedia: GBIF's backbone carries Pinnipedia only as
          a FAMILY-rank synonym, and knows neither Phocoidea (iNaturalist's
          name for taxon 372843) nor Lutrinae. Phocidae + Otariidae are
          accepted and matchable. See decision 027.
        -->
        <taxonomicClassification>
          <taxonRankName>Family</taxonRankName>
          <taxonRankValue>Phocidae</taxonRankValue>
        </taxonomicClassification>
        <taxonomicClassification>
          <taxonRankName>Family</taxonRankName>
          <taxonRankValue>Otariidae</taxonRankValue>
        </taxonomicClassification>
        <taxonomicClassification>
          <taxonRankName>Subfamily</taxonRankName>
          <taxonRankValue>Lutrinae</taxonRankValue>
        </taxonomicClassification>
      </taxonomicCoverage>
    </coverage>
    <contact>
      <individualName>
        <givenName>${contactGivenName}</givenName>
        <surName>${contactSurName}</surName>
      </individualName>
      <organizationName>SalishSea.io</organizationName>
      <positionName>Project lead</positionName>
      <address>
        <city>Seattle</city>
        <administrativeArea>WA</administrativeArea>
        <country>US</country>
      </address>
      <electronicMailAddress>${xmlEsc(d.contact_email)}</electronicMailAddress>
      <onlineUrl>https://salishsea.io</onlineUrl>
    </contact>
    <methods>
      <methodStep>
        <description>
          <para>${xmlEsc(methodsPara1)}</para>
          <para>${xmlEsc(methodsPara2)}</para>
        </description>
      </methodStep>
    </methods>
  </dataset>
  <additionalMetadata>
    <metadata>
      <gbif>
        <!-- The GBIF profile requires a dateStamp in this block; the build's day keeps the document deterministic. -->
        <dateStamp>${xmlEsc(d.pub_date)}T00:00:00</dateStamp>
        <citation identifier="${xmlEsc(d.dataset_id)}">${xmlEsc(datasetCitation(d))}</citation>
      </gbif>
    </metadata>
  </additionalMetadata>
</eml:eml>
`;
}
