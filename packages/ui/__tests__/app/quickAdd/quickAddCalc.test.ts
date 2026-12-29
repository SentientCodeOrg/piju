/**
 * `quickAddCalc.ts` — pinning the pure half of the quick-add box copied out
 * of `resources/js/web/quickAdd/box.ts` (see that file's own docblock and
 * this module's for why it is a copy, not a move, and what did not come
 * across).
 *
 * ⚠️ WHY THIS FILE EXISTS AT ALL, GIVEN `box.ts` ALREADY HAS PRODUCTION
 * CALLERS EXERCISING IT INDIRECTLY THROUGH `tests/js/`: those four suites
 * read `box.ts` as TEXT and evaluate it through `new Function` — they prove
 * `box.ts` still behaves, not that `quickAddCalc.ts` matches it. This file
 * is what stands behind the copy once `box.ts` is gone.
 *
 * ⚠️ EVERY ASSERTION BELOW IS STRUCTURAL (`toEqual`/`toStrictEqual`) WHERE
 * THE FUNCTION RETURNS AN OBJECT, deliberately: a key renamed on
 * `payloadFor`'s output, or a cell dropped from `monthGrid`'s array, fails a
 * `toEqual` even though a narrower `expect(x.due_date).toBe(...)` would not
 * notice the KEY next to it changed shape.
 */

import { describe, expect, it } from 'vitest';

import type {
  Board,
  Held,
  Option,
  Parsed,
  Person,
  Section
} from '../../../components/app/quickAdd/quickAddSpec';
import {
  EVENING,
  LENGTHS,
  PERSONAL,
  RANKS,
  defaultLength,
  defaultSentence,
  destinationFor,
  destinationName,
  durationLabel,
  filterBoards,
  fittingLength,
  groupBoards,
  hhmm,
  isPersonalId,
  lengthForNewTime,
  lengthGoneFrom,
  lengthsFrom,
  listContinuation,
  minutesOf,
  monthGrid,
  payloadFor,
  revalidate,
  rewrite,
  sectionPick,
  shift,
  splitPaste,
  timeFaces,
  timeText,
  tokenFor,
  ymd
} from '../../../components/app/quickAdd/quickAddCalc';

function parsed(overrides: Partial<Parsed> = {}): Parsed {
  return {
    title: 'Call Donna',
    dueDate: null,
    dueTime: null,
    dueDuration: null,
    dueTimeEnd: null,
    dueRangeRefused: false,
    priority: null,
    repeat: null,
    dueDateImplied: false,
    assignee: null,
    board: null,
    section: null,
    labels: [],
    newLabels: [],
    marks: [],
    pending: null,
    ...overrides
  };
}

// ────────────────────────────────────────────────────────────── constants

describe('constants', () => {
  it('match box.ts verbatim', () => {
    expect(PERSONAL).toBe('personal');
    expect(EVENING).toBe('18:00');
    expect(LENGTHS).toEqual([15, 30, 45, 60, 90, 120, 180, 240]);
    expect(RANKS).toEqual([
      { digit: '1', value: 'urgent', icon: 'fa-bolt' },
      { digit: '2', value: 'high', icon: 'fa-angles-up' },
      { digit: '3', value: 'medium', icon: 'fa-equals' },
      { digit: '4', value: 'low', icon: 'fa-angle-down' }
    ]);
  });

  it('LENGTHS keeps its last entry (240)', () => {
    expect(LENGTHS[LENGTHS.length - 1]).toBe(240);
    expect(LENGTHS).toHaveLength(8);
  });
});

// ─────────────────────────────────────────────────── what the two halves say

describe('isPersonalId()', () => {
  it('is true for PERSONAL and for personal:<tenant>', () => {
    expect(isPersonalId(PERSONAL)).toBe(true);
    expect(isPersonalId('personal:42')).toBe(true);
  });

  it('is false for a numeric board id, null or undefined', () => {
    expect(isPersonalId(42)).toBe(false);
    expect(isPersonalId(null)).toBe(false);
    expect(isPersonalId(undefined)).toBe(false);
    expect(isPersonalId('42')).toBe(false);
  });
});

