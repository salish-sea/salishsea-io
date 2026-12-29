// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Temporal } from 'temporal-polyfill/implementation';

vi.mock('@sentry/browser', () => ({captureException: () => {}}));
// The calendar's circles come from the read path; none are needed here.
vi.mock('./read-path.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./read-path.ts')>()),
  fetchCalendarCounts: async () => new Map(),
}));

async function panel() {
  await import('./obs-panel.ts');
  const el = document.createElement('obs-panel') as unknown as HTMLElement & {date: string, updateComplete: Promise<boolean>};
  el.date = '2026-09-29';
  document.body.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const calendar = () => root.querySelector<HTMLElement>('date-calendar')!;
  const readout = () => root.querySelector<HTMLButtonElement>('.selected-date')!;
  return {el, root, calendar, readout};
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

// salish-dvd, salish-9hjz.2: the open month grid put the day's sightings a screen down
// on a phone and below the fold on a laptop, so on every layout it folds behind the date.
describe('the month grid', () => {
  it('is folded away, and the date opens it', async () => {
    const {el, calendar, readout} = await panel();
    expect(calendar().hidden).toBe(true);
    expect(readout().getAttribute('aria-expanded')).toBe('false');
    readout().click();
    await el.updateComplete;
    expect(calendar().hidden).toBe(false);
    expect(readout().getAttribute('aria-expanded')).toBe('true');
  });

  it('folds away again once a day is picked from it, and gives focus back to the date', async () => {
    const {el, root, calendar, readout} = await panel();
    readout().click();
    await el.updateComplete;
    calendar().dispatchEvent(new CustomEvent('date-selected', {bubbles: true, composed: true, detail: '2026-09-27'}));
    await el.updateComplete;
    expect(calendar().hidden).toBe(true);
    expect(root.activeElement).toBe(readout());
  });

  it('stays open while an arrow key moves the selection through it', async () => {
    const {el, calendar, readout} = await panel();
    readout().click();
    await el.updateComplete;
    const move = Object.assign(
      new CustomEvent('date-selected', {bubbles: true, composed: true, detail: '2026-09-28'}),
      {byArrowKey: true});
    calendar().dispatchEvent(move);
    await el.updateComplete;
    expect(calendar().hidden).toBe(false);
  });

  it.each([['inside it', 'calendar'], ['on the date', 'readout']] as const)('folds away on Escape %s, and gives focus back to the date', async (_, from) => {
    const {el, root, calendar, readout} = await panel();
    readout().click();
    await el.updateComplete;
    (from === 'calendar' ? calendar() : readout()).dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, composed: true}));
    await el.updateComplete;
    expect(calendar().hidden).toBe(true);
    expect(root.activeElement).toBe(readout());
  });

  it('offers a typed date under the open grid, for a day far from this month', async () => {
    const {el, root, readout} = await panel();
    expect(root.querySelector('.type-date')).toBeNull();
    readout().click();
    await el.updateComplete;
    root.querySelector<HTMLButtonElement>('.type-date')!.click();
    await el.updateComplete;
    expect(root.querySelector('input[type=date]')).not.toBeNull();
  });
});

describe('the date', () => {
  it("leaves out the year when it is this year's, and writes it otherwise", async () => {
    const {dateLabel} = await import('./obs-panel.ts');
    const today = Temporal.PlainDate.from('2026-12-16');
    const thisYear = dateLabel(Temporal.PlainDate.from('2026-07-18'), today);
    const lastYear = dateLabel(Temporal.PlainDate.from('2025-07-18'), today);
    expect(thisYear).not.toContain('2026');
    expect(thisYear).toContain('18');
    expect(lastYear).toContain('2025');
  });
});
