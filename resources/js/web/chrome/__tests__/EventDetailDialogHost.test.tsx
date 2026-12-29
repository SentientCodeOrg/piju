/**
 * `EventDetailDialogHost` — the overlay and the four things around the box:
 * the READ fetch, the chip's own title while it is in flight, the hide press,
 * and **the chip gesture itself**. `eventDetailStore.test.ts` covers the
 * store's own contract independent of React; `EventDetailDialog.test.tsx`
 * covers what the box draws from its props.
 *
 * ⚠️ THE FIRST `describe` BELOW IS THE ONE THIS PORT WAS MOST LIKELY TO SHIP
 * WITHOUT. `event-detail.js:653-697` binds a `click` and a `keydown` on
 * `document` that open the panel when a reader presses a Google event chip —
 * 45 lines from the bottom of a 698-line file, below its DOM guard. Nothing in
 * `tests/js` drives them, so dropping them makes every Google chip in the
 * product inert with the whole suite still green. They are the reason this file
 * builds real chips in a real document rather than calling `openEvent()`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — `ConfirmDialogHost.test.tsx`'s own
// shape. This host reads only `url` (the navigation-close effect).
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/mine' } }));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value }),
}));

import { EventDetailDialogHost } from '../EventDetailDialogHost';
import { TodayRow, type TodayPlanRowShape, type TodayRowProps } from '@piju/ui/components/app/home/TodayRow';
import {
  MineCalendarChip,
  type MineCalendarChipProps,
  type MineCalendarChipShape,
  type MineCalendarChipVocabulary,
} from '@piju/ui/components/app/mine/MineCalendarChip';
import { closeEvent, forgetEventDetail, openEvent, readShowingEvent } from '../eventDetailStore';
import { openOverlay } from '../overlayInert';
import { readFlashes } from '../flashStore';

// The product's own real strings — `DeleteDialogHost.test.tsx`'s own pattern —
// so every sentence below is the one a reader actually sees.
beforeAll(async () => {
  await import('../../../lang/en.js');
});

const TEST_ID = 'piju-event';

const MEETING = {
  id: 'evt-1',
  title: 'Weekly planning',
  calendar: 'Work',
  when: 'Thursday 9:00 – 10:00',
  all_day: false,
  location: 'Studio, first floor',
  organizer: 'dev@piju.test',
  description: 'Bring the roadmap.',
  conference_url: 'https://meet.google.com/abc-defg-hij',
  attendee_count: 2,
  attendees: [
    { name: 'Ada', email: 'ada@piju.test', status: 'accepted', self: true, optional: false },
    { name: '', email: 'bo@piju.test', status: 'needsAction', self: false, optional: true },
  ],
  attachments: [
    { url: 'https://drive.google.com/file/d/1', title: 'Agenda.pdf' },
    // ⚠️ DROPPED, NOT DRAWN WITHOUT A LINK. Its icon claims Drive.
    { url: 'javascript:alert(1)', title: 'Nope.pdf' },
  ],
  url: 'https://calendar.google.com/event?eid=abc',
  hidden: false,
};

beforeEach(() => {
  document.body.innerHTML = '';
  forgetEventDetail();
  pageUrl.value = '/mine';
});

afterEach(() => {
  forgetEventDetail();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Two drawn copies of one meeting, plus a ⋯ and an inner link on the chip. */
function drawChips(): void {
  const grid = document.createElement('div');

  grid.innerHTML = `
    <div class="tasks-calendar-item" data-event-id="evt-1" title="Weekly planning" role="button" tabindex="0">
      <button data-row-menu type="button">⋯</button>
      <a href="/somewhere">a link</a>
    </div>
    <div class="tasks-today-row" data-event-id="evt-2" role="button" tabindex="0">
      <span class="tasks-today-row-title">  Standup  </span>
    </div>
  `;

  document.body.appendChild(grid);
}

function chip(selector: string): HTMLElement {
  return document.querySelector(selector) as HTMLElement;
}

// ──────────────────────────────────────────────────────────────────────────────
// The chips AS THE PRODUCT RENDERS THEM. `drawChips()` above is
// `event-detail.js`'s world — two classes nothing in this tree can wear, since
// `@piju/ui` exposes no `className` route at all — and for one round every
// selector in this port matched only those fixtures. The two components below
// are the only things that draw a meeting today.

const realIcon = (glyph: string): React.ReactNode => <span data-testid={`icon:${glyph}`} aria-hidden />;

