/**
 * An organisation's page, as templates (decision 153). The read-path build fills them
 * (scripts/read-path/organizations.ts): the organisation's own content from its file in
 * data/organizations/, and the figures and names from the data download. Nothing here
 * touches the window, the document, or the network.
 *
 * Nothing on the site links here yet, so that the page can be shown to people first.
 */

import { css, html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { Marked } from 'marked';

/** data/organizations/<slug>.json (data/README.md says what each field is). */
export type OrganizationFile = {
  id: number;
  name: string;
  slug: string;
  summary: string;
  logo: { file: string; width: number; height: number; source: string };
  about: string;
  links: { text: string; url: string }[];
  programs: { name: string; url: string; text: string }[];
  programsNote?: string;
  reporting: string;
  staff: string[];
};

export type OrganizationPageData = {
  organization: OrganizationFile;
  /** How many reports of this organisation's collections are in the data download. */
  reports: number;
  /** The year of the earliest of them, on Washington's clock. */
  sinceYear: number;
  /** The people credited on `threshold` reports or more, alphabetically. */
  listed: { name: string; staff: boolean }[];
  /** How many other people are credited. */
  others: number;
  threshold: number;
};

export const organizationPath = (slug: string) => `/organizations/${slug}`;

// The content is ours, checked in: Markdown for the odd link inside a sentence. A link
// that leaves the site opens a new tab (style guide, rule 8).
const markdown = new Marked({
  renderer: {
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      const outward = /^https?:/.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${href}"${outward}>${text}</a>`;
    },
  },
});
const inline = (text: string) => unsafeHTML(markdown.parseInline(text, { async: false }));

const outward = (url: string, text: string) =>
  html`<a href=${url} target="_blank" rel="noopener noreferrer">${text}</a>`;

/** A count in round numbers, two figures' worth: 3,128 reads "3,100". */
export function roundedCount(n: number): string {
  if (n < 100) return String(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / step) * step).toLocaleString('en-US');
}

/** "About 3,100" or, for a count small enough to give exactly, "12". */
const about = (n: number) => (n < 100 ? String(n) : `About ${roundedCount(n)}`);

export const organizationStyles = css`
  p {
    margin: 0.5rem 0 0;
  }
  header.masthead.with-logo {
    align-items: center;
    display: flex;
    gap: 1.5rem;
    justify-content: space-between;
  }
  .masthead .logo {
    background: var(--logo-plate);
    box-shadow: 0 0 0 0.5rem var(--logo-plate);
    flex: none;
    height: auto;
    width: 8rem;
  }
  h3 {
    font-size: var(--fs-body1);
    font-weight: 400;
    margin: 0;
  }
  h3 a {
    text-decoration: none;
  }
  ul.programs {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  ul.programs li {
    margin: 0 0 1rem;
  }
  ul.programs p {
    margin: 0;
  }
  /* A telephone number is read and dialled whole. */
  a[href^="tel:"] {
    white-space: nowrap;
  }
  .key {
    color: var(--color-text-secondary);
    font-size: var(--fs-body2);
    margin: 1rem 0;
  }
  ul.names {
    column-gap: 1.5rem;
    columns: 11rem;
    font-size: var(--fs-body2);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  ul.names li {
    break-inside: avoid;
    padding: 2px 0;
  }
  .mark {
    margin-left: 2px;
  }
  .sr-only {
    clip-path: inset(50%);
    height: 1px;
    overflow: hidden;
    position: absolute;
    white-space: nowrap;
    width: 1px;
  }
  .rest {
    margin-top: 1rem;
  }
  @media (max-width: 34rem) {
    header.masthead.with-logo {
      gap: 1rem;
    }
    .masthead .logo {
      width: 5.5rem;
    }
    ul.names {
      column-gap: 1rem;
      columns: 2;
    }
  }
`;

/** What a link preview says about the page. */
export function organizationPreview({ organization }: Pick<OrganizationPageData, 'organization'>) {
  return { title: organization.name, description: organization.summary, path: organizationPath(organization.slug) };
}

function renderPeople({ organization, listed, others, threshold }: OrganizationPageData) {
  const total = listed.length + others;
  const enough = threshold.toLocaleString('en-US');
  const credited = total >= 2000 ? 'Thousands of people are' : total === 1 ? '1 person is' : `${about(total)} people are`;
  // With nobody listed there is nobody for "more" to add to, and the opening sentence
  // has already counted the people.
  const rest = !listed.length
    ? `Nobody is credited on ${enough} reports or more.`
    : `${others === 1 ? '1 more person is' : `${about(others)} more people are`} credited on fewer than ${enough} reports${others === 1 ? '' : ' each'}.`;
  return html`
    <section>
      <h2>The people who report</h2>
      <p>${credited} credited on these reports.${listed.length ? ` These are the ones credited on ${enough} or more, in alphabetical order.` : nothing}</p>
      ${listed.some(p => p.staff) ? html`
        <p class="key"><span aria-hidden="true">* </span>An asterisk marks someone on ${organization.name}’s staff. A staff member is sometimes credited for passing on someone else’s report.</p>
      ` : nothing}
      ${listed.length ? html`
        <ul class="names">
          ${listed.map(({ name, staff }) => html`<li>${name}${staff ? html`<span class="mark" aria-hidden="true">*</span><span class="sr-only">, ${organization.name} staff</span>` : nothing}</li>`)}
        </ul>
      ` : nothing}
      ${others ? html`<p class="rest">${rest}</p>` : nothing}
    </section>
  `;
}

/** The page's content. */
export function renderOrganizationProfile(data: OrganizationPageData) {
  const { organization, reports, sinceYear } = data;
  const { logo } = organization;
  return html`
    <header class="masthead with-logo">
      <div>
        <div class="designation-kicker">Organization</div>
        <h1>${organization.name}</h1>
      </div>
      <img class="logo" src=${logo.file} width=${logo.width} height=${logo.height} alt="${organization.name} logo">
    </header>
    <p>${inline(organization.about)}</p>
    <p>${organization.links.flatMap(({ url, text }, i) => [i ? ' · ' : nothing, outward(url, text)])}</p>
    <section>
      <h2>Programs</h2>
      <ul class="programs">
        ${organization.programs.map(program => html`
          <li>
            <h3>${outward(program.url, program.name)}</h3>
            <p>${inline(program.text)}</p>
          </li>
        `)}
      </ul>
      ${organization.programsNote ? html`<p>${inline(organization.programsNote)}</p>` : nothing}
    </section>
    <section>
      <h2>Their reports on SalishSea.io</h2>
      <p>${inline(organization.reporting)}</p>
      <p>${reports.toLocaleString('en-US')} ${reports === 1 ? 'report has' : 'reports have'} reached SalishSea.io since ${sinceYear}.</p>
    </section>
    ${renderPeople(data)}
  `;
}
