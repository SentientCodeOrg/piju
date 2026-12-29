/**
 * `home-boards.js`'s two rules: one key per section (get it wrong and pressing
 * "Pinned" on the boards strip switches the notes card too, AND every reader's
 * stored choice is orphaned), and a stored answer this page cannot honour falls
 * back to `recent` rather than hiding both strips.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { TABS_KEY, chosen, keyFor, rememberTab, storedTab } from '../tabs';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('where an answer is remembered', () => {
  it('keeps the strip on the bare key it has had since that file was written', () => {
    expect(TABS_KEY).toBe('app.home.boards');
    expect(keyFor('')).toBe('app.home.boards');
  });

  it('suffixes the two cards, so one press does not switch two sections', () => {
    expect(keyFor('notes')).toBe('app.home.boards.notes');
    expect(keyFor('assigned')).toBe('app.home.boards.assigned');
    expect(keyFor('notes')).not.toBe(keyFor(''));
  });

  it('round-trips one section without touching another', () => {
    rememberTab('', 'pinned');

    expect(storedTab('')).toBe('pinned');
    expect(storedTab('notes')).toBeNull();
  });

  it('answers null rather than throwing when storage refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private browsing');
    });

    expect(storedTab('')).toBeNull();
  });
});

describe('which strip a section shows', () => {
  it('honours a stored answer this page can draw', () => {
    expect(chosen('pinned', ['recent', 'pinned'])).toBe('pinned');
  });

  it('falls back to recent when the stored strip no longer exists', () => {
    // Pins are removed from the rail on another page; this one then draws no
    // pinned strip at all, and hiding both would leave a heading over nothing.
    expect(chosen('pinned', ['recent'])).toBe('recent');
  });

  it('opens on recency when nothing is stored', () => {
    expect(chosen(null, ['recent', 'pinned'])).toBe('recent');
    expect(chosen('', ['recent', 'pinned'])).toBe('recent');
  });

  it('takes the first panel where there is no recent one at all', () => {
    expect(chosen('pinned', ['latest', 'starred'])).toBe('latest');
  });

  it('never answers a name nothing answers to', () => {
    expect(chosen('pinned', [])).toBe('recent');
  });
});
