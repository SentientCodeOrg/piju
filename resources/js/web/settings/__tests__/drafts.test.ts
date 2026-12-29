/**
 * `drafts.ts`'s module-level map — plain reads/writes, no React involved.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearAllDrafts,
  clearDraft,
  clearMoved,
  onDraftPatched,
  patchDraft,
  readDraft,
  readMoved,
  writeDraft,
} from '../drafts';

beforeEach(() => {
  clearAllDrafts();
});

describe('readDraft', () => {
  it('is undefined for a tab that has never been written', () => {
    expect(readDraft('account-profile')).toBeUndefined();
  });
});

describe('writeDraft / readDraft', () => {
  it('reads back exactly what was written', () => {
    writeDraft('account-profile', { name: 'Alice', quiet: true });

    expect(readDraft('account-profile')).toEqual({ name: 'Alice', quiet: true });
  });

  it('overwrites rather than merging on a second write', () => {
    writeDraft('account-goals', { daily_goal: 3 });
    writeDraft('account-goals', { daily_goal: 5, weekly_goal: 20 });

    expect(readDraft('account-goals')).toEqual({ daily_goal: 5, weekly_goal: 20 });
  });

  it('keeps every tab under its own key', () => {
    writeDraft('account-profile', { name: 'Alice' });
    writeDraft('account-security', { two_factor: false });

    expect(readDraft('account-profile')).toEqual({ name: 'Alice' });
    expect(readDraft('account-security')).toEqual({ two_factor: false });
  });
});

describe('clearDraft', () => {
  it('removes only the named tab', () => {
    writeDraft('account-profile', { name: 'Alice' });
    writeDraft('account-security', { two_factor: false });

    clearDraft('account-profile');

    expect(readDraft('account-profile')).toBeUndefined();
    expect(readDraft('account-security')).toEqual({ two_factor: false });
  });

  it('is silent about a tab with no draft', () => {
    expect(() => clearDraft('account-focus')).not.toThrow();
  });
});

describe('clearAllDrafts', () => {
  it('is the host close, not any one tab — it drops every draft at once', () => {
    writeDraft('account-profile', { name: 'Alice' });
    writeDraft('account-appearance', { theme: 'dark' });

    clearAllDrafts();

    expect(readDraft('account-profile')).toBeUndefined();
    expect(readDraft('account-appearance')).toBeUndefined();
  });

  it('drops what the server moved as well', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    clearAllDrafts();

    expect(readMoved('account-profile')).toBeUndefined();
  });
});

/**
 * ⚠️ THE THIRD STATE IS THE ONE THAT MATTERS HERE. A tab can be MOUNTED (a
 * listener), it can have a DRAFT, or it can be neither — never opened on this
 * document at all — which is what a reader pressing "Update my time zone" on
 * `/mine` actually is. For one round `patchDraft()` wrote nothing at all in
 * that third case, and the consent was reverted by the reader's next Save on a
 * tab seeded from props that predated it.
 */
describe('patchDraft', () => {
  it('records the field for a tab with no draft and nothing mounted', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' });
  });

  // ⚠️ AND STILL INVENTS NO DRAFT. `useSettingsForm` reads a draft as a
  // COMPLETE `T`, so a bare `{ timezone }` filed there would come back as a
  // Profile tab with every other field gone — and `readDraft()` answering
  // anything at all for a tab the reader has never touched is the signal any
  // "are there unsaved changes?" question is built on.
  it('leaves the draft map untouched for a tab that has none', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    expect(readDraft('account-profile')).toBeUndefined();
  });

  it('merges into a stored draft, and records the same field', () => {
    writeDraft('account-profile', { full_name: 'Half-typed name', timezone: 'Europe/Rome' });

    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    expect(readDraft('account-profile')).toEqual({ full_name: 'Half-typed name', timezone: 'Asia/Tokyo' });
    expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' });
  });

  it('hands the patch to whatever is mounted on that tab', () => {
    const notify = vi.fn();
    const off = onDraftPatched('account-profile', notify);

    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    expect(notify).toHaveBeenCalledWith({ timezone: 'Asia/Tokyo' });

    off();
    patchDraft('account-profile', { timezone: 'America/Chicago' });

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('accumulates a second move rather than replacing the first', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });
    patchDraft('account-profile', { timezone_auto: true });

    expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo', timezone_auto: true });
  });

  it('keeps every tab under its own key', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    expect(readMoved('account-security')).toBeUndefined();
  });
});

describe('clearMoved', () => {
  // The tab's own successful save, and nothing else — `drafts.ts` states why
  // `clearDraft()` (which `reset()` also calls) deliberately does not.
  it('drops the record without touching the draft', () => {
    writeDraft('account-profile', { full_name: 'Alice', timezone: 'Asia/Tokyo' });
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    clearMoved('account-profile');

    expect(readMoved('account-profile')).toBeUndefined();
    expect(readDraft('account-profile')).toEqual({ full_name: 'Alice', timezone: 'Asia/Tokyo' });
  });

  it('is not what clearDraft does', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    clearDraft('account-profile');

    expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' });
  });
});
