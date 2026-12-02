import { test, expect } from '@playwright/test';

const BOT_UA = { 'User-Agent': 'facebookexternalhit/1.1' };
// How often the map-link wait below asks again, and how long it gives each request.
const READY_INTERVAL_MS = 10_000;
const PROBE_TIMEOUT_MS = 15_000;

// Decision 034: a profile URL keys on the register identifier's seven-digit
// local part, with the designation as a slug that is never read. T065A is
// SSA:0010193; the Bigg's ecotype is SSA:0000002; T046A was renamed T122
// (SSA:0010368) and is the code that died under the old scheme.
const CANONICAL_T065A = '/individuals/0010193/T065A';
const CANONICAL_BIGGS = '/populations/0000002/Biggs';
// A matriline's slug is the group's written form, not the matriarch's code.
const CANONICAL_T065AS = '/matrilines/0002163/T065As';
const HUMAN_UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' };

// Map links as anyone asks for them (decision 129). Since step 3 no edge function stands in
// front of the map page, so a listed preview crawler and a person both get the page the preview
// handler on the Fly machine wrote, through CloudFront's behaviour for `/index.html` that keys
// on the link's query. A change to a distribution can still be propagating when `cdk deploy`
// returns, so one wait precedes the assertions, which are then as strict as ever. The wait asks
// as a crawler: until the change reaches an edge, a crawler there still gets the edge function's
// small page, which has no `<salish-sea>` element. A sighting is found at run time, in the newest
// day file the site has published, because an id fixed here would age out of the files; a day
// link uses a fixed past date, as the card tests below do.
const MAP_LINK_WAIT_MS = 3 * 60_000;
const DAY_LINK = '/?d=2026-07-26';

const titleOf = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const ogTitleOf = (html: string) => /<meta property="og:title" content="([^"]*)">/.exec(html)?.[1];

