# 140 — A card that opens grows in place, animated on the cards themselves, not by a view transition

**Status:** accepted · **Decided:** 2026-12-17, by Peter · **Work:** bd `salish-gnrf.1` (epic `salish-gnrf`) · **Builds on:** [139](139-cards-in-the-days-list-are-short-until-opened.md) (cards are short until opened)

## Context

Since decision 139, opening a card in the day's list makes it grow and makes the card that was open shrink, so every card below jumps at once and the eye loses its place. The epic `salish-gnrf` set out to show such changes with the browser's View Transitions API, which takes a picture of the page before and after a change and animates between the pictures.

A first version did that, and Peter tried it on 2026-12-17:

- **Safari left cards broken after a transition,** on an iPhone and on a Mac (Safari 27.2): a card kept its heading but lost its border, place and text until the page was redrawn. It did not happen with transitions switched off. It could not be reproduced in headless WebKit 27.2 or in the iOS simulator driven from script, so it looks like a fault in how Safari paints to a real screen, out of our reach.
- **A transition's pictures are drawn above the whole page,** not clipped by the list's scroll box, so a card scrolled partly out of the list draws over the header or the map. The version worked around this by moving only cards whose top was in view, so a card cut off at the top changed without moving.
- **While a transition runs, its pictures cover the page,** and a press lands on nothing. Replaying the press at the element under the pointer was tried and dropped: MapLibre ignores a click far from the last press it saw.
- **A view transition name set inside a shadow root is ignored** by Firefox and Safari, so the cards had to be named from the page's stylesheet through `::part()`, and given and taken those names around each transition.

Desktop Firefox looked right.

## Decision

**The cards themselves are animated, with the Web Animations API.** Before the change, the list notes the height of the cards that will open or close; after Lit has drawn the change, each of those cards animates its height from the old to the new value, clipped, so a card that opens unrolls and one that closes rolls up, and the cards below are pushed along by ordinary layout. The movement takes `--motion-duration` with `--motion-easing` (docs/style-guide.md, Motion). A change that comes while cards are still moving starts from where they are, not from where they were. Under `prefers-reduced-motion: reduce`, and where `Element.animate` is missing, the change happens in one frame.

Because the real cards move inside the list, nothing draws outside it, presses reach what they are aimed at throughout, and the browser takes no pictures, so Safari's fault does not arise.

View transitions remain the plan for moving between pages (`salish-gnrf.3`), where a picture of the old page is the point.

## Rejected

- **View transitions for the cards,** as described above: Safari breaks the page after them, and their pictures spill over the header and swallow presses.
- **View transitions everywhere but Safari,** by reading the browser's name: most visitors on phones use Safari, so most would never see the motion, and a check by browser name breaks silently when Safari changes.
- **Moving the cards below with transforms** rather than letting layout move them: smoother on a slow device, but every card below would need its own animation, measured before and after; on a list of about forty cards, animating the height of the one or two that change costs little, and layout keeps everything else right.
