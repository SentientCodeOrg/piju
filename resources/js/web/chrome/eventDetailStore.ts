/**
 * One Google Calendar meeting — the store, and the half of
 * `resources/js/app/event-detail.js` that is not a dialog at all: the chip
 * selectors, the `href` gate, the repaint, the hide write, and the one pending
 * meeting a `<EventDetailDialogHost />` draws. No React.
 *
 * ⚠️ THE WRITE HALF IS PUBLISHED ON `window.TasksEventDetail` AT MODULE SCOPE,
 * UNCONDITIONALLY, AND THE `open` IS NOT — which is `event-detail.js:556-565`'s
 * own DOM guard, restated for a tree with no markup to guard on. That file
 * publishes `safeUrl`, `chipsFor`, `SHAPES`, `HIDDEN_CLASS`, `paint` and
 * `setHidden` ABOVE its `if (!modal) return;` and `open` BELOW it, because the
 * ⋯ menu's "Hide from the calendar" row works on any page that draws a chip,
 * while its "Open the meeting" row is gated on `TasksEventDetail.open` existing
 * — `web/menu/row.ts:1593` reads exactly that, and `:4939`/`:4958`/`:4969` are
 * the three call sites. A menu that offers what it cannot do is still the
 * product lying about itself. `EventDetailDialogHost.tsx` adds `open` when it
 * mounts and takes it away when it unmounts; nothing here ever writes it.
 * `confirmStore.ts`'s own docblock is the full account of why a module-scope
 * assignment rather than an effect: an effect runs only after React's first
 * commit, and the ⋯ menu can be pressed before then.
 *
 * ⚠️ NO CSRF HEADER ON THE POST, ON PURPOSE. `resources/js/transport-
 * interceptor.js` attaches it to every fetch this product makes, and setting
 * one by hand would be a second place the token is read from — and the one that
 * goes stale. `resources/js/app/learn-timezone.js:54-56` states the same rule
 * for the same reason; every POST in `resources/js/app/*.js` is bare for it.
 *
 * ⚠️ AND THE REFUSAL HAS NO BROWSER FALLBACK LEFT. `event-detail.js:529-539`
 * ended `warn()` with `window.alert(message)` for a page where
 * `window.TasksFlash` had not loaded. React owns the toast now: `showFlash`
 * is compiled into the SAME bundle as this file, never loaded from a separate
 * tag a deploy could serve stale, so there is no older version of it left to
 * fall behind — `web/seams.ts`'s `flash()` dropped its own `set` fallback on
 * exactly that argument. The `pos`/`timeout` pair the vanilla passed is carried
 * across as `position`/`durationMs`, values included: `timeout: 5000` there was
 * UIkit's own default stated explicitly, and `flashStore.ts` defaults to 6000,
 * so leaving it out would have lengthened this toast.
 */

import { t } from '../t';
import { showFlash } from './flashStore';

/**
 * What a chip the reader has hidden wears. See `.is-muted` in app.css.
 * `web/menu/row.ts` reads the ATTRIBUTE and this file paints the CLASS; a
 * second spelling of either is how the look and the answer come to disagree.
 */
export const HIDDEN_CLASS = 'is-muted';

/**
 * The shapes a meeting is drawn in — TWO things, FOUR spellings.
 *
 * ⚠️ THE CALENDAR'S CHIP AND HOME'S "Today" ROW, and the pair is listed rather
 * than collapsed to one class for the reason `web/menu/row.ts` gives about a
 * time block: what a row IS lives in `data-event-id`, and the class is only the
 * LAYOUT the screen drawing it happens to use. Both are asked the same three
 * things and both are painted by the same function, which is the whole argument
 * for the attribute being the identity.
 *
 * ⚠️ AND THE CLASS-LESS SPELLINGS ARE THE ONLY ONES ANYTHING WEARS TODAY.
 * The two classes above are `event-detail.js`'s own, and they were carried
 * across verbatim into a tree that had already stopped drawing them: the whole
 * calendar and the whole Today card are `@piju/ui`, which exposes no
 * `className` route at all, so a chip cannot wear either even in principle.
 * `resources/views/app/` keeps no screen that could draw them either — the
 * only live `.tasks-calendar-item` left in the product is
 * `web/app/mine/TimelineHost.tsx:1264`, and that node is a TASK bar. So for
 * one round every selector below matched NOTHING: `paint()` repainted zero
 * chips (a meeting hidden from the ⋯ menu never dimmed and never gained
 * `data-event-hidden`, so the next right-click offered "Hide from the
 * calendar" for a meeting already hidden) and the panel's loading heading was
 * blank for the whole fetch.
 *
 * The two real emitters are `ui/app/mine/MineCalendarChip.tsx` (every month,
 * week, agenda-band, cross-space and undated-pile meeting, and the one
 * `MineAgendaBlock` wraps) and `ui/app/home/TodayRow.tsx`. Both mark
 * themselves with an attribute and keep `data-event-id` for the identity, so
 * both are paired in here the way `web/menu/row.ts:706-715` pairs its own
 * `EVENT_TARGETS` — never a bare `[data-event-id]`, which would claim every
 * such node in the product.
 *
 * ⚠️ THE CLASSES STAY, AND ARE NOT DEAD WEIGHT PENDING A SWEEP. They cost one
 * branch each in a selector and they are what a server-rendered chip would
 * wear the day one is drawn again; `EVENT_TARGETS` keeps both spellings for
 * exactly that reason, and one list disagreeing with the other about which
 * world a chip lives in is how the ⋯ menu and this module come to answer
 * differently about the same meeting.
 */
