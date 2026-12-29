import { fold } from '../prose/fold';
import { matchingSpaces, type NavigationSpace } from './spaceNavigation';

/** What the palette can do. A host offers the ones it can reach. */
export type PaletteAction = 'home' | 'mine' | 'plan' | 'held' | 'settings' | 'new-task' | 'new-note' | 'theme';

/** `SearchChrome::labels()`' ten palette words. */
export interface PaletteWords {
  paletteGoTo: string;
  paletteDo: string;
  paletteNewTask: string;
  paletteNewNote: string;
  paletteHome: string;
  paletteMine: string;
  palettePlan: string;
  paletteHeld: string;
  paletteSettings: string;
  paletteTheme: string;
}

export interface PaletteRow {
  id: string;
  group: 'go' | 'do';
  label: string;
  /** A space's workspace. */
  hint?: string;
  action?: PaletteAction;
  space?: NavigationSpace;
}

/** Spaces shown at most, so the rows never push the results off the box. */
const MAX_SPACES = 8;

const ACTIONS: readonly { action: PaletteAction; group: 'go' | 'do'; word: keyof PaletteWords }[] = [
  { action: 'home', group: 'go', word: 'paletteHome' },
  { action: 'mine', group: 'go', word: 'paletteMine' },
  { action: 'plan', group: 'go', word: 'palettePlan' },
  { action: 'held', group: 'go', word: 'paletteHeld' },
  { action: 'settings', group: 'go', word: 'paletteSettings' },
  { action: 'new-task', group: 'do', word: 'paletteNewTask' },
  { action: 'new-note', group: 'do', word: 'paletteNewNote' },
  { action: 'theme', group: 'do', word: 'paletteTheme' },
];

/**
 * The rows above the search results. An empty term lists every action the host
 * offers and the pinned spaces; a typed term keeps the actions whose name holds
 * it and the spaces `matchingSpaces()` finds. "Go to" rows come first, spaces
 * after the actions, then "Do".
 */
export function paletteRows(
  term: string,
  spaces: readonly NavigationSpace[],
  words: PaletteWords,
  offered: readonly PaletteAction[] = ACTIONS.map(one => one.action),
): PaletteRow[] {
  const needle = fold(term.trim());
  const actions = ACTIONS
    .filter(one => offered.includes(one.action) && fold(words[one.word]).includes(needle))
    .map((one): PaletteRow => ({ id: one.action, group: one.group, label: words[one.word], action: one.action }));
  const found = needle === '' ? spaces.filter(space => space.pinned) : matchingSpaces(spaces, term);
  const rows = found.slice(0, MAX_SPACES).map((space): PaletteRow => ({
    id: `space:${space.key}`, group: 'go', label: space.name, hint: space.workspace, space,
  }));

  return [
    ...actions.filter(one => one.group === 'go'),
    ...rows,
    ...actions.filter(one => one.group === 'do'),
  ];
}
