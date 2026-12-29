import { LitElement, css, html, nothing, unsafeCSS } from 'lit'
import type { PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js'
import { addProtocol, AttributionControl, GPUInitializationError, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { GeoJSONSource, ImageSource, LngLatBoundsLike, MapGeoJSONFeature, MapMouseEvent, PointLike } from 'maplibre-gl';
import maplibreCSS from 'maplibre-gl/dist/maplibre-gl.css?url';
import maplibreWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Feature, FeatureCollection, LineString, MultiLineString } from 'geojson';
import { circle } from '@turf/circle';
import './obs-panel.ts';
import './obs-summary.ts';

import { addImages, badgeImage, badgeImageId, BASEMAP_BOUNDS, BASEMAP_MIN_ZOOM, baseStyle, CLICKABLE_REFERENCE_LAYERS, HYDROPHONE_LABEL_MIN_ZOOM, OCCURRENCE_LAYERS, occurrenceProperties, REFERENCE_LAYER_IDS, REGION_FILL, SUBJECT_LAYERS, uncertaintyRadius, SHADE_LAYER, SHADE_SOURCE, type SourceId } from './style.ts';
import { ANCHORAGE_NOTE_LAYER, anchorageNote, HABITAT_NOTE_LAYERS, habitatNote, hauloutNote } from './map-note.ts';
import type { Occurrence, Stretch, StretchDay } from './types.ts';
import { renderMark, markStyles } from './hydrophone-mark.ts';
import { atHydrophone, latestStretch, markLines, markSide, lastHeardMs, speciesGroup, type Names } from './stretches.ts';
import { daySegments, imputedPositions, isArea, placeInSegment, segment2ties, segment2travelLine, travelArrows, type Segment, type TravelLineProperties } from './segments.ts';
import { createRef, ref } from 'lit/directives/ref.js';
import { compactMap } from './utils.ts';
import { areaRing, type Area, type Extent } from './extents.ts';
import UserLocationControl from './user-location-control.ts';
import LayerControl from './layer-control.ts';
import { DEFAULT_LAYERS, REFERENCE_LAYERS, type ReferenceLayer } from './reference-layers.ts';
import { hauloutPath, type HauloutSite } from './catalog.ts';
import { catalogCodes, loadCatalogCodes } from './individual-links.ts';
import { formatDate } from './date-format.ts';
import { creditsShape, zoomInShape, zoomOutShape } from './icons.ts';
import { PALETTES, type MapPalette, type MarkKey } from './map-palette.ts';
import { SchemeController } from './theme.ts';
import { KINDS, type DotKind } from './profile-map.ts';
import { fetchHauloutSites, NO_STRETCHES } from './read-path.ts';
import { shadePixels, type ShadePicture } from './shade.ts';
import { reportError } from './report-error.ts';
import { reportGeolocationError } from './geolocation-message.ts';
import { fromLonLat, mapZoom, permalinkZoom, toLonLat } from './map-view.ts';
import { SightingDrafts } from './sighting-drafts.ts';
import { now } from './clock.ts';
import { observationToday, observedDate } from './constants.ts';
import type { GroupKey } from './symbology.ts';

setWorkerUrl(maplibreWorker);
// The basemap's tiles are read from PMTiles archives on tiles.salishsea.io.
addProtocol('pmtiles', new Protocol().tile);

export type LayersChangeDetail = Set<ReferenceLayer>;

/** The map's position as permalinks carry it: EPSG:3857 metres and OpenLayers' zoom (see map-view.ts). */
export type MapMoveDetail = {
  center: [number, number];
  zoom: number;
}

const emptyCollection = (): FeatureCollection => ({type: 'FeatureCollection', features: []});

/** A square of `tolerance` pixels each way around a point, for hit-testing. */
/** A haul-out site's identity, for whether the note already names it. */
const hauloutKey = (feature: MapGeoJSONFeature) => `haulout:${feature.properties['id']}`;

const around = ({x, y}: {x: number, y: number}, tolerance: number): [PointLike, PointLike] =>
  [[x - tolerance, y - tolerance], [x + tolerance, y + tolerance]];

// A thin wrapper around imperative code driving MapLibre GL (decision 076).
@customElement('obs-map')
export class ObsMap extends LitElement {
  /** The sightings open forms are drawing. Exists before the map does, so a form can start one at any time. */
  public readonly drafts = new SightingDrafts(lonLat => this.ensureInViewport(lonLat));

  #map: MapLibreMap | undefined;
  #loaded = false;
  /** What each source should hold. Kept so data set before the map has loaded is drawn once it has. */
  readonly #data = new Map<SourceId, FeatureCollection>();
  /** The day's occurrences by id, as placed in their segments: what a click on a dot hands on. */
  #occurrences = new Map<string, Occurrence>();
  #travelLines: Feature<LineString | MultiLineString, TravelLineProperties>[] = [];
  /** The day's segments, whose rings are drawn again with the clock. */
  #segments: Segment[] = [];
  /** The tracks reported as undrawable since the data last changed, so each is reported once. */
  #reportedTracks = new Set<string>();
  #selectedId: string | null = null;
  /** The id of the feature drawn as selected: the occurrence's own, or its head's (`<id>~head`) where the head is drawn away from it (decision 126). */
  #selectedFeatureId: string | null = null;
  #hauloutsLoaded: Promise<void> | null = null;
  /** A frame asked for before the map existed or had a size. */
  #pendingFrame: Extent | null = null;
  #clock: ReturnType<typeof setInterval> | undefined;
  /** This browser can't make a map; put back on the page, it doesn't try (or report) again. */
  #cannotDraw = false;
  /** Stops waiting for a size to frame a region in, handing the region back for the next map. */
  #stopWaitingToFrame: (() => void) | null = null;
  /** The day's occurrences as placed in their segments, which the hearing-range rings of bouts are drawn from. */
  #placed: Occurrence[] = [];
  /** The day's stretches of detections, kept so the marks and rings are drawn again with the map (decision 125). */
  #stretchDay: StretchDay = NO_STRETCHES;
  /** Orcasound's hydrophones as loaded, before {@link #drawHydrophones} marks the one whose card is open. */
  #hydrophones: FeatureCollection | null = null;
  #names: Names = new Map();
  /** The Pacific day the stretches are of, checked against today at each draw: a tab left open past midnight must stop saying "heard 2 min ago" of yesterday. */
  #stretchesDate: string | null = null;
  /** The shade's picture, or null for none, kept as the sources' data is, to be given to a new or restored map. */
  #shade: ShadePicture | null = null;
  readonly #theme = new SchemeController(this);
  /** The colours the map is drawn in, which follow the page's in {@link #followScheme}. */
  #palette: MapPalette = PALETTES[this.#theme.scheme];
  /** The marks on the map, by hydrophone. */
  readonly #marks = new Map<string, {marker: Marker, side: 'left' | 'right'}>();

  /** Which reference layers are drawn (GH #453). A change made with the map's own control is dispatched as `layers-change`. */
  @property({attribute: false})
  public visibleLayers: ReadonlySet<ReferenceLayer> = DEFAULT_LAYERS;

  private layerControl = new LayerControl({
    palette: this.#palette,
    visible: this.visibleLayers,
    onChange: (detail: LayersChangeDetail) =>
      this.dispatchEvent(new CustomEvent('layers-change', {bubbles: true, composed: true, detail})),
  });

  @property({type: String, reflect: true})
  public focusedOccurrenceId: string | undefined
  /** Which mark the focused report means, where it has two (see {@link selectsHead}); a deep link or a reload says none, so the head. */
  @property({type: String}) focusedMark: SelectionMark = 'head';

  /** The stretch whose card the list shows as open, whose line in its hydrophone's mark shows as selected. */
  @property({attribute: false})
  public focusedStretch: Stretch | null = null;

  /**
   * What the active region covers, or `null` for "Everywhere".
   *
   * Everything outside is shaded. The point is GH #16: without it, panning past
   * the filter shows empty water that reads as "no whales were seen here" when
   * it means "we are not showing you this". The mask says which. The shade shows at
   * zoom 9 and further out; zoomed in past that, it would only grey the margins. The
   * region's edge is drawn at every zoom, because the Salish Sea's passes places people
   * zoom in on, where one report is shown and the next is not.
   */
  @property({attribute: false})
  public maskArea: Area | null = null;

  /** The starting centre, in EPSG:3857 metres, as the permalink gives it. */
  @property({type: Number, reflect: true})
  private centerX!: number

  @property({type: Number, reflect: true})
  private centerY!: number

  /** The starting zoom, in OpenLayers' numbering, as the permalink gives it. */
  @property({type: Number, reflect: true})
  private zoom!: number

  mapRef = createRef<HTMLDivElement>();

  static styles = [css`
:host {
  align-items: stretch;
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  overflow: hidden;
  position: relative;
}
/* What is under the pointer, or tapped (salish-o1cm): a haul-out site, the kelp or eelgrass,
   an anchorage, and the water region, the name a sighting there would be given (the basemap's
   decision 027), each while its layer is shown. */
.map-note {
  background: var(--color-surface-raised);
  border-radius: 8px;
  box-shadow: var(--shadow-float);
  font-size: var(--fs-body2);
  font-weight: 400;
  /* Bottom left: the zoom and location buttons hold the top left, the attribution the bottom right. */
  bottom: 0.5rem;
  left: 0.5rem;
  max-width: calc(100% - 4rem);
  padding: 0.25rem 0.5rem;
  pointer-events: none;
  position: absolute;
  z-index: 2;
}
#map {
  flex-grow: 1;
}
/* MapLibre's buttons and credits, in our colours. Its icons are pictures in a fixed grey, so ours
   are masks over a colour. Where the device sets its own colours, MapLibre's own rules stand. */
@media not (forced-colors: active) {
  .maplibregl-ctrl-group {
    background: var(--color-surface-raised);
  }
  .maplibregl-ctrl-group:not(:empty) {
    box-shadow: 0 0 0 2px var(--map-control-edge);
  }
  .maplibregl-ctrl-group button + button {
    border-top-color: var(--map-control-line);
  }
  .maplibregl-ctrl button:not(:disabled):hover, .maplibregl-ctrl button:not(:disabled):active {
    background-color: var(--map-control-hover);
  }
  .maplibregl-ctrl button.maplibregl-ctrl-zoom-in .maplibregl-ctrl-icon,
  .maplibregl-ctrl button.maplibregl-ctrl-zoom-out .maplibregl-ctrl-icon {
    background: var(--map-control-icon);
    mask: var(--shape) center / 29px 29px no-repeat;
  }
  .maplibregl-ctrl-zoom-in {
    --shape: ${unsafeCSS(zoomInShape)};
  }
  .maplibregl-ctrl-zoom-out {
    --shape: ${unsafeCSS(zoomOutShape)};
  }
  .maplibregl-ctrl-attrib.maplibregl-compact {
    background-color: var(--color-surface-raised);
    color: var(--color-text);
  }
  .maplibregl-ctrl-attrib a {
    color: var(--map-credit-link);
  }
  /* The button is the circle; its picture, the i, is a mask laid over it. */
  .maplibregl-ctrl-attrib-button, .maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button {
    background: none;
  }
  .maplibregl-ctrl-attrib-button::before {
    background: var(--color-text);
    content: "";
    inset: 0;
    mask: ${unsafeCSS(creditsShape)} center / 24px 24px no-repeat;
    position: absolute;
  }
  .maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button {
    background: var(--map-control-hover);
  }
}
user-location-control, layer-control {
  display: block;
}
/* Their colour is said here because Safari draws a button's own text in blue. */
user-location-control svg, layer-control svg.inline-icon {
  color: var(--color-text);
  fill: currentColor;
  height: 18px;
  vertical-align: middle;
  width: 18px;
}
layer-control {
  position: relative;
}
layer-control .layer-menu {
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: 4px;
  box-shadow: var(--shadow-popover);
  margin: 0.3em 0 0;
  padding: 0.4em 0.6em 0.5em;
  position: absolute;
  right: 0;
  top: 100%;
  white-space: nowrap;
}
layer-control legend {
  float: left;
  font-size: var(--fs-caption);
  font-weight: 400;
  padding: 0 0 0.2em;
  width: 100%;
}
layer-control label {
  align-items: center;
  clear: both;
  cursor: pointer;
  display: flex;
  font-size: var(--fs-body2);
  gap: 0.4em;
  padding: 0.2em 0;
}
layer-control .marker {
  display: inline-flex;
  height: 16px;
  justify-content: center;
  width: 16px;
}
layer-control .marker img, layer-control .marker svg {
  max-height: 16px;
  max-width: 16px;
}
user-location-control.active svg { color: var(--color-primary); }
/* Watching with no position yet, for up to 20 s after the first error: a
   pulse, so a wait that long doesn't read as a dead button; held at half
   strength for anyone who has asked for less motion. */
user-location-control.searching svg { animation: locate-pulse 1.2s ease-in-out infinite alternate; color: var(--color-primary); }
@keyframes locate-pulse { from { opacity: 1; } to { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) {
  user-location-control.searching svg { animation: none; opacity: 0.5; }
}
user-location-control.error svg { color: var(--color-error); }
@media (pointer: coarse) {
  layer-control label {
    font-size: var(--fs-body1);
    padding: 0.45em 0;
  }
}
  `, markStyles];

  public render() {
    return html`
      <link rel="stylesheet" href="${maplibreCSS}" type="text/css" />
      <div ${ref(this.mapRef)} id="map"></div>
      ${this.notes.length
        ? html`<div class="map-note" role="status">${this.notes.map(line => html`<div>${line}</div>`)}</div>`
        : nothing}
    `;
  }

  public firstUpdated(_changedProperties: PropertyValues): void {
    // Removed before its first render finished, it waits to be put back.
    if (this.isConnected)
      this.#build();
    // Load GeoJSON layers asynchronously
    this.loadReferenceLayer('viewpoints', () => import('./assets/orcanetwork-viewing-locations.geojson?raw'));
    this.loadReferenceLayer('hydrophones', () => import('./assets/orcasound-hydrophones.geojson?raw'));
    this.loadReferenceLayer('salmon', () => import('./assets/orcasalmon-counting-sites.geojson?raw'));
  }

  /** Make the map, with everything already set on the element drawn once it has loaded. */
  #build() {
    this.#usePalette(PALETTES[this.#theme.scheme]);
    const frame = this.#pendingFrame;
    this.#pendingFrame = null;
    let map: MapLibreMap;
    try {
      map = this.#map = this.#createMap();
    } catch (err) {
      // MapLibre needs WebGL2; without it the rest of the page still works. The
      // browser is no fault of ours, but how many visitors it leaves without a map
      // is worth knowing (OpenLayers drew on a plain canvas, which every browser
      // has), so it goes to Sentry as one issue, ignored until it escalates.
      this.#cannotDraw = true;
      if (err instanceof GPUInitializationError)
        reportError(this, "This browser can't draw the map. The list of sightings still works.", {cause: err, fingerprint: ['maplibre-no-webgl2']});
      else
        reportError(this, "Couldn't draw the map. The list of sightings still works.", {cause: err});
      return;
    }

    // A region asked for before the map existed, framed once it has a size.
    if (frame)
      this.frameExtentWhenReady(frame);
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new NavigationControl({showCompass: false}), 'top-left');
    if ('geolocation' in navigator)
      map.addControl(new UserLocationControl({
        onLocationUpdated: this.onLocationUpdated.bind(this),
        onLocationInactive: this.onLocationInactive.bind(this),
        onLocationError: (error, {waitedMs}) =>
          reportGeolocationError(this, error, {action: 'show your location', control: 'map', waitedMs}),
      }), 'top-left');
    map.addControl(this.layerControl, 'top-right');
    map.addControl(new AttributionControl({compact: true}), 'bottom-right');
    // Folded behind its button from the start, as OpenLayers' was. MapLibre opens
    // it on a wide map; its own button closes it, keeping its ARIA state right.
    map.once('load', () => {
      if (map.getContainer().querySelector('.maplibregl-compact-show'))
        map.getContainer().querySelector<HTMLButtonElement>('.maplibregl-ctrl-attrib-button')?.click();
    });

    map.on('load', () => {
      // The menu offers a layer only when the style has it: the water regions come with a
      // basemap version that has them.
      this.layerControl.available = new Set(REFERENCE_LAYERS.map(l => l.id)
        .filter(id => REFERENCE_LAYER_IDS[id].some(layer => map.getLayer(layer))));
      this.drafts.attach(map);
      // Each later style, the one just loaded being the first: the other scheme's, or the one
      // MapLibre rebuilds after a lost WebGL context.
      map.on('style.load', () => this.#onStyleLoad(map));
      this.#onStyleLoad(map);
      // OpenLayers announced the first view as a move, which is what first
      // writes a position into the URL; keep that.
      this.onMoveEnd();
    });
    // A phone takes back a background tab's WebGL context. MapLibre drops the
    // style with it, sources and all, and given the context back rebuilds the
    // style from a copy saved at the loss, a frame or more later. Data set in
    // between waits in #data, and everything is drawn again once the style is back.
    map.on('webglcontextlost', () => { this.#loaded = false; });
    // A hydrophone's badge is drawn the first time the map needs it: its name says what it shows.
    map.setMissingStyleImageResolver(id => {
      const image = badgeImage(id, this.#palette);
      if (image && !map.hasImage(id)) map.addImage(id, ...image);
    });
    map.on('click', this.onClick.bind(this));
    map.on('mousemove', this.onPointerMove.bind(this));
    // Not a finger's: the mouse events a browser makes up after a tap end with one, which would
    // clear the note the tap showed.
    map.on('mouseout', () => { if (this.#pointerType !== 'touch') this.#setNotes([]); });
    // Whether the last press or movement was a finger's, which MapLibre's events don't say: a tap
    // on a haul-out site names it before a second tap opens its page, and the mouse events a
    // browser makes up after a tap are not a pointer hovering.
    for (const type of ['pointerdown', 'pointermove'] as const)
      map.getCanvasContainer().addEventListener(type, (e: PointerEvent) => { this.#pointerType = e.pointerType; });
    map.on('moveend', this.onMoveEnd.bind(this));
    map.on('zoom', () => this.#applyMarkZoom());
    // A report's label is placed when the map draws, so a label's overlap is checked again once it has.
    map.on('idle', () => this.#applyMarkZoom());

    // The arrows' imputed positions say where the animals are now, so they move on with the clock.
    this.#clock = setInterval(() => {
      this.#drawImputedPositions();
      // "Heard 2 min ago" goes stale as fast.
      this.#drawMarks();
    }, 60_000);
  }

  #createMap(): MapLibreMap {
    return new MapLibreMap({
      container: this.mapRef.value!,
      style: baseStyle(this.#palette),
      // Past the basemap's coarse map, and zoomed out further than it goes, it draws
      // nothing, and the map would look broken there.
      maxBounds: BASEMAP_BOUNDS,
      minZoom: BASEMAP_MIN_ZOOM,
      center: toLonLat([this.centerX, this.centerY]),
      zoom: mapZoom(this.zoom),
      attributionControl: false,
      // A north-up map, as it has always been: nothing here reads a rotation.
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
      // No fading labels in and out: every move of a point being dragged
      // redraws the drawing layer, and would fade its label again each time.
      fadeDuration: 0,
    });
  }

  // Taken off the page, the map gives back its WebGL context and its worker; put
  // back, it is made again where it was, with the same data.
  override connectedCallback() {
    super.connectedCallback();
    if (this.hasUpdated && !this.#map && !this.#cannotDraw)
      this.#build();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this.#clock);
    this.drafts.detach();
    this.#stopWaitingToFrame?.();
    this.skipNextMoveEvent = false;
    const map = this.#map;
    if (!map)
      return;
    const {lng, lat} = map.getCenter();
    [this.centerX, this.centerY] = fromLonLat([lng, lat]);
    this.zoom = permalinkZoom(map.getZoom());
    this.#marks.clear();
    map.remove();
    this.#map = undefined;
    this.#loaded = false;
  }

  /** Draw everything on a style that has just loaded, unless the page has changed scheme since it was asked for. */
  #onStyleLoad(map: MapLibreMap) {
    this.#loaded = true;
    if (this.#followScheme()) return;
    const palette = this.#palette;
    const current = () => map === this.#map && this.#loaded && palette === this.#palette;
    addImages(map, palette, current).catch(err => {
      // An icon that arrived after the map was taken off the page has nowhere to go.
      if (current()) console.error('Failed to load map icons:', err);
    });
    this.#drawAll(map);
    this.drafts.render();
  }

  #usePalette(palette: MapPalette) {
    this.#palette = palette;
    this.layerControl.palette = palette;
  }

  /**
   * Give the map the page's colours (decision 155), and say whether that changed its style. Until
   * the new style loads, a frame or so later, nothing can be drawn, and what is set on the element
   * waits. While there is no style, before the first has loaded or while a phone has taken back
   * the WebGL context, this does nothing, and {@link #onStyleLoad} asks again.
   */
  #followScheme(): boolean {
    const palette = PALETTES[this.#theme.scheme];
    if (!this.#map || !this.#loaded || palette === this.#palette) return false;
    this.#usePalette(palette);
    this.#loaded = false;
    // Without `diff: false` MapLibre changes the old style in place, and keeps its images.
    this.#map.setStyle(baseStyle(palette), {diff: false});
    return true;
  }

  /** Everything set on the element, drawn on a map whose style has just loaded. */
  #drawAll(map: MapLibreMap) {
    for (const [id, data] of this.#data)
      map.getSource<GeoJSONSource>(id)!.setData(data);
    // A new or restored style has the shade's corners and no picture.
    this.#drawShade();
    this.#applyVisibility();
    this.#select(this.#selectedId);
    this.#drawMarks();
  }

  #setData(id: SourceId, data: FeatureCollection) {
    this.#data.set(id, data);
    if (this.#loaded)
      this.#map!.getSource<GeoJSONSource>(id)!.setData(data);
  }

  /** Shade the water with `picture` (shade.ts), or with nothing. */
  public setShade(picture: ShadePicture | null) {
    this.#shade = picture;
    this.#drawShade();
  }

  #drawShade() {
    if (!this.#loaded) return;
    const map = this.#map!, shade = this.#shade;
    // MapLibre reads an ImageData's bytes itself, and premultiplies them by their alpha.
    if (shade)
      map.getSource<ImageSource>(SHADE_SOURCE)!.updateImage({
        image: new ImageData(shadePixels(shade, this.#palette.shade), shade.width, shade.height), coordinates: shade.coordinates});
    map.setLayoutProperty(SHADE_LAYER, 'visibility', shade ? 'visible' : 'none');
  }

  protected onClick(evt: MapMouseEvent) {
    if (this.drafts.takeClick() || !this.#loaded)
      return;
    // The topmost feature only: a sighting drawn over a site is the sighting's
    // click, and a site under a sighting is not opened by it.
    const [top] = this.#map!.queryRenderedFeatures(around(evt.point, 2), {
      layers: [...SUBJECT_LAYERS, ...OCCURRENCE_LAYERS, ...CLICKABLE_REFERENCE_LAYERS],
    });
    // A haul-out site opens its page. A finger can't hover to see the site's name first, so its
    // first tap shows the note, as hovering does, and a second tap on the same site opens it.
    if (top?.properties['kind'] === 'Haulout' && this.#pointerType === 'touch' && this.#noteFor !== hauloutKey(top)) {
      this.#setNotes(this.#notesAt(evt.point, top), hauloutKey(top));
      return;
    }
    // A phone has no pointer to hover with: a tap on open water says what is there, and a tap
    // on anything else clears the note.
    this.#setNotes(top ? [] : this.#notesAt(evt.point));
    // One of an open subject's sightings: to its day, selected, which closes the subject.
    if (top && SUBJECT_LAYERS.includes(top.layer.id)) {
      const detail = {date: top.properties['date'], occurrenceId: top.properties['id']};
      this.dispatchEvent(new CustomEvent('go-to-occurrence', {bubbles: true, composed: true, detail}));
      return;
    }
    const occurrence = top && OCCURRENCE_LAYERS.includes(top.layer.id)
      ? this.#occurrences.get(top.properties['of'] ?? top.properties['id'])
      : undefined;
    if (occurrence) {
      // A press on a track's head, drawn at the end of its tie, selects the head there; one on the report's own dot, that dot.
      const head = top!.properties['of'] !== undefined;
      if (occurrence.id !== this.#selectedId || head !== (this.#selectedFeatureId !== occurrence.id)) {
        this.#select(occurrence.id, head);
        this.dispatchEvent(new CustomEvent('focus-occurrence', {bubbles: true, composed: true, detail: {...occurrence, mark: head ? 'head' : 'dot'} satisfies FocusDetail}));
      }
      return;
    }
    const kind = top?.properties['kind'];
    // A hydrophone that heard something today is the mark of its day, and opens its newest
    // stretch's card, which links to the hydrophone's page (decision 125). Handled before a
    // selected sighting is deselected: opening the stretch takes the focus from the sighting
    // itself, without a history entry of its own, where deselecting adds one.
    const marked = kind === 'Hydrophone' ? this.#markedAt(top!.properties['slug']) : undefined;
    if (marked) {
      this.#select(null);
      this.#openStretch(marked);
      return;
    }
    if (this.#selectedId) {
      this.#select(null);
      this.dispatchEvent(new CustomEvent('focus-occurrence', {bubbles: true, composed: true, detail: null}));
    }
    // A badge has no link of its own, and a tab opened on nothing is blank (GitHub #1023).
    if ((kind === 'Hydrophone' || kind === 'SalmonCountingSite') && top!.properties['url'])
      window.open(top!.properties['url'], '_blank');
    // Our own page, so the same tab: the map's state, this layer included, is
    // in the URL, and Back returns to it.
    else if (kind === 'Haulout')
      window.location.assign(hauloutPath({id: top!.properties['id'], name: top!.properties['name']}));
  }

  /** The note's lines: what is under the pointer, or was tapped (salish-o1cm). */
  @state() private notes: string[] = [];
  /** The haul-out site the note names, so a second tap on it opens its page. */
  #noteFor: string | null = null;
  #pointerType = 'mouse';

  #setNotes(notes: string[], noteFor: string | null = null) {
    // A new array only when the lines change, so a pointer moving over one place doesn't redraw.
    if (notes.length !== this.notes.length || notes.some((line, i) => line !== this.notes[i])) this.notes = notes;
    this.#noteFor = noteFor;
  }

  /**
   * What is at a point, a line each, while its layer is shown: the haul-out site on top, the
   * kelp or eelgrass, the anchorage, then the water region, from the most particular to the
   * broadest. Over a sighting, a hydrophone or a salmon counting site, only the region, which
   * tells where it is; the rest would be about what lies under it.
   */
  #notesAt(point: {x: number, y: number}, top?: MapGeoJSONFeature): string[] {
    const map = this.#map;
    if (!map) return [];
    // A basemap version without them has none of a layer's ids, and MapLibre refuses to query one it lacks.
    const at = (layers: string[], tolerance: number) => {
      const present = layers.filter(id => map.getLayer(id));
      return present.length ? map.queryRenderedFeatures(around(point, tolerance), {layers: present})[0] : undefined;
    };
    const lines: (string | null)[] = [];
    const haulout = top?.properties['kind'] === 'Haulout';
    if (!top || haulout) {
      if (haulout) lines.push(hauloutNote(top!.properties));
      if (this.visibleLayers.has('habitat')) {
        // A few pixels around the point, so a line along the shore can be found.
        const shape = at(HABITAT_NOTE_LAYERS, 3);
        if (shape) lines.push(habitatNote(shape.sourceLayer, shape.properties));
      }
      if (this.visibleLayers.has('anchorages')) {
        const anchorage = at([ANCHORAGE_NOTE_LAYER], 0);
        if (anchorage) lines.push(anchorageNote(anchorage.properties));
      }
    }
    if (this.visibleLayers.has('regions')) {
      const region = at([REGION_FILL], 0);
      lines.push((region?.properties['name'] as string | undefined) ?? null);
    }
    return lines.filter((line): line is string => !!line);
  }

  #featureAt(point: {x: number, y: number}): MapGeoJSONFeature | undefined {
    return this.#map!.queryRenderedFeatures(around(point, 2), {
      layers: [...SUBJECT_LAYERS, ...OCCURRENCE_LAYERS, ...CLICKABLE_REFERENCE_LAYERS],
    })[0];
  }

  // A site's name at any zoom, since its label shows only from zoom 12, and a
  // hand where a click goes somewhere.
  protected onPointerMove(evt: MapMouseEvent) {
    const target = this.mapRef.value;
    // A finger's movement is a drag, and the mouse events a browser makes up after a tap would clear its note.
    if (!target || !this.#loaded || this.drafts.busy || this.drafts.hovering || evt.originalEvent.buttons || this.#pointerType === 'touch')
      return;
    const feature = this.#featureAt(evt.point);
    this.#map!.getCanvas().style.cursor = feature ? 'pointer' : '';
    const layer = feature?.layer.id ?? '';
    const haulout = feature?.properties['kind'] === 'Haulout';
    // A haul-out site's name is in the note; a hydrophone's or a salmon counting site's, still the browser's tooltip.
    target.title = CLICKABLE_REFERENCE_LAYERS.includes(layer) && !haulout ? feature!.properties['name'] ?? ''
      : SUBJECT_LAYERS.includes(layer) ? feature!.properties['title'] ?? ''
      : '';
    this.#setNotes(this.#notesAt(evt.point, feature), haulout ? hauloutKey(feature!) : null);
  }

  private skipNextMoveEvent = false;

  protected onMoveEnd() {
    if (this.skipNextMoveEvent) {
      this.skipNextMoveEvent = false;
      return;
    }
    const {lng, lat} = this.#map!.getCenter();
    const detail: MapMoveDetail = {
      center: fromLonLat([lng, lat]),
      zoom: permalinkZoom(this.#map!.getZoom()),
    };
    this.dispatchEvent(new CustomEvent('map-move', {bubbles: true, composed: true, detail}));
  }

  /**
   * Programmatically set the map view (center and zoom)
   * @param x - X coordinate in EPSG:3857, as permalinks carry it
   * @param y - Y coordinate in EPSG:3857
   * @param zoom - Zoom level, in OpenLayers' numbering, as permalinks carry it
   * @param options - Optional configuration
   * @param options.skipEvent - If true, suppresses the 'map-move' event
   */
  public setView(x: number, y: number, zoom: number, options: {skipEvent?: boolean} = {}) {
    if (!this.#map) {
      this.centerX = x;
      this.centerY = y;
      this.zoom = zoom;
      return;
    }
    if (options.skipEvent)
      this.skipNextMoveEvent = true;
    this.#map.jumpTo({center: toLonLat([x, y]), zoom: mapZoom(zoom)});
  }

  private async loadReferenceLayer(id: 'viewpoints' | 'hydrophones' | 'salmon', load: () => Promise<{default: string}>) {
    try {
      const {default: geojsonText} = await load();
      const collection = JSON.parse(geojsonText) as FeatureCollection;
      if (id === 'hydrophones') {
        this.#hydrophones = collection;
        this.#drawHydrophones();
      } else
        this.#setData(id, collection);
    } catch (err) {
      console.error(`Failed to load ${id}:`, err);
    }
  }

  // Loaded the first time it is switched on (decision 058): hidden by default,
  // so most visits never ask for it.
  private loadHaulouts() {
    this.#hauloutsLoaded ??= fetchHauloutSites()
      .then(sites => {
        const located = sites.filter(({location}) => location.lon !== null && location.lat !== null);
        this.#setData('haulouts', {type: 'FeatureCollection', features: located.map(hauloutFeature)});
        // A polygon around each site, not a MapLibre circle, which is sized in
        // pixels: the ring is the site's radius on the water.
        this.#setData('haulout-rings', {type: 'FeatureCollection', features: located.map(({location, radius_m}) =>
          circle([location.lon!, location.lat!], radius_m / 1000, {steps: 64, units: 'kilometers'}))});
      })
      .catch(err => {
        // Not latched, so switching the layer off and on again retries.
        this.#hauloutsLoaded = null;
        reportError(this, "Couldn't load the haul-out sites.", {cause: err});
      });
  }

  /**
   * `draw` for each segment, the ones that work. One track that cannot be drawn (a day file holds
   * what no rule foresaw) is reported and left out, and the rest of the day's map still updates.
   * A given track is reported once until new data arrives (`setOccurrences`), however many draws
   * of it fail, the minute clock's included, so it is one message, not one a minute.
   */
  #eachSegment<T>(segments: readonly Segment[], what: string, draw: (segment: Segment) => T[]): T[] {
    return segments.flatMap(segment => {
      try {
        return draw(segment);
      } catch (err) {
        const track = segment.occurrences[0]!.id;
        if (!this.#reportedTracks.has(track)) {
          this.#reportedTracks.add(track);
          reportError(this, `Couldn't draw one track on the map (${what}). The rest is shown.`, {cause: err, fingerprint: ['track-draw-failed']});
        }
        return [];
      }
    });
  }

  public setOccurrences(occurrences: Occurrence[]) {
    this.#reportedTracks.clear();
    const segments = daySegments(occurrences);
    // A track whose placing fails is drawn as its plain reports: they are still on the map.
    const placed = this.#eachSegment(segments, 'its dots', placeInSegment);
    const placedIds = new Set(placed.map(o => o.id));
    placed.push(...segments.flatMap(s => s.occurrences).filter(o => !placedIds.has(o.id)));
    this.#placed = placed;
    this.#occurrences = new Map(placed.map(occurrence => [occurrence.id, occurrence]));
    this.#drawOccurrences();
    // A label rolls its identifiers up to matrilines, which only the catalogue knows: drawn
    // again when it arrives, from whatever the map holds by then. Without it, labels stay as drawn.
    if (catalogCodes() === null)
      loadCatalogCodes().then(() => {
        this.#drawOccurrences();
        this.#select(this.#selectedId);
      }, () => { /* labels keep every identifier, capped */ });
    this.#drawRings();

    this.#segments = segments;
    this.#travelLines = this.#eachSegment(segments, 'its line', segment => compactMap([segment], segment2travelLine));
    this.#setData('travel', {type: 'FeatureCollection', features: this.#travelLines});
    this.#setData('travel-ties', {type: 'FeatureCollection', features: this.#eachSegment(segments, 'its tie', segment2ties)});
    this.#setData('travel-arrows', {type: 'FeatureCollection', features: this.#eachSegment(segments, 'its arrows', travelArrows)});
    this.#drawImputedPositions();

    // Select the focused occurrence if one is set; otherwise drop a selection
    // whose occurrence is no longer on the map.
    const keep = this.focusedOccurrenceId ?? this.#selectedId;
    // What is already selected stays as it was selected; a focus set before the data came (a deep link, a
    // reload) is selected by the rule for the mark it means.
    const kept = keep ? this.#occurrences.get(keep) : undefined;
    // A report focused by name is resolved again each time the data changes where its head is (a build
    // may give it a tie after it was focused); one selected by a press stays as pressed.
    this.#select(kept ? keep! : null, kept && keep === this.focusedOccurrenceId ? selectsHead(kept, this.focusedMark) : undefined);
  }

  /**
   * Where the animals may have been (decision 077): a ring for each sighting that states how
   * far, and one for each hydrophone with stretches, whatever the species (decision 125),
   * which stands for the bouts there too. One ring per place, radius and colour: a hydrophone
   * that heard several bouts in a day would otherwise stack their rings into a darker one,
   * claiming nothing more.
   */
  #drawRings() {
    const hydrophones = this.#stretchDay.hydrophones;
    const rings = new Map(compactMap(this.#placed.filter(o => !(o.provider_slug === 'orcasound' && hydrophones.some(h => atHydrophone(o, h)))), uncertaintyRing)
      .map(ring => [JSON.stringify([ring.geometry, ring.properties]), ring]));
    for (const {id, location, hearing_range_m} of hydrophones)
      rings.set(`hearing:${id}`, {...circle([location.lon, location.lat], hearing_range_m / 1000, {steps: 64, units: 'kilometers'}),
        properties: {mark: 'heard' satisfies MarkKey}});
    this.#setData('uncertainty', {type: 'FeatureCollection', features: [...rings.values()]});
  }

  /**
   * The day's stretches of detections (decision 125): a label on the icon of each hydrophone
   * that heard any, and the hydrophone's hearing-range ring. `date` is the Pacific day they are
   * of: while it is today, each label says how long ago its hydrophone last heard anything.
   */
  public setStretches(day: StretchDay, names: Names, date: string) {
    this.#stretchDay = day;
    this.#names = names;
    this.#stretchesDate = date;
    this.#drawRings();
    this.#drawMarks();
    this.#drawHydrophones();
    // Which tracks a hydrophone's label speaks for changed with the day's stretches.
    this.#drawOccurrences();
    this.#select(this.#selectedId);
  }

  /** The day's reports as the map holds them, each with its dot and, where its track is tied, its head. */
  #drawOccurrences() {
    this.#setData('occurrences', {type: 'FeatureCollection', features: [...this.#occurrences.values()].flatMap(o => occurrenceFeatures(o, this.#atLabelledHydrophone(o)))});
  }

  /**
   * Whether a report is the head of a track with no sighting, drawn at a hydrophone that has a
   * label that day (decision 125): from the zoom the label shows at, it speaks for the track's
   * bouts, and the track's label is left out (salish-42ia). Otherwise the hydrophone's label,
   * which gives way to a track's label, was hidden at the latest bout's hydrophone and shown at
   * the others, so two hydrophones that heard the same animals looked different.
   */
  #atLabelledHydrophone(occurrence: Occurrence): boolean {
    if (!occurrence.isLast || occurrence.headAt || !isArea(occurrence)) return false;
    const day = this.#stretchDay;
    return day.hydrophones.some(h => atHydrophone(occurrence, h) && markLines(day, h.id, this.#names).length > 0);
  }

  /**
   * The stretch heard most recently at the hydrophone with this slug, if it has a mark. Found
   * by slug, not by the clicked feature's position: MapLibre gives that back rounded to its
   * tile's grid, which at its zoom 7 moves Bush Point 1.1e-4° (GitHub #1023).
   */
  #markedAt(slug: string | undefined): Stretch | undefined {
    const hydrophone = slug ? this.#stretchDay.hydrophones.find(h => h.slug === slug) : undefined;
    return hydrophone ? latestStretch(this.#stretchDay, hydrophone.id) : undefined;
  }

  /**
   * The hydrophones' icons, the one whose stretch's card is open marked `selected`, which the
   * style draws solid (salish-9hjz.7). Matched by slug, as a press on an icon is ({@link #markedAt}).
   */
  #drawHydrophones() {
    const all = this.#hydrophones;
    if (!all) return;
    const focused = this.focusedStretch;
    const open = focused ? this.#stretchDay.hydrophones.find(h => h.id === focused.hydrophone)?.slug : undefined;
    this.#setData('hydrophones', {...all, features: all.features.map(feature =>
      ({...feature, properties: {...feature.properties, selected: open !== undefined && feature.properties?.['slug'] === open}}))});
  }

  #openStretch(stretch: Stretch) {
    this.dispatchEvent(new CustomEvent('focus-stretch', {bubbles: true, composed: true, detail: stretch}));
  }

  /** Labels show from this zoom (MapLibre's), and the hydrophones' badges below it. */
  static readonly MARK_MIN_ZOOM = HYDROPHONE_LABEL_MIN_ZOOM;

  /** The layers a label must not cover: every report's dot or bone, a track's label, and an open subject's sightings. */
  static readonly MARK_AVOIDS = [...SUBJECT_LAYERS, ...OCCURRENCE_LAYERS, 'selected-dot', 'selected-bone', 'selected-label'];

  /**
   * Show each label from MARK_MIN_ZOOM, unless it would lie over a report or a track's
   * label: then it is hidden, and the report stays readable. The hydrophone's icon still
   * opens the stretch, and the day's list has its card. Markers and dots move together
   * when the map pans, so this runs only on zooming and when the map settles.
   */
  #applyMarkZoom() {
    const map = this.#map;
    if (!map) return;
    const tooFar = map.getZoom() < ObsMap.MARK_MIN_ZOOM;
    const layers = this.#loaded ? ObsMap.MARK_AVOIDS.filter(id => map.getLayer(id)) : [];
    const canvas = map.getContainer().getBoundingClientRect();
    for (const {marker} of this.#marks.values()) {
      const element = marker.getElement();
      if (tooFar) {
        element.hidden = true;
        continue;
      }
      // Shown, to be measured.
      element.hidden = false;
      const box = element.getBoundingClientRect();
      element.hidden = layers.length > 0 && map.queryRenderedFeatures(
        [[box.left - canvas.left, box.top - canvas.top], [box.right - canvas.left, box.bottom - canvas.top]],
        {layers},
      ).length > 0;
    }
  }

  #drawMarks() {
    const map = this.#map;
    if (!map || !this.#loaded) return;
    const day = this.#stretchDay;
    for (const [id, {marker}] of this.#marks)
      if (!day.hydrophones.some(h => h.id === id)) {
        marker.remove();
        this.#marks.delete(id);
      }
    const badges: Feature[] = [];
    for (const hydrophone of day.hydrophones) {
      const lines = markLines(day, hydrophone.id, this.#names);
      const latest = latestStretch(day, hydrophone.id);
      if (!lines.length || !latest) continue;
      badges.push({type: 'Feature', geometry: {type: 'Point', coordinates: [hydrophone.location.lon, hydrophone.location.lat]},
        properties: {kind: 'Hydrophone', name: hydrophone.name, slug: hydrophone.slug,
          badge: badgeImageId(lines.map(line => [speciesGroup(this.#names, line.species), line.confirmed]))}});
      let marker = this.#marks.get(hydrophone.id)?.marker;
      const side = markSide(day, hydrophone);
      // A marker's anchor is fixed when it is made, so one whose side has changed (a neighbour
      // came or went with another day) is made again, or its label would lie over the other's.
      if (marker && this.#marks.get(hydrophone.id)!.side !== side) {
        marker.remove();
        this.#marks.delete(hydrophone.id);
        marker = undefined;
      }
      if (!marker) {
        const element = document.createElement('div');
        element.className = 'hmark';
        // The map would take a press on a label as a press on the map.
        for (const type of ['click', 'dblclick', 'mousedown', 'pointerdown', 'touchstart'])
          element.addEventListener(type, event => event.stopPropagation());
        marker = new Marker({element, anchor: side === 'left' ? 'top-right' : 'top-left', offset: [side === 'left' ? -12 : 12, 12]})
          .setLngLat([hydrophone.location.lon, hydrophone.location.lat])
          .addTo(map);
        this.#marks.set(hydrophone.id, {marker, side});
      }
      renderMark(marker.getElement(), {
        name: hydrophone.name,
        lines,
        latest,
        lastHeardMs: this.#stretchesDate === observationToday().toString() ? lastHeardMs(hydrophone) : null,
        nowMs: now(),
        names: this.#names,
        focused: this.focusedStretch,
      }, stretch => this.#openStretch(stretch));
    }
    this.#setData('hydrophone-badges', {type: 'FeatureCollection', features: badges});
    this.#applyMarkZoom();
  }

  #drawImputedPositions() {
    const time = now();
    this.#setData('travel-now', {type: 'FeatureCollection', features: this.#eachSegment(this.#segments, 'its rings', segment => imputedPositions(segment, time))});
  }

  /**
   * Mark an occurrence selected, drawing it again on top in the selection's style; `null`
   * clears it. `head` selects the head of its track where that is drawn away from the
   * report, at the end of the track's tie (decision 126), and not the report's own dot.
   */
  #select(id: string | null, head?: boolean) {
    // Drawn again (the data changed) it stays as it was selected.
    head ??= id !== null && id === this.#selectedId && !!this.#selectedFeatureId?.endsWith('~head');
    if (this.#loaded && this.#selectedFeatureId)
      this.#map!.setFeatureState({source: 'occurrences', id: this.#selectedFeatureId}, {selected: false});
    this.#selectedId = id;
    const occurrence = id ? this.#occurrences.get(id) : undefined;
    const features = occurrence ? occurrenceFeatures(occurrence, this.#atLabelledHydrophone(occurrence)) : [];
    const feature = (head ? features[1] : undefined) ?? features[0];
    this.#selectedFeatureId = occurrence && feature ? String(feature.properties!['id']) : null;
    this.#setData('selected', {type: 'FeatureCollection', features: feature ? [feature] : []});
    if (this.#loaded && this.#selectedFeatureId)
      this.#map!.setFeatureState({source: 'occurrences', id: this.#selectedFeatureId}, {selected: true});
  }

  #applyVisibility() {
    if (!this.#loaded) return;
    for (const [layer, ids] of Object.entries(REFERENCE_LAYER_IDS))
      for (const id of ids)
        // A basemap layer is there only in a version that has it, such as the water regions.
        if (this.#map!.getLayer(id))
          this.#map!.setLayoutProperty(id, 'visibility', this.visibleLayers.has(layer as ReferenceLayer) ? 'visible' : 'none');
  }

  protected willUpdate(changedProperties: PropertyValues): void {
    this.#followScheme();
    if (changedProperties.has('visibleLayers')) {
      this.#applyVisibility();
      // What the note said may be about a layer just hidden; the next move or tap says it again.
      this.#setNotes([]);
      this.layerControl.visible = this.visibleLayers;
      if (this.visibleLayers.has('habitat'))
        this.loadHaulouts();
    }
    if (changedProperties.has('focusedStretch')) {
      this.#drawMarks();
      this.#drawHydrophones();
    }
    if (changedProperties.has('maskArea'))
      this.#setData('mask', this.maskArea ? maskCollection(this.maskArea) : emptyCollection());
    if ((changedProperties.has('focusedOccurrenceId') || changedProperties.has('focusedMark')) && this.focusedOccurrenceId) {
      const occurrence = this.#occurrences.get(this.focusedOccurrenceId);
      if (occurrence) {
        const head = selectsHead(occurrence, this.focusedMark);
        if (occurrence.id !== this.#selectedId || head !== this.#selectedFeatureId?.endsWith('~head')) this.#select(occurrence.id, head);
        this.ensureInViewport(head && occurrence.headAt ? occurrence.headAt : [occurrence.location.lon, occurrence.location.lat]);
      }
    }
    // Another kind of card opened (a stretch's): no dot is selected any more.
    else if (changedProperties.has('focusedOccurrenceId') && !this.focusedOccurrenceId && this.#selectedId)
      this.#select(null);
  }

  /**
   * An animal's or group's sightings, drawn in place of the day's while it is open in the
   * sidebar (decision 096), or null to take them off. Older reports are fainter; the
   * newest is larger. When none of them is in view, the map frames them.
   */
  public setSubjectSightings(sightings: readonly SubjectSighting[] | null, animal: GroupKey) {
    this.#setData('subject', {type: 'FeatureCollection', features: sightings ? subjectFeatures(sightings, animal) : []});
    const map = this.#map;
    if (!map || !sightings?.length || sightings.some(({lon, lat}) => map.getBounds().contains([lon, lat])))
      return;
    const lons = sightings.map(s => s.lon), lats = sightings.map(s => s.lat);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      {padding: 40, maxZoom: mapZoom(12), animate: false});
  }

  /**
   * Frame a few reports, as a line of the day in brief opens them (decision 138), with room
   * round them for their labels, which run right of the dot; no closer than zoom 12 (in the
   * permalinks' numbering).
   */
  public frameReports(lonLats: readonly [number, number][]) {
    const map = this.#map;
    if (!map || !lonLats.length)
      return;
    const lons = lonLats.map(([lon]) => lon), lats = lonLats.map(([, lat]) => lat);
    // On a small map the room shrinks with it: padding wider than the map frames nothing.
    const {clientWidth: w, clientHeight: h} = map.getContainer();
    const padding = {top: Math.min(100, h * 0.2), bottom: Math.min(80, h * 0.15), left: Math.min(120, w * 0.15), right: Math.min(240, w * 0.3)};
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      {padding, maxZoom: mapZoom(12), animate: false});
  }

  /** Bring a point into view, zooming in to zoom 12 (in the permalinks' numbering) to show it, if it is off screen. */
  public ensureInViewport(lonLat: [number, number]) {
    const map = this.#map;
    if (!map || map.getBounds().contains(lonLat))
      return;
    map.easeTo({center: lonLat, zoom: mapZoom(12)});
  }

  public zoomToExtent(extent: Extent) {
    if (!this.#map) {
      this.#pendingFrame = extent;
      return;
    }
    this.#map.fitBounds(bounds(extent), {animate: false});
  }

  /**
   * Like {@link zoomToExtent}, but safe to call before the map is on screen:
   * before it exists, the frame waits for it; before its element has
   * been laid out, the frame waits for the first size, since fitting to a
   * viewport of no size fits nothing.
   */
  public frameExtentWhenReady(extent: Extent) {
    const map = this.#map;
    if (!map) {
      this.#pendingFrame = extent;
      return;
    }
    const container = map.getContainer();
    if (container.clientWidth > 0 && container.clientHeight > 0) {
      this.zoomToExtent(extent);
      return;
    }
    this.#stopWaitingToFrame?.();
    const onResize = () => {
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      map.off('resize', onResize);
      this.#stopWaitingToFrame = null;
      this.zoomToExtent(extent);
    };
    map.on('resize', onResize);
    this.#stopWaitingToFrame = () => {
      map.off('resize', onResize);
      this.#stopWaitingToFrame = null;
      this.#pendingFrame = extent;
    };
  }

  #userLocationShown = false;

  public onLocationUpdated({longitude, latitude}: {longitude: number; latitude: number}) {
    if (!this.#userLocationShown)
      this.ensureInViewport([longitude, latitude]);
    this.#userLocationShown = true;
    this.#setData('user-location', {type: 'FeatureCollection', features: [
      {type: 'Feature', geometry: {type: 'Point', coordinates: [longitude, latitude]}, properties: {}},
    ]});
  }

  public onLocationInactive() {
    this.#userLocationShown = false;
    this.#setData('user-location', emptyCollection());
  }
}

const bounds = ([west, south, east, north]: Extent): LngLatBoundsLike => [[west, south], [east, north]];

function occurrenceFeature(occurrence: Occurrence, atLabelledHydrophone = false): Feature | undefined {
  const {lat, lon} = occurrence.location;
  if (lon == null || lat == null) {
    console.error(`Occurrence ${occurrence.id} missing location: ${JSON.stringify(occurrence.location)}`);
    return undefined;
  }
  return {type: 'Feature', geometry: {type: 'Point', coordinates: [lon, lat]},
    properties: {...occurrenceProperties(occurrence), ...(atLabelledHydrophone && {atLabelledHydrophone})}};
}

/** What a focus of a report means where it has two marks (decision 126). */
export type SelectionMark = 'head' | 'dot';

/** What a `focus-occurrence` event carries: the report, and which mark was meant when it is known. */
export type FocusDetail = Occurrence & {mark?: SelectionMark};

/**
 * THE RULE for which mark an action on a report means, where the report has two: its own dot at
 * the hydrophone and, when its track is tied to its range, the track's head at the tie's end
 * (decision 126). An action on the track or its label (a press on the head, the day list's track
 * card, a link or a reload, which name the report and not a mark) means the head. An action on
 * the report itself (a press on its dot, its own card in the list) means its dot. A report with
 * one mark has the one. The mark is not in the address, so a reload after a press on the bout's
 * own dot comes back on the head.
 */
export function selectsHead(occurrence: Pick<Occurrence, 'headAt'>, mark: SelectionMark): boolean {
  return mark === 'head' && !!occurrence.headAt;
}

/**
 * The mark that applies to the report now focused: the one an explicit press or card named for
 * that very report, else the head. A link, Back and Forward, a reload and a change of day name a
 * report and no mark, so after any of them the focus means the head; a press on a dot means the
 * dot only until the focused report changes.
 */
export function markFor(focusedId: string | null | undefined, named: {id: string, mark: SelectionMark} | null): SelectionMark {
  return named && named.id === focusedId ? named.mark : 'head';
}

/**
 * An occurrence's dot, and when it is the head of a track whose tie ends away from it
 * (decision 126), the head too, at the tie's end: larger, ringed in white and labelled,
 * under an id of its own and naming the report it stands for, which a click opens.
 */
function occurrenceFeatures(occurrence: Occurrence, atLabelledHydrophone = false): Feature[] {
  const dot = occurrenceFeature(occurrence, atLabelledHydrophone);
  if (!dot) return [];
  if (!occurrence.headAt) return [dot];
  const head: Feature = {
    type: 'Feature',
    geometry: {type: 'Point', coordinates: occurrence.headAt},
    properties: {...occurrenceProperties({...occurrence, headAt: undefined}), id: `${occurrence.id}~head`, of: occurrence.id},
  };
  return [dot, head];
}

/**
 * Where the animal may have been, when its source says so (decision 077): a polygon
 * in longitude and latitude, so its radius is true on the water.
 */
function uncertaintyRing(occurrence: Occurrence): Feature | undefined {
  const radius = uncertaintyRadius(occurrence);
  const {lat, lon} = occurrence.location;
  if (!radius || lon == null || lat == null)
    return undefined;
  const ring = circle([lon, lat], radius / 1000, {steps: 64, units: 'kilometers'});
  return {...ring, properties: {mark: occurrenceProperties(occurrence).mark}};
}

/**
 * One of an open subject's sightings: which report, when, and where (decision 096), and on
 * a matriline, how the report reached it (salish-fwyt.7).
 */
export interface SubjectSighting {
  occurrence_id: string;
  observed_at: string;
  lon: number;
  lat: number;
  kind?: DotKind;
}

/**
 * The subject's sightings as the map draws them: faded from the newest to the oldest. A
 * matriline's are coloured by kind, as its page's map is, and the most direct are drawn
 * over the others; an animal's take `animal`'s, their species'.
 */
export function subjectFeatures(sightings: readonly SubjectSighting[], animal: GroupKey): Feature[] {
  const times = sightings.map(s => Date.parse(s.observed_at));
  const newest = Math.max(...times), oldest = Math.min(...times);
  const span = newest - oldest;
  return sightings.map((s, i) => {
    const date = observedDate(s.observed_at);
    return {
      type: 'Feature',
      geometry: {type: 'Point', coordinates: [s.lon, s.lat]},
      properties: {
        id: s.occurrence_id,
        date: date.toString(),
        title: `Reported ${formatDate(date, {day: 'numeric', month: 'short', year: 'numeric'})}`,
        mark: (s.kind ?? animal) satisfies MarkKey,
        // From a quarter for the oldest to nearly whole for the newest, so the newest read first.
        opacity: span ? 0.25 + 0.7 * (times[i]! - oldest) / span : 0.95,
        newest: times[i] === newest,
        // Drawn over lower keys: the newest on top, then the most direct kind.
        sort: times[i] === newest ? KINDS.length : KINDS.length - 1 - KINDS.indexOf(s.kind ?? 'own'),
      },
    };
  });
}

function hauloutFeature({id, name, location}: HauloutSite): Feature {
  return {
    type: 'Feature',
    geometry: {type: 'Point', coordinates: [location.lon!, location.lat!]},
    properties: {kind: 'Haulout', id, name},
  };
}

/**
 * Shade the world outside the active region: one polygon covering everything,
 * with the region punched out as a hole.
 */
export function maskCollection(area: Area): FeatureCollection {
  // ±85 rather than ±90: the Mercator projection is undefined at the poles.
  const outer = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  // Wound opposite to the outer ring, per the GeoJSON convention for holes.
  const hole = areaRing(area).reverse();
  return {type: 'FeatureCollection', features: [
    {type: 'Feature', geometry: {type: 'Polygon', coordinates: [outer, hole]}, properties: {}},
  ]};
}

declare global {
  interface HTMLElementTagNameMap {
    "obs-map": ObsMap;
  }
}
