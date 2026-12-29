/**
 * The Font Awesome names the shared `@piju/ui` views hand `props.icon` — the
 * drawer's dependency and field lists, and the space settings panes (including
 * the tab strip's and the view tabs' server-sent names) — mapped onto this
 * app's own set. A name nobody listed draws `length`, as the drawer always did.
 */

import type { IconName } from './icons';

const FA: Record<string, IconName> = {
  'align-left': 'note',
  'arrow-up-right-from-square': 'share',
  ban: 'close',
  bookmark: 'pin',
  'box-archive': 'archive',
  'box-open': 'restore',
  calendar: 'when',
  'calendar-days': 'when',
  // Plan's Waiting "Next 7 days" tab — its "No date" tab is the blank `calendar`.
  'calendar-week': 'week',
  'chart-gantt': 'time',
  check: 'tick',
  'chevron-down': 'expand',
  'chevron-left': 'back',
  'chevron-right': 'forward',
  'chevron-up': 'collapse',
  'circle-check': 'tick',
  'clock-rotate-left': 'restore',
  copy: 'copy',
  'droplet-slash': 'erase',
  ellipsis: 'more',
  eye: 'reveal',
  'eye-slash': 'conceal',
  globe: 'share',
  'hourglass-half': 'length',
  inbox: 'inbox',
  'layer-group': 'section',
  key: 'key',
  list: 'list',
  'magnifying-glass': 'search',
  moon: 'evening',
  'list-check': 'checklist',
  'note-sticky': 'notes',
  paperclip: 'attach',
  plus: 'add',
  rotate: 'sync',
  sliders: 'settings',
  stop: 'stop',
  stopwatch: 'time',
  sun: 'day',
  'table-cells-large': 'board',
  'table-columns': 'section',
  tag: 'label',
  trash: 'bin',
  'triangle-exclamation': 'warning',
  'wave-square': 'stats',
  xmark: 'close',
};

/** `'fas fa-plus'` or `'fa-plus'` → `'add'`; null for a name nobody listed. */
export function faGlyphOrNull(glyph: string): IconName | null {
  const name = / fa-([a-z0-9-]+)/.exec(` ${glyph}`.replace(/ fa-(solid|regular|brands)\b/g, ''))?.[1];

  return (name !== undefined && FA[name]) || null;
}

/** {@link faGlyphOrNull}, drawing `length` for a name nobody listed. */
export function faGlyph(glyph: string): IconName {
  return faGlyphOrNull(glyph) ?? 'length';
}
