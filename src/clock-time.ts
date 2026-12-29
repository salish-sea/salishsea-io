/**
 * The clock time a sighting's text gives ("11:35", "1145", "10:15 to 10:40 am"), as
 * reporters in Facebook posts write it (bd salish-i1a.3.21).
 */

// "am", "p.m."; and a correction in brackets after it ("3:15 AM [PM]"), which wins.
const MERIDIEM = String.raw`([ap])\.?m\.?(?![a-z])(?:\s*[\[(]\s*([ap])\.?m\.?\s*[\])])?`;
// Words after a number that say it counts or measures something, so it is not a time:
// "300 yards", "100 orcas", "500 m".
const NOT_A_TIME_AFTER = /^(?:yards?|yds?|feet|foot|ft|meters?|metres?|m|miles?|mi|nm|km|kilomet(?:er|re)s?|degrees?|deg|orcas?|whales?|humpbacks?|grays?|greys?|animals?|individuals?|dolphins?|porpoises?|seals?|sea lions?|boats?|vessels?|people|plus|or|to|and|of|times?|x)\b/i;
// Words after four digits that make them a distance: "1600 yards". Fewer than NOT_A_TIME_AFTER,
// since a report does start "1150 and heading north".
const DISTANCE_AFTER = /^(?:yards?|yds?|feet|foot|ft|meters?|metres?|m|miles?|mi|nm|km|kilomet(?:er|re)s?)\b/i;
/**
 * One end of a range, its groups named with a prefix: "06:36", "14:16:30", four digits
 * ("0636"), or an hour that a meridiem follows ("11am"); each may take a meridiem and its
 * correction. Three digits alone are not an end, so "3:15 pm - 500 yards" is no range.
 */
const rangeEnd = (p: string) => String.raw`(?:(?<${p}h1>[01]?\d|2[0-3]):(?<${p}m1>[0-5]\d)(?::[0-5]\d)?|(?<${p}h2>[01]\d|2[0-3])(?<${p}m2>[0-5]\d)|(?<${p}h3>1[0-2]|0?[1-9])(?=\s*[ap]\.?m))(?![\d:])` +
  String.raw`(?:\s*(?<${p}mer>[ap])\.?m\.?(?![a-z])(?:\s*[\[(]\s*(?<${p}cor>[ap])\.?m\.?\s*[\])])?)?`;
// A range anywhere in the text, its two ends joined by a dash, "to", "until" or "till":
// "0636-0653", "10:15 to 10:40 am", "11am-12:15pm".
// An end that a count or distance word follows is that count or distance: "3:15 pm - 1600 yards".
const RANGE = new RegExp(String.raw`(?<![\w:.])${rangeEnd('a')}\s*(?:-|–|—|to|until|till)\s*${rangeEnd('b')}(?!\s+${NOT_A_TIME_AFTER.source.slice(1)})`, 'i');

/** A time as written: the hour, the minutes, and the meridiem letter if any. */
type End = {h: number, m: number, mer: string | undefined, /** Written with a leading zero, as on a 24-hour clock. */ zero: boolean};

/** A time that no meridiem, leading zero or hour past 12 places in one half of the day. */
const eitherHalf = (t: End) => !t.mer && !t.zero && t.h >= 1 && t.h <= 12;

