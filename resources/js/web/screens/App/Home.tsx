import { usePage } from '@inertiajs/react';
import type { ChromeProps } from '../../chrome/types';
import { useSpaceVisits, forgetWebSpaceVisits } from '../../chrome/spaceVisits';
import { RecentSpaceMenu } from '../../chrome/RecentSpaceMenu';
import { recentSpaces } from '@piju/core/view/spaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { locale as navigationLocale } from '../../../lang/store.js';
/**
 * Home — the container half, and the file that makes `GET /` render at all.
 *
 * `HomeView` (Tier A) draws the whole day sheet: masthead, setup strip, Needs
 * you with its one late bar beside the Today card, Coming up, Waiting on others
 * and New for you, Your spaces and the foot cards; the card bodies are reached
 * through `web/app/home/registry.ts`'s glob and handed in as `renderCard`.
 * `App\Services\HomeScreen::for()` has already built every sentence, date,
 * number, href and share this page draws, so this file moves no data of its own.
 * What is left is exactly what a Tier A view cannot own: Inertia, `localStorage`,
 * the task drawer's place, the booking drag, five writes and two dialogs.
 *
 * ⚠️ EVERY RE-ASK IS `router.visit(window.location.href, { only, preserveState,
 * preserveScroll, preserveUrl })` AND NEVER `router.reload()`. `reload()` forces
 * `async: true`, is uninterruptible, and its `shouldSetPage()` ignores the
 * query string — which this page carries (`?workspace=`), so a reload landing
 * while a second visit was in flight could paint another workspace's answer
 * over this one. §11 of the props contract, and page 5's contract pinned the
 * shape.
 *
 * ⚠️ `layout` IS IN EVERY `only:` LIST THAT CAN EMPTY A CARD, and that is not
 * housekeeping. The approvals card is the one card allowed to draw nothing at
 * all, and "nothing to say today" is now `layout.stacks[i][j].kind === 'place'`
 * — derived on the server, because a React card handed an empty list has no way
 * to know whether it is that card. Leave `layout` out of the live re-ask or the
 * overdue shift and React draws an empty approvals card where Blade drew a
 * hidden marker, and the reader's own position for it is lost on the next save.
 *
 * ⚠️ THE ARRANGEMENT WRITE DOES NOT ROLL BACK ON A REFUSAL, DELIBERATELY.
 * `HomeController::arrange()` swallows its own failed write, and `home-arrange.js`
 * gave the reason for not undoing: "undoing it over a network blip would be the
 * worse failure" — the reader would watch the section come back on its own.
 * `write.ts`'s `{refused}` is therefore ignored for `/preferences/home` and for
 * no other write on this page. There is no drag arrangement any more: the only
 * writes are hide and restore, and the quick-link bar is gone.
 *
 * ⚠️ AND EACH BODY IS BUILT AT CALL TIME, NOT INSIDE THE QUEUED CALLBACK —
 * `home-arrange.js:189-193`'s own rule. Writes are serialised per endpoint
 * (last-write-wins BY ARRIVAL is what `updateOrInsert` means, so the earlier
 * request landing second overwrites the later state); reading the arrangement
 * inside the queued callback would send whatever the page looked like after the
 * NEXT drag, and the first change would never be recorded at all.
 *
 * ⚠️ FOUR BRIDGES ARE NOT WIRED, AND EACH IS A DOCUMENTED NO-OP RATHER THAN AN
 * INVENTED MECHANISM: the tick (`web/completeToggle.ts` has no `toggle()` door and
 * a Tier A tick is a `<div>` that emits no `change`), a meeting row's panel
 * (`event-detail.js` is not loaded on an Inertia page at all and its
 * `chipsFor()` is class-gated), a note row's post-it (`note-postit.js` is
 * neither loaded nor bridged and its `click` delegate cannot hear a
 * `Pressable`), and the ⋯ on a time block or a meeting (the agenda's own menus,
 * which no `window.Tasks*` seam exposes). Each leaves the page correct and one
 * behaviour short — the shape batch 8s used for `putCursorOn` before 8i shipped
 * its door — and all four are in this batch's report. What is NOT a no-op is
 * everything the sibling hosts own: the date cell and its panel are batch 8m's
 * `DateCellHost`/`SchedulePickerHost`, and the run cluster — the ticked face,
 * the swap question and all three writes — is batch 8n's `RunHost`. This file
 * supplies them and re-implements neither.
 *
 * ⚠️ AND THE FIRST OF THOSE FOUR HAS NOT BEEN TRUE SINCE 2026-09-07 — SAID HERE
 * RATHER THAN QUIETLY MENDED, because the paragraph above is the record of a
 * decision and the correction is a second fact, not an edit to the first. The
 * tick's door landed: the module publishes `toggle(node, done)`, and
 * `onComplete` below calls it through `loadComplete()` + `toggleComplete()` —
 * see its own header, which says WIRED in as many words. The sentence was
 * already false before the `complete-toggle.js` → `web/completeToggle.ts` port
 * repointed the name in it. Three bridges, not four.
 */

import { prefersReducedMotion } from '@piju/ui/reducedMotion';
import { router } from '@inertiajs/react';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { HomeView, type HomeCard, type HomeLayoutShape, type HomeStackEntry, type DueSoonShape, type NeedsYouShape } from '@piju/ui/components/app/HomeView';
import type { ComingUpShape } from '@piju/ui/components/app/home/ComingUp';
import type { HomeBoardsShape } from '@piju/ui/components/app/home/BoardsStrip';
import type { CustomisePanelShape } from '@piju/ui/components/app/home/CustomisePanel';
import { AppBarPage } from '../../chrome/AppBarPage';
import { openEvent } from '../../chrome/eventDetailStore';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { HomeArrange } from '../../app/home/HomeArrange';
import { ShiftDialog, type ShiftShape } from '../../app/home/ShiftDialog';
import { StaleReviewHost } from '../../app/home/StaleReviewHost';
import { armBookDrag, bookLength, bookNextSlot } from '../../app/home/bookDrag';
import { glanceLines, minutesIn, useMinuteNow } from '../../app/home/glance';
import { armRowSwipe } from '../../app/home/rowSwipe';
import { timelineRows, type GlanceRow } from '@piju/core/view/todayGlance';
import { PlanAtHost } from '../../app/plan/PlanAtHost';
import { PlanWeekHost, type PlanWeekCloseWords, type PlanWeekOpenWords } from '../../app/plan/PlanWeekHost';
import { openPlanWeekOpen, usePlanWeekOpen } from '../../app/plan/usePlanWeekOpen';
import { usePriorityTick } from '../../app/plan/usePriorityTick';
import type { DayFocusData, DayFocusWords } from '@piju/ui/components/app/home/HomeIntentions';
import { closePlanAt, openPlanAt } from '../../app/plan/usePlanAtOpen';
import { clockLabel } from '@piju/core/when/format';
import { daysBetween } from '@piju/core/when/day';
import { PinnedBand } from '@piju/ui/components/app/home/PinnedBand';
import type { GettingStartedShape } from '@piju/ui/components/app/home/GettingStarted';
import type { StaleReviewLabels } from '@piju/ui/components/app/home/StaleReview';
import { TodayExtrasContext, cardFor, type TodayExtras } from '../../app/home/registry';
import { RunHost, type RunHostParts } from '../../app/run/RunHost';
import { DateCellHost } from '../../app/schedule/DateCellHost';
import { SchedulePickerHost } from '../../app/schedule/SchedulePickerHost';
import { loadComplete } from '../../complete';
import { chosen, rememberTab, storedTab } from '../../app/home/tabs';
import { offer as offerUndo, offerUndoComplete } from '../../undo';
import type { SchedulePickerChrome } from '../../../ui/app/schedule/SchedulePicker';
import { DATE_CLEAR, DATE_EMPTY, DATE_PLUS, SCHEDULE_GLYPHS } from '../../app/schedule/glyphs';
import type { DateCellValue } from '@piju/ui/components/app/schedule/DateCell';
import type { HomeTaskRowShape } from '@piju/ui/components/app/HomeView';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';
import { hideCard, namesOf, restoreCard } from '../../app/home/arrangement';
import { readFolded, remember } from '../../app/home/fold';
import { useLive } from '../../app/home/useLive';
import type { DayMastheadShape } from '../../app/home/urgency';
import { closeDrawer, confirmThen, filePreview, flash, openBlockRowMenu, openDrawer, openEventRowMenu, openNoteMenu, openRowMenu, putCursorOn, toggleComplete } from '../../seams';
import { loadRowCursor } from '../../rowCursor';
import { useFlash } from '../../system/useFlash';
import { t, tChoice } from '../../t';
import { post } from '../../write';

/** `HomeScreen::labels()` — the words every row and every card share, said once for the page. */
interface HomeLabels {
  rowMenu: string;
  markComplete: string;
  customise: string;
  customiseDone: string;
  seeAll: string;
  quiet: string;
  /** "Task completed." / "Undo" — `web/undo.ts`'s two words. */
  doneUndoNote: string;
  doneUndo: string;
  timeBlockDone: string;
  repeat: string;
  due: string;
  clearDate: string;
  runStart: string;
  runStop: string;
  runDiscard: string;
  runPresence: string;
  /** Customise's "Swipe rows on a phone". */
  swipes: string;
  /** The day sheet's section words. */
  lateShow: string;
  lateHide: string;
  dayNone: string;
  newForYou: string;
  yourSpaces: string;
  yourSpacesAll: string;
  spaceOpen: string;
  spaceLate: string;
  spaceDone: string;
  /** `PlanAtHost`'s two words, for the row menu's "Book a time…". */
  planAt: { go: string; cancel: string };
  review: StaleReviewLabels;
}

