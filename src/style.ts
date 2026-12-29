import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import basemap from './basemap-style.json' with { type: 'json' };
import { mapIcons } from './map-icons.ts';
import { LIGHT, type MapPalette, type MarkKey } from './map-palette.ts';
import { directionToRads } from './direction.ts';
import { isUnconfirmed } from './occurrence.ts';
import type { Occurrence } from './types.ts';
import { topMatrilineOf } from './individual-links.ts';
import { GROUPS, identifiersBeyond, labelFor, labelIdentifiers, taxonGroup, trackSummary, type GroupKey } from './symbology.ts';

/**
 * What the map draws and how (decision 029, ported to MapLibre by 076).
 *
 * OpenLayers styled each feature with a function run at draw time. MapLibre's
 * layers are declarative, so what those functions decided per feature is
 * decided once, when the feature is made, and stored on it as properties
 * ({@link occurrenceProperties}); the layers below read them back.
 *
 * Zoom levels here are MapLibre's, one lower than the OpenLayers numbers the
 * permalinks still use (see map-view.ts).
 */

const sans = ['Noto Sans Regular'];
const sansMedium = ['Noto Sans Medium'];

/** `#RRGGBB` at a given alpha. The palettes give the marks' colours as hex; the map needs them translucent. */
function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** What an occurrence's dot, label and arrow need, worked out once per feature. */
export type OccurrenceProperties = {
  id: string;
  /** The taxon group, which the layers look its colour up by, and which names its label box and arrow images. */
  mark: GroupKey;
  /** The segment's head: larger, ringed in white, and labelled. */
  head: boolean;
  /** Nobody but its reporter has agreed with it yet (decision 080): an outlined dot. */
  unconfirmed: boolean;
  /** A dead animal (salish-1y8): a bone in place of the dot. */
  dead: boolean;
  /**
   * 2 for a dot that ends a drawn travel line, 1 for one that starts it, 0 for any other.
   * The dot layer draws a higher one above a lower one, so a line never seems to begin at
   * another dot it shares a point with (salish-mhyi); the label layer gives it priority.
   * The end ranks above the start because it is the head, the larger dot that is labelled.
   */
  sort: number;
  label?: string;
  /**
   * A head drawn at an Orcasound hydrophone that has a label of its own that day (decision 125),
   * on a track with no sighting: from the zoom where the hydrophone's label shows, that label
   * speaks for the track's bouts, and the track's own label is left out (salish-42ia). The map
   * sets it, because only the map knows which hydrophones have labels.
   */
  atLabelledHydrophone?: boolean;
  /** Clockwise from east, in degrees, when the report gives a direction of travel. */
  directionDeg?: number;
  /** On a head drawn at its track's tie's end (decision 126): the id of the report it stands for, which a click opens. */
  of?: string;
};

/**
 * Decision [029](../docs/decisions/029-map-symbology.md): colour carries the
 * taxon group, the label carries the specifics, the track is supporting.
 *
 * Every occurrence is a dot filled by group. The SEGMENT HEAD — the most recent
 * point of a track, and for a singleton the only point — is larger, ringed in
 * white, and carries one label speaking for the whole track. That is what
 * replaces the old red ring for `isLast`: the last observation is still the
 * emphasised one (GH #123), by size and by being the thing that gets to say
 * something, rather than by a second colour competing with the taxon palette.
 *
 * Labelling every head is affordable, which is the finding 029 most wants
 * preserved: hoisting labels to heads saves almost nothing, because a singleton
 * is a segment of one. What made the map readable was shorter names, not fewer
 * labels.
 */
export function occurrenceProperties(occurrence: Occurrence): OccurrenceProperties {
  const {direction, headAt, isLast, segmentIdentifiers, segmentIdentity, segmentLength, segmentSpanHours} = occurrence;
  // A report whose track ends in a tie stays an ordinary dot at its own point; its head is
  // drawn apart, at the tie's end (decision 126, `occurrenceFeatures` in obs-map.ts).
  const head = !!isLast && !headAt;
  // An unconfirmed sighting is an outlined dot, white inside and edged in its taxon's
  // colour, the size of a confirmed one (decision 080): not faded, which reads as older
  // or less important, and not 077's ring, which means "somewhere in here".
  const unconfirmed = isUnconfirmed(occurrence);
  const properties: OccurrenceProperties = {
    id: occurrence.id,
    mark: taxonGroup(occurrence.taxon.scientific_name),
    head,
    unconfirmed,
    dead: occurrence.vitality === 'dead',
    // A segment of one report draws no line, so its dot is neither a start nor an end.
    // (A track of areas and one sighting draws no line, but its head still has the label, so it ranks as a head.)
    sort: head ? ((segmentLength ?? 1) > 1 ? 2 : 0) : occurrence.isFirst ? 1 : 0,
  };

  if (head) {
    // Pooled over the track, not taken from the head alone: a J-pod encounter
    // reported with the matriline on the first sighting and not the second
    // still names it.
    const identifiers = segmentIdentifiers ?? occurrence.identifiers;
    // segmentIdentity is absent on the drawing layer's in-progress sighting,
    // which belongs to no segment; there the occurrence speaks for itself.
    // An occurrence whose species is only possibly what it says carries the same mark a
    // hedged identifier does (decision 054): "Humpback whale?", never dropped, never plain.
    // A name that already ends in "?" ("J pod?") is not marked a second time.
    const identified = segmentIdentity ?? labelFor(occurrence);
    const hedge = occurrence.certainty === 'possible' && !identified.endsWith('?') ? '?' : '';
    // A dead animal is a segment of its own (segments.ts), so its label speaks for it alone.
    const name = identified + hedge + (properties.dead ? ' · dead' : '');
    // What the name already says is left out of the list after it (decision 121).
    // Then rolled up to matrilines and capped (decision 029): the card lists every one.
    const beyond = labelIdentifiers(identifiersBeyond(identified, identifiers ?? []), topMatrilineOf);
    const identity = beyond ? `${name} · ${beyond}` : name;
    const points = segmentLength ?? 1;
    // One label over one or two lines, so the two lines share a box and are
    // kept or dropped together when labels collide.
    properties.label = points > 1 ? `${identity}\n${trackSummary(points, segmentSpanHours ?? 0, occurrence.segmentHeardOnly ? 'Heard' : 'Seen')}` : identity;
  }

  if (direction)
    properties.directionDeg = directionToRads(direction) * 180 / Math.PI;
  return properties;
}

