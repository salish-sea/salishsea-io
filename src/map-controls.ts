/** MapLibre's buttons and credits in our colours, light or dark, for each map drawn in a shadow root. */

import { css, unsafeCSS } from 'lit';

import { creditsShape, zoomInShape, zoomOutShape } from './icons.ts';

export const mapControlStyles = css`
  /* MapLibre's buttons and credits, in our colours. Its icons are pictures in a fixed grey, so ours
     are masks over a colour. Where the device sets its own colours, MapLibre's own rules stand. */
  @media not (forced-colors: active) {
    .maplibregl-ctrl-group {
      background: var(--color-surface-raised);
    }
    .maplibregl-ctrl-group:not(:empty) {
      box-shadow: 0 0 0 2px var(--map-control-edge);
    }
    .maplibregl-ctrl-group button + button {
      border-top-color: var(--map-control-line);
    }
    .maplibregl-ctrl button:not(:disabled):hover, .maplibregl-ctrl button:not(:disabled):active {
      background-color: var(--map-control-hover);
    }
    .maplibregl-ctrl button.maplibregl-ctrl-zoom-in .maplibregl-ctrl-icon,
    .maplibregl-ctrl button.maplibregl-ctrl-zoom-out .maplibregl-ctrl-icon {
      background: var(--map-control-icon);
      mask: var(--shape) center / 29px 29px no-repeat;
    }
    .maplibregl-ctrl-zoom-in {
      --shape: ${unsafeCSS(zoomInShape)};
    }
    .maplibregl-ctrl-zoom-out {
      --shape: ${unsafeCSS(zoomOutShape)};
    }
    .maplibregl-ctrl-attrib.maplibregl-compact {
      background-color: var(--color-surface-raised);
      color: var(--color-text);
    }
    .maplibregl-ctrl-attrib a {
      color: var(--map-credit-link);
    }
    /* The button is the circle; its picture, the i, is a mask laid over it. */
    .maplibregl-ctrl-attrib-button, .maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button {
      background: none;
    }
    .maplibregl-ctrl-attrib-button::before {
      background: var(--color-text);
      content: "";
      inset: 0;
      mask: ${unsafeCSS(creditsShape)} center / 24px 24px no-repeat;
      position: absolute;
    }
    .maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button {
      background: var(--map-control-hover);
    }
  }
`;