function realRowProps(over: Partial<TodayRowProps> = {}): TodayRowProps {
  return {
    row: {
      type: 'gcal',
      title: 'Weekly planning',
      time: '09:00',
      minutes: 60,
      done: false,
      muted: false,
      next: false,
      glyph: null,
      repeats: false,
      taskId: null,
      canEdit: false,
      taskType: '',
      blockId: null,
      blockOpenUrl: null,
      blockFocusUrl: null,
      blockTask: null,
      blockTaskDo: false,
      blockTaskTime: false,
      blockRepeat: null,
      eventId: 'evt-1',
      eventUrl: 'https://calendar.google.com/event?eid=abc',
      url: null,
      menued: true,
    } as TodayPlanRowShape,
    rowMenuLabel: 'Row menu',
    timeBlockDoneLabel: 'Done',
    repeatLabel: 'Repeats',
    icon: realIcon,
    onOpenTask: vi.fn(),
    onOpenMeeting: vi.fn(),
    onRowMenu: vi.fn(),
    onBlockMenu: vi.fn(),
    onEventMenu: vi.fn(),
    run: null,
    runFace: '',
    runLabels: { runStart: 'Start', runStop: 'Stop', runDiscard: 'Discard' },
    onRunStart: vi.fn(),
    onRunStop: vi.fn(),
    onRunDiscard: vi.fn(),
    testID: 'row',
    ...over,
  } as unknown as TodayRowProps;
}

function realChipProps(): MineCalendarChipProps {
  return {
    chip: {
      taskId: null,
      eventId: 'evt-1',
      blockId: null,
      title: 'Weekly planning',
      due: null,
      start: null,
      time: '09:00',
      kind: 'gcal',
      done: false,
      priority: '',
      color: '#4285f4',
      canEdit: false,
      repeats: false,
      rank: '',
      fields: [],
      labels: [],
      assignee: null,
      context: 'Work',
      eventHidden: false,
    } as MineCalendarChipShape,
    vocabulary: {
      rowMenu: 'More actions',
      typeMilestone: 'Milestone',
      typeApproval: 'Approval',
      googleEvent: 'Calendar',
      timeBlock: 'Time block',
      repeats: 'Repeat',
      timeBlockDone: 'Completed',
      priorityUrgent: 'Urgent',
      priorityHigh: 'High',
      priorityMedium: 'Medium',
      priorityLow: 'Low',
    } as MineCalendarChipVocabulary,
    icon: realIcon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'chip',
  } as MineCalendarChipProps;
}