export const SHAPES: readonly string[] = [
  '.tasks-calendar-item',
  '.tasks-today-row',
  '[data-mine-cal-chip]',
  '[data-today-row]',
];

/** Every drawn copy of any meeting. */
export const CHIPS = SHAPES.map((shape) => `${shape}[data-event-id]`).join(', ');

const READ = '/account/google-calendar/event';
const HIDE = '/account/google-calendar/event/hide';

/**
 * An id, safe inside a selector.
 *
 * ⚠️ GOOGLE'S IDS ARE base32hex WITH AN INSTANCE SUFFIX and have never needed
 * escaping — which is exactly why this exists rather than being skipped: the
 * day one arrives with a character that ends an attribute selector, the failure
 * is a `querySelectorAll` throwing inside a click handler and the whole
 * calendar going quiet.
 */
function cssEscape(value: string): string {
  const raw = String(value);
  const css = (window as unknown as { CSS?: { escape?: (input: string) => string } }).CSS;

  return css?.escape ? css.escape(raw) : raw.replace(/["\\\]]/g, '\\$&');
}

/**
 * Every drawn copy of ONE meeting.
 *
 * ⚠️ BUILT PER SHAPE, AND THIS IS NOT FUSSINESS. `CHIPS + '[data-event-id="x"]'`
 * reads as one selector and is two: a comma-separated list binds the extra
 * attribute to the LAST branch only, so the calendar's chips would have matched
 * on the bare `[data-event-id]` and every meeting on the grid would have been
 * repainted by a press on one "Today" row — a failure that looks like a
 * rendering glitch and is a selector.
 */
export function chipsFor(id: string): string {
  const escaped = cssEscape(id);

  return SHAPES.map((shape) => `${shape}[data-event-id="${escaped}"]`).join(', ');
}

/**
 * A URL this product is willing to put in an `href`.
 *
 * ⚠️ CHECKED AGAIN, THOUGH THE SERVER ALREADY CHECKED IT. The stored value went
 * through `GoogleEventNormaliser`, which refuses anything that is not https
 * with a real host — but the value arrives here over a fetch, and the one place
 * a third party's string becomes an attribute is worth two cheap comparisons.
 * `javascript:` is the obvious one; a bare `//evil.example` is the one that
 * gets forgotten, and it fails this test because it has no scheme.
 *
 * @returns the URL, or `''` — which every caller reads as "no link".
 */
export function safeUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';

  return value.slice(0, 8).toLowerCase() === 'https://' ? value : '';
}

/**
 * Draw every chip for one meeting faint, or bright again.
 *
 * ⚠️ EVERY CHIP, NOT THE ONE THAT WAS PRESSED. A meeting spanning three days is
 * drawn once per week row it crosses, My Tasks can hold a grid and an agenda at
 * once, and Home draws the same meeting again as a "Today" row — repainting
 * only the pressed element leaves one meeting at two opacities on one screen.
 *
 * ⚠️ AND NOTHING HERE REMOVES A NODE. Hiding is not removing: a meeting the
 * reader has quietened stays exactly where it was, because the hour is still
 * spoken for and a calendar that dropped the chip would answer "am I free on
 * Tuesday?" with a lie.
 */
export function paint(id: string, hidden: boolean): void {
  document.querySelectorAll<HTMLElement>(chipsFor(id)).forEach((chip) => {
    chip.classList.toggle(HIDDEN_CLASS, hidden);

    if (hidden) {
      chip.setAttribute('data-event-hidden', '1');
    } else {
      chip.removeAttribute('data-event-hidden');
    }
  });
}

/** See this file's own docblock on why there is no `alert` left under this. */
export function warnEventDetail(message: string): void {
  showFlash(message, 'danger', undefined, { position: 'bottom-center', durationMs: 5000 });
}

/**
 * Tell the server, then repaint.
 *
 * ⚠️ THE STATE ASKED FOR, NOT A TOGGLE — the endpoint takes the same view
 * (`GoogleCalendarController::hideEvent()`'s own comment). Two panels open on
 * one meeting, or a double press on a slow connection, both end where the
 * reader last said rather than wherever the parity landed.
 *
 * ⚠️ AND THE PAINT WAITS FOR THE ANSWER. An optimistic repaint would show a
 * meeting faded that is still shouting on every other device the reader owns,
 * and this write is one indexed row — there is nothing to be optimistic about.
 *
 * @returns where the meeting ended up.
 */
export function setHidden(id: string, hidden: boolean): Promise<boolean> {
  if (!id) {
    return Promise.resolve(false);
  }

  return fetch(HIDE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ id, hidden: !!hidden }),
  })
    .then((response) =>
      response.json().then((parsed: { success?: boolean; hidden?: boolean; error?: string }) => {
        if (!response.ok || !parsed.success) {
          throw new Error(parsed.error || t('save_failed'));
        }

        paint(id, !!parsed.hidden);

        return !!parsed.hidden;
      })
    )
    .catch((error: unknown) => {
      warnEventDetail(error instanceof Error && error.message ? error.message : t('save_failed'));

      return !!hidden;
    });
}

