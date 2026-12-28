/**
 * What a basemap style draws, without its colours: its sources, and its layers with everything but
 * their colours. The site changes between a version's light and dark styles in place (decision
 * 155), so the two must be alike in this. The order in which a layer's shapes are drawn goes with
 * their colours, where two overlap.
 */
export function withoutColours({sources, layers}: {sources: unknown, layers: readonly object[]}) {
  const isColour = (property: string) => property.endsWith('-color') || property === 'fill-sort-key';
  const plain = (properties: unknown) => Object.fromEntries(Object.entries(properties ?? {}).filter(([name]) => !isColour(name)));
  return {sources, layers: (layers as Record<string, unknown>[]).map(layer =>
    ({...layer, paint: plain(layer['paint']), layout: plain(layer['layout'])}))};
}