/** The READ endpoint answering one meeting, or refusing it. */
function mockRead(body: unknown, ok = true): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) });

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Opens a meeting from the store and lets the READ settle. */
async function open(id = 'evt-1'): Promise<void> {
  await act(async () => {
    openEvent(id);
    await flush();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// The chip gesture. See this file's own docblock.

describe('a press on a Google event chip', () => {
  it('opens the meeting it names', async () => {
    const fetchMock = mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/google-calendar/event?id=evt-1');
  });

  it('opens a Home “Today” row the same way', async () => {
    mockRead({ success: true, event: { ...MEETING, id: 'evt-2' } });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-today-row'));
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-2');
  });

  // ⚠️ AND THE ONE PRESS ON A REAL ROW THAT STILL REACHES THIS LISTENER.
  // `react-native-web`'s `PressResponder.onClick` calls `stopPropagation()`
  // unconditionally on every non-disabled `Pressable`, so a press on the row's
  // own opener button never bubbles to `document` (measured: capture 1 /
  // bubble 0) — which is why `screens/App/Home.tsx` owns that press through
  // `onOpenMeeting` instead. The ROW around it is a plain `View`, and a press
  // on its own box (the strip between the opener and the ⋯) does bubble, so
  // the delegated listener keeps that one. It only works because `CHIPS`
  // carries the class-less `[data-today-row][data-event-id]` spelling: the row
  // wears no class this selector could otherwise match.
  it('opens from a press on a REAL Today row’s own box', async () => {
    mockRead({ success: true, event: MEETING });

    render(
      <>
        <EventDetailDialogHost />
        <TodayRow {...realRowProps()} />
      </>
    );

    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;

    expect(row.className).not.toContain('tasks-today-row');

    await act(async () => {
      fireEvent.click(row);
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('refuses the press and lets the page keep its own default', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    let carried = true;

    await act(async () => {
      carried = fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    expect(carried).toBe(false);
  });

  // ⚠️ NOT ON THE ⋯, WHICH OWNS ITS OWN CLICK. `web/menu/row.ts` binds
  // `[data-row-menu]` and calls `stopPropagation()`, but this listener is on
  // `document` in the bubble phase and the two orders are not worth relying on
  // — the button is asked about here as well, positively.
  it('is not a press on the ⋯ inside it', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('[data-row-menu]'));
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // ⚠️ AND NOT ON A LINK INSIDE ONE. Nothing draws one inside a chip today; the
  // check costs one `closest()` and is the difference between adding one later
  // and finding out from a bug report.
  it('is not a press on a link inside it', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item a'));
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
  });

  it('is not a press anywhere else on the page', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(document.body);
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
  });
});

// ⚠️ THE KEYBOARD'S HALF OF IT — the chip carries `role="button"`.
describe('the keyboard opens a chip too', () => {
  it('answers Enter', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.keyDown(chip('.tasks-calendar-item'), { key: 'Enter' });
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
  });

  // ⚠️ SPACE IS PREVENTED AND ENTER IS NOT NEEDED TO BE. A chip has focus
  // inside a scrolling grid, and Space on a focused element scrolls the page
  // out from under the panel that is about to open.
  it('answers Space, and stops the page scrolling out from under the panel', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    let carried = true;

    await act(async () => {
      carried = fireEvent.keyDown(chip('.tasks-calendar-item'), { key: ' ' });
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
    expect(carried).toBe(false);
  });

  it('answers nothing else', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.keyDown(chip('.tasks-calendar-item'), { key: 'a' });
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
  });

  // ⚠️ NOT ON THE ⋯, WHICH IS A BUTTON INSIDE THE CHIP. Enter on a focused
  // button fires its own click, which opens the menu — and this listener would
  // then open the PANEL over it from the same keystroke, because `closest()`
  // climbs out of the button into the chip.
  it('is not Enter on the ⋯ inside the chip', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.keyDown(chip('[data-row-menu]'), { key: 'Enter' });
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
  });

  it('keeps listening after the panel has been opened and shut once', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    await open('evt-1');

    act(() => {
      closeEvent();
    });

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
  });
});

// ⚠️ `open` IS THE HOST'S TO PUBLISH AND THE REST OF THE SHIM IS NOT — the ⋯
// menu's "Open the meeting" row is gated on it existing
// (`web/menu/row.ts:1593`).
describe('window.TasksEventDetail.open', () => {
  it('appears while the host is mounted and goes away with it', () => {
    const panel = (window as unknown as { TasksEventDetail: Record<string, unknown> }).TasksEventDetail;

    const view = render(<EventDetailDialogHost />);

    expect(typeof panel.open).toBe('function');

    view.unmount();

    expect(panel.open).toBeUndefined();
  });

  it('opens the meeting the ⋯ menu names, and leaves the write half alone', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);

    const panel = (window as unknown as { TasksEventDetail: { open: (id: string) => void; setHidden: unknown } })
      .TasksEventDetail;

    await act(async () => {
      panel.open('evt-1');
      await flush();
    });

    expect(readShowingEvent()).toBe('evt-1');
    expect(typeof panel.setHidden).toBe('function');
  });
});

describe('while nothing is open', () => {
  it('renders nothing', () => {
    render(<EventDetailDialogHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts a labelled dialog into document.body', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') as string)?.textContent).toBe(
      'Weekly planning'
    );
  });

  it('carries the overlay marker other sweeps spare, at its own layer', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    const backdrop = document.querySelector('[data-piju-overlay]') as HTMLElement;

    expect(backdrop).not.toBeNull();
    expect(Number(backdrop.style.zIndex)).toBe(1240);
  });

  it('marks everything else on the page inert, and lifts it again on close', async () => {
    mockRead({ success: true, event: MEETING });

    const outside = document.createElement('div');
    document.body.appendChild(outside);

    render(<EventDetailDialogHost />);
    await open();

    expect(outside.hasAttribute('inert')).toBe(true);

    await act(async () => {
      closeEvent();
      await flush();
    });

    expect(outside.hasAttribute('inert')).toBe(false);
  });
});