/**
 * Sources whose `accuracy` says how far the animal may have been from its point, not
 * how well the observer's phone knew where the observer was (decision 077): our own
 * sightings, whose author states it, and Orcasound's bouts, whose hydrophone's hearing
 * range it is. Only these are drawn as a ring; iNaturalist's value, which describes
 * the observer or the coordinates' precision, is not (decision 029). Maplify's is our
 * own estimate for the report's collection, and is not drawn either (decision 124).
 */
const ANIMAL_POSITION_SOURCES = new Set(['direct', 'orcasound']);

/** The radius in metres to ring an occurrence with, or null when it states none we draw. */
export function uncertaintyRadius({accuracy, provider_slug}: Pick<Occurrence, 'accuracy' | 'provider_slug'>): number | null {
  return accuracy && accuracy > 0 && ANIMAL_POSITION_SOURCES.has(provider_slug ?? '') ? accuracy : null;
}

/** A feature's colour in a palette, by the mark it carries, at a given alpha. */
function colourOf({marks}: MapPalette, alpha = 1): ExpressionSpecification {
  const colours = (Object.entries(marks) as [MarkKey, string][]).flatMap(([mark, colour]) => [mark, rgba(colour, alpha)]);
  return ['match', ['get', 'mark'], ...colours, rgba(marks.unknown, alpha)] as unknown as ExpressionSpecification;
}

const selected: ExpressionSpecification = ['boolean', ['feature-state', 'selected'], false];
const hovered: ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false];
const outlined: ExpressionSpecification = ['boolean', ['get', 'unconfirmed'], false];
const dead: ExpressionSpecification = ['boolean', ['get', 'dead'], false];

/**
 * An occurrence's dot, its label, and its direction arrow, read from
 * {@link occurrenceProperties}. Used for the day's occurrences and for the
 * sighting being drawn in the form.
 */
