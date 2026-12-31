import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// src/site.css names the font and loads it (salish-74v6, salish-hdhv). Read off
// the HTML files rather than a list, so a page added later is covered the day it is.
describe('every page links the stylesheet that names and loads the font', () => {
  const pages = fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html'));

  it('finds the pages', () => {
    expect(pages.length).toBeGreaterThan(0);
  });

  it.each(pages)('%s links src/site.css', page => {
    const html = fs.readFileSync(path.join(process.cwd(), page), 'utf-8');
    expect(html, `${page} should link /src/site.css`).toMatch(/<link\b[^>]*\bhref="\/src\/site\.css"[^>]*>/);
  });
});

// Text set side by side matches only if every size comes from one scale (salish-hdhv):
// the count beside a sighting's name was 13px and the time beside it 12px. A style
// names a step of src/site.css's scale, and the families are named there alone, so
// a component inherits Work Sans or asks for the mono face by its property.
describe('every style takes its type from src/site.css', () => {
  const sources = [
    ...fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(process.cwd(), 'src'))
      .filter(f => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts') && f !== 'site.css')
      .map(f => path.join('src', f)),
  ];

  it.each(sources)('%s sizes text from the scale', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const sizes = [...text.matchAll(/font-size:\s*([^;}]+)/g)].map(m => m[1]!.trim());
    expect(sizes.filter(s => !/^var\(--fs-(h4|h5|h6|body1|body2|caption|mono)\)$/.test(s))).toEqual([]);
  });

  // Light is too thin at 12px; caption text is Regular (src/site.css), unless its
  // rule says why not.
  it.each(sources)('%s sets caption text in Regular', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const blocks = [...text.matchAll(/\{[^{}]*font-size:\s*var\(--fs-caption\)[^{}]*\}/g)].map(m => m[0]);
    expect(blocks.filter(b => !/font-weight:\s*400;/.test(b) && !/Light at 12px/.test(b))).toEqual([]);
  });

  it.each(sources)('%s names no typeface', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const families = [...text.matchAll(/font-family:\s*([^;}]+)/g)].map(m => m[1]!.trim());
    expect(families.filter(f => f !== 'inherit' && f !== 'var(--font-mono)' && f !== 'var(--font-sans)')).toEqual([]);
  });
});

// The plain pages' link mark (src/site.css) is a copy of the components' (src/icons.ts).
describe('the link mark is the same inside and outside a shadow root', () => {
  it('src/site.css draws the path src/icons.ts names', () => {
    const icons = fs.readFileSync(path.join(process.cwd(), 'src/icons.ts'), 'utf-8');
    const fonts = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');
    const openInNew = icons.match(/openInNewPath = '([^']+)'/)?.[1];
    expect(openInNew).toBeTruthy();
    expect(fonts).toContain(encodeURIComponent(openInNew!));
  });
});