/** Hours on the 24-hour clock from an hour and a meridiem letter ("a", "p") or none. */
function hours(h: number, mer: string | undefined): number {
  if (mer && /^p/i.test(mer) && h < 12) return h + 12;
  if (mer && /^a/i.test(mer) && h === 12) return 0;
  return h;
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The first clock time the patterns find, as {h, m, mer}: the hour as written, the minutes, and the meridiem letter if any. */
function firstTime(text: string): End | null {
  // Each pattern, and what to take from its match: null when the match is no time after all.
  const tries: [RegExp, (m: RegExpExecArray, text: string) => ArrayLike<string | undefined> | null][] = [
    // "11:35", "12:55 pm", "14:16:30" (seconds are dropped)
    [new RegExp(String.raw`(?<![\d:])([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?(?![\d:])(?:\s*${MERIDIEM})?`, 'i'), (m) => m],
    // four digits starting the text: "1145Exiting Port Susan"
    [new RegExp(String.raw`^\W*([01]\d|2[0-3])([0-5]\d)(?!\d)(?:\s*${MERIDIEM})?`, 'i'),
      (m, text) => (m[3] || !DISTANCE_AFTER.test(text.slice(m.index + m[0]!.length).trimStart())) ? m : null],
    // three digits starting the text, followed by a word that does not make them a count or a
    // distance: "945 Viewing from…", "920 more closer"; not "300 yards", "100 orcas"
    [new RegExp(String.raw`^\W*([1-9])([0-5]\d)(?!\d)(?:\s*${MERIDIEM}|(?=\s+([\p{L}]+)))`, 'iu'),
      (m, text) => (m[3] || !NOT_A_TIME_AFTER.test(text.slice(m.index + m[0]!.length).trimStart())) ? m : null],
    // "11am", "2 pm", "614am"
    [new RegExp(String.raw`(?<![\w:.])(1[0-2]|0?[1-9])(?::?([0-5]\d))?\s*${MERIDIEM}`, 'i'), (m) => [m[0], m[1], m[2] ?? '00', m[3], m[4]]],
    // four or three digits ending the text: "Viewing from constellation 1055"
    [/(?<![\w:.])([01]?\d|2[0-3])([0-5]\d)\W*$/, (m) => m],
  ];
  for (const [re, check] of tries) {
    const m = re.exec(text);
    const got = m && check(m, text);
    if (!got) continue;
    // the meridiem's correction in brackets, if any, wins over the meridiem
    return { h: Number(got[1]), m: Number(got[2]), mer: got[4] ?? got[3], zero: got[1]!.startsWith('0') };
  }
  return null;
}

/** A range's end as {h, m, mer}, from RANGE's groups with prefix `p`; the correction wins over the meridiem. */
function endOf(g: Record<string, string | undefined>, p: string): End {
  const h = (g[`${p}h1`] ?? g[`${p}h2`] ?? g[`${p}h3`])!;
  return { h: Number(h), m: Number(g[`${p}m1`] ?? g[`${p}m2`] ?? 0), mer: g[`${p}cor`] ?? g[`${p}mer`], zero: h.startsWith('0') };
}

/** A clock time as read: "HH:MM" or "HH:MM–HH:MM", and whether it could as well be twelve hours from that. */
export type ClockRead = {clock: string, eitherHalf: boolean};

/**
 * The clock time a text gives for its sighting, as "HH:MM", or a range as "HH:MM–HH:MM".
 * A range is looked for first, anywhere: "0636-0653", "10:15 to 10:40 am". Then one time:
 * "11:35", "12:55 pm", "14:16:30", "3:15 AM [PM]" (the bracket corrects it), four digits at
 * the text's start ("1145Exiting Port Susan"), three digits at its start before a word that
 * does not make them a count or a distance ("945 Viewing from…"), "11am", "614am", and
 * four or three digits ending the text. Four digits elsewhere are too often other numbers.
 * A range's meridiem, written once, is the other end's when that keeps the start before
 * the end ("10:15-10:40 am", "11:30-1:15pm").
 */
export function clockTime(text: string): string | null {
  return readClock(text)?.clock ?? null;
}

/** clockTime, saying also whether the text leaves the half of the day open. */
export function readClock(text: string): ClockRead | null {
  const r = RANGE.exec(text);
  if (r) {
    const a = endOf(r.groups!, 'a'), b = endOf(r.groups!, 'b');
    const end = hours(b.h, b.mer ?? a.mer) * 60 + b.m;
    let start = hours(a.h, a.mer) * 60 + a.m;
    // A meridiem the start lacks may come with the end.
    if (!a.mer && b.mer && hours(a.h, b.mer) * 60 + a.m < end) start = hours(a.h, b.mer) * 60 + a.m;
    if (start < end) return { clock: `${hhmm(start)}–${hhmm(end)}`, eitherHalf: eitherHalf(a) && eitherHalf(b) };
  }
  const t = firstTime(text);
  return t ? { clock: hhmm(hours(t.h, t.mer) * 60 + t.m), eitherHalf: eitherHalf(t) } : null;
}
