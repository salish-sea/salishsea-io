// @vitest-environment jsdom
/** Dragging the selected report's point with Option held, on a stand-in for the map. */

import { describe, expect, test, vi } from 'vitest';

import { dragPoint, type DragMap, type MoveEvent, type PressEvent } from './review-drag.ts';

function drag({altKey = true, button = 0, over = 'a', selected = 'a' as string | null, to = 20} = {}) {
  let press!: (e: PressEvent) => void, move: ((e: MoveEvent) => void) | null = null;
  const map = {
    on: (type: string, a: unknown, b?: unknown) => { if (type === 'mousedown') press = b as typeof press; else move = a as typeof move; },
    off: () => { move = null; },
  } as unknown as DragMap;
  const moving = vi.fn(), moved = vi.fn(), prevented = vi.fn();
  dragPoint(map, 'points', {movable: () => selected, moving, moved});
  press({point: {x: 0, y: 0}, originalEvent: {button, altKey}, features: [{properties: {id: over}}], preventDefault: prevented});
  (move as ((e: MoveEvent) => void) | null)?.({point: {x: to, y: 0}, lngLat: {lng: -122.4, lat: 48.1}});
  window.dispatchEvent(new MouseEvent('mouseup'));
  return {moving, moved, prevented, listening: () => move !== null};
}

describe('dragging a point', () => {
  test('with Option held, moves the selected report and keeps the map still', () => {
    const {moving, moved, prevented, listening} = drag();
    expect(prevented).toHaveBeenCalled();
    expect(moving.mock.calls).toEqual([[{id: 'a', lon: -122.4, lat: 48.1}], [null]]);
    expect(moved).toHaveBeenCalledWith({id: 'a', lon: -122.4, lat: 48.1});
    expect(listening()).toBe(false);
  });

  test.each([
    ['without the key', {altKey: false}],
    ['with another button', {button: 2}],
    ['on another report’s point', {over: 'b'}],
    ['with nothing selected', {selected: null}],
  ])('%s, leaves the press to the map', (_, how) => {
    const {moving, moved, prevented} = drag(how);
    for (const spy of [moving, moved, prevented]) expect(spy).not.toHaveBeenCalled();
  });

  test('a press that doesn’t move is a click', () => {
    const {moved, listening} = drag({to: 2});
    expect(moved).not.toHaveBeenCalled();
    expect(listening()).toBe(false);
  });
});
