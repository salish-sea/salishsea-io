import { describe, expect, it } from 'vitest';
import basemap from './basemap-style.json' with { type: 'json' };
import { ANCHORAGE_NOTE_LAYER, anchorageNote, HABITAT_NOTE_LAYERS, habitatNote, hauloutNote } from './map-note.ts';

describe('habitatNote', () => {
  it("says a Washington kelp bed's year and who monitors it", () => {
    expect(habitatNote('kelp', {source: 'kelpforestswa', year: 2024, bed: true}))
      .toBe('Kelp bed in 2024, from the Kelp Forest Monitoring Alliance');
  });

  it("says a British Columbia kelp bed's species, and that it is undated", () => {
    expect(habitatNote('kelp', {source: 'crims', species: 'bull kelp', bed: true}))
      .toBe("Kelp bed (bull kelp), from British Columbia's coastal surveys, undated");
    expect(habitatNote('kelp', {source: 'crims', bed: true}))
      .toBe("Kelp bed, from British Columbia's coastal surveys, undated");
  });

  it("says Washington DNR's eelgrass areas are not beds' outlines", () => {
    expect(habitatNote('eelgrass', {source: 'svmp', bed: false}))
      .toBe("Eelgrass recorded at one of Washington DNR's monitoring sites: where it grows, not a bed's outline");
  });

  it('says who surveyed an eelgrass bed and when, without the company form or code', () => {
    expect(habitatNote('eelgrass', {source: 'netforce', year: 2021, surveyor: 'Moran Coastal and Ocean Resources Inc. / CORI', bed: true}))
      .toBe('Eelgrass bed, surveyed in 2021 by Moran Coastal and Ocean Resources');
    expect(habitatNote('eelgrass', {source: 'netforce', year: 2009, surveyor: 'Mayne Island Conservancy / MICS', bed: true}))
      .toBe('Eelgrass bed, surveyed in 2009 by Mayne Island Conservancy');
  });

  it('says eelgrass along the shore was seen from the air', () => {
    expect(habitatNote('eelgrass', {source: 'netforce', year: 2019, surveyor: 'Hakai Institute'}))
      .toBe('Eelgrass seen along the shore from the air in 2019 by Hakai Institute');
  });

  it('says nothing of a layer it does not know', () => {
    expect(habitatNote('anchorages', {})).toBeNull();
    expect(habitatNote(undefined, {})).toBeNull();
  });

  it("reads layers the basemap's style has", () => {
    const ids = new Set(basemap.layers.map(l => l.id));
    for (const id of [...HABITAT_NOTE_LAYERS, ANCHORAGE_NOTE_LAYER]) expect(ids.has(id), id).toBe(true);
  });
});

describe('anchorageNote', () => {
  it("is an anchorage's name, with what it is for when it isn't a general one", () => {
    expect(anchorageNote({name: "Captain's Pass Anchorage", kind: 'general', source: 'dfo'})).toBe("Captain's Pass Anchorage");
    expect(anchorageNote({name: 'Anchorage Number 9', kind: 'explosives', source: 'noaa'})).toBe('Anchorage Number 9 (for ships carrying explosives)');
    expect(anchorageNote({name: 'Port Townsend Anchorage', kind: 'emergency', source: 'noaa'})).toBe('Port Townsend Anchorage (for emergencies)');
    expect(anchorageNote({kind: 'general'})).toBeNull();
  });
});

describe('hauloutNote', () => {
  it("says a haul-out site's name and what it is", () => {
    expect(hauloutNote({name: 'Smith Island (E. side)', kind: 'Haulout'})).toBe('Haul-out site: Smith Island (E. side)');
    expect(hauloutNote({kind: 'Haulout'})).toBeNull();
  });
});
