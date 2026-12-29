/**
 * `nav.ts` — normalisation, the edit ops, `openTarget`, `barBadge`, and a
 * `readBar`/`writeBar` round-trip against a real store (D5/D16/D17).
 */
import { describe, expect, it } from 'vitest';

import { freshDb } from '@piju/core/store/node';

import {
  CATALOGUE,
  DEFAULT_BAR,
  add,
  barBadge,
  hiddenDests,
  move,
  normaliseBar,
  openTarget,
  readBar,
  readLens,
  remove,
  setMax,
  writeBar,
  writeLens,
  type Bar,
} from '../nav';

describe('normaliseBar', () => {
  it('falls back to the default bar on garbage', () => {
    expect(normaliseBar(null)).toEqual(DEFAULT_BAR);
    expect(normaliseBar(undefined)).toEqual(DEFAULT_BAR);
    expect(normaliseBar('nope')).toEqual(DEFAULT_BAR);
    expect(normaliseBar(42)).toEqual(DEFAULT_BAR);
    expect(normaliseBar({})).toEqual(DEFAULT_BAR);
    expect(normaliseBar({ slots: 'not-an-array', max: 5 })).toEqual(DEFAULT_BAR);
  });

  it('drops unknown destinations and duplicates', () => {
    const bar = normaliseBar({ slots: ['mine', 'nonsense', 'mine', 'inbox'], max: 5 });

    expect(bar.slots).toEqual(['home', 'mine', 'inbox']);
  });

  // ⚠️ THE MIGRATION FOR A BAR STORED BEFORE `sync` LEFT THE CATALOGUE
  // (owner): `sync` is no longer a `Dest`, so a phone that once pinned it to
  // its bar reads it back exactly like any other unrecognised entry — no
  // special-cased upgrade needed.
  it('drops a stored "sync" slot like any other destination the catalogue no longer has', () => {
    const bar = normaliseBar({ slots: ['sync', 'mine'], max: 5 });

    expect(bar.slots).toEqual(['home', 'mine']);
  });

  it('tops up from DEFAULT_BAR when dropping unknown destinations leaves it under MIN_SLOTS', () => {
    expect(normaliseBar({ slots: ['sync'], max: 5 }).slots).toEqual(['home', 'mine']);
    expect(normaliseBar({ slots: ['home', 'sync'], max: 5 }).slots).toEqual(['home', 'mine']);
    // The caller's own (clamped) max is kept — topping up never overrides it.
    expect(normaliseBar({ slots: ['sync'], max: 3 })).toEqual({ slots: ['home', 'mine'], max: 3 });
  });

  it('forces home first even when raw data omits or misplaces it', () => {
    expect(normaliseBar({ slots: ['mine', 'inbox'], max: 5 }).slots[0]).toBe('home');
    expect(normaliseBar({ slots: ['mine', 'home', 'inbox'], max: 5 }).slots).toEqual(['home', 'mine', 'inbox']);
    // A raw `home` entry is not duplicated: it is always prepended once.
    expect(normaliseBar({ slots: ['home', 'home', 'mine'], max: 5 }).slots).toEqual(['home', 'mine']);
  });

  it('clamps max to 3..5', () => {
    expect(normaliseBar({ slots: ['home'], max: 0 }).max).toBe(3);
    expect(normaliseBar({ slots: ['home'], max: 99 }).max).toBe(5);
    expect(normaliseBar({ slots: ['home'], max: 'nope' }).max).toBe(DEFAULT_BAR.max);
  });

  it('trims slots to max - 1, More taking the last slot', () => {
    const bar = normaliseBar({ slots: ['mine', 'inbox', 'search', 'boards', 'sync'], max: 3 });

    expect(bar.slots).toEqual(['home', 'mine']);
  });
});

describe('edit operations', () => {
  it('move reorders while keeping home pinned first', () => {
    const bar = move(DEFAULT_BAR, 1, 3);

    expect(bar.slots).toEqual(['home', 'boards', 'search', 'mine']);
  });

  it('move refuses to displace home out of first place', () => {
    const bar = move(DEFAULT_BAR, 0, 2);

    expect(bar.slots[0]).toBe('home');
  });

  it('remove drops a slot', () => {
    expect(remove(DEFAULT_BAR, 'boards').slots).toEqual(['home', 'mine', 'search']);
  });

  it('remove refuses home', () => {
    expect(remove(DEFAULT_BAR, 'home')).toEqual(DEFAULT_BAR);
  });

  it('add appends a hidden destination', () => {
    const withRoom = remove(DEFAULT_BAR, 'boards');

    expect(add(withRoom, 'inbox').slots).toEqual(['home', 'mine', 'search', 'inbox']);
  });

  it('add refuses a destination already in the bar', () => {
    expect(add(DEFAULT_BAR, 'mine')).toEqual(DEFAULT_BAR);
  });

  it('add refuses when the bar is full', () => {
    const full = normaliseBar({ slots: ['mine', 'inbox', 'search', 'boards'], max: 5 });

    expect(add(full, 'notes')).toEqual(full);
  });

  it('setMax lowering moves trailing slots to hidden', () => {
    const bar = setMax(DEFAULT_BAR, 3);

    expect(bar).toEqual({ slots: ['home', 'mine'], max: 3 });
    expect(hiddenDests(bar)).toEqual(expect.arrayContaining(['boards', 'search']));
  });

  it('setMax raising keeps the existing slots', () => {
    expect(setMax(DEFAULT_BAR, 3).max).toBe(3);
    expect(setMax(DEFAULT_BAR, 5).slots).toEqual(DEFAULT_BAR.slots);
  });
});

