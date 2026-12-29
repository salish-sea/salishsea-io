import type { Feature, FeatureCollection, Point } from 'geojson';
import {writeFileSync} from 'node:fs';

// Orca Network's "Whale Sighting View Points" began as a Google My Maps map
// (https://www.google.com/maps/d/viewer?mid=1xIsepZY5h_8oA2nd6IwJN-Y7lhk), by Thorsten Lisker
// and Alisa Lemire Brooks. Since 2026-12 Orca Network also publishes it as GeoJSON, for its own
// page at orcanetwork.org/viewpoints, with corrections the Google map lacks (its `meta.corrections`
// names the points they fixed). We take that file, so their corrections reach our map too.
const assetPath = 'src/assets/orcanetwork-viewing-locations.geojson';
const remoteUrl = 'https://orcanetwork.org/wp-content/uploads/on-maps/data/viewpoints.json';

console.debug(`Fetching viewpoints from ${remoteUrl}`);
const response = await fetch(remoteUrl);
if (!response.ok)
  throw new Error(`${remoteUrl} answered ${response.status}`);
const source = await response.json() as Source;
console.info(`${source.meta.title}, fetched by Orca Network ${source.meta.fetched}: ${source.meta.credit}`);

// The file also marks hydrophones (kind "hydrophone"). They are not places to watch from, and
// the hydrophone layer draws the ones that stream (src/fetch-hydrophones.ts).
const viewpoints = source.features.filter(f => f.properties.kind === 'viewpoint');
const features: Feature[] = viewpoints.map(({geometry, properties}) => {
  const [longitude, latitude] = geometry?.type === 'Point' ? geometry.coordinates : [];
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude))
    throw new Error(`${properties.name} in ${remoteUrl} has no usable position; not overwriting ${assetPath}`);
  return {
    id: `orcanetworkviewinglocation:${properties.name}`,
    geometry: {type: 'Point', coordinates: [longitude!, latitude!]},
    // The map labels a point with its name, without the place in parentheses after it.
    properties: {name: properties.name.replace(/ \(.+\).*$/, '')},
    type: 'Feature',
  };
});
if (features.length < 100)
  throw new Error(`Only ${features.length} viewpoints in ${remoteUrl}; not overwriting ${assetPath}`);
const collection: FeatureCollection = {
  type: 'FeatureCollection',
  features,
};
writeFileSync(assetPath, JSON.stringify(collection) + '\n');
console.info(`Wrote ${features.length} viewpoints to ${assetPath}`);

type Source = {
  meta: {title: string; credit: string; fetched: string};
  features: {
    geometry: Point;
    properties: {name: string; kind: 'viewpoint' | 'hydrophone'};
  }[];
};