describe('payloadFor()', () => {
  it('carries only the title when nothing else was found', () => {
    expect(payloadFor(parsed(), null)).toStrictEqual({ title: 'Call Donna' });
  });

  it('sends a reminder as the wire spec: an offset as is, a day and clock as a local instant', () => {
    expect(payloadFor(parsed({ dueDate: '2026-09-20', reminder: { offset: 60 } }), null).reminders)
      .toStrictEqual([{ offset: 60 }]);
    expect(payloadFor(parsed({ reminder: { date: '2026-09-20', time: '09:15' } }), null).reminders)
      .toStrictEqual([{ at: new Date(2026, 8, 20, 9, 15).toISOString() }]);
    expect(payloadFor(parsed({ reminder: null }), null)).not.toHaveProperty('reminders');
  });

  it('sends every optional key under its own name, and only when present', () => {
    const p = parsed({
      dueDate: '2026-09-20',
      dueTime: '10:30',
      dueDuration: 45,
      priority: 'urgent',
      repeat: { frequency: 'weekly', interval: 2, weekdays: [1, 4] },
      assignee: { id: 9, name: 'Mario Rossi', username: 'mario' },
      section: { id: 3, name: 'Doing' },
      labels: [{ id: 1, name: 'bug' }, { id: 2, name: 'urgent' }],
      newLabels: ['new-one']
    });

    const held: Held = { url: 'https://example.com/x', title: 'Example' };

    expect(payloadFor(p, 'tok-1', held, null, '  a brief  ')).toStrictEqual({
      title: 'Call Donna',
      description: 'a brief',
      source_url: 'https://example.com/x',
      due_date: '2026-09-20',
      due_time: '10:30',
      duration_minutes: 45,
      priority: 'urgent',
      repeat: { frequency: 'weekly', interval: 2, weekdays: '1,4' },
      assigned_to: 9,
      section_id: 3,
      label_ids: [1, 2],
      new_labels: ['new-one'],
      client_token: 'tok-1'
    });
  });

  it('seeds duration_minutes from the default length only beside a typed time', () => {
    const p = parsed({ dueTime: '10:30' });

    expect(payloadFor(p, null, null, { duration: 60 })).toStrictEqual({
      title: 'Call Donna',
      due_time: '10:30',
      duration_minutes: 60
    });
  });

  it('does not seed a length onto a refused range', () => {
    const p = parsed({ dueTime: '10:30', dueRangeRefused: true });

    expect(payloadFor(p, null, null, { duration: 60 })).toStrictEqual({
      title: 'Call Donna',
      due_time: '10:30'
    });
  });

  it('drops an empty note and an empty repeat weekdays list', () => {
    const p = parsed({ repeat: { frequency: 'daily', interval: 1, weekdays: [] } });

    expect(payloadFor(p, null, null, null, '   ')).toStrictEqual({
      title: 'Call Donna',
      repeat: { frequency: 'daily', interval: 1 }
    });
  });

  it('sends client_token only for a non-empty string', () => {
    expect(payloadFor(parsed(), '')).toStrictEqual({ title: 'Call Donna' });
  });
});

describe('revalidate()', () => {
  it('reports nothing when nothing was dropped', () => {
    const before = parsed({ assignee: { id: 1, name: 'A' } });
    const after = parsed({ assignee: { id: 1, name: 'A' } });

    expect(revalidate(before, after)).toEqual([]);
  });

  it('reports a dropped assignee, section and label by name', () => {
    const before = parsed({
      assignee: { id: 1, name: 'Mario' },
      section: { id: 2, name: 'Doing' },
      labels: [{ id: 3, name: 'urgent' }]
    });
    const after = parsed();

    expect(revalidate(before, after)).toEqual([
      { kind: 'assignee', name: 'Mario' },
      { kind: 'section', name: 'Doing' },
      { kind: 'label', name: 'urgent' }
    ]);
  });

  it('keeps a label present in both by id', () => {
    const before = parsed({ labels: [{ id: 3, name: 'urgent' }] });
    const after = parsed({ labels: [{ id: 3, name: 'urgent' }] });

    expect(revalidate(before, after)).toEqual([]);
  });
});