function occurrenceLayers(palette: MapPalette, source: string, prefix: string, filter?: ExpressionSpecification): LayerSpecification[] {
  const head: ExpressionSpecification = ['boolean', ['get', 'head'], false];
  const and = (f: ExpressionSpecification): ExpressionSpecification => filter ? ['all', filter, f] : f;
  return [
    {
      id: `${prefix}-dot`, type: 'circle', source,
      filter: and(['!', dead]),
      // The ends of a travel line above dots that are not, the end above the start (salish-mhyi). Within the same
      // key, the order the features come in decides, as before.
      layout: {'circle-sort-key': ['get', 'sort']},
      paint: {
        // A dot never gives way to a label, since hiding a marker would hide a
        // sighting; circles take no part in MapLibre's collisions at all.
        // An unconfirmed dot trades half a pixel of radius for a thicker edge, so the
        // two are the same size overall and the edge still shows its colour.
        'circle-radius': ['case', ['get', 'head'], ['case', outlined, 6.5, 7], ['case', outlined, 4, 4.5]],
        'circle-color': ['case', outlined, palette.inside, head, colourOf(palette, 0.95), colourOf(palette, 0.75)],
        'circle-stroke-color': ['case', outlined, colourOf(palette), head, palette.inside, colourOf(palette, 0.9)],
        'circle-stroke-width': ['case', ['get', 'head'], ['case', outlined, 2.5, 2], ['case', outlined, 1.5, 1]],
        // The selected occurrence is drawn again on top, in the selection's style
        // (see selectedLayers), so it isn't covered by its neighbours.
        'circle-opacity': ['case', selected, 0, 1],
        'circle-stroke-opacity': ['case', selected, 0, 1],
      },
    },
    // A dead animal is drawn as a bone in its taxon's colour instead of a dot (salish-1y8):
    // solid, or white edged in colour when unconfirmed, as the dots are, and the dot's size.
    {
      id: `${prefix}-bone`, type: 'symbol', source,
      filter: and(dead),
      layout: {
        'icon-image': ['concat', ['case', outlined, 'bone-outline-', 'bone-'], ['get', 'mark']],
        // The 18px image at a head dot's 18px, or scaled to an ordinary dot's 11px. A dead
        // animal is a segment of its own, so in practice it is always a head.
        'icon-size': ['case', ['get', 'head'], 1, 11 / 18],
        // Never given way to a label, as a dot never is: hiding it would hide a sighting.
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {'icon-opacity': ['case', selected, 0, 1]},
    },
    {
      id: `${prefix}-label`, type: 'symbol', source,
      // A track of bouts heard at a labelled hydrophone is labelled by the hydrophone from the
      // zoom its label shows at (salish-42ia); below that only a badge is there, so the track says it.
      filter: and(['all', ['get', 'head'],
        ['!', ['all', ['boolean', ['get', 'atLabelledHydrophone'], false], ['>=', ['zoom'], HYDROPHONE_LABEL_MIN_ZOOM]]]]),
      layout: {
        'text-field': ['get', 'label'],
        'text-font': sansMedium,
        'text-size': 11,
        'text-anchor': 'left',
        'text-justify': 'left',
        // When labels collide, the one at the end of a travel line is placed first (a lower
        // key goes first), so it is the one that stays.
        'symbol-sort-key': ['-', ['get', 'sort']],
        // 11.6px: where OpenLayers' `offsetX: 11` put the text, measured. MapLibre
        // starts a line slightly further left, and any less and the label's box
        // runs into the white ring of a segment head's dot.
        'text-offset': [11.6 / 11, 0],
        // OpenLayers broke lines only at \n; MapLibre wraps at 10 ems unless told.
        'text-max-width': 60,
        // Near-opaque. At 88% a marker underneath showed through as a pale
        // smudge, which reads as a rendering fault; a label that lands on a
        // neighbour should look like a label.
        'icon-image': ['concat', 'label-', ['get', 'mark']],
        'icon-text-fit': 'both',
        // A pixel less above and below than OpenLayers' [2, 4, 1, 4]: MapLibre's
        // line box is taller, and this makes the box the same height.
        'icon-text-fit-padding': [1, 4, 0, 4],
      },
      paint: {'text-color': palette.label.text},
    },
    {
      id: `${prefix}-arrow`, type: 'symbol', source,
      filter: and(['has', 'directionDeg']),
      layout: {
        'icon-image': ['concat', 'arrow-', ['get', 'mark']],
        'icon-anchor': 'left',
        'icon-rotate': ['get', 'directionDeg'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
  ];
}

/**
 * Coarser than this, a travel line is drawn but not annotated: no direction
 * arrows, no imputed present position. About 100 m a pixel, where OpenLayers
 * drew them; the old gate was a resolution, `resolution <= 100`.
 *
 * The line itself has no gate. It used to, and the default view of the Salish
 * Sea sits near 500 m/px, so travel lines did not draw at all until you zoomed
 * in ([#271](https://github.com/salish-sea/salishsea-io/issues/271),
 * salish-fll.4).
 *
 * The annotations keep the threshold. They are fixed-size marks on a line whose
 * length shrinks with zoom: at the default view a whole segment is a few dozen
 * pixels, so a midpoint arrow covers the hop it annotates, and the "now at
 * 6.8km/h" circle is a claim about the next half hour that belongs at the zoom
 * where you would act on it.
 */
export const TRAVEL_DETAIL_MIN_ZOOM = Math.log2(156543.03392804097 / 100) - 1;

/**
 * Just past a zoom level. OpenLayers showed a layer only above its minimum zoom;
 * MapLibre shows it at its minimum too, which at the whole-number zooms a
 * permalink opens on would show it a level early.
 */
const past = (zoom: number) => zoom + 0.001;

/**
 * Viewpoint and haul-out names, and haul-out rings, show past this zoom: it's
 * the labels, not the markers, that clutter the map at low zoom.
 */
export const SITE_LABEL_MIN_ZOOM = past(11);

/** Viewpoint markers show from a level earlier than their names. */
export const VIEWPOINT_MIN_ZOOM = past(10);

/**
 * The shade outside the region shows at this zoom and further out, where the region's
 * edge is in view (GH #16); the edge itself is drawn at every zoom. MapLibre hides a layer at its `maxzoom` and above,
 * so this is a hair past 8 to keep it at 8 itself — zoom 9 in the permalinks.
 */
export const MASK_MAX_ZOOM = 8.001;

/**
 * A colour the basemap's style paints one of its layers with, so a legend matches the map
 * without a copy of the colour; undefined if this basemap version lacks the layer.
 */
export function basemapColour({basemap}: MapPalette, layer: string, property: string): string | undefined {
  const found = (basemap.layers as {id: string, paint?: Record<string, unknown>}[]).find(l => l.id === layer);
  const colour = found?.paint?.[property];
  return typeof colour === 'string' ? colour : undefined;
}

/** Each reference layer's MapLibre layers, so the layer control can show and hide them together. */
export const REFERENCE_LAYER_IDS = {
  viewpoints: ['viewpoint-marker', 'viewpoint-label'],
  hydrophones: ['hydrophone', 'hydrophone-badge'],
  salmon: ['salmon'],
  // The basemap's own layers (its decisions 027, 032 and 033), hidden in its style until shown;
  // habitat also shows our haul-out sites (decision 040).
  anchorages: ['anchorage_areas', 'anchorage_outlines', 'anchorage_names', 'anchorage_berths'],
  habitat: ['habitat_kelp', 'habitat_kelp_outline', 'habitat_eelgrass', 'habitat_eelgrass_outline', 'habitat_eelgrass_shore',
    'haulout-ring', 'haulout-marker', 'haulout-label'],
  regions: ['water_regions_fill', 'water_regions_line'],
} as const;

/**
 * A hydrophone's label shows from this zoom (MapLibre's), and its badge below it. A label is
 * about 300px wide and 50 to 75px tall, and Orcasound Lab and Andrews Bay are 1.5 km apart:
 * further out, the two labels cover the water between them and the sightings in it (Peter,
 * 2026-12-02, at 11.5).
 */
export const HYDROPHONE_LABEL_MIN_ZOOM = 13;

/** The basemap's layer of water regions, whose feature under the pointer names the region. */
export const REGION_FILL = REFERENCE_LAYER_IDS.regions[0];

/** The map's sources, all GeoJSON in longitude and latitude, empty until filled. */
export const SOURCES = [
  'mask', 'haulouts', 'haulout-rings', 'viewpoints', 'hydrophones', 'hydrophone-badges', 'salmon',
  'uncertainty', 'travel', 'travel-ties', 'travel-arrows', 'travel-now', 'occurrences', 'subject', 'selected', 'user-location', 'drawing',
] as const;
export type SourceId = typeof SOURCES[number];

/**
 * The basemap's style, one published version of salish-sea/basemap, copied in by
 * scripts/update-basemap.ts. A published version never changes, so the copy is that
 * version exactly; the map is drawn from it, with our sources and layers on top.
 */
export const BASEMAP_VERSION: string = basemap.metadata['salishsea:basemap-version'];

/**
 * Where the basemap draws something at every zoom from 3: its coarse map of the Northeast
 * Pacific, 180–90°W and 15–70°N, around its detailed coast, 136–120°W and 36–54.8°N
 * (salish-sea/basemap's decisions 011 and 012).
 */
export const BASEMAP_BOUNDS: [[number, number], [number, number]] = [[-180, 15], [-90, 70]];
export const BASEMAP_MIN_ZOOM = 3;

/** The style the map starts with: the palette's basemap, and every one of our sources, empty, on top. */
export function baseStyle(palette: MapPalette = LIGHT): StyleSpecification {
  const style = palette.basemap as unknown as StyleSpecification;
  return {
    ...style,
    sources: {
      ...style.sources,
      // An image with no address: obs-map.ts gives it pixels. The corners are replaced with them.
      [SHADE_SOURCE]: {type: 'image' as const, coordinates: [[-123, 49], [-122, 49], [-122, 48], [-123, 48]]},
      ...Object.fromEntries(SOURCES.map(id => [id, {
        type: 'geojson' as const,
        data: {type: 'FeatureCollection' as const, features: []},
        // Feature state (selection, hovering) is keyed by the `id` property.
        ...(id === 'occurrences' || id === 'drawing' ? {promoteId: 'id'} : {}),
        ...(id === 'mask' ? {attribution: 'The Salish Sea and the land that drains to it: USGS, Province of British Columbia'} : {}),
        ...(id === 'haulouts' ? {attribution: 'Haul-out sites after Jeffries et al. 2000, <i>Atlas of Seal and Sea Lion Haulout Sites in Washington</i>, WDFW.'} : {}),
        ...(id === 'viewpoints' ? {attribution: 'Sighting Viewpoints by Thorsten Lisker and Alisa Lemire Brooks of Orca Network.'} : {}),
      }])),
    },
    layers: [...belowFlats(style.layers, SHADE_LAYER_SPEC), ...layersFor(palette)],
  };
}

/** The source and the layer of the shade on the water where whales likely are (decision 148). */
export const SHADE_SOURCE = 'forecast-shade';
export const SHADE_LAYER = 'forecast-shade';

/**
 * Hidden until it has a picture (obs-map.ts): a shown image source with none never counts as
 * loaded, so the map would never say it had loaded.
 */
const SHADE_LAYER_SPEC: LayerSpecification = {
  id: SHADE_LAYER, type: 'raster', source: SHADE_SOURCE, layout: {visibility: 'none'},
  paint: {'raster-resampling': 'linear', 'raster-fade-duration': 0},
};

/**
 * `layers` with `layer` just below the basemap's tidal flats, `drying`, which lie just below its
 * land: over the water and its depths, and under the flats, the coast, the isobaths and all of our
 * own layers. Over the flats, a red shade turned their tan into a rust-coloured rim round every shore.
 */
function belowFlats(layers: LayerSpecification[], layer: LayerSpecification): LayerSpecification[] {
  const flats = layers.findIndex(l => l.id === 'drying');
  if (flats < 0) throw new Error("The basemap has no 'drying' layer to draw the shade below");
  return layers.toSpliced(flats, 0, layer);
}

const layersFor = (palette: MapPalette): LayerSpecification[] => [
  // Shading for the map outside the active region. Deliberately a wash rather
  // than a heavy scrim: it has to say "we are not showing you data here" while
  // leaving the coastline legible, because the shaded area is still the map you
  // use to decide where to go next. The border marks where the filter actually
  // cuts — without it the wash has no edge and reads as a rendering artifact. It stays when
  // the wash goes: the Salish Sea's passes places people zoom in on, such as Cape Flattery,
  // where one report is shown and the next is not.
  //
  // Above the basemap, below the occurrences: a sighting that sits just outside
  // the region (a stale ?o= permalink) must stay visible and clickable.
  {id: 'mask-fill', type: 'fill', source: 'mask', maxzoom: MASK_MAX_ZOOM,
    paint: {'fill-color': palette.mask.fill}},
  {id: 'mask-line', type: 'line', source: 'mask',
    paint: {'line-color': palette.mask.edge, 'line-width': 1}},

  // Infrastructure under the data. These are places that are always there —
  // context for reading the map, not things anybody saw today — and drawing
  // them last let a hydrophone cover a sighting (salish-fll.3).
  //
  // Zoomed in, a haul-out's dashed ring is the radius within which a report
  // counts for the site, drawn as the site's own page draws it.
  {id: 'haulout-ring', type: 'line', source: 'haulout-rings', minzoom: SITE_LABEL_MIN_ZOOM,
    layout: {visibility: 'none'},
    paint: {'line-color': rgba(palette.haulout.edge, 0.7), 'line-width': 1.25, 'line-dasharray': [3.2, 3.2]}},
  // A report on the site must stay visible, so the marker never hides one.
  {id: 'haulout-marker', type: 'symbol', source: 'haulouts',
    layout: {visibility: 'none', 'icon-image': 'haulout', 'icon-allow-overlap': true}},
  // The names give way to one another: the atlas maps some sites at several
  // points a few hundred metres apart, all under one name.
  {id: 'haulout-label', type: 'symbol', source: 'haulouts', minzoom: SITE_LABEL_MIN_ZOOM,
    layout: {visibility: 'none', 'text-field': ['get', 'name'], 'text-font': sans, 'text-size': 10,
      'text-anchor': 'left', 'text-offset': [1, 0], 'text-max-width': 60},
    paint: {'text-color': palette.haulout.edge}},
  {id: 'viewpoint-marker', type: 'symbol', source: 'viewpoints', minzoom: VIEWPOINT_MIN_ZOOM,
    layout: {'icon-image': 'viewpoint', 'icon-allow-overlap': true}},
  // These names give way to the occurrences' labels, which MapLibre places first
  // because they are drawn above.
  {id: 'viewpoint-label', type: 'symbol', source: 'viewpoints', minzoom: SITE_LABEL_MIN_ZOOM,
    layout: {'text-field': ['get', 'name'], 'text-font': sans, 'text-size': 10,
      'text-anchor': 'left', 'text-offset': [1, 0], 'text-max-width': 60},
    paint: {'text-color': palette.siteText}},
  // The one whose card is open is drawn solid (salish-9hjz.7): `selected` is set by the map.
  {id: 'hydrophone', type: 'symbol', source: 'hydrophones',
    layout: {'icon-image': ['case', ['boolean', ['get', 'selected'], false], 'hydrophone-selected', 'hydrophone'], 'icon-allow-overlap': true}},
  {id: 'salmon', type: 'symbol', source: 'salmon',
    layout: {'icon-image': 'salmon', 'icon-allow-overlap': true}},

  // Where the animal may have been, when the source says so (decision 077): a faint
  // fill in the taxon's colour with a thin dashed edge, the radius true on the water,
  // under every track, dot and label so it never hides another sighting.
  {id: 'uncertainty-fill', type: 'fill', source: 'uncertainty',
    paint: {'fill-color': colourOf(palette, 0.08)}},
  {id: 'uncertainty-edge', type: 'line', source: 'uncertainty',
    paint: {'line-color': colourOf(palette, 0.6), 'line-width': 1, 'line-dasharray': [3, 3]}},

  // A casing under the line, not a heavier line. 2px alone disappears into the
  // basemap's coastline (Esri's, when #271 was filed), which is the other half of #271; a white halo
  // separates the track from whatever it crosses without making it louder.
  // Decision 029: the track is supporting, not the subject.
  //
  // Slate: once colour carries the taxon, a coloured line is no longer neutral.
  // A track has to be legible without claiming to be one of the categories, so
  // it is the one thing on the map drawn in no hue at all.
  {id: 'travel-casing', type: 'line', source: 'travel',
    paint: {'line-color': palette.track.casing, 'line-width': 4}},
  {id: 'travel-line', type: 'line', source: 'travel',
    paint: {'line-color': rgba(palette.track.line, 0.85), 'line-width': 2}},
  // A tie, from a track's last sighting to the edge of the range of the bout that follows it
  // (decision 126): round dots, thinner and quieter than the line, with no casing and no
  // arrow. A dash would read as a ring's edge or a boundary, which the rings already are.
  {id: 'travel-tie', type: 'line', source: 'travel-ties',
    layout: {'line-cap': 'round'},
    paint: {'line-color': rgba(palette.track.line, 0.6), 'line-width': 1.75, 'line-dasharray': [0.1, 2.2]}},
  {id: 'travel-arrow', type: 'symbol', source: 'travel-arrows', minzoom: TRAVEL_DETAIL_MIN_ZOOM,
    layout: {'icon-image': 'travel-arrow', 'icon-rotate': ['get', 'rotation'], 'icon-rotation-alignment': 'map',
      // The arrow's tip sits three quarters of the way along it, on the hop's midpoint.
      'icon-offset': [-4.5, 0],
      'icon-allow-overlap': true, 'icon-ignore-placement': true}},
  {id: 'travel-now-ring', type: 'line', source: 'travel-now', minzoom: TRAVEL_DETAIL_MIN_ZOOM,
    filter: ['==', ['geometry-type'], 'LineString'],
    paint: {'line-color': palette.reach.line, 'line-opacity': ['get', 'opacity'], 'line-width': 1}},
  {id: 'travel-now-label', type: 'symbol', source: 'travel-now', minzoom: TRAVEL_DETAIL_MIN_ZOOM,
    filter: ['==', ['geometry-type'], 'Point'],
    layout: {'text-field': ['get', 'label'], 'text-font': sans, 'text-size': 10,
      'icon-image': 'now-label', 'icon-text-fit': 'both',
      'text-allow-overlap': true, 'icon-allow-overlap': true},
    paint: {'text-color': palette.noteText}},

  // Below the zoom where a hydrophone's label shows, a badge on its icon's corner says it
  // heard something that day: a dot for each species, as the label's lines (decision 125,
  // amended 2026-12-02). Under the reports' layers, so that a report's label, placed first,
  // keeps its place and the badge gives way to it.
  {id: 'hydrophone-badge', type: 'symbol', source: 'hydrophone-badges', maxzoom: HYDROPHONE_LABEL_MIN_ZOOM,
    layout: {'icon-image': ['get', 'badge'], 'icon-anchor': 'bottom-left', 'icon-offset': [5, -5], 'icon-padding': 0}},

  ...occurrenceLayers(palette, 'occurrences', 'occurrence'),

  // An animal's or group's sightings while it is open in the sidebar, in place of the
  // day's (decision 096): an animal's in its species' colour, a matriline's in a colour
  // for each way a report reached it (salish-fwyt.7), faded with age, and the newest
  // larger and ringed in white, as the head of a day's track is. No labels: they are all
  // the one subject.
  {id: 'subject-dot', type: 'circle', source: 'subject',
    layout: {'circle-sort-key': ['get', 'sort']},
    paint: {'circle-color': colourOf(palette), 'circle-opacity': ['get', 'opacity'],
      'circle-radius': ['case', ['get', 'newest'], 7, 4],
      'circle-stroke-color': palette.inside, 'circle-stroke-width': ['case', ['get', 'newest'], 2, 0.5],
      'circle-stroke-opacity': ['get', 'opacity']}},

  // The selected occurrence, drawn over everything else so it is never hidden.
  {id: 'selected-dot', type: 'circle', source: 'selected',
    paint: {'circle-radius': 9, 'circle-color': palette.halo.fill,
      'circle-stroke-color': palette.halo.edge, 'circle-stroke-width': 3}},
  // A dead animal's bone on top of the selection's circle, so a picked carcass still looks
  // like one; and its label, which never gives way: the occurrence you just picked keeps its
  // name. The selection's source carries no feature state, so the bone shows in full.
  ...occurrenceLayers(palette, 'selected', 'selected').filter(({id}) => id === 'selected-bone' || id === 'selected-label').map(layer => ({
    ...layer,
    layout: {...(layer as SymbolLayerSpecification).layout, 'text-allow-overlap': true, 'icon-allow-overlap': true},
  }) as SymbolLayerSpecification),

  {id: 'user-location', type: 'circle', source: 'user-location',
    paint: {'circle-radius': 8, 'circle-color': palette.observer.fill,
      'circle-stroke-color': palette.observer.edge, 'circle-stroke-width': 2}},

  // The sighting being drawn in the form: how far off its subject may be, as a ring
  // with a handle on its edge to drag it wider or narrower (decision 077)…
  {id: 'draft-ring-fill', type: 'fill', source: 'drawing', filter: ['==', ['get', 'kind'], 'DraftRing'],
    paint: {'fill-color': colourOf(palette, 0.08)}},
  {id: 'draft-ring-edge', type: 'line', source: 'drawing', filter: ['==', ['get', 'kind'], 'DraftRing'],
    paint: {'line-color': colourOf(palette, 0.6), 'line-width': 1.5, 'line-dasharray': [3, 3]}},
  // …and the bearing from observer to subject, dashed blue with "x km at y°" at its middle.
  {id: 'bearing', type: 'line', source: 'drawing', filter: ['==', ['get', 'kind'], 'Bearing'],
    paint: {'line-color': palette.form.bearing, 'line-width': 1.5, 'line-dasharray': [2, 4]}},
  {id: 'bearing-label', type: 'symbol', source: 'drawing', filter: ['==', ['get', 'kind'], 'BearingLabel'],
    layout: {'text-field': ['get', 'label'], 'text-font': sans, 'text-size': 10,
      'icon-image': 'bearing-label', 'icon-text-fit': 'both',
      'text-allow-overlap': true, 'icon-allow-overlap': true},
    paint: {'text-color': palette.noteText}},
  ...occurrenceLayers(palette, 'drawing', 'draft', ['==', ['get', 'kind'], 'Sighting']),
  // The draft's points take a yellow ring while the pointer is close enough to grab them.
  {id: 'draft-halo', type: 'circle', source: 'drawing',
    filter: ['in', ['get', 'kind'], ['literal', ['Sighter', 'Sighting']]],
    paint: {'circle-radius': 11, 'circle-color': palette.halo.fill, 'circle-stroke-color': palette.halo.edge,
      'circle-stroke-width': 3, 'circle-opacity': ['case', hovered, 1, 0], 'circle-stroke-opacity': ['case', hovered, 1, 0]}},
  {id: 'sighter', type: 'symbol', source: 'drawing', filter: ['==', ['get', 'kind'], 'Sighter'],
    layout: {'icon-image': 'sighter', 'icon-allow-overlap': true, 'icon-ignore-placement': true}},
  // The ring's handle: hollow until a radius is set, with the radius beside it.
  {id: 'radius-handle', type: 'circle', source: 'drawing', filter: ['==', ['get', 'kind'], 'RadiusHandle'],
    paint: {'circle-radius': ['case', hovered, 7, 5],
      'circle-color': ['case', ['get', 'set'], palette.inside, palette.form.handleUnset],
      'circle-stroke-color': ['case', hovered, palette.halo.edge, palette.form.handleEdge], 'circle-stroke-width': ['case', hovered, 3, 1.5]}},
  {id: 'radius-label', type: 'symbol', source: 'drawing', filter: ['all', ['==', ['get', 'kind'], 'RadiusHandle'], ['get', 'set']],
    layout: {'text-field': ['get', 'label'], 'text-font': sans, 'text-size': 10,
      'text-anchor': 'left', 'text-offset': [0.9, 0],
      'icon-image': 'bearing-label', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 3, 0, 3],
      'text-allow-overlap': true, 'icon-allow-overlap': true},
    paint: {'text-color': palette.noteText}},
];

/** The layers whose features a click on the map can select. */
export const OCCURRENCE_LAYERS = ['occurrence-dot', 'occurrence-bone', 'occurrence-label'];

/** An open subject's sightings, each of which a click takes to its day (decision 096). */
export const SUBJECT_LAYERS = ['subject-dot'];
/** The reference layers whose features a click opens. */
export const CLICKABLE_REFERENCE_LAYERS = ['hydrophone', 'hydrophone-badge', 'salmon', 'haulout-marker'];

// Images.
//
// MapLibre draws text from prebuilt glyphs, which have no emoji and no arrows,
// and fills a label's box with a stretched image rather than a background
// colour. Everything that isn't plain text or a circle is therefore an image,
// drawn here once with the browser's own canvas, so emoji and arrows come out as
// the browser draws them.

/** The width of a label's edge, in its taxon's colour at full strength: 1px at half strength was easy to miss. */
const LABEL_EDGE_PX = 1.5;

const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 3);

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const ratio = pixelRatio();
  const element = document.createElement('canvas');
  element.width = Math.ceil(width * ratio);
  element.height = Math.ceil(height * ratio);
  const context = element.getContext('2d')!;
  context.scale(ratio, ratio);
  return [element, context];
}

const pixels = (element: HTMLCanvasElement) =>
  element.getContext('2d')!.getImageData(0, 0, element.width, element.height);

/** Text drawn by the browser, its left edge at the image's left edge and centred vertically. */
function glyph(text: string, font: string, color: string) {
  const [, probe] = canvas(1, 1);
  probe.font = font;
  const metrics = probe.measureText(text);
  const width = Math.ceil(metrics.width) + 2;
  const height = Math.ceil(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) + 4;
  const [element, context] = canvas(width, height);
  context.font = font;
  context.fillStyle = color;
  context.textBaseline = 'alphabetic';
  context.fillText(text, 1, 2 + metrics.actualBoundingBoxAscent);
  return pixels(element);
}

/**
 * A 16px box, stretchable between its corners, for `icon-text-fit`. A border wider than 1px
 * takes its room from the padding (see `content` below), so it never makes a label bigger.
 */
function box(fill: string, stroke?: string, width = 1) {
  const [element, context] = canvas(16, 16);
  context.fillStyle = fill;
  context.fillRect(0, 0, 16, 16);
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = width;
    context.strokeRect(width / 2, width / 2, 16 - width, 16 - width);
  }
  const s = (x: number) => x * pixelRatio();
  return [pixels(element), {
    pixelRatio: pixelRatio(),
    stretchX: [[s(2), s(14)]] as [number, number][],
    stretchY: [[s(2), s(14)]] as [number, number][],
    // The text area starts 1px in, just inside a 1px border, so the padding the
    // layers ask for is all the room the text gets, as OpenLayers' padding was.
    // It stays there under a wider border: a bigger box would collide with, and
    // so hide, labels that fit today.
    content: [s(1), s(1), s(15), s(15)] as [number, number, number, number],
  }] as const;
}

