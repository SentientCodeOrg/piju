/**
 * `eventDetailStore.ts` — the half of `resources/js/app/event-detail.js` that
 * is not a dialog: the chip selectors, the `href` gate, the repaint, the hide
 * write and the one pending meeting. No React.
 *
 * ⚠️ THIS FILE CARRIES EIGHT OF THE NINE QUESTIONS
 * `tests/js/tasks-event-detail.test.mjs` ASKS OF THE VANILLA, and asks them the
 * same way where it can. Three of those nine were SOURCE GREPS over
 * `event-detail.js` — "the panel never assigns innerHTML", "the paint fades the
 * chip and never removes it", "the paint reaches every copy of the meeting" —
 * because the harness there loads the file with `new Function(source)` against
 * a stub DOM and has no document to measure. This one has jsdom, so each of the
 * three is asked of the BEHAVIOUR instead: real chips in a real document,
 * counted before and after. A grep passes for a file that never runs; these do
 * not.
 *
 * ⚠️ AND THE FIRST QUESTION IS RESTATED RATHER THAN DROPPED. "The write half
 * survives a page with no panel markup" is about a DOM guard this tree does not
 * have; what it MEANS is "the write half is published whether or not the host
 * has mounted", which is exactly what the ⋯ menu depends on
 * (`web/menu/row.ts:1593`/`:4969`) and what the first `describe` below drives.
 * No `EventDetailDialogHost` is rendered anywhere in this file, deliberately.
 */

// This program's tsconfig types only `vite/client` (its own `types` field), so
// `node:fs` has no module declaration — suppressed on the one line that needs
// it, exactly as `ui/app/__tests__/HabitsView.test.tsx` already does; vite-node
// still runs this file in real Node regardless.
// @ts-expect-error - no Node types in this program's tsconfig.
import { readFileSync } from 'node:fs';

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CHIPS,
  HIDDEN_CLASS,
  SHAPES,
  chipsFor,
  closeEvent,
  fetchEvent,
  forgetEventDetail,
  openEvent,
  paint,
  readShowingEvent,
  safeUrl,
  setHidden,
  subscribeEventDetail,
} from '../eventDetailStore';
import { readFlashes } from '../flashStore';

// The product's own real strings — `DeleteDialogHost.test.tsx`'s own pattern —
// so a refusal below is measured against the sentence a reader actually sees
// rather than against a translation key.
beforeAll(async () => {
  await import('../../../lang/en.js');
});

beforeEach(() => {
  document.body.innerHTML = '';
  forgetEventDetail();
});