/** What `/account/google-calendar/event` answers with, as `GoogleEventDetail::for()` builds it. */
export interface EventDetailPayload {
  id?: string;
  title?: string;
  calendar?: string;
  when?: string;
  all_day?: boolean;
  location?: string | null;
  organizer?: string | null;
  description?: string | null;
  conference_url?: string | null;
  attendee_count?: number;
  attendees?: Array<{ name?: string; email?: string; status?: string; self?: boolean; optional?: boolean }>;
  attachments?: Array<{ url?: string; title?: string }>;
  url?: string | null;
  hidden?: boolean;
}

/** `GET /account/google-calendar/event?id=…`, reduced to the meeting or a throw. */
export function fetchEvent(id: string): Promise<EventDetailPayload> {
  return fetch(`${READ}?id=${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } }).then((response) =>
    response.json().then((parsed: { success?: boolean; event?: EventDetailPayload; error?: string }) => {
      if (!response.ok || !parsed.success) {
        throw new Error(parsed.error || t('event_load_failed'));
      }

      return parsed.event ?? {};
    })
  );
}

let showing: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Open the panel on one meeting — Google's own event id, off the chip.
 *
 * ⚠️ `showing === id` IS REFUSED RATHER THAN RE-OPENED, `event-detail.js:576`'s
 * own guard: a second press on the chip already on screen must not throw the
 * loaded meeting away and start the fetch again.
 */
export function openEvent(id: string): void {
  if (!id || showing === id) return;

  showing = id;
  notify();
}

/** The ✕, the backdrop, Escape and an Inertia navigation all end here. */
export function closeEvent(): void {
  if (showing === null) return;

  showing = null;
  notify();
}

/** The meeting the panel is open on, or `null` while it is shut. */
export function readShowingEvent(): string | null {
  return showing;
}

/** For `EventDetailDialogHost`'s `useSyncExternalStore`. */
export function subscribeEventDetail(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to nothing open, with nobody notified of anything they missed. */
export function forgetEventDetail(): void {
  showing = null;
}

/**
 * `window.TasksEventDetail` — the WRITE half, published HERE, at MODULE SCOPE,
 * the instant this file is imported. See this file's own top docblock for why
 * `open` is deliberately absent from it.
 *
 * ⚠️ MERGED ONTO WHATEVER IS ALREADY THERE, `event-detail.js:107`'s own
 * `window.TasksEventDetail || {}`. The host assigns `open` onto this same
 * object when it mounts, and a bare replacement here would drop it on any
 * re-import.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. SSR (`resources/js/ssr.tsx`)
 * and plain module evaluation under `vitest`/`node` have no `window` at all;
 * unlike an effect, which simply never runs in either place, a bare top-level
 * assignment would throw at IMPORT time and take the whole render down with it.
 * `confirmStore.ts:160-162` is the exact pattern this copies.
 */
export interface TasksEventDetailShim {
  HIDDEN_CLASS: string;
  SHAPES: readonly string[];
  chipsFor: typeof chipsFor;
  safeUrl: typeof safeUrl;
  paint: typeof paint;
  setHidden: typeof setHidden;
  open?: (id: string) => void;
}

if (typeof window !== 'undefined') {
  const holder = window as unknown as { TasksEventDetail?: Partial<TasksEventDetailShim> };
  const panel = holder.TasksEventDetail ?? {};

  panel.HIDDEN_CLASS = HIDDEN_CLASS;
  panel.SHAPES = SHAPES;
  panel.chipsFor = chipsFor;
  panel.safeUrl = safeUrl;
  panel.paint = paint;
  panel.setHidden = setHidden;

  holder.TasksEventDetail = panel;
}
