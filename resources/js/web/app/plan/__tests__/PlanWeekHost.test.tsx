import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ NO `@testing-library/jest-dom` HERE — see `PlanAtHost.test.tsx`'s own note.

const { flash, cheer, loadCheer } = vi.hoisted(() => ({
  flash: vi.fn(),
  cheer: vi.fn(() => undefined),
  loadCheer: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../../seams', () => ({ flash }));
vi.mock('../../../cheer/load', () => ({ cheer, loadCheer }));

import { PlanWeekHost, type PlanWeekCloseWords, type PlanWeekOpenWords } from '../PlanWeekHost';
import { _resetForTests, openPlanWeekClose, openPlanWeekOpen } from '../planWeekStore';

const OPEN_WORDS: PlanWeekOpenWords = {
  title: 'What this week is for',
  lead: 'Up to five lines.',
  label: [1, 2, 3, 4, 5].map((n) => `Line ${n}`),
  moveUp: [1, 2, 3, 4, 5].map((n) => `Move line ${n} up`),
  moveDown: [1, 2, 3, 4, 5].map((n) => `Move line ${n} down`),
  placeholder: 'What is this week for?',
  save: 'Save',
};

const CLOSE_WORDS: PlanWeekCloseWords = {
  title: 'Close the week',
  lead: 'What the week was for.',
  intentionsTitle: 'What the week was for',
  daysTitle: 'The days',
  noteLabel: 'A line about the week',
  notePlaceholder: 'Anything worth remembering.',
  confirm: 'Close the week',
  empty: 'Nothing written down for this week.',
};

function stubTranslator(): void {
  (window as unknown as { PijuT: unknown }).PijuT = (key: string, params?: Record<string, string | number>) => {
    const table: Record<string, string> = {
      week_close_streak_none: 'No run yet.',
      week_close_streak_one: 'One week closed in a row.',
      week_close_streak_many: ':count weeks closed in a row.',
      close: 'Close',
      week_close_held: 'Held',
      week_close_day_closed: 'Day closed',
      week_close_save: 'Save',
      week_open_saved: 'Saved.',
      week_close_failed: 'Could not read this week.',
      save_failed: 'Could not save.',
    };
    let str = table[key] ?? key;

    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        str = str.replace(`:${k}`, String(v));
      });
    }

    return str;
  };
}

const OPEN_FACTS = {
  success: true,
  monday: '2026-09-14',
  is_current: true,
  intentions: [{ position: 1, title: 'Ship the report', held: false }],
  days: [],
  totals: {},
  goal: null,
  closed: null,
  closed_said: '',
  streak: 0,
};

const CLOSE_FACTS = {
  success: true,
  monday: '2026-09-14',
  is_current: true,
  intentions: [{ position: 1, title: 'Ship the report', held: false }],
  days: [{ day: '2026-09-14', name: 'Mon 14', said: '6h planned', closed: true, is_today: false }],
  totals: { planned_said: 'Planned 21h', meetings_said: 'Meetings 6h', logged_said: 'Logged 18h' },
  goal: { said: '3 of 5, your weekly aim' },
  closed: null,
  closed_said: '',
  streak: 0,
};