afterEach(() => {
  forgetEventDetail();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Two drawn copies of one meeting — a calendar chip and Home's "Today" row. */
function drawChips(id: string): void {
  document.body.innerHTML = `
    <div class="tasks-calendar-item" data-event-id="${id}" title="Weekly planning"></div>
    <div class="tasks-today-row" data-event-id="${id}">
      <span class="tasks-today-row-title">Weekly planning</span>
    </div>
    <div class="tasks-calendar-item" data-event-id="other-meeting" title="Something else"></div>
  `;
}

function chipsOf(id: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(chipsFor(id)));
}

// ⚠️ THE HIDE HAS TO WORK ON A PAGE WITH NO PANEL ON IT. The ⋯ menu offers
// "Hide from the calendar" wherever a chip is drawn, and it posts through this
// module — so the write half is published at import time and `open` is not.
// Getting that the wrong way round makes the menu row silently do nothing.
describe('the write half is published whether or not the host has mounted', () => {
  it('hangs every write-half name on window.TasksEventDetail at import time', () => {
    const panel = (window as unknown as { TasksEventDetail: Record<string, unknown> }).TasksEventDetail;

    expect(typeof panel.setHidden).toBe('function');
    expect(typeof panel.paint).toBe('function');
    expect(typeof panel.safeUrl).toBe('function');
    expect(typeof panel.chipsFor).toBe('function');
    expect(panel.HIDDEN_CLASS).toBe('is-muted');
    expect(panel.SHAPES).toEqual([
      '.tasks-calendar-item',
      '.tasks-today-row',
      '[data-mine-cal-chip]',
      '[data-today-row]',
    ]);
  });

  it('leaves open undefined until a host mounts and adds it', () => {
    const panel = (window as unknown as { TasksEventDetail: Record<string, unknown> }).TasksEventDetail;

    expect(panel.open).toBeUndefined();
  });
});

// ⚠️ THE ONE GATE BETWEEN A THIRD PARTY'S STRING AND AN `href`. The server
// already refused these when the row was stored, and this is the second pass on
// the value as it comes back over a fetch.
describe('only https reaches an href', () => {
  it('lets an https address through unchanged', () => {
    expect(safeUrl('https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
  });

  it('refuses everything else', () => {
    for (const bad of [
      'javascript:alert(1)',
      // ⚠️ THE ONE THAT GETS FORGOTTEN. A protocol-relative URL has no scheme
      // at all and inherits the page's, which is https on this product.
      '//evil.example/meeting',
      'http://example.zoom.us/j/123',
      'HTTPS:/single-slash',
      '',
      null,
      undefined,
      42,
    ]) {
      expect(safeUrl(bad), String(bad)).toBe('');
    }
  });
});

// ⚠️ THE PANEL IS NOT DRAWN FROM MARKUP. Every string in a meeting was typed by
// somebody outside this product — a title, an agenda, a guest's display name,
// an attachment's filename — so the box builds nodes and sets text. One
// `innerHTML` would be this product injecting a third party's HTML into its own
// page, and the description arrives as HTML by construction.
//
// ⚠️ ASKED OF THE TIER B PAIR, BECAUSE TIER A IS ALREADY GATED ELSEWHERE.
// `TierAStaysPortableTest` refuses `dangerouslySetInnerHTML` and every raw HTML
// tag under `resources/js/ui/`; nothing holds `resources/js/web/` to the same
// rule, and these two files are where the meeting's own strings pass through.
describe('nothing in the port assigns innerHTML', () => {
  for (const file of ['resources/js/web/chrome/eventDetailStore.ts', 'resources/js/web/chrome/EventDetailDialogHost.tsx']) {
    it(`leaves ${file} free of it`, () => {
      const code = readFileSync(file, 'utf8');

      expect(code).not.toMatch(/\.innerHTML\s*=/);
      expect(code).not.toMatch(/insertAdjacentHTML/);
      expect(code).not.toMatch(/dangerouslySetInnerHTML/);
    });
  }
});

describe('the hidden look has one name', () => {
  // ⚠️ `web/menu/row.ts` READS THE ATTRIBUTE AND THIS MODULE PAINTS THE CLASS;
  // a second spelling of either is how the look and the answer come to
  // disagree.
  it('is is-muted, spelt once', () => {
    expect(HIDDEN_CLASS).toBe('is-muted');
  });
});

// ⚠️ THE CLASS-LESS PAIR IS THE HALF THE PRODUCT ACTUALLY WEARS, and these
// two only pin the strings. What they are worth is asserted in
// `eventDetailStore.realChips.test.tsx`, which renders the two real emitters
// and repaints THOSE — a fixture wearing `.tasks-calendar-item` proves
// nothing about whether anything still draws one, and for one round nothing
// did.
describe('every shape a meeting is drawn in is covered', () => {
  it('names the calendar chip and Home’s Today row, in both worlds', () => {
    expect(SHAPES).toEqual([
      '.tasks-calendar-item',
      '.tasks-today-row',
      '[data-mine-cal-chip]',
      '[data-today-row]',
    ]);
  });

  it('matches any meeting through the bare-attribute list', () => {
    expect(CHIPS).toBe(
      '.tasks-calendar-item[data-event-id], .tasks-today-row[data-event-id],'
        + ' [data-mine-cal-chip][data-event-id], [data-today-row][data-event-id]'
    );
  });

  it('never widens to a bare [data-event-id]', () => {
    for (const branch of CHIPS.split(', ')) {
      expect(branch).not.toBe('[data-event-id]');
      expect(branch.length).toBeGreaterThan('[data-event-id]'.length);
    }
  });
});

// ⚠️ THE BUG THIS PINS IS A SELECTOR AND LOOKS LIKE A RENDERING GLITCH. A
// comma-separated list binds a trailing attribute to its LAST branch only, so
// `CHIPS + '[data-event-id="x"]'` reads as "this one meeting" and means "every
// meeting on the calendar, plus this one Today row" — pressing Hide on one row
// would have faded the whole grid.
describe('one meeting’s selector names the id in every branch', () => {
  it('builds the selector per shape', () => {
    expect(chipsFor('evt-1')).toBe(
      '.tasks-calendar-item[data-event-id="evt-1"], .tasks-today-row[data-event-id="evt-1"],'
        + ' [data-mine-cal-chip][data-event-id="evt-1"], [data-today-row][data-event-id="evt-1"]'
    );
  });

  it('leaves no branch matching on the bare attribute', () => {
    for (const branch of chipsFor('evt-1').split(', ')) {
      expect(branch).toMatch(/\[data-event-id="evt-1"\]$/);
    }
  });

  it('never reaches a meeting it was not asked about', () => {
    drawChips('evt-1');

    expect(chipsOf('evt-1')).toHaveLength(2);
    expect(document.querySelectorAll(CHIPS)).toHaveLength(3);
  });
});

// ⚠️ GOOGLE'S IDS ARE base32hex WITH AN INSTANCE SUFFIX and have never needed
// escaping — which is exactly why the escape exists rather than being skipped:
// the day one arrives with a character that ends an attribute selector, the
// failure is a `querySelectorAll` throwing inside a click handler and the whole
// calendar going quiet.
describe('an id is escaped before it reaches a selector', () => {
  it('does not let a quote-bracket end the attribute', () => {
    expect(chipsFor('a"]b')).not.toMatch(/\[data-event-id="a"\]b"\]/);
  });

  it('survives being handed to the document rather than throwing', () => {
    drawChips('evt-1');

    expect(() => document.querySelectorAll(chipsFor('a"]b'))).not.toThrow();
    expect(document.querySelectorAll(chipsFor('a"]b'))).toHaveLength(0);
  });
});

// ⚠️ HIDING IS NOT REMOVING, AND THE PAINT IS WHERE THAT IS TRUE ON SCREEN. A
// meeting the reader has quietened stays exactly where it was, because the hour
// is still spoken for.
describe('the paint fades the chip and never removes it', () => {
  it('leaves every node in the document, both ways round', () => {
    drawChips('evt-1');

    paint('evt-1', true);
    expect(document.querySelectorAll(CHIPS)).toHaveLength(3);
    expect(chipsOf('evt-1')).toHaveLength(2);

    paint('evt-1', false);
    expect(document.querySelectorAll(CHIPS)).toHaveLength(3);
    expect(chipsOf('evt-1')).toHaveLength(2);
  });

  it('adds the class and the attribute, then takes both away again', () => {
    drawChips('evt-1');

    paint('evt-1', true);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(true);
      expect(chip.getAttribute('data-event-hidden')).toBe('1');
    }

    paint('evt-1', false);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(false);
      expect(chip.hasAttribute('data-event-hidden')).toBe(false);
    }
  });
});

// ⚠️ EVERY DRAWN COPY, NOT THE ONE THAT WAS PRESSED. A meeting spanning three
// days is drawn once per week row it crosses, and My Tasks can hold a grid and
// an agenda at once — repainting one element leaves the same meeting at two
// opacities on one screen.
describe('the paint reaches every copy of the meeting', () => {
  it('fades both shapes and leaves other meetings alone', () => {
    drawChips('evt-1');

    paint('evt-1', true);

    expect(document.querySelector('.tasks-calendar-item[data-event-id="evt-1"]')?.className).toContain(HIDDEN_CLASS);
    expect(document.querySelector('.tasks-today-row[data-event-id="evt-1"]')?.className).toContain(HIDDEN_CLASS);
    expect(
      document.querySelector('[data-event-id="other-meeting"]')?.classList.contains(HIDDEN_CLASS)
    ).toBe(false);
  });
});

describe('the hide write', () => {
  function mockHide(body: unknown, ok = true): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
  }

  // ⚠️ THE STATE ASKED FOR, NOT A TOGGLE — the endpoint takes the same view.
  // Two panels open on one meeting, or a double press on a slow connection,
  // both end where the reader last said rather than wherever the parity landed.
  // Driven as the double press, because that is the scenario the rule exists
  // for: a toggle would say `true` and then `false` to two identical asks.
  it('posts the state asked for, never a toggle', async () => {
    const fetchMock = mockHide({ success: true, hidden: true });

    drawChips('evt-1');

    await setHidden('evt-1', true);
    await setHidden('evt-1', true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/account/google-calendar/event/hide');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ id: 'evt-1', hidden: true });
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))).toEqual({
      id: 'evt-1',
      hidden: true,
    });
  });

  it('posts false when false is what was asked, on a chip that is already hidden', async () => {
    const fetchMock = mockHide({ success: true, hidden: false });

    drawChips('evt-1');
    paint('evt-1', true);

    await setHidden('evt-1', false);

    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({
      id: 'evt-1',
      hidden: false,
    });
  });

  // ⚠️ AND THE PAINT WAITS FOR THE ANSWER. An optimistic repaint would show a
  // meeting faded that is still shouting on every other device the reader owns,
  // and this write is one indexed row — there is nothing to be optimistic
  // about.
  it('paints nothing until the server has answered', async () => {
    let answer!: (value: unknown) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      )
    );

    drawChips('evt-1');

    const settled = setHidden('evt-1', true);

    await Promise.resolve();

    // ⚠️ THE COUNT FIRST, SO NEITHER LOOP BELOW CAN PASS BY BEING EMPTY. A
    // paint that REMOVED the chips would otherwise satisfy "none of them wears
    // the class" for free — the vacuous-assertion shape this product has been
    // caught by before.
    expect(chipsOf('evt-1')).toHaveLength(2);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(false);
    }

    answer({ ok: true, json: () => Promise.resolve({ success: true, hidden: true }) });
    await settled;

    expect(chipsOf('evt-1')).toHaveLength(2);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(true);
    }
  });

  // ⚠️ THE SERVER'S ANSWER, NOT THE QUESTION. Where the two disagree, the
  // screen follows the row that was actually written.
  it('paints where the meeting landed, not where it was sent', async () => {
    mockHide({ success: true, hidden: false });
    drawChips('evt-1');

    await expect(setHidden('evt-1', true)).resolves.toBe(false);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(false);
    }
  });

  it('says nothing to the network for a meeting with no id', async () => {
    const fetchMock = mockHide({ success: true, hidden: true });

    await expect(setHidden('', true)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('raises the server’s own refusal and paints nothing', async () => {
    mockHide({ success: false, error: 'That meeting is no longer on the calendar.' }, false);
    drawChips('evt-1');

    const before = readFlashes().length;

    await setHidden('evt-1', true);

    for (const chip of chipsOf('evt-1')) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(false);
    }

    const raised = readFlashes().slice(before);

    expect(raised).toHaveLength(1);
    expect(raised[0]?.message).toBe('That meeting is no longer on the calendar.');
    expect(raised[0]?.status).toBe('danger');
    expect(raised[0]?.position).toBe('bottom-center');
  });

  it('falls back to the product’s own sentence when the server gave none', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('')));

    const before = readFlashes().length;

    await setHidden('evt-1', true);

    expect(readFlashes().slice(before)[0]?.message).toBe('Could not save');
  });
});

