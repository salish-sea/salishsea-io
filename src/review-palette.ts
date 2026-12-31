/**
 * The review map's own colours, light and dark (decision 155): a report's group, the speed a
 * line implies, and the ring round the selected report. The table and the key take them from the
 * roles in src/site.css; MapLibre can't read those, so they are here too, and
 * src/review-palette.test.ts checks that the two agree.
 */

import type { Scheme } from './theme.ts';

/** Each role's colour on the light page and on the dark one. */
export const REVIEW_COLOURS = {
  '--review-group-1': {light: '#009e73', dark: '#2fd08a'},
  '--review-group-2': {light: '#7b3294', dark: '#c99cf7'},
  '--review-group-3': {light: '#e377c2', dark: '#ff9edb'},
  '--review-group-4': {light: '#8c564b', dark: '#cfa092'},
  '--review-group-5': {light: '#808000', dark: '#bcc440'},
  '--review-group-other': {light: '#6b7280', dark: '#a7aeb9'},
  '--review-speed-0': {light: '#2c7fb8', dark: '#4fb0ff'},
  '--review-speed-1': {light: '#e3a21a', dark: '#ffe45c'},
  '--review-speed-2': {light: '#e3631a', dark: '#ff9326'},
  '--review-speed-3': {light: '#b3261e', dark: '#ff4d5e'},
  '--review-selected': {light: '#000000', dark: '#ffffff'},
} as const satisfies Record<string, Record<Scheme, string>>;

/** The colour a `var(--review-…)` names, in one scheme, for the map. */
export const reviewColour = (role: string, scheme: Scheme): string =>
  REVIEW_COLOURS[role.slice('var('.length, -1) as keyof typeof REVIEW_COLOURS][scheme];
