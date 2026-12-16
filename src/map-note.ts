/**
 * The lines of the note the map shows for what is under the pointer, or tapped (salish-o1cm):
 * a haul-out site's name, what a kelp or eelgrass shape is, an anchorage's name, and the water
 * region, each while its layer is shown. The water region's line is its name alone, as a
 * sighting's card gives it, so it needs nothing here.
 *
 * What a kelp or eelgrass shape on the map is, in one sentence, while the Habitat layer is on. The shapes are the
 * basemap's (its decision 033), in its `habitat` archive's layers `kelp` and `eelgrass`, each
 * with its `source` and, where the source gives them, `year`, `species`, `surveyor` and `bed`.
 *
 * The beds carry no names to label them by, so the note says what kind of evidence a shape
 * is, which matters most for Washington's eelgrass: DNR's monitoring areas are where eelgrass
 * was recorded, not outlines of beds.
 */

type Properties = Record<string, unknown>;

/** The basemap's layers that the note reads, as `HABITAT_LAYERS` in its style names them. */
export const HABITAT_NOTE_LAYERS = ['habitat_kelp', 'habitat_eelgrass', 'habitat_eelgrass_shore'];

/** A surveyor as NETForce names it, without the company form or the code after the slash. */
function surveyorName(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return value.split(' / ')[0]!.replace(/,? Inc\.?$/, '').trim();
}

const year = (value: unknown) => typeof value === 'number' ? ` in ${value}` : '';

export function habitatNote(layer: string | undefined, properties: Properties): string | null {
  const source = properties['source'];
  if (layer === 'kelp') {
    const species = typeof properties['species'] === 'string' ? ` (${properties['species']})` : '';
    if (source === 'kelpforestswa') return `Kelp bed${year(properties['year'])}, from the Kelp Forest Monitoring Alliance`;
    if (source === 'crims') return `Kelp bed${species}, from British Columbia's coastal surveys, undated`;
    return `Kelp bed${species}`;
  }
  if (layer === 'eelgrass') {
    if (source === 'svmp') return "Eelgrass recorded at one of Washington DNR's monitoring sites: where it grows, not a bed's outline";
    const by = surveyorName(properties['surveyor']);
    const surveyed = `${year(properties['year'])}${by ? ` by ${by}` : ''}`;
    // NETForce's aerial video gives lines along the shore, which carry no `bed`.
    if (properties['bed'] === true) return `Eelgrass bed, surveyed${surveyed}`;
    return `Eelgrass seen along the shore from the air${surveyed}`;
  }
  return null;
}

/** The basemap's layer of anchorage areas (its decision 032), each with its `name` and `kind`. */
export const ANCHORAGE_NOTE_LAYER = 'anchorage_areas';

/** An anchorage's name, and what it is for when it isn't a general anchorage, as the US charts class them. */
export function anchorageNote(properties: Properties): string | null {
  const name = properties['name'];
  if (typeof name !== 'string' || !name) return null;
  const kind = properties['kind'];
  if (kind === 'explosives') return `${name} (for ships carrying explosives)`;
  if (kind === 'emergency') return `${name} (for emergencies)`;
  return name;
}

/** A haul-out site's name, saying what it is, since its label on the map shows only from zoom 12. */
export function hauloutNote(properties: Properties): string | null {
  const name = properties['name'];
  return typeof name === 'string' && name ? `Haul-out site: ${name}` : null;
}
