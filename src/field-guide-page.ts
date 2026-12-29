/**
 * The animals pages' shell, client-rendered (decision 136). The pages people see are the
 * ones the read-path build prerenders into this shell (scripts/read-path/field-guide.ts),
 * which drops this script. The shell itself is served only before the first build has
 * written those pages, and in development, so all it says is that they aren't ready.
 */

import { html, LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { fieldGuideStyles } from './field-guide.ts';
import { profileStyles, renderProfileFrame } from './profile-shared.ts';
import './site-search.ts';

@customElement('field-guide-page')
export class FieldGuidePage extends LitElement {
  static styles = [profileStyles, ...fieldGuideStyles];

  render() {
    return renderProfileFrame(html`
      <h1>Animals of the Salish Sea</h1>
      <p class="placeholder">These pages are built every few minutes from the latest reports,
      and aren't ready yet. Try again shortly, or <a href="/">explore the sightings map</a>.</p>
    `, 'animals', location.pathname !== '/animals');
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'field-guide-page': FieldGuidePage;
  }
}