/** The haul-out diamond: a square on its point, hollow, so it reads as a place and not a sighting (decision 040, GH #453). */
function diamond({haulout}: MapPalette) {
  const [element, context] = canvas(16, 16);
  context.beginPath();
  context.moveTo(8, 2); context.lineTo(14, 8); context.lineTo(8, 14); context.lineTo(2, 8);
  context.closePath();
  context.fillStyle = haulout.fill;
  context.fill();
  context.strokeStyle = haulout.edge;
  context.lineWidth = 2;
  context.stroke();
  return pixels(element);
}

/**
 * A bone, corner to corner, the size of a dot: a shaft with two knobs at each end, drawn
 * once in the edge colour and a little wider, then in the fill colour on top. Exported so a
 * legend can be drawn from it, as the PR's was.
 */
export function bone(fill: string, edge: string) {
  const [element, context] = canvas(18, 18);
  const draw = (grow: number, style: string) => {
    context.strokeStyle = style;
    context.fillStyle = style;
    context.lineCap = 'round';
    context.lineWidth = 3.2 + 2 * grow;
    context.beginPath();
    context.moveTo(5.5, 12.5);
    context.lineTo(12.5, 5.5);
    context.stroke();
    for (const [x, y] of [[3.7, 12.1], [5.9, 14.3], [12.1, 3.7], [14.3, 5.9]] as const) {
      context.beginPath();
      context.arc(x, y, 2.3 + grow, 0, 2 * Math.PI);
      context.fill();
    }
  };
  draw(1.1, edge);
  draw(0, fill);
  return pixels(element);
}

