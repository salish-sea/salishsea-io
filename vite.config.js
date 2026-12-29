import { sentryVitePlugin } from "@sentry/vite-plugin";
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { brotliCompressSync, constants as zlib } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The commit this bundle is built from, for the `release` on a feedback report
// (decision 039) and on Sentry's events. Written to dist/release.json and read
// at runtime (src/release.ts), never compiled in: in the bundle it would change
// every hashed file on every commit (salish-xv35.14). GITHUB_SHA in CI; git
// locally; 'unknown' in a tarball with no checkout, which must not fail the
// build.
function releaseSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  } catch {
    return 'unknown';
  }
}

// The chunk a module belongs to when it comes from one of the libraries every map
// page loads up front, by npm package name; null leaves it to Rolldown. Exported
// for vite-config.test.ts.
export const VENDOR_CHUNKS = [
  ['vendor-sentry', name => name.startsWith('@sentry/')],
  ['vendor-maplibre', name => name === 'maplibre-gl'],
  ['vendor-lit', name => ['lit', 'lit-html', 'lit-element'].includes(name) || name.startsWith('@lit/')],
  ['vendor-form', name => name.startsWith('@tanstack/')],
  ['vendor-dompurify', name => name === 'dompurify'],
  ['vendor-temporal', name => name === 'temporal-polyfill'],
];
/** What precompress-brotli writes a .br for: text the browser fetches. Not source maps. */
const BROTLI_TYPES = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.xml', '.txt', '.webmanifest', '.geojson']);

export function vendorChunk(id) {
  const at = id.lastIndexOf('node_modules/');
  if (at < 0) return null;
  const [scope, rest] = id.slice(at + 'node_modules/'.length).split('/');
  const name = scope.startsWith('@') ? `${scope}/${rest}` : scope;
  return VENDOR_CHUNKS.find(([, matches]) => matches(name))?.[0] ?? null;
}

// The animals pages' shell, client-rendered until the build has written the pages
// (decision 136); the archive's page, at its datasetID (decision 104); the page of the Send to
// SalishSea bookmarklet (decision 117); the curators' review of a day (decision 152); and a
// contributor's page (decision 153).
function fieldGuideRewrite(req, _res, next) {
  if (/^\/(animals|whales|pinnipeds)\/?(\?.*)?$/.test(req.url ?? '')) req.url = '/field-guide.html';
  else if (/^\/datasets\/occurrences-v1(\?.*)?$/.test(req.url ?? '')) req.url = '/dataset.html';
  else if (/^\/bookmarklet(\?.*)?$/.test(req.url ?? '')) req.url = '/bookmarklet.html';
  else if (/^\/review(\?.*)?$/.test(req.url ?? '')) req.url = req.url.replace('/review', '/review.html');
  else if (/^\/contributors\//.test(req.url ?? '')) req.url = '/contributor.html';
  next();
}

// The table the length chart's key links: the build emits it, so in development it is the
// checked-in file.
function lengthsTableInDev(req, _res, next) {
  if ((req.url ?? '').split('?')[0] === '/field-guide/lengths.tsv') req.url = '/data/field-guide/lengths.tsv';
  next();
}

// A profile page in development (salish-9uu.10): the page the read-path build
// prerendered, from the export directory READ_PATH_DIR names, as Caddy serves it in
// production (fly/Caddyfile). Its islands load from the source rather than the build's
// hashed files, which this server doesn't have. A page the build hasn't written, or a
// path no build writes — a designation, which the redirect server answers in
// production — is the not-published page. The shells are the build's templates, not
// pages: there is nothing to client-render.
const PROFILE_PAGE_RE = /^\/(individuals|matrilines|populations|pods|haulouts)\/(\d{1,9})(\/[^/?]*)?\/?(\?.*)?$/;
const PROFILE_FAMILY_RE = /^\/(individuals|matrilines|populations|pods|haulouts|organizations)(\/|$)/;
// An organisation's page is named by its slug alone (decision 153).
const ORGANIZATION_PAGE_RE = /^\/(organizations)\/([a-z0-9-]+)\/?(\?.*)?$/;

export function devProfilePage(html) {
  return html
    .replace(/<script type="module" crossorigin src="\/assets\/(site-search)-[^"]+\.js"><\/script>/g,
      '<script type="module" src="/src/$1.ts"></script>')
    .replace(/\s*<link rel="(modulepreload|stylesheet)" crossorigin href="\/assets\/[^"]+">/g, '')
    .replace(/\s*upgrade-insecure-requests;?/g, '');
}

