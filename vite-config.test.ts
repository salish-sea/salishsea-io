import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { THEME_KEY } from './src/theme.ts';
// @ts-expect-error vite.config.js is plain JavaScript with no declarations
import { devProfilePage, prerenderedProfiles, THEME_SCRIPT, vendorChunk, withThemeScript } from './vite.config.js';

// pnpm puts a package at node_modules/.pnpm/<name>@<version>/node_modules/<name>/…,
// so the name is read after the last node_modules/, not the first.
const pnpm = (name: string, file = 'index.js') =>
  `/repo/node_modules/.pnpm/${name.replace('/', '+')}@1.0.0/node_modules/${name}/${file}`;

describe('vendorChunk', () => {
  it.each([
    ['maplibre-gl', 'vendor-maplibre'],
    ['lit-html', 'vendor-lit'],
    ['@lit/reactive-element', 'vendor-lit'],
    ['@sentry/browser', 'vendor-sentry'],
    ['@tanstack/form-core', 'vendor-form'],
    ['dompurify', 'vendor-dompurify'],
    ['temporal-polyfill', 'vendor-temporal'],
  ])('puts %s in %s', (name, chunk) => {
    expect(vendorChunk(pnpm(name))).toBe(chunk);
  });

  it('reads the package, not a directory inside it', () => {
    expect(vendorChunk(pnpm('lit-html', 'directives/repeat.js'))).toBe('vendor-lit');
  });

  it('leaves our own code to Rolldown', () => {
    expect(vendorChunk('/repo/src/read-path.ts')).toBeNull();
    expect(vendorChunk('/repo/src/sentry.ts')).toBeNull();
  });

  it('leaves libraries loaded on demand to Rolldown, so they stay out of the first load', () => {
    expect(vendorChunk(pnpm('exifreader'))).toBeNull();
    expect(vendorChunk(pnpm('marked'))).toBeNull();
  });

  it('does not take a package whose name merely starts like a listed one', () => {
    expect(vendorChunk(pnpm('olive'))).toBeNull();
    expect(vendorChunk(pnpm('lit-something'))).toBeNull();
  });
});

describe('the script that puts a choice of light or dark on the page (decision 155)', () => {
  const pages = readdirSync(import.meta.dirname).filter(f => f.endsWith('.html'));
  const read = (page: string) => readFileSync(join(import.meta.dirname, page), 'utf8');

  it.each(pages.filter(p => p !== 'review.html'))('%s allows it by its hash, after the policy that does', page => {
    const html: string = withThemeScript(read(page), page);
    const [, script] = html.match(/<script>([^<]*)<\/script>/)!;
    const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)!;
    const scripts = policy[1]!.split(';').find(d => d.trim().startsWith('script-src'))!;
    expect(scripts).toContain(`'sha256-${createHash('sha256').update(script!).digest('base64')}'`);
    expect(scripts).not.toContain('unsafe-inline');
    expect(html.indexOf('<script>')).toBeGreaterThan(policy.index!);
  });

  it('leaves the review page as it is, which is always light', () => {
    expect(read('review.html')).toMatch(/<html[^>]* data-theme="light"/);
    expect(withThemeScript(read('review.html'), 'review.html')).toBe(read('review.html'));
  });

  it('stops the build for a page whose policy it cannot find', () => {
    expect(() => withThemeScript('<html><head></head></html>', 'new.html')).toThrow(/new\.html/);
  });

  const load = (localStorage: unknown) => {
    const root = {dataset: {} as Record<string, string>};
    const heard: Record<string, (event: object) => void> = {};
    new Function('localStorage', 'document', 'addEventListener', THEME_SCRIPT)(localStorage, {documentElement: root},
      (type: string, listener: (event: object) => void) => { heard[type] = listener; });
    return {root, heard};
  };
  const run = (localStorage: unknown) => load(localStorage).root.dataset['theme'];
  it('takes light or dark, and nothing else', () => {
    const stored = (value: string | null) => run({getItem: () => value});
    expect([stored('dark'), stored('light'), stored(null), stored('sepia')]).toEqual(['dark', 'light', undefined, undefined]);
  });
  it('follows a choice made in another tab or on the page Back came from, and one taken back', () => {
    let saved: string | null = null;
    const {root, heard} = load({getItem: () => saved});
    saved = 'dark';
    heard['storage']!({key: 'theme'});
    expect(root.dataset['theme']).toBe('dark');
    // A browser that refused to save a choice keeps it when something else is saved.
    root.dataset['theme'] = 'light';
    heard['storage']!({key: 'other'});
    expect(root.dataset['theme']).toBe('light');
    heard['storage']!({key: null});
    expect(root.dataset['theme']).toBe('dark');
    saved = null;
    heard['pageshow']!({persisted: false});
    expect(root.dataset['theme']).toBe('dark');
    heard['pageshow']!({persisted: true});
    expect(root.dataset['theme']).toBeUndefined();
  });
  it('does nothing in a browser that refuses localStorage', () => {
    expect(run({getItem: () => { throw new Error('refused'); }})).toBeUndefined();
  });
});