type ImageArguments = Parameters<MapLibreMap['addImage']> extends [string, ...infer Rest] ? Rest : never;

const BADGE_PREFIX = 'hydrophone-badge:';

/**
 * The name of the image of a hydrophone's badge with these dots, each a kind of animal and whether
 * any detection of its species is confirmed. The name carries everything the image needs,
 * so the map can ask for one it lacks (`styleimagemissing`) and get it from {@link badgeImage}.
 */
export function badgeImageId(dots: [mark: GroupKey, confirmed: boolean][]): string {
  return BADGE_PREFIX + JSON.stringify(dots);
}

/**
 * A hydrophone's badge: a white pill edged in the border's grey with a dot for each species,
 * filled when someone has confirmed a detection and white edged in its colour when nobody
 * has, as the label's dots and an unconfirmed report's are (decision 080). Null for an image
 * name that is not a badge's.
 */
export function badgeImage(id: string, {inside, marks, track}: MapPalette) {
  if (!id.startsWith(BADGE_PREFIX)) return null;
  const dots = JSON.parse(id.slice(BADGE_PREFIX.length)) as [GroupKey, boolean][];
  const dot = 8, gap = 2, pad = 3, height = dot + 2 * pad;
  const width = 2 * pad + dots.length * dot + (dots.length - 1) * gap;
  const [element, context] = canvas(width, height);
  context.beginPath();
  context.roundRect(0.5, 0.5, width - 1, height - 1, height / 2);
  context.fillStyle = inside;
  context.fill();
  context.strokeStyle = rgba(track.line, 0.6);
  context.lineWidth = 1;
  context.stroke();
  dots.forEach(([mark, confirmed], i) => {
    context.beginPath();
    context.arc(pad + i * (dot + gap) + dot / 2, height / 2, confirmed ? dot / 2 : dot / 2 - 1, 0, 2 * Math.PI);
    context.fillStyle = confirmed ? marks[mark] : inside;
    context.fill();
    if (!confirmed) {
      context.strokeStyle = marks[mark];
      context.lineWidth = 2;
      context.stroke();
    }
  });
  return [pixels(element), {pixelRatio: pixelRatio()}] as const;
}