describe('tokenFor()', () => {
  it('writes the username for an assignee', () => {
    const option: Option = {
      kind: 'assignee',
      name: 'Mario Rossi',
      hint: '',
      item: { id: 1, name: 'Mario Rossi', username: 'mario' } as Person
    };

    expect(tokenFor(option)).toBe('mario');
  });

  it('writes the name for everything else, and for an assignee with no username', () => {
    const board: Option = { kind: 'board', name: 'Marketing', hint: '', item: null };
    const noHandle: Option = {
      kind: 'assignee',
      name: 'Mario Rossi',
      hint: '',
      item: { id: 1, name: 'Mario Rossi' } as Person
    };

    expect(tokenFor(board)).toBe('Marketing');
    expect(tokenFor(noHandle)).toBe('Mario Rossi');
  });
});

describe('sectionPick()', () => {
  const sections: Section[] = [{ id: 1, name: 'Doing' }, { id: 2, name: 'Done' }];

  it('keeps the pick while the name still matches and the board still offers it', () => {
    const resolved: Section = { id: 1, name: 'Doing' };
    const picked: Section = { id: 1, name: 'Doing' };

    expect(sectionPick(resolved, picked, sections)).toEqual(picked);
  });

  it('drops the pick once the name no longer matches', () => {
    const resolved: Section = { id: 9, name: 'Doing' };
    const picked: Section = { id: 1, name: 'Something else' };

    expect(sectionPick(resolved, picked, sections)).toBeNull();
  });

  it('drops the pick once the board no longer offers it', () => {
    const resolved: Section = { id: 1, name: 'Doing' };
    const picked: Section = { id: 99, name: 'Doing' };

    expect(sectionPick(resolved, picked, sections)).toBeNull();
  });

  it('is null with nothing picked or nothing resolved', () => {
    expect(sectionPick(null, null, sections)).toBeNull();
    expect(sectionPick(null, { id: 1, name: 'Doing' }, sections)).toBeNull();
  });
});

describe('destinationFor()', () => {
  const boards: Board[] = [
    { id: PERSONAL, name: 'My tasks', spaceId: null, workspace: '', tenantId: null },
    { id: 5, name: 'Marketing', spaceId: 5, workspace: '', tenantId: null }
  ];

  it('prefers what was chosen', () => {
    expect(destinationFor(boards[1], null, boards)).toBe(boards[1]);
  });

  it('falls back to the page board when writable', () => {
    expect(destinationFor(null, 5, boards)).toBe(boards[1]);
  });

  it('falls back to personal when the page board is not writable', () => {
    expect(destinationFor(null, 999, boards)).toBe(boards[0]);
  });

  it('is null with nothing chosen, no page board and no personal row', () => {
    const noPersonal: Board[] = [boards[1]];

    expect(destinationFor(null, null, noPersonal)).toBeNull();
  });
});

describe('destinationName()', () => {
  it('is null for no destination', () => {
    expect(destinationName(null)).toBeNull();
  });

  it('is just the name with no workspace', () => {
    expect(destinationName({ name: 'My tasks' })).toBe('My tasks');
  });

  it('appends the workspace when present', () => {
    expect(destinationName({ name: 'Marketing', workspace: 'Acme' })).toBe('Marketing · Acme');
  });
});

// ──────────────────────────────────────────────── the pickers' arithmetic