// `fromSource`: in `vite` the islands load from the source; `vite preview` serves the
// build, whose own hashed files the page may name.
export const prerenderedProfiles = ({fromSource}) => function prerenderedProfiles(req, res, next) {
  const url = req.url ?? '';
  if (!PROFILE_FAMILY_RE.test(url)) return next();
  const match = url.match(PROFILE_PAGE_RE) ?? url.match(ORGANIZATION_PAGE_RE);
  const root = process.env.READ_PATH_DIR;
  const file = match && root && realpathOrNull(resolve(root, 'profiles', match[1], `${match[2]}.html`));
  if (!file || !statSync(file).isFile()) {
    req.url = '/not-published.html';
    return next();
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  const html = readFileSync(file, 'utf8');
  res.end(fromSource ? devProfilePage(html) : html.replace(/\s*upgrade-insecure-requests;?/g, ''));
};

// The read-path build's files (decision 056), served at /read-path/ from a
// build's export directory when READ_PATH_DIR names one — for developing the
// frontend locally. In production the host serves them.
// A missing file is a real 404, not Vite's SPA fallback: the frontend reads a
// 404 as a day with no sightings, and a 200 of index.html would be a parse error.
function realpathOrNull(p) {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

function readPathFiles(req, res, next) {
  const root = process.env.READ_PATH_DIR;
  const prefix = '/read-path/';
  if (!root || !req.url?.startsWith(prefix)) return next();
  const rel = decodeURIComponent(req.url.slice(prefix.length).split('?')[0]);
  // Containment is checked on real paths, so a symlink inside the directory
  // cannot serve a file outside it.
  const file = realpathOrNull(resolve(root, rel));
  if (!file || !file.startsWith(realpathSync(root) + sep) || !statSync(file).isFile()) {
    res.statusCode = 404;
    return res.end();
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(readFileSync(file));
}

/**
 * The map page's first data request, started with the HTML rather than after the
 * scripts have run: the day's file waits on the manifest, so this takes a round trip
 * out of the chain (decision 056).
 */
function preloadReadPathManifest() {
  return {
    name: 'preload-read-path-manifest',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      if (!ctx.path.endsWith('/index.html')) return html;
      return [{tag: 'link', attrs: {rel: 'preload', href: '/read-path/manifest.json', as: 'fetch', crossorigin: true}, injectTo: 'head'}];
    },
  };
}

/**
 * A visitor's choice of light or dark (decision 155), put on the page before anything is drawn, so
 * that a dark page never opens with a white flash. A classic script, because a module runs after
 * the page is parsed and the prerendered pages drop the shell's modules. Someone who has made no
 * choice, or whose browser refuses localStorage, is left to the page's own style. It reads the
 * choice again when another tab changes it (or clears everything, a null key), and when Back brings the page out of the browser's
 * cache as it was left.
 */
export const THEME_SCRIPT = "{const f=()=>{try{const t=localStorage.getItem('theme'),d=document.documentElement.dataset;if(t==='light'||t==='dark')d.theme=t;else delete d.theme}catch{}};f();addEventListener('storage',e=>(e.key==='theme'||e.key===null)&&f());addEventListener('pageshow',e=>e.persisted&&f())}";

/**
 * A page with the script inlined after its content security policy, which must allow it: the
 * policy refuses inline scripts but for one whose hash it names. A page that sets its own
 * data-theme, as the curators' review page does, keeps it and gets no script.
 */
export function withThemeScript(html, page) {
  if (/<html[^>]*\sdata-theme=/.test(html)) return html;
  const hash = createHash('sha256').update(THEME_SCRIPT).digest('base64');
  let found = 0;
  const out = html.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?script-src 'self')([^"]*">)/g, (_, before, after) => {
    found++;
    return `${before} 'sha256-${hash}'${after}\n    <script>${THEME_SCRIPT}</script>`;
  });
  if (found !== 1) throw new Error(`${page}: expected one content security policy with script-src 'self', found ${found}`);
  return out;
}

/**
 * A Brotli copy beside every text file in the build, which Caddy serves to a browser
 * that accepts it (fly/Caddyfile, `precompressed br`). Caddy can't compress Brotli on
 * the fly, so without these CloudFront got gzip, about 17% larger.
 */
function precompressBrotli() {
  let outDir;
  return {
    name: 'precompress-brotli',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const walk = dir => readdirSync(dir, {withFileTypes: true})
        .flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
      for (const file of walk(outDir)) {
        if (!BROTLI_TYPES.has(extname(file))) continue;
        const raw = readFileSync(file);
        if (raw.length < 1024) continue;
        writeFileSync(`${file}.br`, brotliCompressSync(raw, {params: {[zlib.BROTLI_PARAM_QUALITY]: 11, [zlib.BROTLI_PARAM_SIZE_HINT]: raw.length}}));
      }
    },
  };
}