// Colours are named by role in src/site.css (style guide, "Colour"); a component names
// the role, so a change of palette is one edit and nothing drifts. Colours
// that encode data are named there too, so that they can have a dark value. A module's code is read as well as its styles, because a colour written into an
// element's style attribute, or handed to the map, is as stuck as one in a rule (decision 155).
// Left out: the maps' palettes, and the small maps, which are pictures of the light map.
describe('interface colours come from src/site.css', () => {
  const mapDrawing = new Set(['map-palette.ts', 'review-palette.ts', 'profile-map.ts', 'small-multiples.ts']);
  const styleText = (file: string, text: string): string[] =>
    file.endsWith('.ts') ? [...text.matchAll(/css`([\s\S]*?)`/g)].map(m => m[1]!)
    : file.endsWith('.html') ? [...text.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]!)
    : [text];
  const sources = [
    ...fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(process.cwd(), 'src'))
      .filter(f => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts') && f !== 'site.css' && !mapDrawing.has(f))
      .map(f => path.join('src', f)),
  ];

  it.each(sources)('%s names its colours by role', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    // The words white and black count as literals, but not in white-space or a role's own name.
    const literals = styleText(file, text).flatMap(css =>
      [...css.replace(/\/\*[\s\S]*?\*\//g, '')
        .matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d[^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/g)]
        .map(m => m[0]));
    expect(literals).toEqual([]);
  });

  it.each(sources.filter(f => f.endsWith('.ts')))('%s has no colour in its code', file => {
    const code = fs.readFileSync(path.join(process.cwd(), file), 'utf-8')
      .replace(/css`[\s\S]*?`|\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
    expect(code.match(/(?<!&)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|(?:rgb|hsl)a?\(\s*\d[^)]*\)|\b(?:fill|stroke|fillStyle|strokeStyle|color|background)\s*[=:]\s*["']?(?:white|black|gray)\b/g) ?? []).toEqual([]);
  });
});

// The build rewrites light-dark() for browsers that lack it in src/site.css alone, and settles it
// at :root, so anywhere else it would be dropped by those browsers (decision 155).
describe('light and dark are told apart in src/site.css alone', () => {
  const sources = [
    ...fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(process.cwd(), 'src'))
      .filter(f => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts') && f !== 'site.css').map(f => path.join('src', f)),
  ];
  it.each(sources)('%s leaves it to the roles', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    // A frame from another site is held to its own light page, which picks between nothing.
    const told = text.replace(/\biframe \{\s*color-scheme: light;\s*\}/g, '').match(/light-dark\(|color-scheme\s*:|prefers-color-scheme/g) ?? [];
    // It asks the device for the map and the pictures, which CSS can't colour.
    expect(told).toEqual(file === path.join('src', 'theme.ts') ? ['prefers-color-scheme'] : []);
  });

  it('src/site.css does so only on :root, and for a frame, which is always light', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /light-dark\(|color-scheme/.test(body!));
    expect(rules.map(([, selector]) => selector!.split(';').at(-1)!.trim())).toEqual(
      [':root', ':root', ':root[data-theme="light"]', ':root[data-theme="dark"]', ':root, :root[data-theme]', 'iframe']);
  });
});

// The Light weight's thin strokes never reach a link's full colour on a dark page (decision 155).
describe('a link in running text is Regular on a dark page', () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), 'src', f), 'utf-8');
  it('whether the device or the visitor made it dark', () => {
    const css = read('site.css');
    expect(css).toMatch(/:root\[data-theme="dark"\] \{[^}]*--link-weight: 400;/);
    expect(css).toMatch(/@media screen and \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{\s*--link-weight: 400;/);
  });
  it.each(['site.css', 'icons.ts', 'day-brief-element.ts'])('%s gives its links that weight', f => {
    expect(read(f)).toContain('font-weight: var(--link-weight, inherit);');
  });
});

