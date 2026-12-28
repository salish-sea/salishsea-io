/**
 * Moving the selected report's point on the review page's map (decision 152), by mouse or touch.
 * Armed by the row's “Move it on the map”: a press-and-drag on the point moves it, and a click or
 * tap anywhere on the map puts it there. Without that, Option (Alt) held does the same for a drag
 * of the point, and for a click when the report has no place. Any other press is the map's.
 */

export type Point = {x: number, y: number};
export type At = {id: string, lon: number, lat: number};
/** What this needs of the map. */
export type GestureMap = {
  /** The element the map's own gestures are heard on. */
  element: HTMLElement,
  /** The reports whose points are within `radius` pixels. */
  pointsAt(point: Point, radius: number): string[],
  unproject(point: Point): {lng: number, lat: number},
  /** Whether a drag pans the map. */
  pan(on: boolean): void,
  cursor(name: '' | 'pointer' | 'move' | 'crosshair'): void,
};

/** A press that moves less than this is a click. */
const SLOP_PX = 4;
/** How near a press counts as on a point: a finger covers more than a cursor's tip. */
const reach = (e: PointerEvent) => e.pointerType === 'touch' ? 22 : 6;

/**
 * `selected` is the selected report whose point may be moved, or null. `moving` hears where it is
 * during a drag, and null when the drag ends or is abandoned; `moved` where it was put.
 * `consumed` says whether the last press was used here, so that its click selects nothing.
 */
export function moveByPointer(map: GestureMap, {selected, armed, moving, moved}: {
  selected: () => {id: string, placed: boolean} | null,
  armed: () => boolean,
  moving: (at: At | null) => void,
  moved: (at: At) => void,
}): {consumed: () => boolean, dispose: () => void} {
  let press: {pointer: number, start: Point, id: string, onPoint: boolean, at: At | null} | null = null;
  let consumed = false;
  let last: {point: Point, alt: boolean, radius: number} | null = null;

  const pointOf = (e: PointerEvent): Point => {
    const box = map.element.getBoundingClientRect();
    return {x: e.clientX - box.left, y: e.clientY - box.top};
  };
  const at = (id: string, point: Point): At => {
    const {lng, lat} = map.unproject(point);
    return {id, lon: lng, lat};
  };

  const showCursor = () => {
    if (!last) return;
    const report = selected(), on = map.pointsAt(last.point, last.radius);
    const can = report && (armed() || last.alt);
    map.cursor(press?.at || (can && on.includes(report.id)) ? 'move' : report && armed() ? 'crosshair' : on.length ? 'pointer' : '');
  };

  const end = () => {
    if (!press) return;
    const {onPoint, at} = press;
    press = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', abandon);
    window.removeEventListener('blur', abandon);
    window.removeEventListener('keydown', escape, true);
    if (onPoint) map.pan(true);
    if (at) moving(null);
  };
  const abandon = () => end();
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); // tells the page the drag used it: its Escape disarms, and keeps the selection
    consumed = true;
    end();
  };
  const move = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.pointer) return;
    // The button was let go where the page couldn't hear it.
    if (!(e.buttons & 1)) { end(); return; }
    const point = pointOf(e);
    if (!press.at && Math.hypot(point.x - press.start.x, point.y - press.start.y) < SLOP_PX) return;
    if (!press.onPoint) { end(); return; } // a drag of the map
    press.at = at(press.id, point);
    consumed = true;
    moving(press.at);
  };
  const up = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.pointer) return;
    const {id, onPoint, at: dragged} = press;
    const point = pointOf(e);
    end();
    if (dragged || !onPoint) moved(at(id, point));
  };

  const down = (e: PointerEvent) => {
    // A second finger makes it a pinch.
    if (!e.isPrimary) { end(); return; }
    end();
    consumed = false;
    const report = selected();
    if (!report || e.button !== 0 || !(armed() || e.altKey)) return;
    const start = pointOf(e), on = map.pointsAt(start, reach(e));
    const onPoint = on.includes(report.id);
    // Unarmed, a click places only a report that has no point, and not on another's.
    if (!onPoint && !armed() && (report.placed || on.length)) return;
    press = {pointer: e.pointerId, start, id: report.id, onPoint, at: null};
    consumed = true;
    if (onPoint) map.pan(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', abandon);
    window.addEventListener('blur', abandon);
    window.addEventListener('keydown', escape, true);
  };

  const hover = (e: PointerEvent) => {
    last = {point: pointOf(e), alt: e.altKey, radius: reach(e)};
    showCursor();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Alt' || !last) return;
    last.alt = e.type === 'keydown';
    showCursor();
  };
  map.element.addEventListener('pointerdown', down);
  map.element.addEventListener('pointermove', hover);
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', key);

  return {
    consumed: () => consumed,
    dispose: () => {
      end();
      map.element.removeEventListener('pointerdown', down);
      map.element.removeEventListener('pointermove', hover);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    },
  };
}
