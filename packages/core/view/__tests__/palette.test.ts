import { describe, expect, it } from 'vitest';
import { paletteRows, type PaletteWords } from '../palette';
import type { NavigationSpace } from '../spaceNavigation';

const words: PaletteWords = {
  paletteGoTo: 'Go to', paletteDo: 'Do', paletteNewTask: 'New task', paletteNewNote: 'New note',
  paletteHome: 'Home', paletteMine: 'My tasks', palettePlan: 'Plan', paletteHeld: 'Snoozed & someday',
  paletteSettings: 'Settings', paletteTheme: 'Switch theme',
};
const space = (id: number, name: string, pinned: boolean): NavigationSpace =>
  ({ key: `1:${id}`, id, tenantId: 1, name, workspace: 'Acme', pinned, taskCount: 0 });
const spaces = [space(1, 'Planning board', false), space(2, 'Café', true)];

describe('paletteRows', () => {
  it('lists every action and the pinned spaces for an empty term, Go to before Do', () => {
    const rows = paletteRows('', spaces, words);
    expect(rows.map(one => one.id)).toEqual(['home', 'mine', 'plan', 'held', 'settings', 'space:1:2', 'new-task', 'new-note', 'theme']);
    expect(rows.find(one => one.id === 'space:1:2')).toMatchObject({ label: 'Café', hint: 'Acme' });
  });

  it('keeps the actions and the spaces that match a typed term', () => {
    expect(paletteRows('plan', spaces, words).map(one => one.id)).toEqual(['plan', 'space:1:1']);
    expect(paletteRows('cafe', spaces, words).map(one => one.id)).toEqual(['space:1:2']);
    expect(paletteRows('zzz', spaces, words)).toEqual([]);
  });

  it('offers only the actions the host can reach', () => {
    expect(paletteRows('', [], words, ['new-task', 'mine']).map(one => one.id)).toEqual(['mine', 'new-task']);
  });

  it('matches a name in the locale it was given, ignoring case and accents', () => {
    const it_ = { ...words, paletteMine: 'Le mie attività' };
    expect(paletteRows('ATTIVITA', [], it_).map(one => one.id)).toEqual(['mine']);
  });
});
