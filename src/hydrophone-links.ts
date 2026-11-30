import type { FeatureCollection } from 'geojson';

let urls: Promise<Map<string, string>> | null = null;

/**
 * Where to listen to each Orcasound hydrophone, by orcasite's feed id (`feed_…`): the page
 * on live.orcasound.net the map's hydrophone layer already links to. Read from that layer's
 * own file, loaded once, so there is one list of hydrophones.
 */
export function hydrophoneUrls(): Promise<Map<string, string>> {
  urls ??= import('./assets/orcasound-hydrophones.geojson?raw').then(({default: text}) =>
    new Map((JSON.parse(text) as FeatureCollection).features.flatMap(feature => {
      const id = String(feature.id ?? '').replace(/^orcasound:/, '');
      const url = feature.properties?.['url'];
      return id.startsWith('feed_') && typeof url === 'string' ? [[id, url] as const] : [];
    })));
  // Not latched on failure, so the next card tries again.
  urls.catch(() => { urls = null; });
  return urls;
}