// ⚠️ A DIALOG THAT OPENS WITH AN EMPTY HEADING AND FILLS IN A MOMENT LATER
// READS AS BROKEN ON A SLOW CONNECTION; the one thing this product already
// knows is what the meeting is called.
describe('while the meeting is being fetched', () => {
  function neverAnswers(): void {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));
  }

  it('takes the heading off the calendar chip’s own title attribute', async () => {
    neverAnswers();
    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Weekly planning');
  });

  // ⚠️ TWO PLACES TO LOOK, BECAUSE THE TWO SHAPES SAY IT DIFFERENTLY. A "Today"
  // row draws its name as `.tasks-today-row-title` and has no attribute at all;
  // reading the row's own `textContent` instead would have put the clock and
  // the kind glyph into the heading.
  it('takes it off a Today row’s own title element, trimmed', async () => {
    neverAnswers();
    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-today-row'));
      await flush();
    });

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Standup');
  });

  // ⚠️ AND THE SAME TWO QUESTIONS ASKED OF THE CHIPS THE PRODUCT REALLY DRAWS.
  // The two above are `event-detail.js`'s fixtures; neither class exists in
  // this tree any more, so for one round they were the ONLY nodes any of these
  // selectors could reach and the heading stood blank in the product while
  // this suite stayed green. These two render the real components and open
  // the panel through the store, exactly as a press on either now does.
  it('takes the heading off a REAL Today row, which draws no title element at all', async () => {
    neverAnswers();
    render(
      <>
        <EventDetailDialogHost />
        <TodayRow {...realRowProps()} />
      </>
    );

    // The row really is class-less, and really has nothing the vanilla's own
    // second reader could find.
    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;
    expect(row.querySelector('.tasks-today-row-title')).toBeNull();
    expect(row.hasAttribute('title')).toBe(false);

    await open('evt-1');

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Weekly planning');
  });

  it('takes it off a REAL calendar chip’s own title attribute', async () => {
    neverAnswers();
    render(
      <>
        <EventDetailDialogHost />
        <MineCalendarChip {...realChipProps()} />
      </>
    );

    expect(document.querySelector('.tasks-calendar-item')).toBeNull();

    await open('evt-1');

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Weekly planning');
  });

  it('draws no meeting under it and no word on the hide control', async () => {
    neverAnswers();
    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    expect(screen.queryByTestId(`${TEST_ID}-when`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-body`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-google`)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('');
  });

  // See this host's own docblock: the vanilla wrote "Hide from the calendar"
  // under a heading for a meeting that had not arrived. Drawing a word for a
  // state nothing was asked about is a glitch, not a behaviour.
  it('says nothing to the network if the hide control is pressed anyway', async () => {
    const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}));
    vi.stubGlobal('fetch', fetchMock);

    render(<EventDetailDialogHost />);
    drawChips();

    await act(async () => {
      fireEvent.click(chip('.tasks-calendar-item'));
      await flush();
    });

    fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/account/google-calendar/event?');
  });
});

describe('the meeting, once it arrives', () => {
  it('draws the one line for when, all day and which calendar', async () => {
    mockRead({ success: true, event: { ...MEETING, all_day: true, when: 'Friday' } });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-when`).textContent).toBe('Friday · All day · Work');
  });

  it('leaves the all-day word out of a timed meeting', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-when`).textContent).toBe('Thursday 9:00 – 10:00 · Work');
  });

  it('translates each guest’s reply and falls back to their address for a name', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-guest-0`).textContent).toBe('Ada (you)');
    expect(screen.getByTestId(`${TEST_ID}-reply-0`).textContent).toBe('Coming');
    expect(screen.getByTestId(`${TEST_ID}-guest-1`).textContent).toBe('bo@piju.test · optional');
    expect(screen.getByTestId(`${TEST_ID}-reply-1`).textContent).toBe('No reply yet');
  });

  it('folds a reply state it has never heard of into “No reply yet”', async () => {
    mockRead({
      success: true,
      event: { ...MEETING, attendees: [{ name: 'Ada', status: 'inviteDeclinedByTheCat' }], attendee_count: 1 },
    });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-reply-0`).textContent).toBe('No reply yet');
  });

  // ⚠️ THE COUNT IS THE MEETING'S AND THE LIST MAY BE SHORTER — see
  // `GoogleEventNormaliser::ATTENDEES_MAX`.
  it('says how many of the meeting’s guests it is showing', async () => {
    mockRead({ success: true, event: { ...MEETING, attendee_count: 61 } });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-guests-more`).textContent).toBe('2 of 61 shown');
  });

  it('says nothing extra when the list is whole', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.queryByTestId(`${TEST_ID}-guests-more`)).toBeNull();
  });

  // ⚠️ THE SAME GATE THE `href` GETS, ON EVERY ONE OF THE THREE ADDRESSES A
  // MEETING CARRIES.
  it('drops an attachment whose address is not https', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-file-0`).getAttribute('href')).toBe('https://drive.google.com/file/d/1');
    expect(screen.queryByTestId(`${TEST_ID}-file-1`)).toBeNull();
  });

  it('refuses a conference link that is not https', async () => {
    mockRead({ success: true, event: { ...MEETING, conference_url: '//evil.example/meeting' } });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.queryByTestId(`${TEST_ID}-call`)).toBeNull();
  });

  it('refuses a way out to Google that is not https', async () => {
    mockRead({ success: true, event: { ...MEETING, url: 'javascript:alert(1)' } });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.queryByTestId(`${TEST_ID}-google`)).toBeNull();
  });

  it('says hiding is not removing, on a meeting the reader has hidden', async () => {
    mockRead({ success: true, event: { ...MEETING, hidden: true } });
    render(<EventDetailDialogHost />);
    await open();

    expect(screen.getByTestId(`${TEST_ID}-hidden-note`).textContent).toBe(
      'Hidden — still drawn, faintly, because the time is still taken.'
    );
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('Show on the calendar');
  });
});