interface Props extends AppScreenProps {
  /** `TaskPreferences` `home_swipes`; absent reads as on. */
  swipes?: boolean;
  reader?: { region?: { clock?: '24h' | '12h' } } | null;
  masthead: DayMastheadShape;
  gettingStarted: GettingStartedShape | null;
  /**
   * `HomeScreen::intentions()` — today's top priority and this week's lines, every sentence finished.
   * `today.task.tenantId` is the server's and unused here.
   */
  intentions: DayFocusData & { today: { day: string }; week: { monday: string }; words: DayFocusWords; max: number };
  /** `HomeScreen::for()['weekWords']` — the week editor's own chrome, for the lazily mounted `PlanWeekHost`. */
  weekWords: { open: PlanWeekOpenWords; close: PlanWeekCloseWords; titleMax: number; noteMax: number };
  boards: HomeBoardsShape | null;
  /** `HomeScreen::pinned()` — the reader's pins, at most five, or null. */
  pinned?: { heading: string; rows: Array<HomeTaskRowShape & { dueYmd: string | null }>; total: number; more: { href: string; label: string } | null } | null;
  needsYou: NeedsYouShape;
  dueSoon: DueSoonShape;
  /** `HomeScreen::comingUp()` — the seven days after today and the soonest task of them. */
  comingUp: ComingUpShape;
  /** Open, late and done this week for the RECENT space tiles, by space id; the slot spaces' cards carry their own. */
  spaceFigures: Record<string, { open: number; late: number; done: number }>;
  customise: CustomisePanelShape;
  layout: HomeLayoutShape;
  cards: Record<string, HomeCard>;
  shift: ShiftShape | null;
  lensNote: { text: string; clear: { label: string; href: string } } | null;
  liveSpaceIds: number[];
  labels: HomeLabels;
  /**
   * `App\Services\ScheduleChrome::for()` — the popover's 27 strings,
   * `TaskSettings::allDayHour()`, and the reader's own day.
   *
   * ⚠️ `today` IS THE SERVER'S, AND THE GAP THAT SAID SO IS CLOSED. This
   * screen used to hand `SchedulePickerHost` a day built from the browser's
   * own `new Date()`, which is a different day from `HostClock::nowFor(
   * $adminId)` for any reader whose profile timezone is not their device's
   * — and it is the profile's day that decided which of these tasks are
   * late. `/mine` needed the same bundle (work surfaces page 11, stage 2),
   * so the method became `ScheduleChrome::for()` and gained the one field.
   *
   * ⚠️ AND IT IS CLOSED EVERYWHERE NOW. `TaskController::detailPayload()`
   * hand-built the same labels for the drawer with no `today` at all, which
   * is why `TaskSurface.tsx` guessed the day from the browser; it calls
   * `ScheduleChrome::for()` with its own `$readerNow` as of the zone note —
   * a label built from the READER, which a hand-typed copy could not compute.
   * `MineScheduleChromeTest` still pins the two together string for string.
   */
  schedule: SchedulePickerChrome & { today: string };
}

/** ⚠️ `layout` IS IN BOTH OF THE LISTS THAT CAN EMPTY A CARD — see this file's docblock. */
const AFTER_CARDS = ['layout', 'cards', 'customise'];
const AFTER_SHIFT = ['masthead', 'pinned', 'needsYou', 'dueSoon', 'comingUp', 'spaceFigures', 'cards', 'shift', 'layout', 'gettingStarted', 'intentions'];

/**
 * How long a finished row is left struck through before it leaves, and how long
 * it takes to go.
 *
 * ⚠️ THE PAIR IS `app.css`'s `tasks-home-row-leave` AND THIS FILE'S HOLD, and
 * they have to agree: the reload is asked for at `HOLD + LEAVE`, so a keyframe
 * longer than `DONE_LEAVE_MS` would be cut off by React re-rendering the card.
 * The shape is `web/cheer/`'s own finish — a short beat where the row notices it
 * is leaving, then the move (`FINISH_LIFT_MS`/`FINISH_TRAVEL_MS` there).
 */
const DONE_HOLD_MS = 160;
const DONE_LEAVE_MS = 240;

/**
 * Count one card gesture. Fire-and-forget on purpose: `post()` without the
 * offline header is never queued, so a press made offline is simply not
 * counted, and nothing — a refusal, a throw — is ever shown. Never a title.
 */
function sendUsage(card: string, action: 'fold' | 'unfold' | 'open'): void {
  try {
    void Promise.resolve(post('/home/usage', { card, action }, undefined, true)).catch(() => undefined);
  } catch {
    // A counter must never break Home.
  }
}

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;


/** Minutes since midnight in the reader's 12h/24h clock (a block ending at midnight reads 00:00). */
function bookedClock(minutes: number, clock: '24h' | '12h'): string {
  const day = ((minutes % 1440) + 1440) % 1440;

  return clockLabel(`${String(Math.floor(day / 60)).padStart(2, '0')}:${String(day % 60).padStart(2, '0')}`, clock);
}

