import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { latLonInBoundsValidator, observerLocationValidator, parseLonLat } from './sighting-form-data.ts';
import { findViewingLocations, lonLatText, readViewingLocations, viewingLocationAt, viewingLocationNamed } from './viewing-locations.ts';

const locations = readViewingLocations(JSON.parse(readFileSync('src/assets/orcanetwork-viewing-locations.geojson', 'utf-8')));
const found = (text: string) => findViewingLocations(locations, text).map(({label}) => label);

describe('the viewing locations by name (decision 157)', () => {
  test.each([
    ['lime kiln', 'Lime Kiln Point State Park'],
    ['Lime Point', 'Lime Kiln Point State Park'],
    // The list shortens Fort here and Point below; people do the opposite, or neither.
    ['fort worden', 'Ft Worden Park / Marine Science Center Pier'],
    ['ft casey', 'Fort Casey State Park #1'],
    ['norwegian point', 'Norwegian Pt. County Park'],
    ['pt robinson', 'Point Robinson'],
    // Punctuation is as people type it, or left out.
    ['ebeys', "Ebey's Landing Beach & Bluffs"],
    ['w.r. hicks', 'W.R. Hicks County Park'],
    ['fort casey 2', 'Fort Casey State Park #2'],
    ['constellation', 'Charles Richey Sr / Constellation Park Viewpoint'],
    ['meadow point', 'Golden Gardens Park-Meadow Point'],
  ])('"%s" finds %s first', (text, label) => {
    expect(found(text)[0]).toBe(label);
  });

  test('the place in parentheses finds a location too, and tells apart three of one name', () => {
    expect(found('edmonds')).toContain('Sunset Ave North');
    expect(findViewingLocations(locations, 'westside preserve').map(({area}) => area))
      .toEqual(['north pullout', 'middle pullout', 'south pullout']);
  });

  test('coordinates, or nothing, find nothing', () => {
    expect(found('')).toEqual([]);
    expect(found('47')).toEqual([]);
    expect(found('48.5159, -123.1526')).toEqual([]);
  });

  test('a whole name typed out is its location, unless there are several', () => {
    expect(viewingLocationNamed(locations, 'fort ebey state park')?.label).toBe('Fort Ebey State Park');
    expect(viewingLocationNamed(locations, 'Westside Preserve (middle pullout)')?.area).toBe('middle pullout');
    expect(viewingLocationNamed(locations, 'Westside Preserve')).toBeNull();
    expect(viewingLocationNamed(locations, 'Fort Ebey')).toBeNull();
    expect(viewingLocationNamed(locations, '')).toBeNull();
  });

  test('each one is inside the form\'s bounds, and named again from the coordinates the form writes for it', () => {
    for (const location of locations) {
      const text = lonLatText(location.lonLat);
      expect(latLonInBoundsValidator(text), location.label).toBeUndefined();
      expect(viewingLocationAt(locations, parseLonLat(text))).toBe(location);
    }
  });

  test('no name reads as coordinates', () => {
    expect(locations.filter(({label, area}) => parseLonLat(label) || parseLonLat(`${label} (${area})`))).toEqual([]);
  });
});

describe('the observer location\'s complaint', () => {
  test('asks for a name from the list, or coordinates, when it holds other words', () => {
    expect(observerLocationValidator('my porch')).toMatch(/Choose one as you type/);
    expect(observerLocationValidator('my porch, Edmonds')).toMatch(/Choose one as you type/);
  });
  test('is the coordinates\' own otherwise', () => {
    expect(observerLocationValidator('')).toBeUndefined();
    expect(observerLocationValidator('48.5159, -123.1526')).toBeUndefined();
    expect(observerLocationValidator('48.5159')).toBe(latLonInBoundsValidator('48.5159'));
    expect(observerLocationValidator('10.5, 10.5')).toMatch(/latitude/);
  });
});
