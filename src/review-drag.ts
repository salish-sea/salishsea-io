/**
 * Moving the selected report's point on the review page's map (decision 152): a press on it
 * with Option (Alt) held drags the point; without the key the press is the map's, and pans.
 * A selected report with no place has no point, and is placed by a click with the key held.
 */

type LngLat = {lng: number, lat: number};
type Point = {x: number, y: number};
export type PressEvent = {
  point: Point,
  originalEvent: {button: number, altKey: boolean},
  features?: {properties: Record<string, unknown> | null}[],
  preventDefault(): void,
};
export type MoveEvent = {point: Point, lngLat: LngLat};
/** What of MapLibre's map this needs. */
export type DragMap = {
  on(type: 'mousedown', layer: string, listener: (e: PressEvent) => void): unknown,
  on(type: 'mousemove', listener: (e: MoveEvent) => void): unknown,
  off(type: 'mousemove', listener: (e: MoveEvent) => void): unknown,
};

/** A press that moves less than this is a click. */
const SLOP_PX = 4;

/**
 * `movable` is the report whose point may be dragged, or null. `moving` hears where it is
 * during the drag, `moved` where it was let go; `moving(null)` ends the drag.
 */
export function dragPoint(map: DragMap, layer: string, {movable, moving, moved}: {
  movable: () => string | null,
  moving: (at: {id: string, lon: number, lat: number} | null) => void,
  moved: (at: {id: string, lon: number, lat: number}) => void,
}): void {
  map.on('mousedown', layer, press => {
    const id = movable();
    if (press.originalEvent.button !== 0 || !press.originalEvent.altKey || id === null) return;
    // Where points are stacked, the selected report's is the one moved.
    if (!press.features?.some(f => f.properties?.['id'] === id)) return;
    press.preventDefault(); // the map's own pan
    let at: {id: string, lon: number, lat: number} | null = null;
    const move = (e: MoveEvent) => {
      if (!at && Math.hypot(e.point.x - press.point.x, e.point.y - press.point.y) < SLOP_PX) return;
      at = {id, lon: e.lngLat.lng, lat: e.lngLat.lat};
      moving(at);
    };
    map.on('mousemove', move);
    // On the window, so that letting go off the map ends the drag too.
    window.addEventListener('mouseup', () => {
      map.off('mousemove', move);
      if (!at) return;
      moving(null);
      moved(at);
    }, {once: true});
  });
}

export type ClickEvent = {point: Point, lngLat: LngLat, originalEvent: {altKey: boolean}};
/** What of MapLibre's map this needs. */
export type ClickMap = {
  on(type: 'click', listener: (e: ClickEvent) => void): unknown,
  queryRenderedFeatures(point: Point, options: {layers: string[]}): unknown[],
};

/** `unplaced` is the selected report that has no place, or null. A click on a report's point selects it, as ever. */
export function placeByClick(map: ClickMap, layer: string, {unplaced, placed}: {
  unplaced: () => string | null,
  placed: (at: {id: string, lon: number, lat: number}) => void,
}): void {
  map.on('click', e => {
    const id = unplaced();
    if (!e.originalEvent.altKey || id === null || map.queryRenderedFeatures(e.point, {layers: [layer]}).length) return;
    placed({id, lon: e.lngLat.lng, lat: e.lngLat.lat});
  });
}
