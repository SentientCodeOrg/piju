/**
 * Choosing a plural branch in the browser, against the product's real strings.
 */

import { beforeAll, describe, expect, it } from 'vitest';

import { tChoice } from '../t';

beforeAll(async () => {
  await import('../../lang/en.js');
});

describe('tChoice', () => {
  it('picks the explicit-count branch', () => {
    expect(tChoice('task_count_bare', 1)).toBe('task');
  });

  it('picks the range branch for anything above it', () => {
    expect(tChoice('task_count_bare', 2)).toBe('tasks');
    expect(tChoice('task_count_bare', 97)).toBe('tasks');
  });

  it('picks the zero branch, which is not the plural branch by accident', () => {
    // ⚠️ `{0}` IS WRITTEN SEPARATELY IN EVERY LOCALE HERE even where it matches
    // the plural, because it does not in every language. Reading it as "not 1,
    // so plural" is right in English and a guess everywhere else.
    expect(tChoice('task_count_bare', 0)).toBe('tasks');
  });

  it('reads the bin s own match count, which differs per branch in Italian', () => {
    expect(tChoice('trash_match_count', 1)).toBe('matching');
    expect(tChoice('trash_match_count', 3)).toBe('matching');
  });

  it('returns a branchless string untouched, so a miss still arrives as its key', () => {
    expect(tChoice('no_such_key_at_all', 2)).toBe('no_such_key_at_all');
  });

  it('substitutes :count and any other parameter into the branch it chose', () => {
    expect(tChoice('trash_days_left', 5)).toContain('5');
  });
});

/**
 * ⚠️ THE SHAPE 23 OF THE 24 CHOICE STRINGS IN THE `js` GROUP ACTUALLY HAVE, and
 * the one every test above avoided. `tChoice` used to collect the unlabelled
 * branches as a FALLBACK and take the last one, so every string written the way
 * Laravel's own files are written answered ":count comments" to a count of one.
 * The singular branch was read, parsed and passed over. Nothing was red, because
 * the two keys the bin uses are both written with explicit `{n}` branches.
 */
describe('the plain singular|plural form, which is most of them', () => {
  it('takes the FIRST branch at one', () => {
    expect(tChoice('merge_comments', 1)).toBe('1 comment');
    expect(tChoice('merge_subtasks', 1)).toBe('1 sub-task');
    expect(tChoice('merge_followers', 1)).toBe('1 person following');
  });

  it('takes the second branch at everything else, zero included', () => {
    expect(tChoice('merge_comments', 0)).toBe('0 comments');
    expect(tChoice('merge_comments', 2)).toBe('2 comments');
    expect(tChoice('merge_comments', 97)).toBe('97 comments');
  });

  it('leaves a branchless sentence alone rather than looking for a branch in it', () => {
    // No `|` at all, so there is nothing to choose between — and a sentence
    // that has been through the chooser must come out as itself.
    expect(tChoice('trash_bulk_none', 3)).toBe('Nothing could be done.');
    expect(tChoice('trash_bulk_none', 1)).toBe('Nothing could be done.');
  });

  it('answers with the key when every branch is labelled and none of them match', () => {
    // ⚠️ THE KEY IS THE BUG REPORT, and this is the one path that can produce
    // it from a string that exists. `PijuT` answers a missing key with the key;
    // a choice string whose labels leave a count uncovered is the same kind of
    // hole, and inventing a branch to fill it would hide it.
    expect(tChoice('{0} none|{1} one', 5)).toBe('{0} none|{1} one');
  });
});