export default defineConfig({
  assetsInclude: ['**/*.geojson'],

  build: {
    // A font is never inlined as a data: URL, however small: the pages' CSP allows
    // fonts only from 'self', so the browser refuses one. Noto Sans Mono's Vietnamese
    // file is under the 4 KB limit and was inlined, and blocked (salish-hdhv).
    assetsInlineLimit: filePath => /\.woff2?$/.test(filePath) ? false : undefined,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        about: resolve(__dirname, 'about.html'),
        dataset: resolve(__dirname, 'dataset.html'),
        terms: resolve(__dirname, 'terms.html'),
        bookmarklet: resolve(__dirname, 'bookmarklet.html'),
        review: resolve(__dirname, 'review.html'),
        contributor: resolve(__dirname, 'contributor.html'),
        profile: resolve(__dirname, 'profile.html'),
        'field-guide': resolve(__dirname, 'field-guide.html'),
        'not-published': resolve(__dirname, 'not-published.html'),
        'not-in-catalog': resolve(__dirname, 'not-in-catalog.html'),
        // The search field in the nav (GH #640), an island on every prerendered page and
        // its only script (decision 057, amended by 076). Not an HTML page, so the
        // read-path build finds its files through the manifest, and writes the tags itself.
        'site-search': resolve(__dirname, 'src/site-search.ts'),
      },
      output: {
        // The libraries the pages load up front get chunks of their own, so a deploy
        // that changes only our code leaves them cached: hashed files are served
        // immutable for a year. Left to itself, Rolldown put our read-path.ts into
        // Sentry's chunk and part of OpenLayers into main, so a one-line edit
        // re-downloaded both. Libraries loaded lazily (exifreader, marked) are not
        // listed: a group would pull them into the first load.
        // Split each library by sharing: the modules more than one entry uses, and the
        // ones only the map page uses. One chunk per library once handed the profile
        // pages' map island all of OpenLayers' editing modules, 30 KB it never ran
        // (decision 057 keeps those pages light).
        codeSplitting: {groups: [
          {name: vendorChunk, minShareCount: 2, priority: 1},
          {name: id => vendorChunk(id) && `${vendorChunk(id)}-map`},
        ]},
      },
    },

    // dist/.vite/manifest.json: which built files each entry needs.
    manifest: true,

    sourcemap: true
  },

  plugins: [
    {
      // In production Caddy routes these (fly/Caddyfile).
      name: 'profile-pages',
      configureServer(server) {
        server.middlewares.use(prerenderedProfiles({fromSource: true}));
        server.middlewares.use(fieldGuideRewrite);
        server.middlewares.use(lengthsTableInDev);
      },
      configurePreviewServer(server) {
        server.middlewares.use(prerenderedProfiles({fromSource: false}));
        server.middlewares.use(fieldGuideRewrite);
      },
    },
    {
      name: 'read-path-files',
      configureServer(server) {
        server.middlewares.use(readPathFiles);
      },
      configurePreviewServer(server) {
        server.middlewares.use(readPathFiles);
      },
    },
    {
      // The animals pages' lengths, every figure with its source, linked under the chart
      // (decision 136): the checked-in table itself, so the page and the file can't differ.
      name: 'field-guide-lengths',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'field-guide/lengths.tsv',
          source: readFileSync(resolve(__dirname, 'data/field-guide/lengths.tsv'), 'utf8'),
        });
      },
    },
    {
      name: 'release-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'release.json',
          source: JSON.stringify({release: releaseSha()}) + '\n',
        });
      },
    },
    {
      name: 'strip-csp-upgrade-insecure-requests-in-dev',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace(/\s*upgrade-insecure-requests;?/g, '');
      },
    },
    {
      // Emit sitemap.xml at build time so <lastmod> tracks the deploy date instead
      // of a hand-maintained constant that silently goes stale. The site rebuilds
      // and redeploys on every push to main, so the build date is an honest
      // freshness signal for the (otherwise static) index.html and about.html shells.
      name: 'generate-sitemap',
      apply: 'build',
      generateBundle() {
        const lastmod = new Date().toISOString().slice(0, 10);
        const pages = [
          { loc: 'https://salishsea.io/', changefreq: 'daily', priority: '1.0' },
          { loc: 'https://salishsea.io/about.html', changefreq: 'monthly', priority: '0.5' },
          { loc: 'https://salishsea.io/datasets/occurrences-v1', changefreq: 'daily', priority: '0.5' },
          { loc: 'https://salishsea.io/terms.html', changefreq: 'yearly', priority: '0.3' },
          { loc: 'https://salishsea.io/animals', changefreq: 'daily', priority: '0.6' },
          { loc: 'https://salishsea.io/whales', changefreq: 'daily', priority: '0.6' },
          { loc: 'https://salishsea.io/pinnipeds', changefreq: 'daily', priority: '0.6' },
        ];
        const urls = pages.map(p => `  <url>
    <loc>${p.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`).join('\n');
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`,
        });
      },
    },
    {
      // Inline the tiny linked stylesheets into <style> so they aren't render-blocking
      // requests. CSP allows it (style-src has 'unsafe-inline'). Touches only CSS a page
      // links: index.html's index.css, and src/site.css, which every page links. The
      // stylesheet files are left in the build, unused by the pages: one is shared by
      // all nine, Vite's manifest names them, and a lazily loaded chunk may still ask
      // for one, so deleting them would leave those pointing at nothing (salish-74v6).
      //
      // It also preloads the Latin Work Sans files for the Regular labels in the header,
      // which are set on the font's baseline (salish-sea.ts), and for the Light text
      // around them, so neither first draws in the fallback font and then jumps when
      // Work Sans arrives (salish-hdhv).
      name: 'inline-critical-css',
      apply: 'build',
      enforce: 'post',
      transformIndexHtml(html, ctx) {
        if (!ctx?.bundle) return html;
        let out = html;
        for (const [fileName, asset] of Object.entries(ctx.bundle)) {
          if (asset.type !== 'asset' || !fileName.endsWith('.css')) continue;
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkRE = new RegExp(`<link[^>]*href="[^"]*${escaped}"[^>]*>`);
          if (!linkRE.test(out)) continue;
          const css = typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8');
          // The CSP refuses a font from a data: URL; stop the build rather than ship one.
          if (/url\(\s*["']?data:font/.test(css))
            throw new Error(`${fileName} inlines a font as a data: URL, which the CSP's font-src 'self' blocks`);
          out = out.replace(linkRE, () => `<style>${css}</style>`);
        }
        const faces = Object.keys(ctx.bundle).filter(f => /\/work-sans-latin-(300|400)-normal-[^/]+\.woff2$/.test(f)).sort();
        if (faces.length && out.includes('Work Sans'))
          out = out.replace(/<head(\s[^>]*)?>/, head => head + faces.map(face =>
            `\n    <link rel="preload" href="/${face}" as="font" type="font/woff2" crossorigin>`).join(''));
        return out;
      },
    },
    preloadReadPathManifest(),
    {
      name: 'theme-script',
      transformIndexHtml: {order: 'post', handler: (html, ctx) => withThemeScript(html, ctx.path)},
    },
    sentryVitePlugin({
      // The plugin would otherwise write the release into every chunk, which is
      // the per-commit churn release.json exists to avoid. It still names the
      // release it uploads source maps under; debug ids, which are content
      // hashes, are what match them to a chunk.
      release: {inject: false},
      bundleSizeOptimizations: {
        excludeReplayShadowDom: true,
        excludeDebugStatements: true,
        excludeReplayIframe: true,
        excludeReplayWorker: true,
      },
      org: "beam-reach",
      project: "salishsea-io",
    }),
    precompressBrotli(),
  ],

  server: {
    allowedHosts: ['peters-macbook-air.local'],
    port: 3131,
    strictPort: true,
    fs: {
      // The dev server serves files from the checkout, and a local build writes what must
      // stay private to data/private/ there (contributor-figures.ts, decision 153). Setting
      // `deny` replaces Vite's own list, so that list is repeated here.
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/private/**'],
    },
  },
});