// ⚠️ ANSWERING INTO A SHUT OR RE-POINTED WINDOW WOULD PUT ONE MEETING'S GUESTS
// UNDER ANOTHER'S NAME.
describe('an answer that arrives late', () => {
  it('is dropped when the reader has already closed the panel', async () => {
    let answer!: (value: unknown) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      )
    );

    render(<EventDetailDialogHost />);

    act(() => {
      openEvent('evt-1');
    });

    act(() => {
      closeEvent();
    });

    await act(async () => {
      answer({ ok: true, json: () => Promise.resolve({ success: true, event: MEETING }) });
      await flush();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is dropped when the reader has pressed another meeting', async () => {
    const answers: Array<(value: unknown) => void> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          })
      )
    );

    render(<EventDetailDialogHost />);

    act(() => {
      openEvent('evt-1');
    });

    act(() => {
      openEvent('evt-2');
    });

    await act(async () => {
      // The FIRST meeting answering, after the reader moved on.
      answers[0]?.({ ok: true, json: () => Promise.resolve({ success: true, event: MEETING }) });
      await flush();
    });

    expect(screen.queryByTestId(`${TEST_ID}-when`)).toBeNull();

    await act(async () => {
      answers[1]?.({
        ok: true,
        json: () => Promise.resolve({ success: true, event: { ...MEETING, id: 'evt-2', title: 'Standup' } }),
      });
      await flush();
    });

    expect(screen.getByTestId(`${TEST_ID}-title`).textContent).toBe('Standup');
  });
});

// ⚠️ A FAILED LOAD HIDES THE WINDOW AND RAISES A FLASH; IT DOES NOT DRAW AN
// ERROR INSIDE THE DIALOG. The `event--load-failed-warns-and-closes` reference
// shot is a picture of a PAGE with a toast on it, and that is the point of it.
describe('a meeting that cannot be opened', () => {
  it('shuts the window and raises the server’s own sentence', async () => {
    mockRead({ success: false, error: 'That meeting is no longer on the calendar.' }, false);

    const before = readFlashes().length;

    render(<EventDetailDialogHost />);
    await open();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readShowingEvent()).toBeNull();

    const raised = readFlashes().slice(before);

    expect(raised).toHaveLength(1);
    expect(raised[0]?.message).toBe('That meeting is no longer on the calendar.');
    expect(raised[0]?.status).toBe('danger');
  });

  it('falls back to the product’s own sentence when the server gave none', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('')));

    const before = readFlashes().length;

    render(<EventDetailDialogHost />);
    await open();

    expect(readFlashes().slice(before)[0]?.message).toBe(
      'That meeting could not be opened. It may have moved out of the six months this calendar keeps.'
    );
  });
});