// A var() naming a custom property nothing defines is dropped by the browser, and the
// rule with it: the sighting form's fields had no border for that reason (--slate-300).
describe('every custom property a style uses is defined', () => {
  const sources = [
    ...fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(process.cwd(), 'src'))
      .filter(f => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts')).map(f => path.join('src', f)),
  ];
  const texts = sources.map(f => fs.readFileSync(path.join(process.cwd(), f), 'utf-8'));
  // Defined in a stylesheet, or set from script (style.setProperty, an inline style).
  const defined = new Set(texts.flatMap(t => [...t.matchAll(/(--[\w-]+)\s*:|setProperty\(\s*['"](--[\w-]+)/g)].map(m => m[1] ?? m[2])));

  it.each(sources)('%s uses only defined properties, or gives a fallback', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const undefinedUses = [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(m => m[1]!).filter(name => !defined.has(name));
    expect(undefinedUses).toEqual([]);
  });
});

// The palette's contrast (style guide, rule 10), from the values src/site.css gives.
// Every rule is held in light and in dark (decision 155).
describe.each(['light', 'dark'] as const)('the %s palette passes its contrast rules', scheme => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/site.css'), 'utf-8');
  const vars = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1]!, m[2]!.trim()]));
  const value = (name: string): string => {
    let v = vars[name]!;
    while (/^(?:var|light-dark)\(/.test(v)) {
      const pair = v.match(/^light-dark\(((?:[^(),]|\([^()]*\))+), (.+)\)$/);
      v = pair ? pair[scheme === 'light' ? 1 : 2]! : vars[v.slice(4, -1)]!;
    }
    return v;
  };
  // An opaque colour as [r, g, b]; a translucent one laid over the page.
  const rgb = (colour: string): number[] => {
    const hex = colour.match(/^#([0-9a-f]{6})$/i);
    if (hex) return [0, 2, 4].map(i => parseInt(hex[1]!.slice(i, i + 2), 16));
    const [r, g, b, a = 1] = colour.match(/[\d.]+/g)!.map(Number);
    if (a === 1) return [r!, g!, b!];
    const page = rgb(value('--color-surface'));
    return [r!, g!, b!].map((c, i) => c * a + page[i]! * (1 - a));
  };
  const luminance = (colour: string) => {
    const [r, g, b] = rgb(colour).map(c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(value(a)), luminance(value(b))].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  // Every background text can sit on: the page, the pale grey, and the two washes (a
  // highlighted card's teal, the grey behind one's own sightings and the form).
  const backgrounds = ['--color-surface', '--color-surface-raised', '--color-surface-subtle', '--color-primary-tint', '--color-surface-tint'];
  const text = ['--color-text', '--color-text-secondary', '--color-text-muted', '--color-primary',
    '--color-error', '--color-warning', '--color-success'];
  it.each([
    ...text.flatMap(fg => backgrounds.map(bg => [fg, bg])),
    ['--color-on-primary', '--color-primary-fill'], ['--color-on-primary', '--color-primary-fill-hover'],
    ['--color-chrome-accent', '--color-chrome'], ['--color-on-chrome', '--color-chrome'],
    ['--color-on-button', '--color-button'],
    ['--color-text', '--color-error-tint'], ['--color-text', '--color-warning-tint'],
    ['--color-text', '--presence-1'], ['--color-text', '--presence-2'], ['--color-text', '--presence-3'],
  ])('text in %s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['--color-surface', '--color-surface-raised', '--color-surface-tint'])('a field’s edge is at least 3:1 on %s', bg => {
    expect(contrast('--color-border-field', bg)).toBeGreaterThanOrEqual(3);
  });

  // By day a link also stands out from black text by its colour. In the dark nothing can be 3:1
  // against near-white text and still be easy to read in the Light weight, so there its underline
  // or its mark tells it apart (rule 8), and it has to be bright.
  it(scheme === 'light' ? 'a link is at least 3:1 against the text around it' : 'a link is at least 7:1 on every background', () => {
    if (scheme === 'light') expect(contrast('--color-primary', '--color-text')).toBeGreaterThanOrEqual(3);
    else for (const bg of backgrounds) expect(contrast('--color-primary', bg), bg).toBeGreaterThanOrEqual(7);
  });
});

// Space and corners (style guide, "Space and corners").
describe('space and corners keep to their steps', () => {
  const sources = [
    ...fs.readdirSync(process.cwd()).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(process.cwd(), 'src'))
      .filter(f => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts') && !['style.ts', 'symbology.ts'].includes(f))
      .map(f => path.join('src', f)),
  ];
  // Spacing written before the rule, off even its 2px floor; each goes when its
  // component is next changed. Don't add to it.
  const before: Record<string, string[]> = {
    'src/account-menu.ts': ['0.1rem'],
    'src/haulout-profile.ts': ['0.35rem'],
    'src/icons.ts': ['0.2em'],
    'src/site.css': ['0.2em'],
    'src/obs-map.ts': ['0.3em', '0.4em', '0.6em', '0.5em', '0.2em', '0.4em', '0.2em', '0.45em'],
    'src/obs-summary.ts': ['0.3rem'],
    'src/site-search.ts': ['0.4rem', '0.1rem', '0.45rem', '0.4rem'],
  };
  const px = (v: string) => v.endsWith('rem') ? parseFloat(v) * 16 : v.endsWith('px') ? parseFloat(v) : NaN;

  it.each(sources)('%s spaces in whole steps of 2px', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const values = [...text.matchAll(/^\s*(?:margin|padding|gap|row-gap|column-gap)(?:-[a-z]+)?\s*:\s*([^;]+);/gm)]
      // A calc() centres or aligns by computing, not by a step of space.
      .filter(m => !m[1]!.includes('calc('))
      .flatMap(m => m[1]!.match(/\d*\.?\d+(?:rem|px|em)/g) ?? []);
    const off = values.filter(v => !(px(v) % 2 === 0));
    expect(off).toEqual(before[file] ?? []);
  });

  it.each(sources)('%s rounds corners by 4px, 8px, a pill or a circle', file => {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
    const radii = [...text.matchAll(/border-radius\s*:\s*([^;]+);/g)].map(m => m[1]!.trim());
    expect(radii.filter(r => !['0', '4px', '8px', '999px', '50%'].includes(r))).toEqual([]);
  });
});