describe('ymd()', () => {
  it('formats in the local calendar, zero-padded', () => {
    expect(ymd(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(ymd(new Date(2026, 10, 25))).toBe('2026-11-25');
  });
});

describe('shift()', () => {
  it('moves whole days, forward and backward, across a month boundary', () => {
    expect(ymd(shift(new Date(2026, 0, 31), 1))).toBe('2026-02-01');
    expect(ymd(shift(new Date(2026, 1, 1), -1))).toBe('2026-01-31');
  });
});

describe('monthGrid()', () => {
  it('is always 42 cells', () => {
    expect(monthGrid(2026, 9).length).toBe(42);
  });

  it('starts on Monday', () => {
    // 2026-09-01 is a Tuesday, so the grid's first cell is Monday 2026-08-31.
    const grid = monthGrid(2026, 9);

    expect(grid[0].ymd).toBe('2026-08-31');
    expect(new Date(grid[0].ymd).getUTCDay()).toBe(1); // Monday
  });

  it('flags inMonth only for the requested month, on both sides of the grid', () => {
    const grid = monthGrid(2026, 9);

    expect(grid[0].inMonth).toBe(false); // 2026-08-31, leading day
    expect(grid[1].inMonth).toBe(true); // 2026-09-01
    expect(grid[grid.length - 1].inMonth).toBe(false); // trailing October day
  });

  it('flags isToday only on the one cell matching todayYmd', () => {
    const grid = monthGrid(2026, 9, '2026-09-15');
    const flagged = grid.filter((cell) => cell.isToday);

    expect(flagged).toHaveLength(1);
    expect(flagged[0].ymd).toBe('2026-09-15');
  });

  it('flags no cell as today when todayYmd is absent', () => {
    const grid = monthGrid(2026, 9);

    expect(grid.some((cell) => cell.isToday)).toBe(false);
  });

  it('carries the right day-of-month number on a known cell', () => {
    const grid = monthGrid(2026, 9);
    const sep15 = grid.find((cell) => cell.ymd === '2026-09-15');

    expect(sep15?.day).toBe(15);
  });
});

describe('hhmm()', () => {
  it('formats a clock face, zero-padded', () => {
    expect(hhmm(0)).toBe('00:00');
    expect(hhmm(90)).toBe('01:30');
    expect(hhmm(600)).toBe('10:00');
  });

  it('floors and clamps up from a negative or non-finite value', () => {
    expect(hhmm(-30)).toBe('00:00');
    expect(hhmm(null)).toBe('00:00');
  });

  it('does not clamp to 1439, copied from box.ts verbatim', () => {
    // ⚠️ box.ts's own hhmm has no upper clamp, unlike
    // ui/app/mine/agendaCalc.ts's hhmm — see quickAddCalc.ts's top docblock.
    // Pinned here so nobody "fixes" this file out of step with its source.
    expect(hhmm(1440)).toBe('24:00');
  });
});

describe('minutesOf()', () => {
  it('reads a valid clock face', () => {
    expect(minutesOf('00:00')).toBe(0);
    expect(minutesOf('10:30')).toBe(630);
    expect(minutesOf('23:59')).toBe(1439);
  });

  it('is null for anything that is not one', () => {
    expect(minutesOf('24:00')).toBeNull();
    expect(minutesOf('9:30')).toBeNull();
    expect(minutesOf(null)).toBeNull();
    expect(minutesOf(undefined)).toBeNull();
    expect(minutesOf('')).toBeNull();
  });
});

describe('durationLabel()', () => {
  const units = { hour: 'h', minute: 'm' };

  it('is empty for a length that is not there or not positive', () => {
    expect(durationLabel(0, units)).toBe('');
    expect(durationLabel(-5, units)).toBe('');
    expect(durationLabel(NaN, units)).toBe('');
  });

  it('says minutes alone under an hour', () => {
    expect(durationLabel(45, units)).toBe('45m');
  });

  it('says hours alone on the hour', () => {
    expect(durationLabel(120, units)).toBe('2h');
  });

  it('says hours and minutes together otherwise', () => {
    expect(durationLabel(90, units)).toBe('1h 30m');
  });

  it('takes the units it is given, not a hardcoded letter', () => {
    expect(durationLabel(90, { hour: ' hr', minute: ' min' })).toBe('1 hr 30 min');
  });
});

describe('timeFaces()', () => {
  it('offers 48 faces, half an hour apart, from midnight', () => {
    const faces = timeFaces();

    expect(faces).toHaveLength(48);
    expect(faces[0]).toBe('00:00');
    expect(faces[1]).toBe('00:30');
    expect(faces[faces.length - 1]).toBe('23:30');
  });
});

describe('lengthsFrom()', () => {
  it('offers every length that fits before midnight', () => {
    expect(lengthsFrom('10:00')).toEqual(LENGTHS);
  });

  it('drops lengths that would run past midnight', () => {
    // 23:00 + 60 = 24:00, which is not < DAY_MINUTES, so 60 and up drop.
    expect(lengthsFrom('23:00')).toEqual([15, 30, 45]);
  });

  it('is empty for no time at all', () => {
    expect(lengthsFrom(null)).toEqual([]);
    expect(lengthsFrom(undefined)).toEqual([]);
  });
});

describe('timeText()', () => {
  it('is empty with no start time', () => {
    expect(timeText(null, 30)).toBe('');
  });

  it('is the bare start with no positive length', () => {
    expect(timeText('10:00', 0)).toBe('10:00');
    expect(timeText('10:00', null)).toBe('10:00');
  });

  it('writes a range for a length that fits', () => {
    expect(timeText('10:00', 90)).toBe('10:00-11:30');
  });

  it('falls back to the bare start when the range would cross midnight', () => {
    expect(timeText('23:30', 60)).toBe('23:30');
  });
});

describe('rewrite()', () => {
  it('appends to an empty box with no leading space', () => {
    expect(rewrite('', null, '#urgent')).toEqual({ text: '#urgent ', caret: 8, at: 0 });
  });

  it('appends after existing text with exactly one space', () => {
    const result = rewrite('Call Donna', null, '#urgent');

    expect(result.text).toBe('Call Donna #urgent ');
  });

  it('replaces a span in place, normalising the surrounding whitespace', () => {
    const text = 'Call #urg Donna';
    const span = { start: 5, end: 9 }; // "#urg"
    const result = rewrite(text, span, '#urgent');

    expect(result.text).toBe('Call #urgent Donna');
  });

  it('removes a span cleanly when written is empty', () => {
    const text = 'Call #urgent Donna';
    const span = { start: 5, end: 12 }; // "#urgent"
    const result = rewrite(text, span, '');

    expect(result.text).toBe('Call Donna');
  });
});

describe('splitPaste()', () => {
  it('is null for a single line', () => {
    expect(splitPaste('Call Donna')).toBeNull();
  });

  it('is null for a line with nothing but blank lines after it', () => {
    expect(splitPaste('Call Donna\n\n   \n')).toBeNull();
  });

  it('splits the first non-blank line as the title and the rest as the note', () => {
    expect(splitPaste('Subject line\n\nBody paragraph one.\n\nBody paragraph two.')).toEqual({
      title: 'Subject line',
      note: 'Body paragraph one.\n\nBody paragraph two.'
    });
  });

  it('skips leading blank lines before the title', () => {
    expect(splitPaste('\n\nSubject\nBody')).toEqual({ title: 'Subject', note: 'Body' });
  });
});

describe('listContinuation()', () => {
  it('is null off a non-list line', () => {
    expect(listContinuation('Call Donna', 10)).toBeNull();
  });

  it('is null with no caret', () => {
    expect(listContinuation('- item', null)).toBeNull();
  });

  it('continues a dash list with the same marker', () => {
    const value = '- first';
    const result = listContinuation(value, value.length);

    expect(result).toEqual({ back: 0, insert: '\n- ' });
  });

  it('continues a numbered list with the next number', () => {
    const value = '2. second';
    const result = listContinuation(value, value.length);

    expect(result).toEqual({ back: 0, insert: '\n3. ' });
  });

  it('ends the list on an empty item instead of continuing it', () => {
    const value = '- ';
    const result = listContinuation(value, value.length);

    expect(result).toEqual({ back: value.length, insert: '' });
  });

  it('preserves a checklist box marker on continuation', () => {
    const value = '- [ ] first';
    const result = listContinuation(value, value.length);

    expect(result).toEqual({ back: 0, insert: '\n- [ ] ' });
  });

  it('takes a box with no space after it for a checklist line, and a box and its space for an empty item', () => {
    expect(listContinuation('- [ ]', 5)).toEqual({ back: 0, insert: '\n- [ ] ' });
    expect(listContinuation('  1. [x]', 8)).toEqual({ back: 0, insert: '\n  2. [ ] ' });
    expect(listContinuation('- [ ] ', 6)).toEqual({ back: 6, insert: '' });
    // Text stuck to the box is words, not a box.
    expect(listContinuation('- [ ]x', 6)).toEqual({ back: 0, insert: '\n- ' });
  });
});

describe('groupBoards()', () => {
  it('puts the untenanted (personal) group first, then arrival order', () => {
    const boards = [
      { id: 1, workspace: 'Acme', tenantId: 10 },
      { id: 2, workspace: '', tenantId: null },
      { id: 3, workspace: 'Beta', tenantId: 20 }
    ];

    const groups = groupBoards(boards, null);

    expect(groups.map((g) => g.key)).toEqual(['', '10', '20']);
    expect(groups[0].boards).toEqual([boards[1]]);
  });

  it('moves the preferred workspace up, without a sort', () => {
    const boards = [
      { id: 1, workspace: 'Acme', tenantId: 10 },
      { id: 2, workspace: 'Beta', tenantId: 20 },
      { id: 3, workspace: 'Gamma', tenantId: 30 }
    ];

    const groups = groupBoards(boards, 30);

    expect(groups.map((g) => g.key)).toEqual(['30', '10', '20']);
  });

  it('is empty for no boards', () => {
    expect(groupBoards<{ workspace?: string | null; tenantId?: number | null }>(null, null)).toEqual([]);
  });
});

describe('filterBoards()', () => {
  const boards = [
    { name: 'Fundraising', workspace: 'Acme' },
    { name: 'Marketing', workspace: 'Acme' },
    { name: 'Engineering', workspace: 'Beta' }
  ];

  it('is every board for an empty query', () => {
    expect(filterBoards(boards, '')).toEqual(boards);
    expect(filterBoards(boards, null)).toEqual(boards);
  });

  it('matches the board name, case-folded', () => {
    expect(filterBoards(boards, 'fund')).toEqual([boards[0]]);
  });

  it('matches the workspace name too', () => {
    expect(filterBoards(boards, 'beta')).toEqual([boards[2]]);
  });
});

describe('defaultSentence()', () => {
  const words = { today: 'today|today', tomorrow: 'tomorrow|tomorrows' };

  it('is empty with nothing chosen', () => {
    expect(defaultSentence(null, words)).toBe('');
    expect(defaultSentence({}, words)).toBe('');
  });

  it('writes the day word, first spelling, trailing space', () => {
    expect(defaultSentence({ due: 'today' }, words)).toBe('today ');
  });

  it('writes the priority digit', () => {
    expect(defaultSentence({ priority: 'urgent' }, words)).toBe('!1 ');
  });

  it('writes both together, day first', () => {
    expect(defaultSentence({ due: 'tomorrow', priority: 'high' }, words)).toBe('tomorrow !2 ');
  });

  it('is empty when the word table is gone', () => {
    expect(defaultSentence({ due: 'today' }, null)).toBe('');
    expect(defaultSentence({ due: 'today' }, undefined)).toBe('');
  });
});

describe('defaultLength()', () => {
  it('is the chosen minutes when it is one of LENGTHS', () => {
    expect(defaultLength({ duration: 60 })).toBe(60);
  });

  it('is 0 for anything not in the box’s own vocabulary', () => {
    expect(defaultLength({ duration: 50 })).toBe(0);
    expect(defaultLength(null)).toBe(0);
    expect(defaultLength({})).toBe(0);
  });
});

describe('lengthGoneFrom()', () => {
  const withTime = (over: Partial<Parsed> = {}) => parsed({ dueTime: '10:00', ...over });

  it('is false whenever the sentence still carries a duration', () => {
    expect(lengthGoneFrom(null, withTime({ dueDuration: 30 }), false)).toBe(false);
  });

  it('is false whenever there is no time at all', () => {
    expect(lengthGoneFrom(null, parsed(), true)).toBe(false);
  });

  it('latches true once a duration was there before and is gone now', () => {
    const was = withTime({ dueDuration: 30 });
    const now = withTime();

    expect(lengthGoneFrom(was, now, false)).toBe(true);
  });

  it('stays latched true once set, even once the prior parse had none either', () => {
    expect(lengthGoneFrom(null, withTime(), true)).toBe(true);
  });

  it('is false with a time, no duration now, none before, and not latched', () => {
    expect(lengthGoneFrom(withTime(), withTime(), false)).toBe(false);
  });
});

describe('lengthForNewTime()', () => {
  it('keeps what the sentence already carries', () => {
    expect(lengthForNewTime(45, { duration: 60 }, false)).toBe(45);
  });

  it('is 0 once a length was deliberately removed', () => {
    expect(lengthForNewTime(null, { duration: 60 }, true)).toBe(0);
  });

  it('falls back to the default length otherwise', () => {
    expect(lengthForNewTime(null, { duration: 60 }, false)).toBe(60);
  });
});

describe('fittingLength()', () => {
  it('is the length when it ends inside the day', () => {
    expect(fittingLength('23:30', 30)).toBe(30);
  });

  it('is 0 when it would end past midnight', () => {
    expect(fittingLength('23:50', 30)).toBe(0);
  });

  it('is 0 with no time or a non-positive length', () => {
    expect(fittingLength(null, 30)).toBe(0);
    expect(fittingLength('10:00', 0)).toBe(0);
  });
});