describe('the hide press', () => {
  /** The READ first, then the HIDE — one mock answering both, by URL. */
  function mockBoth(hideBody: unknown, event: unknown = MEETING): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(String(url).includes('/hide') ? hideBody : { success: true, event }),
      })
    );

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
  }

  it('posts the state asked for and follows where the meeting landed', async () => {
    const fetchMock = mockBoth({ success: true, hidden: true });

    render(<EventDetailDialogHost />);
    drawChips();
    await open();

    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('Hide from the calendar');

    await act(async () => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));
      await flush();
    });

    const posted = fetchMock.mock.calls.find(([url]) => String(url).includes('/hide')) as [string, RequestInit];

    expect(JSON.parse(String(posted[1].body))).toEqual({ id: 'evt-1', hidden: true });
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('Show on the calendar');
    expect(screen.getByTestId(`${TEST_ID}-hidden-note`)).toBeTruthy();
    // Every drawn copy of the meeting, faded in place and still there.
    expect(chip('.tasks-calendar-item').classList.contains('is-muted')).toBe(true);
    expect(document.querySelectorAll('.tasks-calendar-item')).toHaveLength(1);
  });

  it('asks for the opposite of where the meeting currently is', async () => {
    const fetchMock = mockBoth({ success: true, hidden: false }, { ...MEETING, hidden: true });

    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));
      await flush();
    });

    const posted = fetchMock.mock.calls.find(([url]) => String(url).includes('/hide')) as [string, RequestInit];

    expect(JSON.parse(String(posted[1].body))).toEqual({ id: 'evt-1', hidden: false });
    expect(screen.getByTestId(`${TEST_ID}-hide`).textContent).toBe('Hide from the calendar');
    expect(screen.queryByTestId(`${TEST_ID}-hidden-note`)).toBeNull();
  });

  it('stands the control down while the write is in flight', async () => {
    let answerHide!: (value: unknown) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        String(url).includes('/hide')
          ? new Promise((resolve) => {
              answerHide = resolve;
            })
          : Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, event: MEETING }) })
      )
    );

    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-hide`));
      await flush();
    });

    expect(screen.getByTestId(`${TEST_ID}-hide`).getAttribute('aria-disabled')).toBe('true');

    await act(async () => {
      answerHide({ ok: true, json: () => Promise.resolve({ success: true, hidden: true }) });
      await flush();
    });

    expect(screen.getByTestId(`${TEST_ID}-hide`).getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('the ways out', () => {
  it('closes on the ✕', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-close`));
      await flush();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
      await flush();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  /**
   * The wiring of `overlayInert.ts`'s own open-overlay stack, proved through
   * this host rather than through the module: with an overlay opened ABOVE
   * this one, Escape is not this host's to answer, and what it draws stays on
   * screen until that overlay gives the top of the stack back. Two real
   * dialogs are driven against each other in `overlayEscapeStack.test.tsx`;
   * this is the per-host half, and it is what fails the day this file's own
   * host stops consulting the stack and answers every Escape it sees again.
   */
  it('leaves Escape to an overlay opened above it, and answers again once that one closes', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();
    const releaseAbove = openOverlay(() => {});

    try {
      await act(async () => {
        fireEvent.keyDown(window, { key: 'Escape' });
        await flush();
      });

      // ⚠️ THE `finally` IS NOT DECORATION. The stack is module state: a
      // failure on the line above would otherwise leave a dead entry on top
      // of it for every test after this one in this file, and the real
      // failure would arrive buried in a wall of unrelated 5000ms timeouts.
      expect(screen.getByRole('dialog')).toBeTruthy();
    } finally {
      releaseAbove();
    }

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
      await flush();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on a press that starts and ends on the backdrop', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.mouseDown(screen.getByTestId(`${TEST_ID}-backdrop`));
      await flush();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open for a press inside the box', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    await act(async () => {
      fireEvent.mouseDown(screen.getByTestId(`${TEST_ID}-dialog`));
      await flush();
    });

    expect(screen.queryByRole('dialog')).not.toBeNull();
  });

  it('does not survive an Inertia navigation', async () => {
    mockRead({ success: true, event: MEETING });

    const view = render(<EventDetailDialogHost />);
    await open();

    pageUrl.value = '/spaces/13-marketing-site';

    await act(async () => {
      view.rerender(<EventDetailDialogHost />);
      await flush();
    });

    expect(readShowingEvent()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('focus', () => {
  it('lands on the ✕ rather than on either act', async () => {
    mockRead({ success: true, event: MEETING });
    render(<EventDetailDialogHost />);
    await open();

    expect(document.activeElement).toBe(screen.getByTestId(`${TEST_ID}-close`));
  });

  it('goes back where the reader left it', async () => {
    mockRead({ success: true, event: MEETING });

    render(<EventDetailDialogHost />);
    drawChips();

    const opener = chip('.tasks-calendar-item');

    opener.focus();

    await act(async () => {
      fireEvent.click(opener);
      await flush();
    });

    await act(async () => {
      closeEvent();
      await flush();
    });

    expect(document.activeElement).toBe(opener);
  });
});
