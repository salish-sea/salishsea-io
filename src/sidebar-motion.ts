/**
 * Shows which way the sidebar went when it changes view: into an animal's or group's page (the
 * `s` parameter, decision 093) or a line of the day in brief (`b`, decision 138), and back out
 * (salish-gnrf.2). The new view's content slides in a short way from the side it comes from and
 * fades in: from the right going in, from the left coming back. The sidebar's own box, its border
 * and the map stay where they are.
 *
 * Animated with the Web Animations API, like the cards (decision 140), not with a view
 * transition: Safari left the page broken after same-page view transitions, and a transition's
 * pictures cover the map and swallow presses while they run. The old view is not animated out:
 * it is gone the moment the new one is drawn, and a short slide of the new one says the direction.
 */
import { motionAllowed, motionTiming } from './card-motion.ts';

export type Direction = 'forward' | 'back';

/** Which way the browser moved through history, when the change came from Back or Forward; `unknown` when it can't tell. */
export type Traversal = Direction | 'unknown';

/** How far the new view's content starts from its place, toward the side it comes from. */
export const OFFSET = '3rem';

/**
 * Which way the sidebar went. Back and Forward say so themselves, where the browser can tell
 * (the Navigation API's entry index). Otherwise a view gained is going in, and one lost is coming
 * back; a view swapped for another (one animal's page for another's) is going in when the page
 * did it, through a link, and coming back when the browser did it without saying which way,
 * because Back is far more common than Forward.
 */
export function directionOf(change: {gained: boolean, lost: boolean, traversal: Traversal | null}): Direction {
  const {gained, lost, traversal} = change;
  if (traversal === 'back' || traversal === 'forward') return traversal;
  if (lost && !gained) return 'back';
  if (gained && !lost) return 'forward';
  return traversal === 'unknown' ? 'back' : 'forward';
}

/** The animations running now, so a newer change cuts them off. */
const running = new Set<Animation>();
/** Counts slides, so one still waiting for its view to draw gives way to a newer one. */
let slides = 0;

/**
 * Slides `elements` in from the side `direction` names, once `drawn` settles (the view's own
 * drawing), when the browser can and the visitor allows motion. Cuts off any slide still running.
 */
export function slideIn(elements: () => Iterable<Element>, direction: Direction, drawn: Promise<unknown> = Promise.resolve()): void {
  for (const animation of running) animation.cancel();
  running.clear();
  const mine = ++slides;
  if (!motionAllowed()) return;
  void drawn.then(() => {
    // A newer slide came meanwhile, or the visitor turned motion off while the view drew.
    if (mine !== slides || !motionAllowed()) return;
    const {duration, easing} = motionTiming();
    const from = direction === 'forward' ? OFFSET : `-${OFFSET}`;
    for (const element of elements()) {
      const animation = element.animate(
        [{transform: `translateX(${from})`, opacity: 0}, {transform: 'none', opacity: 1}],
        {duration, easing},
      );
      running.add(animation);
      const done = () => { running.delete(animation); };
      animation.finished.then(done, done);
    }
  // The slide is decoration: a failure to start it is not an error to report.
  }).catch(() => {});
}

/** The elements a component draws in its own shadow root, not counting its styles. */
export function drawnChildren(host: Element): Element[] {
  return [...(host.shadowRoot?.children ?? [])].filter(child => !['STYLE', 'SLOT', 'LINK'].includes(child.tagName));
}