/** An SVG drawn at its own size, sharp at the screen's pixel density. */
async function svgImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const [element, context] = canvas(image.width, image.height);
  context.drawImage(image, 0, 0, image.width, image.height);
  return pixels(element);
}

/**
 * Add every image the layers name that the map's style doesn't have, in the palette's colours. The
 * SVG icons arrive a moment after the rest, and `current` says whether the map still has the style
 * they were asked for: added to a later one, they would be in the wrong colours.
 */
export async function addImages(map: MapLibreMap, palette: MapPalette, current: () => boolean): Promise<void> {
  const ratio = pixelRatio();
  // A style brought back after a lost WebGL context has the images it had then.
  const add = (id: string, ...image: ImageArguments) => { if (!map.hasImage(id)) map.addImage(id, ...image); };
  for (const mark of Object.keys(GROUPS) as GroupKey[]) {
    const colour = palette.marks[mark];
    add(`arrow-${mark}`, glyph(' ⇢', '15px monospace', colour), {pixelRatio: ratio});
    add(`label-${mark}`, ...box(palette.label.fill, colour, LABEL_EDGE_PX));
    add(`bone-${mark}`, bone(colour, palette.inside), {pixelRatio: ratio});
    add(`bone-outline-${mark}`, bone(palette.inside, colour), {pixelRatio: ratio});
  }
  add('bearing-label', ...box(palette.form.fill));
  add('now-label', ...box(palette.reach.fill));
  add('sighter', glyph('👁️‍🗨️', '10px sans-serif', palette.noteText), {pixelRatio: ratio});
  add('haulout', diamond(palette), {pixelRatio: ratio});
  await Promise.all(Object.entries(mapIcons(palette)).map(async ([id, url]) => {
    const image = await svgImage(url);
    if (current()) add(id, image, {pixelRatio: ratio});
  }));
}