describe('the read', () => {
  it('asks for one meeting by id, encoded', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: true, event: { id: 'a b' } }) });

    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchEvent('a b')).resolves.toEqual({ id: 'a b' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/google-calendar/event?id=a%20b');
  });

  it('throws the server’s own sentence when it refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ success: false, error: 'That meeting is no longer on the calendar.' }),
      })
    );

    await expect(fetchEvent('evt-1')).rejects.toThrow('That meeting is no longer on the calendar.');
  });
});

describe('the one open meeting', () => {
  it('starts shut and tells every subscriber when it opens', () => {
    const listener = vi.fn();
    const stop = subscribeEventDetail(listener);

    expect(readShowingEvent()).toBeNull();

    openEvent('evt-1');

    expect(readShowingEvent()).toBe('evt-1');
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
  });

  // ⚠️ A SECOND PRESS ON THE CHIP ALREADY ON SCREEN MUST NOT RE-OPEN IT —
  // `event-detail.js:576`'s own guard. Throwing the loaded meeting away and
  // starting the fetch again is a flicker with nothing behind it.
  it('refuses a second open on the meeting it is already showing', () => {
    openEvent('evt-1');

    const listener = vi.fn();
    const stop = subscribeEventDetail(listener);

    openEvent('evt-1');

    expect(listener).not.toHaveBeenCalled();

    stop();
  });

  it('refuses an empty id', () => {
    openEvent('');

    expect(readShowingEvent()).toBeNull();
  });

  it('shuts, once', () => {
    openEvent('evt-1');

    const listener = vi.fn();
    const stop = subscribeEventDetail(listener);

    closeEvent();
    closeEvent();

    expect(readShowingEvent()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
  });
});