describe('PlanWeekHost', () => {
  beforeEach(() => {
    _resetForTests();
    stubTranslator();
    flash.mockClear();
    cheer.mockClear();
    cheer.mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    _resetForTests();
  });

  /**
   * ⚠️ THE HALF THAT WAS MISSING, AND IT IS WHY THIS TEST IS HERE RATHER THAN
   * IN THE HEAD'S FILE. `PlanHeadHost.tsx:244` shipped with an
   * `addEventListener` for this event, and two tests beside it dispatched the
   * event BY HAND and went green — so both sides of the seam were correct and
   * nothing in the product ever fired it. A listener's test can never catch
   * that; only the dispatcher's can.
   *
   * ⚠️ AND THREE ORDERINGS, because two of them are negatives. The dispatch
   * sits below `handleSaveOpen()`'s `answer.kind !== 'ok'` return, so a
   * refused save must leave the head's dot exactly where it was. And — A3 —
   * it is gated on `body.intentions` being non-empty, `plan-week.js:647-649`'s
   * own rule ("AND IT FOLLOWS WHAT WAS SAVED, NOT WHAT WAS PRESSED. An
   * all-blank save is how the reader takes their week back."): a save that
   * comes back with zero intentions must ALSO leave the dot alone. This third
   * case is the one that used to be asserted backwards — the version of this
   * test that shipped mocked exactly `{success:true, intentions:[]}` and
   * asserted the event fired anyway, which is what let the unconditional
   * dispatch through.
   */
  it('tells the head the week has intentions — after a confirmed non-empty save, never after a refused or an all-blank one', async () => {
    const heard: number[] = [];
    const listen = (): void => {
      heard.push(1);
    };

    document.addEventListener('tasks:plan-week-intentions-saved', listen);

    try {
      // ---- a refused save says nothing
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string) => {
          if (typeof url === 'string' && url.includes('/plan/week/facts')) {
            return Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) });
          }

          return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) });
        }),
      );

      const refused = render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

      act(() => {
        openPlanWeekOpen('2026-09-14');
      });

      await waitFor(() => {
        expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
      });

      fireEvent.click(screen.getByTestId('plan-week-open-go'));

      await waitFor(() => {
        expect(flash).toHaveBeenCalled();
      });

      expect(heard).toEqual([]);

      refused.unmount();
      _resetForTests();
      vi.unstubAllGlobals();

      // ---- A3 — a confirmed but ALL-BLANK save ALSO says nothing
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string) => {
          if (typeof url === 'string' && url.includes('/plan/week/facts')) {
            return Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) });
          }

          return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, intentions: [] }) });
        }),
      );

      const blank = render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

      act(() => {
        openPlanWeekOpen('2026-09-14');
      });

      await waitFor(() => {
        expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
      });

      fireEvent.click(screen.getByTestId('plan-week-open-go'));

      await waitFor(() => {
        expect(screen.queryByTestId('plan-week-open')).toBeNull();
      });

      expect(heard).toEqual([]);

      blank.unmount();
      _resetForTests();
      vi.unstubAllGlobals();

      // ---- a confirmed save with at least one intention announces itself
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string) => {
          if (typeof url === 'string' && url.includes('/plan/week/facts')) {
            return Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) });
          }

          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, intentions: [{ position: 1, title: 'Ship the report' }] }),
          });
        }),
      );

      render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

      act(() => {
        openPlanWeekOpen('2026-09-14');
      });

      await waitFor(() => {
        expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
      });

      fireEvent.click(screen.getByTestId('plan-week-open-go'));

      await waitFor(() => {
        expect(screen.queryByTestId('plan-week-open')).toBeNull();
      });

      expect(heard).toEqual([1]);
    } finally {
      document.removeEventListener('tasks:plan-week-intentions-saved', listen);
    }
  });

  it('calls onSaved after every confirmed save, an all-blank one included, and never after a refusal', async () => {
    const answers = [{ success: false }, { success: true, intentions: [] }, { success: true, intentions: [{ position: 1, title: 'Ship the report' }] }];
    const onSaved = vi.fn();

    for (const [index, answer] of answers.entries()) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string) => (typeof url === 'string' && url.includes('/plan/week/facts')
          ? Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) })
          : Promise.resolve({ ok: true, json: () => Promise.resolve(answer) }))),
      );

      const drawn = render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} onSaved={onSaved} />);

      act(() => {
        openPlanWeekOpen('2026-09-14');
      });
      await waitFor(() => {
        expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
      });
      fireEvent.click(screen.getByTestId('plan-week-open-go'));

      if (index === 0) {
        await waitFor(() => expect(flash).toHaveBeenCalled());
        expect(onSaved).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(index));
      }

      drawn.unmount();
      _resetForTests();
      vi.unstubAllGlobals();
    }
  });

  // Home mounts this host only on the FIRST press of the week row, after `openPlanWeekOpen()` has already run, so the
  // host's first render is already open. Its own effect (not a later store event) must read the facts and draw the lines.
  it('mounted with the drawer already open (Home\'s first press), asks the week\'s facts and draws the lines', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) }));

    vi.stubGlobal('fetch', fetchMock);
    act(() => {
      openPlanWeekOpen('2026-09-14');
    });

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    await waitFor(() => {
      expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/plan/week/facts');
    expect(String(fetchMock.mock.calls[0][0])).toContain('2026-09-14');
  });

  it('renders nothing when closed', () => {
    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    expect(screen.queryByTestId('plan-week-open')).toBeNull();
    expect(screen.queryByTestId('plan-week-close')).toBeNull();
  });

  it('opens the OPENING drawer, asks ?monday=<day>, and saves the exact five titles', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) });
      }

      if (url === '/plan/week/intentions') {
        const body = JSON.parse(String(init?.body));

        expect(body).toEqual({
          monday: '2026-09-14',
          titles: ['Ship the report', 'Second line', '', '', ''],
        });

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, intentions: [{ position: 1, title: 'Ship the report' }] }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekOpen('2026-09-14');
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Ship the report');
    });

    const factsCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/plan/week/facts'));

    expect(String(factsCall?.[0])).toBe('/plan/week/facts?monday=2026-09-14');

    fireEvent.change(screen.getByTestId('plan-week-open-line-2'), { target: { value: 'Second line' } });
    fireEvent.click(screen.getByTestId('plan-week-open-go'));

    await waitFor(() => {
      const saveCall = fetchMock.mock.calls.find((call) => call[0] === '/plan/week/intentions');

      expect(saveCall).toBeDefined();
    });

    await waitFor(() => {
      expect(screen.queryByTestId('plan-week-open')).toBeNull();
    });
  });

  /**
   * ⚠️ A1 — THREE KEYSTROKES, NOT ONE `fireEvent.change`. See
   * `PlanAtHost.test.tsx`'s own copy of this note. This fails on the
   * un-fixed code (`key={`line-${index}-${value}`}`) — the first keystroke
   * remounts the field with a fresh key, `document.activeElement` reverts to
   * `document.body`, and the second/third keystrokes never reach React.
   */
  it('keeps focus across three keystrokes in an intention line, and all three land', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(OPEN_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekOpen('2026-09-14');
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-week-open-line-2') as HTMLInputElement).value).toBe('');
    });

    const input = screen.getByTestId('plan-week-open-line-2') as HTMLInputElement;

    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'S' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Se' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Sec' } });
    expect(document.activeElement).toBe(input);

    expect((screen.getByTestId('plan-week-open-line-2') as HTMLInputElement).value).toBe('Sec');
  });

  /**
   * ⚠️ A1 — THE SAME PROOF FOR THE CLOSE-WEEK NOTE FIELD.
   */
  it('keeps focus across three keystrokes in the week-close note field, and all three land', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(CLOSE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekClose('2026-09-14');
    });

    await screen.findByTestId('plan-week-close-note');

    const input = screen.getByTestId('plan-week-close-note') as HTMLTextAreaElement;

    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'G' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Go' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Goo' } });
    expect(document.activeElement).toBe(input);

    expect((screen.getByTestId('plan-week-close-note') as HTMLTextAreaElement).value).toBe('Goo');
  });

  it('moving line 1 down swaps its text with line 2, locally, before any save', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ...OPEN_FACTS,
              intentions: [
                { position: 1, title: 'First', held: false },
                { position: 2, title: 'Second', held: false },
              ],
            }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekOpen('2026-09-14');
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('First');
    });

    fireEvent.click(screen.getByTestId('plan-week-open-line-1-down'));

    expect((screen.getByTestId('plan-week-open-line-1') as HTMLInputElement).value).toBe('Second');
    expect((screen.getByTestId('plan-week-open-line-2') as HTMLInputElement).value).toBe('First');
  });

  it('opens the CLOSING drawer, asks ?monday=<day>, and closes it with the exact POST body', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(CLOSE_FACTS) });
      }

      if (url === '/plan/week/close') {
        const body = JSON.parse(String(init?.body));

        expect(body).toEqual({ monday: '2026-09-14', note: 'Good week.' });

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, closed_said: 'Closed Fri 19 Sep, 17:00', streak: 1 }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekClose('2026-09-14');
    });

    await screen.findByTestId('plan-week-close-note');

    const factsCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/plan/week/facts'));

    expect(String(factsCall?.[0])).toBe('/plan/week/facts?monday=2026-09-14');

    fireEvent.change(screen.getByTestId('plan-week-close-note'), { target: { value: 'Good week.' } });
    fireEvent.click(screen.getByTestId('plan-week-close-go'));

    await waitFor(() => {
      const closeCall = fetchMock.mock.calls.find((call) => call[0] === '/plan/week/close');

      expect(closeCall).toBeDefined();
    });
  });

  it('"Close last week" asks about the overridden Monday, not the day on screen', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ...CLOSE_FACTS, monday: '2026-09-07' }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekClose('2026-09-14', '2026-09-07');
    });

    await screen.findByTestId('plan-week-close-note');

    const factsCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/plan/week/facts'));

    expect(String(factsCall?.[0])).toBe('/plan/week/facts?monday=2026-09-07');
  });

  it('ticks one intention with the exact POST /plan/week/intentions/held body', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(CLOSE_FACTS) });
      }

      if (url === '/plan/week/intentions/held') {
        const body = JSON.parse(String(init?.body));

        expect(body).toEqual({ monday: '2026-09-14', position: 1, held: true });

        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, intention: { held: true } }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);

    act(() => {
      openPlanWeekClose('2026-09-14');
    });

    await screen.findByTestId('plan-week-close-intention-1-held');

    fireEvent.click(screen.getByTestId('plan-week-close-intention-1-held'));

    await waitFor(() => {
      const heldCall = fetchMock.mock.calls.find((call) => call[0] === '/plan/week/intentions/held');

      expect(heldCall).toBeDefined();
    });
  });
  const REVIEW = {
    can_complete: true,
    overdue: [{ task_id: 7, tenant_id: 3, title: 'Send the invoice', url: '/items/7', said: '3 days late', tomorrow_open: true }],
    returning: [],
    stale: [{ task_id: 9, tenant_id: 3, title: 'Renew the domain', url: '/items/9', said: '30 days late', tomorrow_open: true }],
    snooze_until: '2026-09-21',
    snooze_said: 'Until Mon 21 Sep',
    someday_label: 'Someday',
    someday_said: '2 tasks parked for someday',
  };

  async function openReview(review: unknown): Promise<ReturnType<typeof vi.fn>> {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/week/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ...CLOSE_FACTS, review }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, said: '09:00 · 1h' }) });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<PlanWeekHost openWords={OPEN_WORDS} closeWords={CLOSE_WORDS} titleMax={160} noteMax={500} />);
    act(() => {
      openPlanWeekClose('2026-09-14');
    });
    await screen.findByTestId('plan-week-close-note');

    return fetchMock;
  }

  const sent = (fetchMock: ReturnType<typeof vi.fn>, url: string) =>
    fetchMock.mock.calls.filter((call) => call[0] === url).map((call) => JSON.parse(String((call[1] as RequestInit).body)));

  it('review: Someday parks the task through the flags route and keeps its date', async () => {
    const fetchMock = await openReview(REVIEW);

    expect(screen.getByTestId('plan-week-close-review-overdue')).toBeDefined();
    expect(screen.getByTestId('plan-week-close-review-stale')).toBeDefined();
    expect(screen.queryByTestId('plan-week-close-review-returning')).toBeNull();
    expect(screen.getByText('2 tasks parked for someday')).toBeDefined();

    fireEvent.click(screen.getByTestId('plan-week-close-review-row-7-someday'));

    await waitFor(() => expect(sent(fetchMock, '/mine/items/7/flags')).toEqual([{ parked: true }]));
    await within(screen.getByTestId('plan-week-close-review-row-7')).findByText('Someday');
    expect(screen.queryByTestId('plan-week-close-review-row-7-someday')).toBeNull();
    expect(sent(fetchMock, '/items/7/update')).toEqual([]);
  });

  it('review: Snooze a week sends the server\'s own date, Done completes, Tomorrow books without a day', async () => {
    const fetchMock = await openReview(REVIEW);

    fireEvent.click(screen.getByTestId('plan-week-close-review-row-7-snooze'));
    await waitFor(() => expect(sent(fetchMock, '/mine/items/7/flags')).toEqual([{ snoozed_until: '2026-09-21' }]));
    await screen.findByText('Until Mon 21 Sep');

    fireEvent.click(screen.getByTestId('plan-week-close-review-row-9-done'));
    await waitFor(() => expect(sent(fetchMock, '/items/9/complete')).toHaveLength(1));

    expect(sent(fetchMock, '/plan/close/tomorrow')).toEqual([]);
  });

  it('review: Tomorrow books through the day close endpoint', async () => {
    const fetchMock = await openReview(REVIEW);

    fireEvent.click(screen.getByTestId('plan-week-close-review-row-9-tomorrow'));
    await waitFor(() => expect(sent(fetchMock, '/plan/close/tomorrow')).toHaveLength(1));

    const body = sent(fetchMock, '/plan/close/tomorrow')[0];

    expect(body.task_id).toBe(9);
    expect(body.day).toBeUndefined();
  });

  it('review: a null review draws no step', async () => {
    await openReview(null);

    expect(screen.queryByTestId('plan-week-close-review-overdue')).toBeNull();
    expect(screen.queryByTestId('plan-week-close-review-stale')).toBeNull();
  });
});
