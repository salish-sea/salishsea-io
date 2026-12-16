/**
 * What a kelp or eelgrass shape on the map is, in one sentence, for the note the map shows
 * under the pointer or a tap while the Habitat layer is on (salish-o1cm). The shapes are the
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