test.describe('a map link, asked for as anyone would', () => {
  let genericTitle: string | undefined;
  let sightingLink: string | undefined;
  let sightingTitle: string | undefined;

  test.beforeAll(async ({ playwright }) => {
    test.setTimeout(MAP_LINK_WAIT_MS + 120_000);
    const api = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL, extraHTTPHeaders: HUMAN_UA });
    try {
      genericTitle = titleOf(await (await api.get('/')).text());
      // The newest day with a sighting: the manifest says how far the build has covered.
      const manifest = await (await api.get('/read-path/manifest.json')).json() as { covered_through: string };
      for (let back = 0; back < 14 && !sightingLink; back++) {
        const day = new Date(Date.parse(`${manifest.covered_through}T12:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
        const response = await api.get(`/read-path/days/${day}.json`);
        const sightings = response.ok() ? await response.json() as { id: string }[] : [];
        if (Array.isArray(sightings) && sightings.length > 0) sightingLink = `/?o=${encodeURIComponent(sightings[0].id)}`;
      }
      if (!sightingLink) return;
      const started = Date.now();
      for (let attempt = 1; ; attempt++) {
        try {
          // Ready means the map page itself with the sighting's own title: an error page has
          // a title too, or none, and neither says the change has reached this edge.
          const response = await api.get(sightingLink, { headers: BOT_UA, timeout: PROBE_TIMEOUT_MS });
          const html = await response.text();
          sightingTitle = titleOf(html);
          if (response.ok() && html.includes('<salish-sea') && sightingTitle !== undefined && sightingTitle !== genericTitle) return;
        } catch (err) {
          console.warn(`map link probe ${attempt} failed: ${String(err)}`);
        }
        if (Date.now() - started > MAP_LINK_WAIT_MS) {
          console.warn(`map link still not the full page with its title, asked as a crawler, after ${attempt} probes; asserting anyway`);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, READY_INTERVAL_MS));
      }
    } finally {
      await api.dispose();
    }
  });

  for (const [who, headers] of [['a person', HUMAN_UA], ['a crawler', BOT_UA]] as const) {
    test(`a sighting link gives ${who} the map page with that sighting's title, kept out of search engines`, async ({ request }) => {
      expect(sightingLink, 'the newest days of the read-path build hold no sighting').toBeDefined();
      const response = await request.get(sightingLink!, { headers });
      expect(response.status()).toBe(200);
      const body = await response.text();
      expect(body).toContain('<salish-sea>');
      expect(titleOf(body)).toBeDefined();
      expect(titleOf(body)).not.toBe(genericTitle);
      expect(ogTitleOf(body)).toBe(titleOf(body));
      expect(body).toContain('<meta name="robots" content="noindex">');
    });
  }

  test('a day link has that day\'s title, and may be indexed', async ({ request }) => {
    const response = await request.get(DAY_LINK, { headers: HUMAN_UA });
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain('<salish-sea>');
    expect(titleOf(body)).toContain('July 26, 2026');
    expect(ogTitleOf(body)).toBe(titleOf(body));
    expect(body).not.toContain('noindex');
  });

  test('the plain map keeps the generic title and may be indexed', async ({ request }) => {
    const response = await request.get('/', { headers: HUMAN_UA });
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(titleOf(body)).toBe(genericTitle);
    expect(titleOf(body)).toContain('Salish Sea');
    expect(body).not.toContain('noindex');
  });

  // A person and a crawler get the same page, with the <salish-sea> root element.
  for (const [who, headers] of [['a person', HUMAN_UA], ['a crawler', BOT_UA]] as const) {
    test(`the plain map gives ${who} the map page`, async ({ request }) => {
      const response = await request.get('/', { headers });
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain('<salish-sea>');
    });
  }

  test('a view alone does not change the title', async ({ request }) => {
    const response = await request.get('/?x=-13693765&y=6197420&z=11', { headers: HUMAN_UA });
    expect(response.status()).toBe(200);
    expect(titleOf(await response.text())).toBe(genericTitle);
  });
});

test('bot UA on homepage receives OG meta tags', async ({ request }) => {
  const response = await request.get('/', {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });

  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('og:title');
  expect(body).toContain('SalishSea.io');
  expect(body).toContain('og:type');
  // The homepage has no image of a thing shared, so it carries the brand card
  // (decision 026, superseding 019) — identity-shaped, true of every link.
  expect(body).toContain('og:description');
  expect(body).toContain('<meta property="og:image" content="https://salishsea.io/social-card.jpg">');
  expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
});

// The card only counts if the crawler that follows og:image gets bytes back.
// A brand card intercepted into OG HTML is the 019-era broken-preview bug.
test('the brand card serves image bytes to the crawler that reads og:image', async ({ request }) => {
  const response = await request.get('/social-card.jpg', {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  // Above Facebook's 200x200 floor in every sense — the real 1200x630 card.
  expect((await response.body()).byteLength).toBeGreaterThan(20_000);
});

// Previews saved before decision 019 name the old fallback image, and Zulip's image
// proxy still fetches it for them; the server answers with the brand card (salish-pi0g).
test('the old fallback image address serves the brand card', async ({ request }) => {
  const response = await request.get('/preview.jpg', {
    headers: { 'User-Agent': 'Zulip-Server/12.0 go-camo/2.7.3' },
  });

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  expect((await response.body()).byteLength).toBeGreaterThan(20_000);
});

test('bot UA on a dated link receives a day card', async ({ request }) => {
  const response = await request.get('/?d=2026-07-26', {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });

  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('https://salishsea.io/cards/day/2026-07-26.jpg');
  expect(body).toContain('July 26, 2026');
});

test('bot UA on a dated link with a map view receives a day card framed on that view', async ({ request }) => {
  const response = await request.get('/?d=2026-07-26&x=-13693765&y=6197420&z=11', {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });

  expect(response.status()).toBe(200);
  const body = await response.text();
  const card = 'https://salishsea.io/cards/day/2026-07-26/-13693765,6197420,11.jpg';
  expect(body).toContain(card);

  const image = await request.get(new URL(card).pathname, {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toBe('image/jpeg');
  expect((await image.body()).byteLength).toBeGreaterThan(20_000);
});

// A fixed past date rather than an occurrence id: the card must exist forever,
// and a day card renders whether or not anything was seen that day.
test('card images serve bytes, not OG HTML, to the crawler that reads og:image', async ({ request }) => {
  const response = await request.get('/cards/day/2026-07-26.jpg', {
    headers: { 'User-Agent': 'facebookexternalhit/1.1' },
  });

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  // Above Facebook's 200x200 floor in every sense — a real rendered map.
  expect((await response.body()).byteLength).toBeGreaterThan(20_000);
});

test('bot UA on an individual page receives profile OG meta tags with the canonical og:url', async ({ request }) => {
  const response = await request.get(CANONICAL_T065A, { headers: BOT_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('T065A');
  expect(body).toContain('og:title');
  expect(body).toContain('content="profile"');
  expect(body).toContain(`content="https://salishsea.io${CANONICAL_T065A}"`);
  // A profile has no image of its own, so it carries the brand card. Asserted
  // per route: the shared fallback is easy to restore to text-only for one
  // path without noticing (decision 026).
  expect(body).toContain('<meta property="og:image" content="https://salishsea.io/social-card.jpg">');
  expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
});

test('regular browser UA on an individual page receives the page shell', async ({ request }) => {
  const response = await request.get(CANONICAL_T065A, { headers: HUMAN_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  // The page the read-path build prerendered, inside the profile.html shell
  // (salish-xv35.16; before that, the edge function rewrote to the bare shell).
  expect(body).toContain('<individual-page>');
});

// Every link ever shared has this shape, and so does every URL a person types.
// The 301 is asserted for both audiences: a scheme that redirected crawlers but
// served humans the old path would pass the tests above while half-migrated.
for (const [who, headers] of [['a crawler', BOT_UA], ['a browser', HUMAN_UA]] as const) {
  test(`a designation path 301s ${who} to the identifier-keyed address`, async ({ request }) => {
    const response = await request.get('/individuals/T065A', { headers, maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBe(CANONICAL_T065A);
  });
}

// The headline of decision 034: T046A was renamed T122 and had been dead as a
// URL, because the old handler matched on primary_designation alone.
test('a superseded code 301s to the individual that now carries it', async ({ request }) => {
  const response = await request.get('/individuals/T046A', { headers: HUMAN_UA, maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toBe('/individuals/0010368/T122');
});

test('a bare identifier 301s to the slugged canonical address', async ({ request }) => {
  const response = await request.get('/individuals/0010193', { headers: HUMAN_UA, maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toBe(CANONICAL_T065A);
});

test('bot UA on a matriline page receives profile OG meta tags with the canonical og:url', async ({ request }) => {
  const response = await request.get(CANONICAL_T065AS, { headers: BOT_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('T065A');
  expect(body).toContain('og:title');
  expect(body).toContain('content="profile"');
  expect(body).toContain(`content="https://salishsea.io${CANONICAL_T065AS}"`);
  // A profile has no image of its own, so it carries the brand card. Asserted
  // per route: the shared fallback is easy to restore to text-only for one
  // path without noticing (decision 026).
  expect(body).toContain('<meta property="og:image" content="https://salishsea.io/social-card.jpg">');
  expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
});

test('regular browser UA on a matriline page receives the page shell', async ({ request }) => {
  const response = await request.get(CANONICAL_T065AS, { headers: HUMAN_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  // The page the read-path build prerendered, inside the profile.html shell
  // (salish-xv35.16; before that, the edge function rewrote to the bare shell).
  expect(body).toContain('<matriline-page>');
});

test('bot UA on an ecotype page receives profile OG meta tags with the canonical og:url', async ({ request }) => {
  const response = await request.get(CANONICAL_BIGGS, { headers: BOT_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('og:title');
  expect(body).toContain('content="profile"');
  expect(body).toContain(`content="https://salishsea.io${CANONICAL_BIGGS}"`);
  // A profile has no image of its own, so it carries the brand card. Asserted
  // per route: the shared fallback is easy to restore to text-only for one
  // path without noticing (decision 026).
  expect(body).toContain('<meta property="og:image" content="https://salishsea.io/social-card.jpg">');
  expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
});

test('regular browser UA on an ecotype page receives the page shell', async ({ request }) => {
  const response = await request.get(CANONICAL_BIGGS, { headers: HUMAN_UA });

  expect(response.status()).toBe(200);
  const body = await response.text();
  // The page the read-path build prerendered, inside the profile.html shell
  // (salish-xv35.16; before that, the edge function rewrote to the bare shell).
  expect(body).toContain('<ecotype-page>');
});

test('the ecotype designation path 301s to the identifier-keyed address', async ({ request }) => {
  const response = await request.get('/populations/Biggs', { headers: HUMAN_UA, maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toBe(CANONICAL_BIGGS);
});

// Population pages were /ecotypes/ until decision 070; every link shared before then has this shape.
test('an /ecotypes/ path 301s to the same path under /populations/', async ({ request }) => {
  const response = await request.get('/ecotypes/0000002/Biggs', { headers: HUMAN_UA, maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toBe(CANONICAL_BIGGS);
});

// Every matriline link shared before matrilines were keyed has this shape.
for (const [who, headers] of [['a crawler', BOT_UA], ['a browser', HUMAN_UA]] as const) {
  test(`a matriline designation path 301s ${who} to the identifier-keyed address`, async ({ request }) => {
    const response = await request.get('/matrilines/T065A', { headers, maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBe(CANONICAL_T065AS);
  });
}

// Decision 040: a haul-out site keys on its own id. Row 340 is the atlas's
// Shilshole Bay north floats, seeded by migration 20260919010000.
const CANONICAL_SHILSHOLE = '/haulouts/340/Shilshole-Bay-Area';

test('regular browser UA on a haul-out page receives the page shell', async ({ request }) => {
  const response = await request.get(CANONICAL_SHILSHOLE, { headers: HUMAN_UA });
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('<haulout-page>');
});

test('a crawler on a haul-out page receives site-specific OG tags', async ({ request }) => {
  const response = await request.get(CANONICAL_SHILSHOLE, { headers: BOT_UA });
  expect(response.status()).toBe(200);
  const body = await response.text();
  // The prerendered page's own tags (salish-xv35.16).
  expect(body).toContain('<meta property="og:title" content="Shilshole Bay Area haul-out">');
  expect(body).toContain(`content="https://salishsea.io${CANONICAL_SHILSHOLE}"`);
  expect(body).toContain('<meta property="og:image" content="https://salishsea.io/social-card.jpg">');
});

test('the bare haul-out id 301s to the slugged address', async ({ request }) => {
  const response = await request.get('/haulouts/340', { headers: HUMAN_UA, maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toBe(CANONICAL_SHILSHOLE);
});
