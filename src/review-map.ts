/**
 * The review page's map (decision 152): every report of the day on the site's basemap, coloured
 * by group, each group's line coloured by the speed it implies, the selected report's area, and
 * the reader's other places for it, numbered as the table lists them.
 */

import { circle } from '@turf/circle';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { css, html, LitElement } from 'lit';
import type { PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { createRef, ref } from 'lit/directives/ref.js';
import { addProtocol, AttributionControl, GPUInitializationError, LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import maplibreCSS from 'maplibre-gl/dist/maplibre-gl.css?url';
import maplibreWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';

import { mapControlStyles } from './map-controls.ts';
import { PALETTES } from './map-palette.ts';
import { STAFF_PLACED_M } from './reading-margins.ts';
import { isBout } from './review-correction.ts';
import { moveByPointer } from './review-drag.ts';
import { OTHER_COLOUR, SPEED_STEPS, type ReviewDay, type ReviewRow } from './review-day.ts';
import { reviewColour } from './review-palette.ts';
import { BASEMAP_BOUNDS, BASEMAP_MIN_ZOOM, baseStyle } from './style.ts';
import { SchemeController, type Scheme } from './theme.ts';

setWorkerUrl(maplibreWorker);
addProtocol('pmtiles', new Protocol().tile);

const SOURCES = ['review-area', 'review-route', 'review-lines', 'review-points'] as const;
type Drawn = Feature<Point | LineString | Polygon>;
const collection = (features: Drawn[]): FeatureCollection => ({type: 'FeatureCollection', features});

/** The site's basemap in one scheme, with the review's own layers, empty until drawn. */
export function reviewStyle(scheme: Scheme): StyleSpecification {
  const base = baseStyle(PALETTES[scheme]);
  // White by day, the ground a mark is drawn on; and the ring round the selected report.
  const ground = PALETTES[scheme].inside;
  const selected = reviewColour('var(--review-selected)', scheme);
  // The line into the selected report, the one its "since the one before" measures, is thicker.
  const width: ExpressionSpecification = ['case', ['get', 'selected'], 7, 3];
  const order: ExpressionSpecification = ['case', ['get', 'selected'], 1, 0];
  const colour: ExpressionSpecification = ['get', 'colour'];
  return {
    ...base,
    sources: {...base.sources, ...Object.fromEntries(SOURCES.map(id => [id, {type: 'geojson' as const, data: collection([])}]))},
    layers: [
      ...base.layers,
      {id: 'review-area', type: 'fill', source: 'review-area', paint: {'fill-color': colour, 'fill-opacity': 0.12}},
      {id: 'review-area-line', type: 'line', source: 'review-area', paint: {'line-color': colour, 'line-width': 1.5, 'line-dasharray': [3, 2]}},
      {id: 'review-route', type: 'line', source: 'review-route', paint: {'line-color': colour, 'line-width': 4, 'line-opacity': 0.5}},
      {id: 'review-lines', type: 'line', source: 'review-lines', filter: ['!', ['get', 'beyond']], layout: {'line-sort-key': order}, paint: {'line-color': colour, 'line-width': width}},
      {id: 'review-lines-beyond', type: 'line', source: 'review-lines', filter: ['get', 'beyond'], layout: {'line-sort-key': order}, paint: {'line-color': colour, 'line-width': width, 'line-dasharray': [2, 1.5]}},
      {
        id: 'review-points', type: 'circle', source: 'review-points',
        paint: {
          'circle-radius': ['case', ['get', 'selected'], 9, 6],
          'circle-color': ['case', ['get', 'facebook'], colour, ground],
          'circle-stroke-color': ['case', ['get', 'selected'], selected, ['get', 'facebook'], ground, colour],
          'circle-stroke-width': ['case', ['get', 'selected'], 3, 2],
        },
      },
    ],
  };
}

@customElement('review-map')
export class ReviewMap extends LitElement {
  static styles = [mapControlStyles, css`
    :host { display: block; min-height: 0; position: relative; }
    .map { height: 100%; width: 100%; }
    .legend {
      background: var(--color-surface-raised);
      border: 1px solid var(--color-border);
      border-radius: 4px;
      font-size: var(--fs-caption);
      font-weight: 400;
      left: 8px;
      max-width: 16rem;
      padding: 0 8px;
      position: absolute;
      top: 8px;
    }
    .legend summary { cursor: pointer; line-height: 44px; min-height: 44px; }
    .legend ul { list-style: none; margin: 0; padding: 0 0 8px; }
    .legend li { align-items: center; display: flex; gap: 8px; }
    .swatch { border-top: 4px solid; display: inline-block; width: 24px; }
    .dot { border: 2px solid; border-radius: 50%; box-sizing: border-box; display: inline-block; height: 12px; width: 12px; margin: 0 6px; }
    .number {
      background: var(--color-surface-raised);
      border: 2px solid var(--color-text);
      border-radius: 50%;
      box-sizing: border-box;
      font-family: var(--font-sans);
      font-size: var(--fs-caption);
      font-weight: 400;
      height: 20px;
      line-height: 16px;
      text-align: center;
      width: 20px;
    }
    .legend .number { flex: none; margin: 0 2px; }
    .cannot { margin: 16px; position: absolute; top: 0; }
  `];

  private readonly theme = new SchemeController(this);
  /** The scheme of the style the map has, or has been asked to load. */
  private scheme: Scheme = this.theme.scheme;

  @property({attribute: false}) day: ReviewDay | null = null;
  @property({attribute: false}) selected: string | null = null;
  /** The row's “Move it on the map” is pressed. */
  @property({type: Boolean}) armed = false;
  @state() private cannotDraw = false;
  private gesture: ReturnType<typeof moveByPointer> | undefined;

  /** Where a point being dragged is now. */
  private dragging: {id: string, lon: number, lat: number} | null = null;
  private container = createRef<HTMLDivElement>();
  private map: MapLibreMap | undefined;
  private loaded = false;
  private markers: Marker[] = [];
  private fitted: string | null = null;
  /** A report was chosen and the map hasn't yet brought it into view, as while a style loads. */
  private chose = false;
  /** A group asked to be shown before the map had loaded: it takes the place of the day's first fit. */
  private pendingFit: readonly ReviewRow[] | null = null;

  override render() {
    return html`
      <link rel="stylesheet" href=${maplibreCSS}>
      <div class="map" ${ref(this.container)}></div>
      ${this.cannotDraw ? html`<p class="cannot" role="alert">This browser can’t draw the map.</p>` : ''}
      <details class="legend" open>
        <summary>Key</summary>
        <ul>
          <li><span class="dot" style="background:${OTHER_COLOUR};border-color:${OTHER_COLOUR}"></span>a Facebook report</li>
          <li><span class="dot" style="border-color:${OTHER_COLOUR}"></span>a published report</li>
          <li><span class="number" aria-hidden="true">1</span>the selected report’s other places, numbered as in its row</li>
          ${SPEED_STEPS.map((s, i) => html`<li><span class="swatch" style="border-top-color:${s.colour};border-top-style:${i === 3 ? 'dashed' : 'solid'}"></span>${s.label}</li>`)}
        </ul>
      </details>`;
  }

  override firstUpdated() {
    try {
      this.scheme = this.theme.scheme;
      this.map = new MapLibreMap({
        container: this.container.value!,
        style: reviewStyle(this.scheme),
        maxBounds: BASEMAP_BOUNDS,
        minZoom: BASEMAP_MIN_ZOOM,
        center: [-122.9, 48.2],
        zoom: 8,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        maxPitch: 0,
      });
    } catch (err) {
      if (!(err instanceof GPUInitializationError)) throw err;
      this.cannotDraw = true;
      return;
    }
    const map = this.map;
    map.addControl(new NavigationControl({showCompass: false}), 'top-right');
    map.addControl(new AttributionControl({compact: true}), 'bottom-right');
    map.on('load', () => this.listen(map));
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.gesture?.dispose();
    this.map?.remove();
    this.map = undefined;
    this.loaded = false;
  }

  private listen(map: MapLibreMap) {
    const element = map.getCanvasContainer();
    this.gesture = moveByPointer({
      element,
      pointsAt: ({x, y}, r) => map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], {layers: ['review-points']})
        .flatMap(f => typeof f.properties['id'] === 'string' ? [f.properties['id']] : []),
      unproject: ({x, y}) => map.unproject([x, y]),
      pan: on => on ? map.dragPan.enable() : map.dragPan.disable(),
      cursor: name => { map.getCanvas().style.cursor = name; },
    }, {
      selected: () => {
        const row = this.day?.groups.flatMap(g => g.rows).find(r => r.id === this.selected);
        return row && !isBout(row.id) ? {id: row.id, placed: !!row.place} : null;
      },
      armed: () => this.armed,
      moving: at => { this.dragging = at; this.draw(); },
      moved: at => this.emit('review-move', at),
    });
    map.on('click', 'review-points', e => {
      const id = e.features?.[0]?.properties['id'];
      if (typeof id === 'string' && !this.gesture!.consumed()) this.emit('review-select', id);
    });
    // Each later style: the other scheme's, or the one MapLibre rebuilds after a lost WebGL context.
    map.on('style.load', () => this.onStyleLoad());
    this.onStyleLoad();
  }

  /** Draw on a style that has just loaded, unless the page has changed scheme since it was asked for. */
  private onStyleLoad() {
    this.loaded = true;
    if (!this.followScheme()) this.draw();
  }

  /**
   * Give the map the page's colours (decision 155), and say whether that changed its style. The
   * camera, the markers and the listeners stay, so nothing moves.
   */
  private followScheme(): boolean {
    const {scheme} = this.theme;
    if (!this.map || !this.loaded || scheme === this.scheme) return false;
    this.scheme = scheme;
    this.loaded = false;
    // Without `diff: false` MapLibre changes the old style in place, and keeps its images.
    this.map.setStyle(reviewStyle(scheme), {diff: false});
    return true;
  }

  private emit(name: 'review-select' | 'review-move', detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, {detail, bubbles: true, composed: true}));
  }

  override updated(changed: PropertyValues) {
    this.followScheme();
    const before = changed.get('day') as ReviewDay | null | undefined;
    if (before && before.date !== this.day?.date) {
      this.pendingFit = null;
      this.chose = false;
    }
    if (changed.has('armed') && this.map) this.map.getCanvas().style.cursor = this.armed ? 'crosshair' : '';
    // A selection that arrives with a new reading of the day came from the page's address,
    // not from a press on the report, and doesn't move the map.
    if (changed.has('selected')) this.chose = !changed.has('day');
    if (this.loaded && ['day', 'selected'].some(p => changed.has(p))) this.draw();
  }

  /** Shows these rows' points, as after a press on a group's heading. */
  fit(rows: readonly ReviewRow[]) {
    if (!this.loaded) this.pendingFit = rows;
    const points = rows.flatMap(r => r.place ? [[r.place.lon, r.place.lat] as [number, number]] : []);
    if (!this.map || !points.length) return;
    const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0]!, points[0]!));
    this.map.fitBounds(bounds, {padding: 48, maxZoom: 12, animate: false});
  }

  /** After the day's first fit, only a choice of report (`chose`) may move the map. */
  private draw() {
    const map = this.map, day = this.day;
    // A style on its way has no sources yet: onStyleLoad draws.
    if (!map || !this.loaded) return;
    if (!day) {
      // Nothing of a day no longer shown stays on the map.
      for (const id of SOURCES) map.getSource<GeoJSONSource>(id)!.setData(collection([]));
      for (const marker of this.markers) marker.remove();
      this.markers = [];
      this.fitted = null;
      return;
    }
    const hex = (role: string) => reviewColour(role, this.scheme);
    const put = (id: typeof SOURCES[number], features: Drawn[]) => map.getSource<GeoJSONSource>(id)!.setData(collection(features));
    const dragged = (r: ReviewRow) => r.id === this.dragging?.id && r.place
      ? {...r, place: {...r.place, lon: this.dragging.lon, lat: this.dragging.lat, line: undefined,
          radiusKm: (r.corrections.place?.kind === 'dragged' ? r.corrections.place.radius_m : STAFF_PLACED_M) / 1000}} : r;
    const rows = new Map(day.groups.flatMap(g => g.rows.map(r => [r.id, {row: dragged(r), colour: g.colour}] as const)));
    const point = (r: ReviewRow): [number, number] => [r.place!.lon, r.place!.lat];
    const lineString = (coordinates: [number, number][], properties: Record<string, unknown>): Drawn =>
      ({type: 'Feature', geometry: {type: 'LineString', coordinates}, properties});

    put('review-points', [...rows.values()].filter(({row}) => row.place).map(({row, colour}): Drawn => ({
      type: 'Feature', geometry: {type: 'Point', coordinates: point(row)},
      properties: {id: row.id, colour: hex(colour), facebook: row.facebook, selected: row.id === this.selected},
    })));
    put('review-lines', [...day.hops].map(([id, hop]) => lineString(
      [point(rows.get(hop.from)!.row), point(rows.get(id)!.row)],
      {colour: hex(hop.step === null ? OTHER_COLOUR : SPEED_STEPS[hop.step].colour), beyond: hop.step === 3, selected: id === this.selected})));

    const chosen = this.selected ? rows.get(this.selected) : undefined;
    const place = chosen?.row.place;
    put('review-area', chosen && place?.radiusKm && !place.line
      ? [{...circle([place.lon, place.lat], place.radiusKm, {units: 'kilometers', steps: 64}), properties: {colour: hex(chosen.colour)}}] : []);
    const route = place?.line ?? chosen?.row.others.find(o => o.line)?.line;
    put('review-route', chosen && route ? [lineString(route, {colour: hex(chosen.colour)})] : []);

    for (const marker of this.markers) marker.remove();
    this.markers = (chosen?.row.others ?? []).map((other, i) => {
      const element = document.createElement('div');
      element.className = 'number';
      element.textContent = String(i + 1);
      element.title = other.name;
      return new Marker({element}).setLngLat([other.lon, other.lat]).addTo(map);
    });

    // The day is fitted once, so a refresh never moves the map under the curator.
    if (this.fitted !== day.date) {
      const all = [...rows.values()].map(v => v.row);
      if (all.some(r => r.place)) {
        this.fitted = day.date;
        this.fit(this.pendingFit ?? all);
        this.pendingFit = null;
      }
    } else if (this.chose && place && !map.getBounds().contains([place.lon, place.lat])) map.jumpTo({center: [place.lon, place.lat]});
    this.chose = false;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'review-map': ReviewMap,
  }
}
