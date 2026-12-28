// @vitest-environment jsdom
/** Moving or placing the selected report's point, by pointer, on a stand-in for the map. */

import { afterEach, describe, expect, test, vi } from 'vitest';

import { moveByPointer, type GestureMap, type Point } from './review-drag.ts';

let dispose = () => {};
afterEach(() => dispose());

/** The selected report's point is at 0,0; another report's at 200,0. */
function setup({armed = false, selected = {id: 'a', placed: true} as {id: string, placed: boolean} | null} = {}) {
  const element = document.createElement('div');
  const map = {
    element,
    pointsAt: ({x, y}: Point, r: number) => [...selected?.placed && Math.hypot(x, y) <= r ? [selected.id] : [],
      ...Math.hypot(x - 200, y) <= r ? ['b'] : []],
    unproject: ({x, y}: Point) => ({lng: x, lat: y}),
    pan: vi.fn(), cursor: vi.fn(),
  } satisfies GestureMap;
  const moving = vi.fn(), moved = vi.fn();
  const gesture = moveByPointer(map, {selected: () => selected, armed: () => armed, moving, moved});
  dispose = gesture.dispose;
  const send = (target: EventTarget, type: string, x: number, {alt = false, button = 0, buttons = 1, pointerType = 'mouse', isPrimary = true} = {}) => {
    const event = new MouseEvent(type, {clientX: x, clientY: 0, altKey: alt, button, buttons, bubbles: true});
    Object.assign(event, {pointerId: 1, pointerType, isPrimary});
    Object.defineProperty(event, 'isPrimary', {value: isPrimary});
    target.dispatchEvent(event);
  };
  const down = (x: number, how = {}) => send(element, 'pointerdown', x, how);
  const move = (x: number, how = {}) => send(window, 'pointermove', x, how);
  const up = (x: number, how = {}) => send(window, 'pointerup', x, how);
  const hover = (x: number, how = {}) => send(element, 'pointermove', x, how);
  return {map, moving, moved, gesture, down, move, up, hover};
}

describe.each([['armed, by mouse', true, {}], ['armed, by touch', true, {pointerType: 'touch'}], ['with Option held', false, {alt: true}]])(
  'dragging the point, %s', (_, armed, how) => {
    test('moves it and keeps the map still', () => {
      const {map, moving, moved, down, move, up, gesture} = setup({armed});
      down(0, how);
      move(50, how);
      up(60, how);
      expect(map.pan.mock.calls).toEqual([[false], [true]]);
      expect(moving.mock.calls).toEqual([[{id: 'a', lon: 50, lat: 0}], [null]]);
      expect(moved).toHaveBeenCalledWith({id: 'a', lon: 60, lat: 0});
      expect(gesture.consumed()).toBe(true);
    });
  });

describe('what is left to the map', () => {
  test.each([
    ['a drag without the key, unarmed', {}, {}],
    ['another button', {armed: true}, {button: 2}],
    ['nothing selected', {armed: true, selected: null}, {}],
  ])('%s', (_, state, how) => {
    const {map, moving, moved, down, move, up, gesture} = setup(state);
    down(0, how);
    move(50, how);
    up(50, how);
    for (const spy of [map.pan, moving, moved]) expect(spy).not.toHaveBeenCalled();
    expect(gesture.consumed()).toBe(false);
  });

  test('armed, a drag away from the point pans', () => {
    const {map, moved, down, move, up} = setup({armed: true});
    down(100);
    move(150);
    up(150);
    expect(map.pan).not.toHaveBeenCalled();
    expect(moved).not.toHaveBeenCalled();
  });
});

describe('a click or tap', () => {
  test.each([['by mouse', {}], ['by touch', {pointerType: 'touch'}]])('armed, puts the point there, %s', (_, how) => {
    const {moved, down, up, gesture} = setup({armed: true});
    down(100, how);
    up(100, how);
    expect(moved).toHaveBeenCalledWith({id: 'a', lon: 100, lat: 0});
    expect(gesture.consumed()).toBe(true);
  });

  test('armed, on the point itself, moves nothing', () => {
    const {moved, down, up} = setup({armed: true});
    down(1);
    up(1);
    expect(moved).not.toHaveBeenCalled();
  });

  test('with Option held, places a report with no point', () => {
    const {moved, down, up} = setup({selected: {id: 'a', placed: false}});
    down(100, {alt: true});
    up(100, {alt: true});
    expect(moved).toHaveBeenCalledWith({id: 'a', lon: 100, lat: 0});
  });

  test.each([
    ['a plain click', {selected: {id: 'a', placed: false}}, 100, {}],
    ['Option-click for a report that has a point', {}, 100, {alt: true}],
    ['Option-click on another report’s point', {selected: {id: 'a', placed: false}}, 200, {alt: true}],
  ])('%s places nothing', (_, state, x, how) => {
    const {moved, down, up} = setup(state);
    down(x, how);
    up(x, how);
    expect(moved).not.toHaveBeenCalled();
  });
});

describe('an abandoned drag saves nothing', () => {
  test.each([
    ['the button was let go unheard', (t: ReturnType<typeof setup>) => t.move(80, {buttons: 0})],
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}))],
    ['the touch is cancelled', () => window.dispatchEvent(new Event('pointercancel'))],
    ['a second finger', (t: ReturnType<typeof setup>) => t.down(90, {isPrimary: false})],
  ])('%s', (_, happen) => {
    const t = setup({armed: true});
    t.down(0);
    t.move(50);
    happen(t);
    t.move(100);
    t.up(100);
    expect(t.moved).not.toHaveBeenCalled();
    expect(t.moving).toHaveBeenLastCalledWith(null);
    expect(t.map.pan).toHaveBeenLastCalledWith(true);
  });

  test('Escape during a drag is marked as used, and still heard by the page', () => {
    const heard = vi.fn((e: Event) => e.defaultPrevented);
    const {down} = setup({armed: true});
    window.addEventListener('keydown', heard);
    down(0);
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}));
    window.removeEventListener('keydown', heard);
    expect(heard).toHaveReturnedWith(true);
  });
});

test('the cursor says the point can be moved while armed or with Option held', () => {
  const armed = setup({armed: true});
  armed.hover(0);
  expect(armed.map.cursor).toHaveBeenLastCalledWith('move');
  armed.hover(100);
  expect(armed.map.cursor).toHaveBeenLastCalledWith('crosshair');
  armed.gesture.dispose();

  const plain = setup();
  plain.hover(0);
  expect(plain.map.cursor).toHaveBeenLastCalledWith('pointer');
  window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Alt'}));
  expect(plain.map.cursor).toHaveBeenLastCalledWith('move');
});
