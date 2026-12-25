import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// Decision 150: a visitor can add the site to a home screen from any page, so every page
// names the manifest and the name an icon goes under. The prerendered pages are built from
// profile.html and field-guide.html, and a map link's preview from index.html, so the HTML
// files at the root are all the heads there are. Read off the directory, so a page added
// later is covered the day it is.
const root = process.cwd();
const pages = fs.readdirSync(root).filter(f => f.endsWith('.html'));
const read = (file: string) => fs.readFileSync(`${root}/${file}`, 'utf8');

describe('every page names what a home screen needs', () => {
  it('finds the pages', () => {
    expect(pages).toContain('index.html');
    expect(pages).toContain('profile.html');
  });

  it.each(pages)('%s links the manifest and gives the name iOS reads', page => {
    const head = read(page).split('</head>')[0]!;
    // The pages write the manifest link with its attributes in the order their icon links have.
    expect(head).toContain('<link href="/manifest.webmanifest" rel="manifest">');
    expect(head).toContain('<meta name="apple-mobile-web-app-title" content="SalishSea.io">');
  });
});

describe('the manifest', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
    name: string, short_name: string, id: string, start_url: string, display: string,
    icons: { src: string, sizes: string, purpose: string }[],
  };

  it('opens the map on the current day, under the site\'s name', () => {
    expect(manifest).toMatchObject({ name: 'SalishSea.io', short_name: 'SalishSea.io', id: '/', start_url: '/', display: 'minimal-ui' });
  });

  it.each(manifest.icons)('has the icon $src at the size it says', ({ src, sizes }) => {
    const png = fs.readFileSync(`${root}/public${src}`);
    // A PNG's width and height are the two numbers at the start of its first chunk.
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
  });

  it('has an icon a phone may crop', () => {
    expect(manifest.icons.map(i => i.purpose)).toEqual(['any', 'any', 'maskable']);
  });
});
