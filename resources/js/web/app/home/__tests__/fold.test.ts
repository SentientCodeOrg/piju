/**
 * The fold's storage rules, and they are all rules somebody's page depends on:
 * the key is `home-collapse.js`'s own character for character, anything that is
 * not a plain object is discarded, and neither the read nor the write may throw
 * out of a front page.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { FOLDED_KEY, readFolded, remember } from '../fold';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('the folded cards', () => {
  it('is stored under the key home-collapse.js has always used', () => {
    // ⚠️ NOT A COSMETIC ASSERTION. Every reader who has ever folded a card has
    // a value under this key; a rename orphans the lot on the day the React
    // page ships, silently, with every other test still green.
    expect(FOLDED_KEY).toBe('app.home.folded');
  });

  it('reads the shut cards back', () => {
    window.localStorage.setItem(FOLDED_KEY, JSON.stringify({ notes: true, files: true }));

    expect(readFolded()).toEqual({ notes: true, files: true });
  });

  it('answers nothing for a reader who has never folded anything', () => {
    expect(readFolded()).toEqual({});
  });

  it.each([
    ['an array', JSON.stringify(['notes'])],
    ['a string', JSON.stringify('notes')],
    ['a null', JSON.stringify(null)],
    ['half-written JSON', '{"notes":'],
  ])('discards %s rather than reading a card name off it', (_what, raw) => {
    window.localStorage.setItem(FOLDED_KEY, raw);

    expect(readFolded()).toEqual({});
  });

  it('keeps only the cards that are actually shut', () => {
    // A hand-edited value; the stored object holds shut cards only, which is
    // why `remember` deletes rather than writing `false`.
    window.localStorage.setItem(FOLDED_KEY, JSON.stringify({ notes: true, files: false }));

    expect(readFolded()).toEqual({ notes: true });
  });

  it('survives a localStorage that throws on read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private browsing');
    });

    expect(readFolded()).toEqual({});
  });
});

describe('remembering one card', () => {
  it('writes the shut card and hands the new state back', () => {
    const state = remember({}, 'notes', true);

    expect(state).toEqual({ notes: true });
    expect(JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '{}')).toEqual({ notes: true });
  });

  it('DELETES rather than writing false, so an open card is simply absent', () => {
    const state = remember({ notes: true, files: true }, 'notes', false);

    expect(state).toEqual({ files: true });
    expect(JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '{}')).toEqual({ files: true });
  });

  it('does not mutate the state it was given', () => {
    const was = { notes: true };

    remember(was, 'files', true);

    expect(was).toEqual({ notes: true });
  });

  it('still folds when the write throws — it just forgets', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    expect(remember({}, 'notes', true)).toEqual({ notes: true });
  });
});
