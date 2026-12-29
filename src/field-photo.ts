/**
 * A captioned photo from iNaturalist (decision 136): what it shows, then who took it and
 * under which licence, each a link. Used by the animals pages (src/field-guide.ts).
 *
 * The credit is visible, not in a tooltip as on the haul-out pages, because the licences
 * ask for it (CC BY's attribution, with a link to the licence) and a tooltip can't be
 * read on a touch screen. A template that renders anywhere; nothing here touches the
 * window or the network.
 */

import { css, html } from 'lit';

/** The licences a photo may carry: the site is non-commercial (docs/rights-policy.md). */
export const PHOTO_LICENSES = {
  'cc0': { label: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  'cc-by': { label: 'CC BY', url: 'https://creativecommons.org/licenses/by/4.0/' },
  'cc-by-sa': { label: 'CC BY-SA', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  'cc-by-nc': { label: 'CC BY-NC', url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
} as const;

export type PhotoLicense = keyof typeof PHOTO_LICENSES;

export interface FieldPhoto {
  /** The iNaturalist observation it belongs to, and the photo's own id. */
  observation: number;
  photo: number;
  /** Its 500px `medium` image, in iNaturalist's open-data bucket. */
  image: string;
  /** What it shows: "Dorsal fin and saddle", "Hauled out". */
  view: string;
  /** The name iNaturalist's attribution gives the photographer. */
  credit: string;
  license: PhotoLicense;
}

export const observationUrl = (observation: number) => `https://www.inaturalist.org/observations/${observation}`;

export const fieldPhotoStyles = css`
  figure.field-photo {
    margin: 0;
  }
  figure.field-photo img {
    aspect-ratio: 4 / 3;
    border-radius: 4px;
    display: block;
    height: auto;
    object-fit: cover;
    width: 100%;
  }
  figure.field-photo figcaption {
    color: var(--color-text-secondary);
    font-size: var(--fs-caption);
    font-weight: 400;
    margin-top: 0.25rem;
    /* A login such as vancouver_island_whale_watch is one word, wider than a photo on a phone. */
    overflow-wrap: anywhere;
  }
  figure.field-photo figcaption .view {
    color: var(--color-text);
  }
`;

/**
 * The photo with its caption. `label` replaces the view where the photo stands for the
 * whole animal, as on the overview; `alt` names the animal for a screen reader.
 */
export function renderFieldPhoto(p: FieldPhoto, alt: string, label = p.view) {
  const license = PHOTO_LICENSES[p.license];
  return html`<figure class="field-photo">
    <img src=${p.image} alt=${`${alt}: ${p.view}`} width="500" height="375" loading="lazy">
    <figcaption><span class="view">${label}</span> · <a href=${observationUrl(p.observation)} target="_blank" rel="noopener noreferrer">${p.credit}</a>, <a href=${license.url} target="_blank" rel="noopener noreferrer license">${license.label}</a></figcaption>
  </figure>`;
}