describe('devProfilePage', () => {
  // A prerendered page names the build's hashed files (scripts/read-path/profile-document.ts),
  // which the dev server doesn't have; in development its islands load from the source.
  const built = `<meta http-equiv="Content-Security-Policy" content="
      default-src 'self';
      upgrade-insecure-requests;
    ">
    <script type="module" crossorigin src="/assets/site-search-a1B2.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-lit-D3m.js">
    <link rel="stylesheet" crossorigin href="/assets/site-search-C4.css">
  </head>`;

  it('loads each island from its source, drops the built preloads and styles, and lets http stay http', () => {
    const dev = devProfilePage(built);
    expect(dev).toContain('<script type="module" src="/src/site-search.ts"></script>');
    expect(dev).not.toContain('/assets/');
    expect(dev).not.toContain('upgrade-insecure-requests');
  });
});

describe('prerenderedProfiles, in development', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  // What the middleware does with one request: the page it served, or where it sent the request on.
  const serve = (url: string) => {
    const req = {url};
    let body: string | null = null;
    const res = {setHeader: () => {}, end: (b: string) => { body = b; }};
    let passed = false;
    prerenderedProfiles({fromSource: true})(req, res, () => { passed = true; });
    return {body: body as string | null, passed, url: req.url};
  };

  it('serves the page a local build wrote, slug or none, and leaves other paths alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'read-path-'));
    mkdirSync(join(dir, 'profiles', 'individuals'), {recursive: true});
    writeFileSync(join(dir, 'profiles', 'individuals', '0010193.html'), '<p>T065A</p>');
    vi.stubEnv('READ_PATH_DIR', dir);
    expect(serve('/individuals/0010193/T065A').body).toBe('<p>T065A</p>');
    expect(serve('/individuals/0010193').body).toBe('<p>T065A</p>');
    expect(serve('/about.html')).toEqual({body: null, passed: true, url: '/about.html'});
  });

  it('answers a page no build wrote, and a designation, with the not-published page', () => {
    vi.stubEnv('READ_PATH_DIR', mkdtempSync(join(tmpdir(), 'read-path-')));
    expect(serve('/matrilines/0002163/T065As')).toEqual({body: null, passed: true, url: '/not-published.html'});
    expect(serve('/individuals/T65A')).toEqual({body: null, passed: true, url: '/not-published.html'});
  });
});

// A local build writes each contributor's private figures to data/private/ in the checkout
// (decision 153), and the dev server serves files from the checkout. The config's own
// deny list is what keeps it from serving them, run here over a checkout of one's own.
describe('the dev server and data/private', () => {
  const SECRET = 'invented-private-figures';
  let root: string, origin: string, close: () => Promise<void>;

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'vite-private-')));
    for (const dir of ['data/private', 'data/other']) mkdirSync(join(root, dir), {recursive: true});
    writeFileSync(join(root, 'data/private/contributor-figures.json'), JSON.stringify({secret: SECRET}));
    writeFileSync(join(root, 'data/other/public.json'), JSON.stringify({secret: 'served'}));
    const server = await createServer({
      configFile: join(import.meta.dirname, 'vite.config.js'), root, logLevel: 'silent',
      cacheDir: join(root, '.vite'), server: {port: 0, strictPort: false, host: '127.0.0.1'},
    });
    await server.listen();
    close = () => server.close();
    const address = server.httpServer!.address() as {port: number};
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await close?.();
    rmSync(root, {recursive: true, force: true});
  });

  it('serves a file elsewhere under data/, so the checks below mean something', async () => {
    expect(await (await fetch(`${origin}/data/other/public.json`)).text()).toContain('served');
  });

  it.each([
    '/data/private/contributor-figures.json',
    '/data/private/contributor-figures.json?raw',
    '/data/private/contributor-figures.json?import',
    '/data/private/contributor-figures.json?url&inline',
    '/data/%70rivate/contributor-figures.json',
    '/data/PRIVATE/contributor-figures.json',
    '/data/other/..%2fprivate/contributor-figures.json',
    '/@fs{root}/data/private/contributor-figures.json',
    '/@fs{root}/data/private/contributor-figures.json?raw',
  ])('does not serve %s', async path => {
    const response = await fetch(origin + path.replace('{root}', root));
    expect(await response.text()).not.toContain(SECRET);
  });
});

describe('a saved choice of light or dark (decision 155)', () => {
  it('has one name in the script in the head and in the code that follows it', () => {
    expect(THEME_SCRIPT).toContain(`localStorage.getItem('${THEME_KEY}')`);
  });
});