export default function Home(props: Props): React.ReactElement {
  const chrome = (usePage().props as unknown as { chrome?: ChromeProps }).chrome;
  const navigation = chrome?.spaceNavigation;
  const workspace = chrome?.rail?.lens?.workspace;
  const spaces = (navigation?.spaces ?? []).filter(space => workspace == null || space.tenantId === workspace);
  const visited = useSpaceVisits(navigation?.accountId);
  const navLabels = spaceNavigationLabels(navigationLocale());
  const forgetRecent = (keys?: string[]) => {
    if (navigation) void forgetWebSpaceVisits(navigation.accountId, keys).catch(() => flash(t('save_failed'), 'danger'));
  };
  // ⚠️ A RECENT TILE STATES `spaceFigures` WHERE THE SERVER SENT THEM; one it did not (the visit order disagreed with
  // the browser's) is the compact tile with the navigation's own open and late words, claiming no done count.
  const openedBoards = props.boards && { ...props.boards, heading: navLabels.opened, tabs: null, pinned: [],
    recentEmpty: navLabels.recentEmpty,
    recent: recentSpaces(spaces, visited).slice(0, 6).map(space => ({
      id: space.id, name: space.name, workspace: space.workspace, href: space.href ?? '',
      face: space.face ?? { kind: 'class' as const, class: 'fas fa-table-columns', emoji: null, url: null },
      accent: space.color ?? null, openText: navLabels.taskCount(space.taskCount), lateText: space.lateText ?? null, lateTitle: space.lateTitle ?? null,
      figures: props.spaceFigures[space.id],
    })),
  };
  const { title, url, flash: flashed, appShell, bodyClass, schedule, ...screen } = props;

  // See `Files.tsx`/`Spaces.tsx`: these ride through the props object
  // untouched — `inertia.blade.php` and `Shell.tsx` read them, no container
  // does.
  void appShell;
  void bodyClass;

  // ⚠️ `null`, NOT `'home'`. Naming nothing lets `chrome/lights.ts`'s path rule
  // light the rail's own pin from `url`, and its first branch is literally
  // `if (path === '/') return here === '/'` — the same call `/spaces` and
  // `/search` already make.
  useChrome(url, title, null);
  useFlash(flashed);

  /* ── the arrangement, and the bar ───────────────────────────────────── */

  /**
   * ⚠️ LOCAL STATE MIRRORED FROM PROPS, AND RE-SEEDED WHEN THE PROP CHANGES —
   * React's own "adjusting state when a prop changes" shape, done in render
   * rather than in an effect so no frame is drawn from the stale copy. A drag
   * sets these OPTIMISTICALLY (the write cannot refuse, and rolling back would
   * be the worse failure), and the next `layout`/`links` off the wire is the
   * server's answer and wins.
   */
  const [stacks, setStacks] = useState<HomeStackEntry[][]>(screen.layout.stacks);
  const [stacksFrom, setStacksFrom] = useState(screen.layout.stacks);

  if (stacksFrom !== screen.layout.stacks) {
    setStacksFrom(screen.layout.stacks);
    setStacks(screen.layout.stacks);
  }

  const customise = screen.customise;

  // ⚠️ THE PRIORITY SAVE'S ANSWER, DRAWN ONLY WHILE THE PROP IT REPLACED IS STILL THE PAGE'S — `Plan.tsx`'s `saved`/`from`.
  // Without it the field closes on the OLD sentence until a re-ask lands. Any new prop identity wins.
  const [saved, setSaved] = useState<{ from: Props['intentions']; value: Props['intentions'] } | null>(null);
  const intentions = saved !== null && saved.from === screen.intentions ? saved.value : screen.intentions;
  // The top priority's tick: Home's own completion door on its own node, drawn from that node's state (`usePriorityTick`).
  const priorityTick = usePriorityTick(intentions);

  /* ── the fold, and the reveal ───────────────────────────────────────── */

  // ⚠️ READ ONCE, IN THE INITIALISER. `readFolded()` answers `{}` where there
  // is no `window` at all, which is what makes this safe inside the SSR
  // render — `TheSsrBundleNeedsNoBrowserTest` only refuses a browser call at
  // MODULE scope, so the runtime guard is the one that matters here.
  const [folded, setFolded] = useState<Record<string, boolean>>(() => readFolded());

  // ⚠️ IN MEMORY, ON PURPOSE — §7.4. "Show the other two" is an ACT, not a
  // preference: it survives a redraw and never a reload, because a card that
  // stayed expanded across sessions would be a cap nobody set.
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const [arranging, setArranging] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [staleOpen, setStaleOpen] = useState(false);
  // The week editor's host, mounted the first time the store opens (see the mount below).
  const weekOpen = usePlanWeekOpen().open;
  const [weekHostMounted, setWeekHostMounted] = useState(false);

  if (weekOpen && !weekHostMounted) {
    setWeekHostMounted(true);
  }
  // Put away at once; the preference write follows.
  const [checklistGone, setChecklistGone] = useState(false);

  /* ── the drawer's place ─────────────────────────────────────────────── */

  /**
   * ⚠️ DEAD CODE, KEPT VERBATIM — work-surfaces page 10 stage 2 removed
   * `@include('app.partials.task-drawer')` from `inertia.blade.php`, so
   * `#tasks-drawer` no longer exists on this (or any) Inertia document. The
   * effect below now hits `if (drawer === null) return undefined;` on every
   * single run, never sets or restores the attribute, and its cleanup never
   * runs either. Left in place rather than deleted because this docblock's
   * job is to stop lying about what the code does, not to make a scope call
   * nobody has taken — see the paragraph after next.
   *
   * ⚠️ WHAT THIS USED TO BE TRUE OF, for the reader who hits this from
   * `task-place.js` or `git blame`: `task-place.js:131` (deleted in round 6,
   * 2026-09-18) read `data-drawer-place` off `#tasks-drawer` at PRESS time
   * and preferred the reader's own stored choice over it, so this was a
   * seed, not an override. Home seeded `centre` because it had no board or
   * list behind the vanilla drawer for it to sit beside; every other Blade
   * screen's markup seeds `split`. That reasoning governed the three Blade
   * pages that kept `#tasks-drawer` (`my-tasks.blade.php`, `space.blade.php`,
   * `plan.blade.php`) — none of which was this one — while `task-place.js`
   * still ran; see `web/drawer.ts`'s own docblock for where those pages and
   * that module ended up.
   *
   * ⚠️ WHAT REPLACED IT: nothing, yet. `TaskPanelHost` (mounted once by
   * `Shell.tsx`) draws the React panel as a single full-page overlay with no
   * `centre`/`split` distinction at all — see that file's own docblock. So
   * today Home's panel is neither centred nor split; it is whatever
   * `TaskPanelHost` always draws, on every screen that opens it. Whether Home
   * should get a centred variant of the React panel back is a scope decision
   * the user has not taken; this comment records the gap without settling it,
   * and the effect stays inert rather than deleted so a future decision has
   * the original code to restore or remove on purpose, not to rediscover.
   *
   * ⚠️ A LAYOUT EFFECT, AND THE PREVIOUS VALUE IS PUT BACK ON CLEANUP — true
   * of the code as written, even though neither half runs today. And a
   * *passive* cleanup would not have done, had `#tasks-drawer` still existed:
   * a leaving page's passive cleanup runs after the arriving page's layout
   * effects, which this repository has already paid for once with
   * `document.title`.
   */
  useLayoutEffect(() => {
    const drawer = document.getElementById('tasks-drawer');

    if (drawer === null) {
      return undefined;
    }

    const was = drawer.getAttribute('data-drawer-place');

    drawer.setAttribute('data-drawer-place', 'centre');

    return () => {
      if (was === null) {
        drawer.removeAttribute('data-drawer-place');
      } else {
        drawer.setAttribute('data-drawer-place', was);
      }
    };
  }, []);

  /**
   * The keyboard row cursor (↑/↓/Enter), fetched on mount — `Search.tsx`'s own
   * pattern and its reasoning: the cursor has to be live before the first
   * arrow key, not after it. Neither a write nor a `fetch`.
   */
  useEffect(() => {
    void loadRowCursor();
  }, []);

  /**
   * The lightbox, for the files card — `Files.tsx`'s own mount import, and the
   * same bargain: undefined means a plain download rather than a thrown call.
   */
  useEffect(() => {
    // No `@ts-expect-error` since Phase 8 seam #8: it is in this program now.
    void import('../../filePreview').catch(() => {});
  }, []);

  // See `Search.tsx` — a LAYOUT effect's cleanup, because a passive one runs
  // after the next screen's layout effects and would leave a fully interactive
  // panel floating over a page the reader has left.
  useLayoutEffect(() => () => closeDrawer(), []);

  /* ── asking the server again ────────────────────────────────────────── */

  /**
   * ⚠️ `router.visit`, NEVER `router.reload` — see this file's docblock.
   * `preserveUrl` is what keeps `?workspace=` on the address bar (and out of
   * the session's lens, which `RemembersWorkspaceLens` writes on any GET
   * carrying it).
   */
  const reask = (only: string[]): void => {
    router.visit(window.location.href, { only, preserveState: true, preserveScroll: true, preserveUrl: true });
  };

  useLive({ reask: () => reask(AFTER_SHIFT) });

  /* ── the writes ─────────────────────────────────────────────────────── */

  /**
   * One chain per endpoint, because two POSTs in flight can land in either
   * order and `updateOrInsert` is last-write-wins BY ARRIVAL — the earlier
   * request landing second overwrites the state after the later drag, the
   * screen shows one thing and the stored row another, and the next reload
   * silently reverts it. `home-arrange.js:153` carries this and explains it.
   */
  const cardsChain = useRef<Promise<unknown>>(Promise.resolve());

  /**
   * ⚠️ THE BODY IS ALREADY BUILT WHEN THIS IS CALLED. Every caller below
   * composes it before queueing — see this file's docblock.
   *
   * ⚠️ AND THE ANSWER IS DISCARDED. These are the two writes that do not roll
   * back on a refusal: undoing the reader's drag over a network blip would be
   * the worse failure, and the endpoints cannot refuse anyway (both services
   * swallow a failed write, because an arrangement nobody could save is a
   * preference nobody notices).
   */
  const queue = (chain: React.MutableRefObject<Promise<unknown>>, run: () => Promise<unknown>): Promise<unknown> => {
    chain.current = chain.current.then(run).catch(() => undefined);

    return chain.current;
  };

  const saveCards = (next: readonly (readonly HomeStackEntry[])[]): Promise<unknown> => {
    const body = { stacks: namesOf(next) };

    return queue(cardsChain, () => post('/preferences/home', body));
  };

  /* ── the cards ──────────────────────────────────────────────────────── */

  // ⚠️ ASSIGNED AND MENTIONS ARE ONE SECTION ON THE PAGE (New for you): the ✕ writes both names, and either chip restores both.
  const pair = (name: string): string[] => (name === 'assigned' || name === 'mentions' ? ['assigned', 'mentions'] : [name]);

  const onHideCard = (name: string): void => {
    const next = pair(name).reduce(hideCard, stacks);

    setStacks(next);

    // ⚠️ THE PAGE IS ASKED FOR AGAIN, AND IT WAITS FOR THE WRITE. Taking a
    // SPACE card off deletes its row server-side, which puts its board back
    // among the ones that can be added — so the addable list is different the
    // moment this lands, and only the server knows how. Fired alongside the
    // write, the GET can be served first and the server would still be drawing
    // the card this press removed.
    void saveCards(next).then(() => reask(AFTER_CARDS));
  };

  const onRestoreCard = (name: string): void => {
    const next = pair(name).reduce(restoreCard, stacks);

    setStacks(next);

    // ⚠️ AND THIS ONE WAITS FOR THE SAME REASON, MORE URGENTLY: served first,
    // the server still reads `-mentions` and draws the card hidden, with no
    // chip left in the panel to try again with — the card is unreachable until
    // a manual reload.
    void saveCards(next).then(() => reask(AFTER_CARDS));
  };

  const onAddBoardCard = (spaceId: number): void => {
    void queue(cardsChain, async () => {
      const result = await post('/preferences/home/space', { space_id: spaceId });

      // ⚠️ A REFUSAL IS NOT A 500 AND IT IS NOT SILENT EITHER. The board may
      // have been archived, or the reader removed from it, between the panel
      // being drawn and an entry in it being pressed; `HomeController::
      // addSpaceCard()` says so in words and answers 422.
      if (result.kind === 'refused') {
        flash(result.error ?? t('space_card_refused'), 'warning');

        return;
      }

      if (result.kind === 'ok') {
        reask(AFTER_CARDS);
      }
    });
  };

  const onResetCards = (): void => {
    // ⚠️ THE ONE PRESS ON THIS PAGE THAT PRESSING AGAIN DOES NOT UNDO — a
    // reset deletes the row that held the arrangement, so there is nothing
    // left to read the old one out of. The question's three sentences are the
    // server's (`customise.cardsReset.confirm`), never composed here.
    confirmThen({
      title: customise.cardsReset.confirm.title,
      body: customise.cardsReset.confirm.body,
      confirm: customise.cardsReset.confirm.confirm,
      icon: 'fa-rotate-left',
      onConfirm: () => {
        // ⚠️ IT QUEUES BEHIND THE SAVES, on the same chain every drag writes
        // through: a reset answered before a save in flight would be undone by
        // that save landing after the delete, restoring the arrangement the
        // reader had just thrown away with nothing on screen to say so.
        void queue(cardsChain, () => post('/preferences/home/reset', {})).then(() => reask(AFTER_CARDS));
      },
    });
  };

  /* ── the overdue shift ──────────────────────────────────────────────── */

  const onShiftGo = (start: number): void => {
    // ⚠️ SHUT FOR THE ROUND TRIP. This is the largest write the page makes and
    // a second press while the first is in flight would plan against a backlog
    // the first has already moved — sliding it forward twice.
    setShifting(true);

    void post('/items/overdue/shift', { start }).then((result) => {
      setShifting(false);

      if (result.kind !== 'ok') {
        flash(result.kind === 'refused' ? (result.error ?? t('save_failed')) : t('save_failed'), 'danger');

        return;
      }

      setShiftOpen(false);
      flash(t('shift_done', { count: Number(result.body.moved ?? 0) }), 'success');

      // ⚠️ THE WHOLE ANSWER, because thirty rows have just changed date: some
      // leave "Needs you now" for "Due soon", some leave the page, the
      // masthead's two counts move with them, and the shift dialog's own
      // preview is computed from a backlog that no longer exists.
      reask(AFTER_SHIFT);
    });
  };

  /* ── the rows ───────────────────────────────────────────────────────── */

  /**
   * Whether the press being handled right now was an unmodified primary click.
   * Written by `HomeArrange`'s capture listener, read by the two row handlers
   * below in the same dispatch — see `HomeArrangeProps.plainPress`.
   */
  const plainPress = useRef(true);

  const rowFor = (id: number): Element | null => document.querySelector(`[data-task-row][data-task-id="${id}"]`);

  const onOpenTask = (id: number): void => {
    // ⚠️ THE CURSOR FIRST, THEN THE PANEL. `web/cursor/row.ts`'s own click
    // listener cannot see a press on a `Pressable` (page 6 measured capture 1
    // / bubble 0), so this is the inverted bridge batch 8i shipped the door
    // for — and it is double-optional, so a document that has not fetched the
    // module yet simply keeps ↑/↓ and Enter working.
    const row = rowFor(id);

    if (row !== null) {
      putCursorOn(row);
    }

    void openDrawer(id);
  };

  const onOpenParent = (id: number): void => {
    void openDrawer(id);
  };

  /**
   * A mentions/assigned row's press — the in-place peek.
   *
   * ⚠️ ONLY FOR A PLAIN PRESS, because the row keeps a real `href`
   * (`/items/{id}/open`) precisely so that ⌘-click, shift-click, alt-click and
   * a script-free load still reach the task. `task-drawer.js:14550`'s
   * `peekedEventRow()` asks the same question with `plainPress(event)`;
   * `HomeArrange` is what suppresses the anchor for the presses that get here.
   */
  const onOpenEvent = (taskId: number): void => {
    if (!plainPress.current) {
      return;
    }

    void openDrawer(taskId);
  };

  const onRowMenu = (id: number): void => {
    // ⚠️ THE ROW HANDS UP AN ID AND THIS MEASURES — `Search.tsx`'s own split.
    // A Tier A row may not touch a DOM node, and `web/menu/row.ts` opens at
    // the ⋯'s own `getBoundingClientRect()`, `left` and `bottom + 4`. Those
    // numbers are the module's, not a second opinion about where a menu
    // belongs.
    // ⚠️ THREE SPELLINGS, AND THE TODAY ONE IS NOT `data-task-row`. A Today
    // task row must stay OUT of `web/cursor/row.ts`'s `ROWS` — see that
    // file's `PEERS` docblock, and `TodayRow.tsx`'s own note — so it is found
    // here by the mark it does wear. `rowFor` first, because a task drawn in
    // both places should open the menu on the list row the arrows walk.
    const row = rowFor(id)
      ?? document.querySelector(`[data-today-row][data-task-id="${id}"]`)
      ?? document.querySelector(`[data-event-row][data-task-id="${id}"]`);
    const dots = row?.querySelector('[data-row-menu]') ?? null;

    if (row === null || dots === null) {
      return;
    }

    const box = dots.getBoundingClientRect();

    openRowMenu(row, { x: box.left, y: box.bottom + 4 });
  };

  const onOpenNote = (id: number): void => {
    // ⚠️ UNWIRED, AND THE `href` IS WHAT ANSWERS. Blade opened a post-it over
    // Home so that reading four lines did not cost the reader their place;
    // `note-postit.js`'s delegated `click` listener cannot hear a press on a
    // `Pressable`, the module is not one of `loadDrawer()`'s fourteen, and
    // `web/seams.ts` (batch 8s's file, not this one) carries no door for it.
    // Inventing one here would be a plausible-looking bridge that silently did
    // nothing; leaving the anchor alone means the press navigates to
    // `/notes/{id}/open`, which is exactly the script-free fallback that row
    // has always had. Reported.
    void id;
  };

  const onNoteMenu = (id: number): void => {
    const row = document.querySelector(`[data-note-row="${id}"]`);
    const dots = row?.querySelector('[data-note-menu-open]') ?? null;

    if (row === null || dots === null) {
      return;
    }

    const box = dots.getBoundingClientRect();

    openNoteMenu(row, box.left, box.bottom + 4);
  };

  const onOpenFile = (id: number): void => {
    if (!plainPress.current) {
      return;
    }

    const row = document.querySelector(`[data-file-row][data-file-id="${id}"]`);

    // ⚠️ NO PREVIEW KIND IS NO LIGHTBOX, AND THE ANCHOR IS ALREADY RIGHT.
    // `HomeArrange` suppresses the navigation only where `data-file-kind` is
    // present, so a plain attachment falls through to its own `href` — the
    // download the server built.
    if (row === null || !row.hasAttribute('data-file-kind')) {
      return;
    }

    filePreview()?.showRow?.(row);
  };

  /**
   * A task's tick — WIRED, through `web/completeToggle.ts`'s own door.
   *
   * ⚠️ THE WRITE IS NOT HERE AND MUST NOT BE. `web/completeToggle.ts` holds the
   * blocked-task question, the optimistic strike-through, the parent-count
   * refresh, the flash, the offline outbox and the refusal that puts the tick
   * back — re-posting `/items/{id}/complete` from this file would duplicate all
   * of it and put the outbox and the count arithmetic in two places. The module
   * gained an exported `toggle(node, done)` instead (2026-09-07), the same
   * inversion `putCursorOn` and `openRowMenu` already are.
   *
   * ⚠️ THE NODE, NOT THE ID, IS WHAT THE DOOR WANTS. `flip()` reads the
   * control's `data-complete`, walks up to the row with `closest()` for the
   * strike-through and the parent count, and writes the tick back on a refusal.
   * The Tier A control carries `data-complete` already (`HomeTaskRow.tsx`), so
   * the row is found by that mark rather than by a class the screen has none
   * of.
   *
   * ⚠️ `done` IS THE STATE BEING ASKED FOR. A real checkbox is already flipped
   * by the browser when `change` fires; nothing flips a `<div>`, so the state
   * asked for is the opposite of the one drawn.
   */
  const onComplete = (id: number): void => {
    // ⚠️ NOT THE PRIORITY ROW'S TICK. It sits above Needs you and carries a `data-complete` too, so a bare query
    // would land a Needs-you tick on that node (`usePriorityTick` is its own door).
    const node = document.querySelector(`[data-complete="${id}"]:not([data-priority-tick])`);

    if (node === null) {
      return;
    }

    void loadComplete().then(() => {
      toggleComplete(node, node.getAttribute('aria-checked') !== 'true');
    });
  };

  /**
   * Save the sentence: `{title}` keeps the stored link, Unlink sends `{title, task_id: null}`. The answer IS the
   * block's props, so it is drawn at once (`saved`) and there is no re-ask; a refusal's sentence goes back to the field.
   */
  const onSavePriority = async (title: string, unlink: boolean): Promise<string | null> => {
    const answer = await post('/plan/priority', unlink ? { title, task_id: null } : { title });

    if (answer.kind === 'ok') {
      const next = (answer.body as { intentions?: Props['intentions'] } | null)?.intentions;

      if (next === undefined) {
        reask(['intentions']);
      } else {
        setSaved({ from: screen.intentions, value: next });
      }

      return null;
    }

    return answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed');
  };

  /**
   * A tick that reached the server changes more than its own row — the card's
   * badge, the masthead's two counts, and on a repeating task a successor that
   * did not exist a moment ago. None of that is patchable from inside
   * `web/completeToggle.ts` on a screen React owns, so the module announces the
   * fact and this asks the server for the parts that moved.
   *
   * ⚠️ NOT FOR A QUEUED WRITE. Offline, nothing reached the server, so a reload
   * would answer with the state before the tick and undraw it. The optimistic
   * DOM the module wrote stands until `web/offline/offline.ts` drains the queue.
   */
  useEffect(() => {
    const timers: number[] = [];

    function onCompleted(event: Event): void {
      const detail = (
        event as CustomEvent<{
          queued?: boolean;
          id?: string;
          done?: boolean;
          repeats?: boolean;
          openSubtaskIds?: Array<number | string>;
        }>
      ).detail;

      if (detail?.queued === true) {
        return;
      }

      // ⚠️ CLAIMED, WHICH IS WHAT STOPS THE FULL RELOAD. A repeating task's
      // successor is markup only the server can draw, so `web/completeToggle.ts`
      // falls back to `window.location.reload()` for it — right for a Blade
      // page, and on this screen the worst possible answer: the whole document
      // goes, the reader's scroll with it, and the successor arrives reading
      // word-for-word like the row they just ticked, so the tick looks like it
      // did nothing. Preventing the default is this screen promising to ask for
      // the changed props itself, in place, which it does below.
      event.preventDefault();

      const ask = (): void => {
        router.visit(window.location.href, {
          only: AFTER_SHIFT,
          preserveState: true,
          preserveScroll: true,
          preserveUrl: true,
          // ⚠️ THE CLASSES ARE SWEPT OFF AFTERWARDS BECAUSE REACT MAY REUSE THE
          // NODE. `is-done`/`is-saved` are `web/completeToggle.ts`'s and
          // `is-leaving` is this file's; all three are written with
          // `classList`, which React knows nothing about. If reconciliation
          // hands the same DOM element to the next task in the list, that task
          // inherits a strike-through and a faded, half-left row it has no
          // business wearing. Cheap — a dozen rows — and it runs once the new
          // props have been applied.
          onFinish: () => {
            document
              .querySelectorAll('[data-task-row].is-leaving, [data-task-row].is-done, [data-task-row].is-saved')
              .forEach((node) => node.classList.remove('is-leaving', 'is-done', 'is-saved'));
          },
        });
      };

      const row =
        detail?.id === undefined
          ? null
          : document.querySelector(`[data-task-row][data-task-id="${detail.id}"]`);

      // ⚠️ THE UNDO IS OFFERED FOR A COMPLETE, AND THE SAME RULE EVERYWHERE (below): not while sub-tasks are left open,
      // whose own toast is already up.
      const offerUndoOfThis = (): void => {
        if (detail?.id !== undefined && !(detail.openSubtaskIds && detail.openSubtaskIds.length > 0)) {
          offerUndoComplete(
            detail.id,
            { note: screen.labels.doneUndoNote, press: screen.labels.doneUndo },
            ask
          );
        }
      };

      // Reopening a task does not take the row away — the card it belongs to
      // simply gains one back — so there is nothing to play out.
      // Less motion (the account's switch or the OS): the row goes at once — the animation is decoration, the finished task is information.
      if (row === null || detail?.done !== true || prefersReducedMotion()) {
        ask();

        // ⚠️ NO ROW IS NO ANIMATION, NOT NO UNDO. The top priority's task may sit in no row on this page (another
        // workspace's, a later due date), and the tick that completed it is the only door the reader has.
        if (row === null && detail?.done === true) {
          offerUndoOfThis();
        }

        return;
      }

      // ⚠️ TWO BEATS, AND THE FIRST ONE IS NOT SLACK. `web/completeToggle.ts` has
      // just struck the row through; leaving in the same frame would draw the
      // strike and the departure at once and the reader would see neither.
      // HOLD_MS is the acknowledgement, LEAVE_MS matches the keyframes in
      // `app.css`, and the reload is asked for only once the row has gone —
      // otherwise React re-renders the card mid-animation and the row vanishes
      // on the spot, which is what this exists to stop.
      timers.push(window.setTimeout(() => row.classList.add('is-leaving'), DONE_HOLD_MS));
      timers.push(
        window.setTimeout(() => {
          ask();

          // ⚠️ AFTER THE ROW HAS GONE, NOT BESIDE THE TICK. The offer is only
          // worth making once the reader can see what it undoes — a toast
          // raised while the row was still striking through would be read as
          // being about the strike-through.
          //
          // ⚠️ AND IT IS OFFERED FOR A REPEATING TASK TOO, which it could not
          // be until the server learned to take the successor back.
          // `markComplete()` spawns the next occurrence as part of completing,
          // and `reopen()` used to clear `completed_at` and nothing else — so
          // undoing a repeat left the reopened original AND its successor, two
          // rows where the reader had one. `TaskRecurrenceService::onReopened()`
          // now removes an untouched successor and puts the rule back, so the
          // offer keeps its promise on both kinds of task.
          //
          // ⚠️ UNLESS THE PARENT LEFT SUB-TASKS OPEN. `web/completeToggle.ts`
          // has already offered its own "N sub-tasks still open" toast for
          // this same completion, and `flashStore.ts:320-334`'s flashes stack
          // rather than replace one another — a second toast here would sit
          // on top of it. Undo is still reachable by unticking the row.
          offerUndoOfThis();
        }, DONE_HOLD_MS + DONE_LEAVE_MS)
      );
    }

    document.addEventListener('tasks:task-completed', onCompleted);

    return () => {
      document.removeEventListener('tasks:task-completed', onCompleted);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  /* ── the Today card's own extras ────────────────────────────────────── */

  /**
   * The one run on the page, as the server last answered.
   *
   * ⚠️ IT RIDES ON `card.run` AND IS NOT A PAGE PROP.
   * `HomeScreen::todayPlanCard()` puts `openRun()` inside the Today card's own
   * payload, so a page with that card put away has no run to draw and nothing
   * here to hold — which is right: the presence line lives inside the card.
   */
  const today = screen.cards.today_plan as (HomeCard & { composeMinutes?: number | null; run?: OpenRun | null; rows?: Array<{ taskId: number | null; title: string }>; spans?: GlanceRow[]; window?: { start: string; end: string }; tz?: string; nowLineIndex?: number | null }) | undefined;
  const todayRun = today?.run ?? null;

  /* ── the minute tick: now-line, next row, and the glance line ──────── */

  // ⚠️ THE READER'S ZONE, NOT THE BROWSER'S — the rows' `time` is spoken in the
  // zone `HomeScreen` measured the day in, so "now" is read in it too.
  const nowMinutes = useMinuteNow(() => minutesIn(today?.tz));
  const clock = props.reader?.region?.clock ?? '24h';
  const ticked = useMemo(() => {
    if (today?.rows === undefined) return null;

    const timeline = timelineRows(today.rows as unknown as Array<GlanceRow & { next: boolean }>, nowMinutes);

    return { today: { ...today, rows: timeline.rows, nowLineIndex: timeline.nowLineIndex }, glance: today.window ? glanceLines(today.spans ?? timeline.rows, nowMinutes, today.window, clock) : null };
  }, [today, nowMinutes, clock]);
  const cards = useMemo(() => (ticked === null ? screen.cards : { ...screen.cards, today_plan: ticked.today as HomeCard }), [screen.cards, ticked]);

  /* ── swipe on a phone, and the switch that turns it off ─────────────── */

  const [swipesOn, setSwipesOn] = useState(props.swipes !== false);
  const swipeActions = useRef({ onComplete, onRowMenu });

  swipeActions.current = { onComplete, onRowMenu };

  useEffect(
    () =>
      swipesOn
        ? armRowSwipe({
            arranging: () => booking.current.arranging,
            onComplete: (id) => swipeActions.current.onComplete(id),
            onMenu: (id) => swipeActions.current.onRowMenu(id),
          })
        : undefined,
    [swipesOn]
  );

  // A press on a link inside a card is an "open" for that card.
  useEffect(() => {
    function onClick(event: MouseEvent): void {
      const target = event.target;

      if (!(target instanceof Element) || target.closest('a[href]') === null || booking.current.arranging) return;

      const card = target.closest('[data-home-fold]')?.getAttribute('data-home-fold');

      if (card) sendUsage(card, 'open');
    }

    // Capture: a react-native-web Pressable stops the click before a bubble listener hears it.
    document.addEventListener('click', onClick, true);

    return () => document.removeEventListener('click', onClick, true);
  }, []);

  /* ── booking a time ─────────────────────────────────────────────────── */

  const booking = useRef({ arranging, today: schedule.today, compose: today?.composeMinutes ?? null, clock });

  booking.current = { arranging, today: schedule.today, compose: today?.composeMinutes ?? null, clock };

  // The row menu's "Book a time…" opens the page's one PlanAt dialog through
  // this seam, installed exactly as `usePlanRowMenuSeams` does for /plan.
  useEffect(() => {
    function openAt(row: Element): void {
      const taskId = Number(row.getAttribute('data-task-id'));
      const [y, m, d] = booking.current.today.split('-').map(Number);

      if (!(taskId > 0)) {
        return;
      }

      openPlanAt({
        taskId,
        title: (row.querySelector('[data-open-task]')?.textContent ?? '').trim(),
        day: booking.current.today,
        dayLabel: new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
        wantedMinutes: bookLength(row, booking.current.compose),
      });
    }

    function closeAt(): void {
      closePlanAt();
    }

    window.TasksPlanAt = window.TasksPlanAt ?? {};
    window.TasksPlanAt.open = openAt;
    window.TasksPlanAt.close = closeAt;

    return () => {
      if (window.TasksPlanAt?.open === openAt) delete window.TasksPlanAt.open;
      if (window.TasksPlanAt?.close === closeAt) delete window.TasksPlanAt.close;
    };
  }, []);

  // A block was booked from anywhere on the page: the Today card is stale.
  useEffect(() => {
    const onBooked = (): void => reask(['cards']);

    document.addEventListener('tasks:block-created', onBooked);

    return () => document.removeEventListener('tasks:block-created', onBooked);
  }, []);

  // Mouse drag from "Needs you now" onto the Today card.
  useEffect(
    () =>
      armBookDrag({
        arranging: () => booking.current.arranging,
        composeMinutes: () => booking.current.compose,
        onDrop: (taskId, wanted) => {
          void bookNextSlot({ taskId, day: booking.current.today, wanted })
            .then((result) => {
              if (result.kind === 'refused') {
                flash(result.error ?? t('save_failed'), 'danger');

                return;
              }

              if (result.kind === 'ok') {
                offerUndo(
                  { note: t('book_booked', { from: bookedClock(result.start, booking.current.clock), to: bookedClock(result.start + result.minutes, booking.current.clock) }), press: t('move_undo') },
                  () => post(`/blocks/${result.blockId}/delete`, {}),
                  () => reask(['cards'])
                );
              }
            })
            .catch(() => flash(t('save_failed'), 'danger'));
        },
      }),
    []
  );

  /* ── the page ───────────────────────────────────────────────────────── */

  const layout = useMemo<HomeLayoutShape>(() => ({ stacks }), [stacks]);

  /**
   * The subline: today's glance while the Today card is drawn, else the server's summary.
   *
   * ⚠️ THE GLANCE LEFT THE CARD. It rode into `today_plan` through `TodayRun`'s extras and said the same sentence
   * twice once the masthead drew it; the card no longer gets it. With Today put away there is no glance at all
   * (it rides on `cards.today_plan`), which is why `masthead.agenda` (the meetings left, NOT `summary`, whose due and late halves are the
   * headline's own words said twice) is the fallback.
   */
  // ⚠️ AND ONLY WHILE THE CARD IS DRAWN: a hidden Today still sends its data, and its glance must not outlive the card.
  const todayDrawn = stacks.some((stack) => stack.some((entry) => entry.kind === 'card' && entry.card === 'today_plan'));
  const glance = !todayDrawn || ticked?.glance == null ? '' : [ticked.glance.next, ticked.glance.free].filter(Boolean).join(' · ');
  const subline = glance !== '' ? glance : (screen.masthead.agenda ?? null);
  // The headline already says "Clear for today": the panel says what that means, never the same words twice.
  const clear = screen.masthead.overdue.count + screen.masthead.today.count === 0 ? (screen.needsYou.empty ?? screen.masthead.clear ?? screen.masthead.headline) : null;

  /**
   * "Show" on the late bar and on Coming up's rows, remembered per device.
   *
   * ⚠️ `fold.ts` STORES ONLY `true`, so each name means the NON-default state: `late_open` is "the reader pressed Show",
   * and absent is collapsed. Neither calls `sendUsage` — the usage endpoint answers 422 to any name but a card's.
   */
  const toggleOpen = (name: 'late_open' | 'soon_open'): void => setFolded((was) => remember(was, name, was[name] !== true));

  /**
   * Pull one into today, with its Undo.
   *
   * ⚠️ `due_date` ALONE: the schedule route keeps the time of a task it is not told about. The undo posts the day and the
   * time the task held when the page was asked, `pull.time` null clearing the one the pull may have kept.
   */
  const onPullOne = (): void => {
    const pull = screen.comingUp.pull;

    if (pull === null) return;

    void post(`/items/${pull.taskId}/schedule`, { due_date: schedule.today })
      .then((result) => {
        if (result.kind === 'refused') {
          flash(result.error ?? t('save_failed'), 'danger');

          return;
        }

        if (result.kind === 'ok') {
          offerUndo({ note: t('move_done'), press: t('move_undo') }, () => post(`/items/${pull.taskId}/schedule`, { due_date: pull.day, due_time: pull.time }), () => reask(AFTER_SHIFT));
          reask(AFTER_SHIFT);
        }
      })
      .catch(() => flash(t('save_failed'), 'danger'));
  };

  return (
    <>
      {/* The page's name in the bar, as every other screen has it — but not an
          <h1>: DayHead's headline is the page's one heading. The date line moves
          up beside it, so the masthead opens on the headline. */}
      <AppBarPage
        title={title}
        heading={<span className="app-bar-title">{title}</span>}
        chips={
          <>
            <span>{screen.masthead.date}</span>
            {screen.masthead.done?.text ? (
              <>
                <span className="dot" aria-hidden="true" />
                <span>{screen.masthead.done.text}</span>
              </>
            ) : null}
          </>
        }
      />

      <HomeArrange plainPress={plainPress}>
        {/* ⚠️ ONE PANEL FOR THE WHOLE PAGE, NOT ONE PER ROW — the same thing
            `schedule-picker.blade.php` is in the drawer: twelve date cells
            share it, so its strings are page facts and its DOM is drawn once.
            `SchedulePickerHost` (batch 8m) owns the panel, the placement, the
            fetch of the task, the commit and the `tasks:date-changed` it
            announces afterwards — which `useLive` above hears, so nothing here
            re-asks for a date change itself. */}
        <SchedulePickerHost chrome={schedule} glyphs={SCHEDULE_GLYPHS} today={schedule.today}>
          {/* ⚠️ THE BAND ABOVE THE PAGE'S OWN LISTS, and `HomeView` is not this file's:
              `pinned` is the server's finished rows (five at most, already out of the
              lists below), and the countdown is stated here from the reader's own day
              (`schedule.today`), the same `daysBetween` the Mine list uses. The server
              caps at five and says where the rest are: that is the band's `more`. */}
          {/* ⚠️ THE RUN CLUSTER IS BATCH 8n's HOST, NOT A SECOND COPY OF IT.
              `RunHost` owns the one run on the page, the ticked face, the swap
              question, the runaway refusal and all three writes — every rule
              `runChip.ts` states, written once. This screen supplies the
              server's reading and turns the parts it hands back into the Today
              card's own props; it posts none of the three itself.

              ⚠️ AND `parts.presence` IS DELIBERATELY NOT RENDERED. `today_plan.tsx`
              draws its own `<RunPresence>` from `card.run`, always mounted at the
              same place in the tree (`run-presence.blade.php`'s own rule), so
              rendering the host's would put a second line on the page. What the
              card needs from the host is the FACE and the three presses, and
              `TodayRun` below is what carries them there. */}
          <RunHost
            run={todayRun}
            labels={{
              runStop: screen.labels.runStop,
              runDiscard: screen.labels.runDiscard,
              runPresence: screen.labels.runPresence,
              // ⚠️ `t()`, NOT `screen.labels` — the four labels above are
              // composed server-side (`HomeScreen::labels()`'s own
              // `__('app.run_stop')` etc, "sent as finished sentences…
              // rather than read from the `js` group in the browser"), and
              // adding a controller round trip for two more strings is out
              // of this change's own scope (client-only). `run_pause`/
              // `run_resume` are duplicated into the `js` group for exactly
              // this reason — the same duplication `run_start`/`run_stop`/
              // `run_discard` already carry, read through `t()` everywhere
              // but Home. Unused here regardless: this host's OWN
              // `<RunPresence>` is discarded (see this file's own comment
              // below, "`parts.presence` IS DELIBERATELY NOT RENDERED"),
              // required only to satisfy `RunPresenceLabels`' shape.
              runPause: t('run_pause'),
              runResume: t('run_resume'),
            }}
            icon={icon}
          >
            {(parts) => (
              <TodayRun parts={parts} server={todayRun} labels={screen.labels} rows={today?.rows ?? []} onOutOfStep={() => reask(['cards'])}>
                <HomeView
                  lensNote={screen.lensNote}
                  boards={openedBoards}
                  recentActions={{ clearRecentLabel: navLabels.clearRecent, onClearRecent: () => forgetRecent(),
                    renderRecentBoard: (board, tile) => <RecentSpaceMenu label={navLabels.hideRecent!} onHide={() => {
                      const space = spaces.find(space => space.id === board.id);
                      if (space) forgetRecent([space.key]);
                    }}>{tile}</RecentSpaceMenu>,
                  }}
                  dayHead={{ date: null, headline: screen.masthead.headline, subline }}
                  actions={<MastActions masthead={screen.masthead} />}
                  pinned={screen.pinned == null ? undefined : (
                    // ⚠️ THE BAND ABOVE NEEDS YOU: `pinned` is the server's finished rows (five at most, already out of the lists
                    // below), the countdown is stated from the reader's own day (`schedule.today`), and `more` is where the rest are.
                    <PinnedBand
                      heading={screen.pinned.heading}
                      rows={screen.pinned.rows.map(({ dueYmd, ...task }) => ({
                        task,
                        days: dueYmd === null ? null : daysBetween(schedule.today, dueYmd),
                        dueTitle: dueYmd ?? undefined,
                      }))}
                      countdown={{ left: (days) => tChoice('days_left', days), today: t('due_today_left'), late: (days) => tChoice('days_late_left', days) }}
                      more={screen.pinned.more === null ? undefined : { label: screen.pinned.more.label, onPress: () => router.visit(screen.pinned!.more!.href) }}
                      menuLabel={screen.labels.rowMenu}
                      markCompleteLabel={screen.labels.markComplete}
                      icon={icon}
                      onOpenTask={onOpenTask}
                      onOpenParent={onOpenParent}
                      onRowMenu={onRowMenu}
                      onComplete={onComplete}
                      testID="home-pinned"
                    />
                  )}
                  needsYou={screen.needsYou}
                  clear={clear}
                  comingUp={screen.comingUp}
                  words={{
                    lateShow: screen.labels.lateShow, lateHide: screen.labels.lateHide, dayNone: screen.labels.dayNone, newForYou: screen.labels.newForYou,
                    yourSpaces: screen.labels.yourSpaces, yourSpacesAll: screen.labels.yourSpacesAll, seeAll: screen.labels.seeAll,
                    spaceFigures: { open: screen.labels.spaceOpen, late: screen.labels.spaceLate, done: screen.labels.spaceDone },
                  }}
                  lateOpen={folded.late_open === true}
                  onToggleLate={() => toggleOpen('late_open')}
                  soonOpen={folded.soon_open === true}
                  onToggleSoon={() => toggleOpen('soon_open')}
                  onPullOne={onPullOne}
                  canHideSpaces
                  intentions={{
                    data: priorityTick.data,
                    words: intentions.words,
                    max: intentions.max,
                    editable: true,
                    icon,
                    onOpenWeek: () => openPlanWeekOpen(intentions.week.monday),
                    onSavePriority,
                    onTick: priorityTick.onTick,
                  }}
                  gettingStarted={checklistGone ? null : screen.gettingStarted}
                  onDismissGettingStarted={() => {
                    setChecklistGone(true);
                    void post('/preferences/home/checklist', {});
                  }}
                  onReview={() => setStaleOpen(true)}
                  dueSoon={screen.dueSoon}
                  customise={customise}
                  layout={layout}
                  cards={cards}
                  customiseLabel={screen.labels.customise}
                  customiseDoneLabel={screen.labels.customiseDone}
                  quietLabel={screen.labels.quiet}
                  rowMenuLabel={screen.labels.rowMenu}
                  markCompleteLabel={screen.labels.markComplete}
                  folded={folded}
                  revealed={revealed}
                  arranging={arranging}
                  icon={icon}
                  renderCard={(name, cardProps) => {
                    const Card = cardFor(name);

                    // ⚠️ THE MASTHEAD'S "Plan my day" IS THE TODAY CARD'S FOOTER DOOR: said once, not twice.
                    return Card === null ? null : <Card {...cardProps} {...(name === 'today_plan' ? { ctaInMasthead: true } : {})} />;
                  }}
                  onClearLens={() => router.visit(screen.lensNote?.clear.href ?? url, { preserveScroll: true })}
                  onOpenTask={onOpenTask}
                  onOpenParent={onOpenParent}
                  onRowMenu={onRowMenu}
                  onComplete={onComplete}
                  /*
                    ⚠️ THE REMEMBERED TAB, WHICH THE FLIP HAD DROPPED. Blade's
                    `home-boards.js` keeps each strip's answer in
                    `localStorage`; the port held it in Tier A `useState` alone,
                    so a reader who works out of pinned boards said so on every
                    single visit. `tabs.ts` was written for this and had nothing
                    to plug into — it is why `EveryViteEntryExistsTest` was red.

                    ⚠️ `chosen()` VALIDATES, it does not trust: a stored
                    `pinned` on a page whose pins have all gone falls back to
                    the leading tab rather than opening an empty strip.
                  */
                  initialTab={(section) =>
                    chosen(storedTab(section), section === '' ? ['recent', 'pinned'] : section === 'notes' ? ['latest', 'pinned'] : ['assigned', 'forYou', 'added'])
                  }
                  onTabChange={(section, name) => rememberTab(section, name)}
                  onOpenEvent={onOpenEvent}
                  onOpenNote={onOpenNote}
                  onOpenFile={onOpenFile}
                  onShift={() => setShiftOpen(true)}
                  onToggleFold={(name) => {
                    sendUsage(name, folded[name] === true ? 'unfold' : 'fold');
                    setFolded((was) => remember(was, name, was[name] !== true));
                  }}
                  onReveal={(name) => setRevealed((was) => ({ ...was, [name]: true }))}
                  onHideCard={onHideCard}
                  onToggleArrange={() => setArranging((was) => !was)}
                  onRestoreCard={onRestoreCard}
                  onAddBoardCard={onAddBoardCard}
                  onResetCards={onResetCards}
                  swipes={{
                    label: screen.labels.swipes,
                    on: swipesOn,
                    onToggle: (on) => {
                      setSwipesOn(on);
                      void Promise.resolve(post('/preferences/home/swipes', { on })).catch(() => undefined);
                    },
                  }}
                  /*
                    ⚠️ THE DATE CELL IS THE ONE CONTROL ON EVERY ROW, AND IT IS
                    DRAWN THROUGH A HOST. `HomeTaskRow` deliberately does not import
                    `ui/app/schedule/DateCell.tsx` (batch 8b's own docblock: the
                    schedule stack runs in parallel with the frame and is never a
                    dependency of it), so a `due.kind === 'edit'` cell is whatever
                    this render prop returns — and nothing at all when it returns
                    nothing. Only `needsYou`/`dueSoon` rows are ever `'edit'`:
                    `HomeScreen::taskRows()` passes `reschedule: false` for approvals
                    and blocked, so batch 8d's two cards never reach this.

                    ⚠️ AND `canRepeat` IS THE ROW'S OWN FACT. A sub-task never
                    repeats — the service refuses it regardless, and the rule is
                    absent from the panel rather than disabled — so a row with a
                    parent may not be given one. `DateCellHost` narrows it again
                    against the fetched task, so getting it wrong here cannot offer a
                    rule the server would refuse.
                  */
                  renderDue={(task: HomeTaskRowShape) =>
                    task.due.kind === 'edit' ? (
                      <DateCellHost
                        taskId={task.id}
                        due={{ ...(task.due as DateCellValue), late: task.lateText ?? undefined }}
                        canRepeat={task.parent === null}
                        labels={{ due: screen.labels.due, clearDate: screen.labels.clearDate }}
                        emptyGlyph={DATE_EMPTY}
                        plusGlyph={DATE_PLUS}
                        clearGlyph={DATE_CLEAR}
                        testID={`home-date-${task.id}`}
                      />
                ) : null
              }
              testID="home-view"
            />
            </TodayRun>
          )}
          </RunHost>
        </SchedulePickerHost>
      </HomeArrange>

      <PlanAtHost words={screen.labels.planAt} />

      {/* ⚠️ MOUNTED ON FIRST OPEN, THEN KEPT: it preloads the cheer chunk on mount, and a plain Home visit never opens it. */}
      {weekHostMounted && (
        <PlanWeekHost
          openWords={screen.weekWords.open}
          closeWords={screen.weekWords.close}
          titleMax={screen.weekWords.titleMax}
          noteMax={screen.weekWords.noteMax}
          onSaved={() => reask(['intentions'])}
        />
      )}

      <StaleReviewHost
        open={staleOpen}
        labels={screen.labels.review}
        today={schedule.today}
        doneWords={{ note: screen.labels.doneUndoNote, press: screen.labels.doneUndo }}
        onClose={() => setStaleOpen(false)}
        onChanged={() => reask(AFTER_SHIFT)}
      />

      {screen.shift !== null && (
        <ShiftDialog shift={screen.shift} open={shiftOpen} busy={shifting} onClose={() => setShiftOpen(false)} onGo={onShiftGo} />
      )}
    </>
  );
}

/**
 * The ⋯ on a Today TIME BLOCK row.
 *
 * ⚠️ A SECOND OPENER, NOT `onRowMenu` WITH A DIFFERENT ID. Which list the press
 * gets is decided by the OPENER — `openBlockRowMenu` fills `blockItemsFor()`,
 * `openRowMenu` fills `itemsFor()` — and a block carries `data-block-id` and
 * never `data-task-id`, so the task opener would reach `stateOf()`, find no id
 * and return having drawn nothing. See `seams.ts`'s own docblock on it.
 *
 * ⚠️ THE ROW HANDS UP AN ID AND THIS MEASURES — `Home`'s own `onRowMenu` split,
 * for its reason: a Tier A row may not touch a DOM node, and `web/menu/row.ts`
 * opens at the ⋯'s own `getBoundingClientRect()`, `left` and `bottom + 4`.
 * Those numbers are the module's, not a second opinion about where a menu
 * belongs.
 *
 * ⚠️ ONE SPELLING, AND IT IS THE CARD'S OWN. A block is drawn on this page in
 * one place; `TodayRow.tsx` marks it `data-today-row` and keeps
 * `data-block-id`, which is exactly the pairing `web/menu/row.ts`'s
 * `BLOCK_TARGETS` carries for it.
 *
 * ⚠️ MODULE SCOPE, NOT A CLOSURE INSIDE `Home` — it reads nothing of this
 * page's state, only the id the row hands it, the arrangement
 * `web/app/mine/useMineRowMenu.ts` already keeps for the same two lookups. It
 * lives beside `TodayRun` because that is the only component that passes it on.
 */
function onTodayBlockMenu(blockId: number): void {
  const row = document.querySelector(`[data-today-row][data-block-id="${blockId}"]`);
  const dots = row?.querySelector('[data-row-menu]') ?? null;

  // A missing row or button returns rather than throws — the same silence
  // `openBlockMenu()` itself falls into when `blockStateOf(element).block` is
  // falsy.
  if (row === null || dots === null) {
    return;
  }

  const box = dots.getBoundingClientRect();

  openBlockRowMenu(row, { x: box.left, y: box.bottom + 4 });
}

/**
 * The ⋯ on a Today MEETING row.
 *
 * ⚠️ THE SAME THREE NOTES AS `onTodayBlockMenu` ABOVE, one identity along: a
 * meeting carries `data-event-id` and never `data-task-id`, the measurement is
 * the module's own, and the mark is the card's `data-today-row`.
 *
 * ⚠️ FOUND BY SCANNING RATHER THAN BY AN INTERPOLATED SELECTOR, AND THAT IS
 * NOT FUSSINESS. `data-event-id` is GOOGLE's id, not an integer of ours —
 * base32hex with an instance suffix today, and the day one arrives carrying a
 * `"` or a `]` an interpolated attribute selector stops being a selector and
 * becomes a `querySelector` that throws inside a press handler.
 * `web/chrome/eventDetailStore.ts` answers the same problem with its own
 * `cssEscape()`, and says the same thing about why; that helper is private to
 * that module, and comparing the attribute back is the same guarantee with
 * nothing to escape. Every other id on this page is a number and keeps its
 * template.
 */
function onTodayEventMenu(eventId: string): void {
  const row = Array.from(document.querySelectorAll('[data-today-row][data-event-id]'))
    .find((node) => node.getAttribute('data-event-id') === eventId) ?? null;
  const dots = row?.querySelector('[data-row-menu]') ?? null;

  if (row === null || dots === null) {
    return;
  }

  const box = dots.getBoundingClientRect();

  openEventRowMenu(row, { x: box.left, y: box.bottom + 4 });
}

/**
 * The Today card's own wider prop bag, filled from batch 8n's run host.
 *
 * ⚠️ A COMPONENT AND NOT AN INLINE OBJECT, BECAUSE HOOKS. `RunHost` hands its
 * parts to a render prop, and a `useMemo` cannot live inside one — so the
 * memo, and the resync effect below, live in a component of their own. Without
 * the memo the Today card would re-render on every render of the page around
 * it.
 *
 * ⚠️ AND THE SERVER HAS TO BE TOLD. `today_plan.tsx` draws its rows and its
 * presence line from `card.run` — the SERVER's reading — while `RunHost` owns
 * every change from the moment a press lands. Between a stop and the next
 * visit those two disagree: the host knows the clock has gone and the card is
 * still drawing it. `onOutOfStep` closes that by re-asking for `cards` (which
 * is where `run` rides) the moment the two readings part company, and
 * `RunHost`'s own value-keyed resync then adopts the answer. Converges in one
 * round trip and cannot loop: once the server agrees, the keys match.
 */
function TodayRun(props: {
  parts: RunHostParts;
  server: OpenRun | null;
  labels: HomeLabels;
  rows: Array<{ taskId: number | null; title: string }>;
  onOutOfStep(): void;
  children: React.ReactNode;
}): React.ReactElement {
  const { parts, server, labels, rows } = props;

  /** A run's identity is its start — one run per admin, so `startedAt` is the whole of it. */
  const held = parts.run === null ? '' : `${parts.run.taskId}@${parts.run.startedAt}`;
  const said = server === null ? '' : `${server.taskId}@${server.startedAt}`;

  const outOfStep = props.onOutOfStep;

  useEffect(() => {
    if (held !== said) {
      outOfStep();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, said]);

  const extras = useMemo<TodayExtras>(
    () => ({
      // ⚠️ THE ONE TICKED FACE FOR THE WHOLE CARD — `runClock.ts`'s own rule:
      // feed the SAME string to every chip and to the presence line, so twelve
      // clocks on one page cannot disagree by a second.
      runFace: parts.face,
      timeBlockDoneLabel: labels.timeBlockDone,
      repeatLabel: labels.repeat,
      runStartLabel: labels.runStart,
      runStopLabel: labels.runStop,
      runDiscardLabel: labels.runDiscard,
      runPresenceLabel: labels.runPresence,
      // ⚠️ `t()`, NOT `labels` — see this file's own comment on the
      // `<RunHost labels={{…}}>` call above for why these two are not
      // controller props like their four neighbours.
      runPauseLabel: t('run_pause'),
      runResumeLabel: t('run_resume'),
      // ⚠️ WIRED, AND THE PARAGRAPH THAT USED TO STAND HERE IS RETIRED RATHER
      // THAN EDITED. It said `event-detail.js` was not loaded on an Inertia
      // page and that `chipsFor(id)` named only Blade classes a Tier A row
      // cannot wear, so any bridge would be "a plausible-looking door that
      // silently did nothing". Both halves of that are gone: round 4a deleted
      // that module and `@include('app.partials.event-detail')` and put the
      // panel in the chrome on every page (`chrome/Shell.tsx`), and
      // `eventDetailStore.ts`'s `SHAPES` now carries the class-less
      // `[data-today-row]` spelling this very row wears. What is left is the
      // press itself — and it has to be THIS callback rather than the panel's
      // own `document` listener, because `react-native-web`'s `PressResponder`
      // stops a `Pressable`'s click before any bubble-phase listener (capture
      // 1 / bubble 0, measured on this row). The inverted bridge is
      // `openRowMenu`'s own shape: React owns the press and calls the store.
      // Until this line the left click and the ⋯ were both dead on a row that
      // announces `aria-haspopup="dialog"`, and only the right-click worked —
      // `onContextMenu` is the one gesture `PressResponder` lets through — so
      // on a touch device there was no route to the panel anywhere.
      //
      // ⚠️ THE STORE DIRECTLY, NOT `window.TasksEventDetail.open`.
      // `web/seams.ts` already calls `askConfirm`/`showFlash` out of
      // `chrome/*Store.ts` rather than through the shim it publishes; the
      // shim exists for `web/menu/row.ts`, which is a vanilla module and has
      // no import of its own.
      onOpenMeeting: openEvent,
      // ⚠️ AND THESE TWO HAVE THEIR DOOR NOW, AND THE PARAGRAPH THAT STOOD
      // HERE IS RETIRED RATHER THAN EDITED. It said `openBlockMenu()` and
      // `openEventMenu()` existed in `web/menu/row.ts` but were on no
      // published object, so `web/seams.ts` had nothing to wrap and this line
      // had nothing to call — true when it was written, and the reason both
      // props were `undefined` rather than wired to `openRowMenu()`, which is
      // NOT the same door with a different element (it calls `openMenu()`,
      // which reads `stateOf()` off `data-task-id`, finds none on a block or a
      // meeting row and returns having drawn nothing — a silent wrong opener,
      // worse than an absent one). Round 4a published both and seamed both;
      // `openBlockRowMenu`/`openEventRowMenu` are the two wrappers, and each
      // fills the list its own opener owns.
      //
      // ⚠️ THE ROW HANDS UP AN ID AND THIS MEASURES — `onRowMenu`'s own split,
      // three lines up, and for its reason: a Tier A row may not touch a DOM
      // node, and `web/menu/row.ts` opens at the ⋯'s own
      // `getBoundingClientRect()`, `left` and `bottom + 4`. Those numbers are
      // the module's, not a second opinion about where a menu belongs.
      //
      // ⚠️ AND WHAT IS HANDED ON IS THE ROW, NEVER THE ⋯. `blockStateOf()` and
      // `eventStateOf()` read their attributes off whatever they are given;
      // the button carries none of them.
      //
      // A task row inside the Today card is MEANT to keep its own working menu
      // through `onRowMenu`, and this paragraph used to claim it did. It did
      // not: `onRowMenu` looked only for `[data-task-row]`, and a Today row
      // wears `[data-today-row]`. It looks for both now.
      // ⚠️ THE FIRST FIX FOR THIS STAMPED `data-task-row` ON THE ROW INSTEAD,
      // AND THAT BROKE THE CURSOR. It put the row into `web/cursor/row.ts`'s
      // `ROWS`, the branch `putOn()` tries first, so the `PEERS` fork that
      // exists for exactly this card became unreachable: peeking from Today
      // lit the same task two cards away and ↑/↓ began walking the clock.
      onBlockMenu: onTodayBlockMenu,
      onEventMenu: onTodayEventMenu,
      // ⚠️ THE TITLE IS THE ROW'S OWN WORDS, CARRIED FORWARD.
      // `/items/{task}/timer/start` answers with a run and no title (see
      // `TaskController::startTimer()`), so the only honest name for the task
      // until the next server answer is the one this card already drew —
      // `runChip.ts:811-819`'s own reasoning, and the reason `parts.start`
      // takes it.
      onRunStart: (taskId: number) => parts.start(taskId, rows.find((row) => row.taskId === taskId)?.title ?? ''),
      onRunStop: (blockId: number | null) => parts.stop(blockId),
      // ⚠️ DISCARD TAKES NO BLOCK. It deletes the caller's own row and needs
      // nothing of the task or the hour it was planned in — which is also why
      // it is gated separately from the stop: a reader who lost comment rights
      // mid-run must still be able to abandon a clock they cannot settle.
      onRunDiscard: () => parts.discard(),
      // ⚠️ NO BLOCK EITHER, AND NO SEPARATE GATE — see `RunHost.tsx`'s own
      // docblock on `togglePause()`: one run per admin, no id to send, and
      // the same `canStop` permission `stopRun()` already asks for.
      onRunTogglePause: () => parts.togglePause?.(),
    }),
    [parts, labels, rows]
  );

  return <TodayExtrasContext.Provider value={extras}>{props.children}</TodayExtrasContext.Provider>;
}

/**
 * The masthead's buttons: Plan my day, "+ Add task", and the wand beside it.
 *
 * ⚠️ `data-quick-add-open` AND `data-plan-ai-open` ARE THE WHOLE WIRING, and
 * both dialogs are the shell's — each rides on every document in the product
 * and delegates from `document`. Since round 4b-ii both delegates are React's:
 * `web/chrome/QuickAddHost.tsx` answers the first (it was the foot of
 * `web/quickAdd/box.ts`, which that round deleted) and
 * `web/app/plan/PlanWithAiHost.tsx` the second. The pair is still written the
 * same way as each other, which is the point of porting the attribute contract
 * rather than rewiring this one button onto the seam.
 *
 * ⚠️ THESE ARE PLAIN DOM AND THEY ARRIVE THROUGH `HomeView`'S `actions` SLOT, NOT AS
 * TIER A `Pressable`s: a react-native-web `PressResponder` calls `stopPropagation()`
 * before it inspects `onPress`, so nothing a `Pressable` emits ever reaches `document`
 * — the reason `Mast.tsx` draws the same pair with no attribute. They sit INSIDE
 * `[data-home-scope]` now (they lived in the app bar, outside every surface), so
 * `offline/commands.ts` names both. `app-bar-add-task` stays on the primary button:
 * `app-sidebar.css` hides it while the bottom bar's own "+" exists.
 *
 * ⚠️ THE GATE IS THE SERVER'S. `masthead.quickAdd` is `null` for a reader
 * without module edit, and `aiAssist` is `null` where the workspace has no AI
 * set up — `HomeScreen::quickAdd()` asks `canEditApp()` and `aiAssistOffered()`,
 * the same two helpers `quick-add-button.blade.php` asks, and both fail closed.
 * "Plan my day" is the planner's own door and is always offered: `masthead.plan`.
 */
function MastActions({ masthead }: { masthead: DayMastheadShape }): React.ReactElement {
  const quickAdd = masthead.quickAdd;

  return (
    <>
      <a className="nl-btn nl-btn-ghost" href={masthead.plan.href}>
        <i className="fas fa-hourglass-half" aria-hidden="true" />
        {masthead.plan.label}
      </a>

      {quickAdd !== null && quickAdd.aiAssist !== null && (
        <button className="nl-btn nl-btn-ghost" type="button" data-plan-ai-open data-tip={quickAdd.aiAssist.tooltip} aria-label={quickAdd.aiAssist.label}>
          <i className={quickAdd.aiAssist.glyph} aria-hidden="true" />
          {quickAdd.aiAssist.label}
        </button>
      )}

      {quickAdd !== null && (
        // ⚠️ `data-tip`, NOT `title` — the shared driver (`resources/js/web/tooltip.ts`) reads it as plain `textContent`.
        <button className="nl-btn nl-btn-primary app-bar-add-task" type="button" data-quick-add-open data-tip={quickAdd.add.tooltip} aria-label={quickAdd.add.label}>
          <i className={quickAdd.add.glyph} aria-hidden="true" />
          {quickAdd.add.label}
        </button>
      )}
    </>
  );
}