describe('hiddenDests', () => {
  it('is the catalogue minus the bar', () => {
    const hidden = hiddenDests(DEFAULT_BAR);

    expect(hidden.sort()).toEqual(['calendar', 'focus', 'habits', 'inbox', 'notes', 'plan', 'settings', 'stats'].sort());
    expect(hidden.every((d) => d in CATALOGUE)).toBe(true);
  });
});

describe('openTarget', () => {
  it('focus is always the root route, even when it is a bar slot', () => {
    const bar: Bar = { slots: ['home', 'focus', 'mine', 'search'], max: 5 };

    expect(openTarget('focus', bar)).toBe('focus');
    expect(openTarget('focus', DEFAULT_BAR)).toBe('focus');
  });

  it('calendar and plan launch, even when they are bar slots', () => {
    const bar: Bar = { slots: ['home', 'calendar', 'plan', 'mine'], max: 5 };

    expect(openTarget('calendar', bar)).toBe('launch');
    expect(openTarget('plan', bar)).toBe('launch');
    expect(openTarget('calendar', DEFAULT_BAR)).toBe('launch');
  });

  it('a fresh bar holds Search and no Inbox (the bell on Home opens it); a stored bar with Inbox is kept', () => {
    expect(DEFAULT_BAR.slots).toEqual(['home', 'mine', 'boards', 'search']);
    expect(normaliseBar({ slots: ['home', 'inbox'], max: 5 }).slots).toEqual(['home', 'inbox']);
  });

  it('a destination in the bar is a tab', () => {
    expect(openTarget('mine', DEFAULT_BAR)).toBe('tab');
  });

  it('a destination outside the bar pushes', () => {
    expect(openTarget('inbox', DEFAULT_BAR)).toBe('push');
  });
});

describe('barBadge', () => {
  it('is null when nothing needs the reader', () => {
    expect(barBadge(DEFAULT_BAR, false)).toBeNull();
  });

  it('lands on inbox when it is a slot', () => {
    expect(barBadge({ slots: ['home', 'mine', 'inbox'], max: 5 }, true)).toBe('inbox');
  });

  it('lights no tab when inbox is hidden, as on a fresh bar — Home\'s bell carries it', () => {
    expect(barBadge(DEFAULT_BAR, true)).toBeNull();
  });
});

describe('readLens / writeLens (O14)', () => {
  it('holds one workspace, or every one (null), as a device-local mark', async () => {
    const db = await freshDb();

    expect(await readLens(db)).toBeNull();
    await writeLens(db, 8);
    expect(await readLens(db)).toBe(8);
    await writeLens(db, null);
    expect(await readLens(db)).toBeNull();
  });

  it('reads a corrupt mark as every workspace', async () => {
    const db = await freshDb();

    await db.run("insert into marks (name, at) values ('workspace_lens', 'not-a-number')");
    expect(await readLens(db)).toBeNull();
  });
});

describe('readBar / writeBar', () => {
  it('round-trips the tab_bar mark as JSON', async () => {
    const db = await freshDb();

    expect(await readBar(db)).toEqual(DEFAULT_BAR);

    const changed = add(remove(DEFAULT_BAR, 'boards'), 'notes');

    await writeBar(db, changed);

    expect(await readBar(db)).toEqual(changed);

    const row = await db.get<{ at: string }>('select at from marks where name = ?', ['tab_bar']);

    expect(JSON.parse(row!.at)).toEqual(changed);
  });

  it('readBar falls back to the default bar on a corrupt stored value', async () => {
    const db = await freshDb();

    await db.run(
      'insert into marks (name, at) values (?, ?) on conflict (name) do update set at = excluded.at',
      ['tab_bar', '{not json']
    );

    expect(await readBar(db)).toEqual(DEFAULT_BAR);
  });

  // A bar stored before the bell: the mark written raw, as the old `writeBar` left it.
  const storeOld = (db: Awaited<ReturnType<typeof freshDb>>, slots: string[]) => db.run(
    'insert into marks (name, at) values (?, ?) on conflict (name) do update set at = excluded.at',
    ['tab_bar', JSON.stringify({ slots, max: 5 })]
  );

  it('gives a stored Inbox slot to Spaces once, then leaves the reader\'s edits alone', async () => {
    const db = await freshDb();

    await storeOld(db, ['home', 'mine', 'inbox', 'search']);

    expect((await readBar(db)).slots).toEqual(['home', 'mine', 'boards', 'search']);

    await writeBar(db, { slots: ['home', 'inbox', 'boards'], max: 5 });

    expect((await readBar(db)).slots).toEqual(['home', 'inbox', 'boards']);
  });

  it('drops a stored Inbox when Spaces is already in the bar', async () => {
    const db = await freshDb();

    await storeOld(db, ['home', 'inbox', 'boards']);

    expect((await readBar(db)).slots).toEqual(['home', 'boards']);
  });
});
