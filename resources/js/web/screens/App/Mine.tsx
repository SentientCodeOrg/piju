/**
 * My tasks — the container half, stage 1 of work-surfaces page 11
 * (`dev-docs/2026-09-09-pijuapp-my-tasks.md` §6), WIDENED AT STAGE 3 TO THE
 * BOARD (`dev-docs/2026-09-09-pijuapp-my-tasks.md` §6 stage 3). Ported behind
 * `config('tasks.react_mine')`, `my-tasks.blade.php:20-62`'s masthead and
 * `:189-345`'s toolbar draw above EITHER view; `App\Services\MineWire
 * ::forView($view, …)` and `App\Services\Mine\MineScreen::chrome()`/
 * `boardChrome()` already built every sentence, date, glyph and href either
 * screen draws, so this file moves no data of its own — Inertia, the
 * masthead composition, and the two callbacks a Tier A view cannot resolve
 * itself.
 *
 * ⚠️ THE SEAM TO EITHER VIEW IS ITS OWN HOST, AND THIS FILE RENDERS EXACTLY
 * ONE OF THEM, WHOLE. `resources/js/web/app/mine/ListHost.tsx` (list) and
 * `.../BoardHost.tsx` (board, stage 3, this batch's own file) each turn the
 * wire into their view's finished props and own every read of `window` their
 * page needs. This file renders `<ListHost page={props} icon={icon} />` OR
 * `<BoardHost page={props} icon={icon} />` on `props.view`, and never
 * reaches past either into a row, a column or a group.
 *
 * ⚠️ TWO SOURCES MERGED INTO ONE `Props`, DELIBERATELY NOT KEPT APART — and,
 * since stage 3, `Props` is a DISCRIMINATED UNION rather than one flat shape.
 * `MinePropsFor<'list'>`/`MinePropsFor<'board'>` (`./props.ts`, pinned by
 * `MineWirePropsContractTest`) is the DATA; `mast`/`tabs`/`notices`/
 * `lensNote`/`columns`/`schedule` are `MineScreen::chrome()`'s PAGE CHROME,
 * common to both views and merged onto the same response by
 * `MyTasksController::mine()` so that a fetch-more (stage 2) never re-sends
 * it; `emptyText`/`truncatedNote` (list) and `boardChrome` (board,
 * `MineScreen::boardChrome()` — new at stage 3, see `MineScreenChrome`'s own
 * docblock below on why `columns` stays common though a board never reads
 * it) are each view's OWN extra chrome, present on one union member and not
 * the other. All of it lands as ONE flat props object on this component
 * either way, which is why `props` is kept whole (not spread into a dozen
 * locals) and handed to whichever host as-is: it is structurally exactly
 * that host's own `page` type, so nothing here needs to reassemble it.
 *
 * ⚠️ `mast.title` IS NOT DRAWN BY THIS FILE, ON PURPOSE — see
 * `MineMast.tsx`'s own docblock. `AppBarPage`'s `title` prop (this page's own
 * `title`, from `AppScreenProps`, already used one line above for
 * `useChrome`) draws the plain `<h1>` through that component's own fallback;
 * Blade prints the identical `__('app.my_tasks')` twice too
 * (`@section('title', …)` and `<x-app-bar :title="…">`). `mast.title` still
 * arrives on the wire — reported rather than silently dropped.
 *
 * ⚠️ NO RAIL KEY — `useChrome(url, title, null)`, naming nothing so
 * `chrome/lights.ts`'s path rule lights the rail's own **My tasks** item from
 * `url`, the same rule every `?view=` tab follows (`Activity.tsx`'s docblock
 * has the long version: `here.keys === null` means "guess from the path").
 *
 * ⚠️ NO `heading`, NO `back` ON `AppBarPage` — **ON THE `'mine'` BRANCH**.
 * That bar draws a plain `<h1>`, not a board identity (`/mine` is the reader's
 * own board seen a different way, but it is not `Files.tsx`'s kind of
 * masthead) — and there is nowhere "back" out of My tasks to: it is a rail
 * destination, not a page opened from one.
 *
 * ⚠️ AND THE OTHER BRANCH IS EXACTLY `Files.tsx`'s KIND OF MASTHEAD, WHICH IS
 * WHY THE WIRE CARRIES A DISCRIMINANT. From work-surfaces page 12 this screen
 * also answers `/spaces/{space}`, where the bar has a face, an editable name,
 * an audience, a pin and a chevron out — `App\Services\SpaceMast::for()`'s own
 * bundle, drawn by `resources/js/web/app/board/MastHost.tsx`, which already
 * serves Files and Notes. `mast.kind` is `'mine' | 'board'` and this file
 * branches on THAT and on no other signal: `MineMastChips` takes a REQUIRED,
 * non-nullable `personalNote`, so it always draws "Personal" — on a board that
 * is a false statement about who can see the work, not a cosmetic difference.
 * See `MineMastWire`'s own docblock on why a structural sniff was refused.
 *
 * ⚠️ THE COUNT CHIP IS DERIVED HERE, NEVER ON THE WIRE — decided with the
 * user, 2026-09-09. `/mine` pages at `MineWire::PAGE_SIZE`; past one page
 * `total` comes back `null` because counting the true total would mean
 * running the query the window exists to avoid (`MineCommonProps.total`'s
 * own docblock, `MineWire::wholeSetInHand()`). So:
 *   total !== null  → tChoice('task_count', total)        — byte-identical
 *                                                             to what Blade
 *                                                             prints today.
 *   total === null  → tChoice('task_count_more', loaded)  → "774+ tasks",
 *                                                             where `loaded`
 *                                                             is the rows
 *                                                             ACTUALLY on
 *                                                             screen
 *                                                             (`tasks.length
 *                                                             +
 *                                                             assignedGroup
 *                                                             .tasks.length`),
 *                                                             never `total`.
 * Both `js` keys exist in all three locales (`lang/{locale}/app.php`, inside
 * the `js` block) — checked, not assumed.
 *
 * ⚠️ AND THE `null` ARM IS NOT THE WHOLE OF IT SINCE THE FETCH-MORE LANDED —
 * see `wholeSetLoaded` below. `total` is null on EVERY page after the first,
 * the last one included, so a reader who pressed "Load more" until the server
 * answered `hasMore: false` was shown "600+ tasks" over exactly 600 rows with
 * nothing left to fetch. `hasMore: false` means the rows on screen are the
 * whole matching set, so that case takes `task_count` with `loaded`; the
 * display cap (`hasMore: true`, no cursor) keeps its `+`, because there more
 * rows really do exist and nothing can reach them.
 *
 * ⚠️ FIX ROUND — QUICK ADD / AI ASSIST NOW CALL REAL DOORS, NOT A NO-OP.
 * Proven in a browser: `MineMast.tsx`'s counter-analysis was right that
 * these two buttons were inert (RNW's `Pressable` stops a click before it
 * can ever reach the vanilla modules' document-level delegates — see that
 * file's own docblock), and wiring them to `() => undefined` was a reported
 * gap, not a fix. Both globals turned out to already have — or, for
 * `window.TasksPlanWithAi`, to have GAINED, mid-round — a real, exported
 * opener meant for exactly this (`web/quickAdd/box.ts:5839`'s `open()` until
 * round 4b-ii, 2026-09-18, deleted it — `web/chrome/quickAddStore.ts`'s
 * `publishQuickAdd()` exports it now;
 * `web/planWithAi.ts:1643`'s own docblock kept that reasoning until round 6,
 * 2026-09-18, deleted it — `web/app/plan/openStore.ts`'s `openPlanWithAi()`
 * exports it now that the port took the global). `web/seams.ts` now opens the sanctioned door
 * onto both (`quickAdd()`, `planWithAi()` — see their own docblocks for the
 * guards), and `onQuickAdd`/`onAiAssist` below call them. `../../ui/app/Mast.tsx`
 * (Files and Notes' masthead) has been fixed the same way, in this same
 * round, since it is this batch's file too.
 *
 * Settings opens over the current task view; its page remains available from the dialog.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM WIRE TO VIEW, same as every other
 * work-surface screen — every glyph on this page travels as a full Font
 * Awesome class string.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import {
  type ActivityTab,
  type IdentityCatalogue,
  type MastAction,
  type MineColumn,
  MineMastActions,
  MineMastChips,
  type MineMastPersonalNote,
  type MineMastSettings,
} from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { MastHost, type AccessWire, type MastWire } from '../../app/board/MastHost';
import { SpaceSettingsModal } from '../../app/mine/SpaceSettingsModal';
import { ListHost } from '../../app/mine/ListHost';
import { BoardHost } from '../../app/mine/BoardHost';
import { CalendarHost } from '../../app/mine/CalendarHost';
import { AgendaHost } from '../../app/mine/AgendaHost';
import { TimelineHost } from '../../app/mine/TimelineHost';
import { MatrixHost } from '../../app/mine/MatrixHost';
import type { SchedulePickerChrome } from '../../../ui/app/schedule/SchedulePicker';
import { MineNotices, Toolbar, type MineLensNote, type MineNotice } from '../../app/mine/Toolbar';
import { MinePickerGroupProvider } from '@piju/ui/components/app/mine/MinePickerGroup';
import { SavedViewsPicker } from '../../app/mine/SavedViewsPicker';
import { FilterPicker } from '../../app/mine/FilterPicker';
import { mineSurfaceOf } from '../../app/mine/minePlacement';
import { SortPicker } from '../../app/mine/SortPicker';
import { GroupPicker } from '../../app/mine/GroupPicker';
import { MineSearchBox } from '../../app/mine/MineSearchBox';
import { useMineFetchMore, type MineFetchMorePage } from '../../app/mine/useMineFetchMore';
import type { MineBoardChrome, MineCalendarChrome, MineColumnsChrome, MineDuplicateSpace, MinePropsFor, MineTimelineChrome, MineToolbarChrome } from '../../app/mine/props';
import type { AppScreenProps } from '../../app/types';
import { planWithAi, quickAdd } from '../../seams';
import { tChoice } from '../../t';
import { post } from '../../write';
import { useFlash } from '../../system/useFlash';

/**
 * `MineScreen::mast()`'s own return — see `MineMast.tsx`'s two prop interfaces
 * for what each field draws.
 *
 * ⚠️ `kind: 'mine'` IS THE DISCRIMINANT, AND IT IS EXPLICIT ON THE WIRE. This
 * screen answers `/mine` AND — from work-surfaces page 12 — `/spaces/{space}`,
 * and the two mastheads are different objects: this one has no face, no
 * editable name, no audience, no pin and no writes, while
 * `App\Services\SpaceMast::for()`'s has all five. A structural sniff ("does it
 * have a `face`?") would pick the wrong branch the day somebody adds a field,
 * silently, on the page that is live in production.
 */
interface MineMastWire {
  kind: 'mine';
  title: string;
  personalNote: MineMastPersonalNote;
  quickAdd: { add: MastAction; aiAssist: MastAction | null } | null;
  settings: MineMastSettings;
}

/**
 * `App\Services\SpaceMast::for()`'s own return, plus the same discriminant —
 * the masthead a BOARD carries. `MastWire` is `MastHost.tsx`'s own exported
 * shape of that method, reused verbatim rather than restated here.
 *
 * ⚠️ INERT UNTIL A BOARD PATH RENDERS THIS SCREEN. `/mine` sends
 * `kind: 'mine'`, so the board arm below is unreachable from a real request
 * today; the board is still Blade. What it buys now is that the flip is a
 * controller change and not a masthead rewrite.
 */
type BoardMastWire = MastWire & { kind: 'board' };

/**
 * Chrome common to every view this screen renders — `MineScreen::chrome()`'s
 * own eight keys, merged onto EVERY `/mine` response whatever `view` it
 * answers, plus `schedule` (`MineScreen::mast()`'s neighbour, read by
 * whichever host mounts the one `SchedulePickerHost` this page ever has).
 *
 * ⚠️ `columns` STAYS HERE, COMMON TO BOTH VIEWS, EVEN THOUGH A BOARD DRAWS NO
 * HEADINGS — contract §2.2's own instruction: `MineScreen::chrome()` returns
 * `columns => []` for the board rather than dropping the key, because this
 * file already types it as required and the list still needs it. `BoardHost`
 * never reads it.
 */
interface MineScreenChrome {
  /**
   * ⚠️ A UNION, DISCRIMINATED BY `kind` — see `MineMastWire`'s own docblock.
   * Branch on `mast.kind`, NEVER on whether some key is present.
   */
  mast: MineMastWire | BoardMastWire;
  /**
   * `Inertia::optional()` — the identity editor's catalogue, absent until the
   * board masthead's own popover is first opened (`MastHost.tsx` asks for it).
   * Always absent on `/mine`, which draws no such popover.
   */
  identityCatalogue?: IdentityCatalogue;
  /** `Inertia::optional()` — the audience roster, same story as `identityCatalogue`. */
  access?: AccessWire;
  tabs: { label: string; items: ActivityTab[] };
  notices: MineNotice[];
  /** The workspace lens, finished by `MineScreen` — `null` when nothing is narrowed. */
  lensNote: MineLensNote | null;
  columns: MineColumn[];
  /**
   * `App\Services\ScheduleChrome::for()` — the schedule panel's 27 strings,
   * `TaskSettings::allDayHour()` and the reader's own day. See the provider
   * below (mounted by whichever host is rendered) for why this page has a
   * panel at all.
   */
  schedule: SchedulePickerChrome & { today: string };
  /**
   * `MineScreen::toolbarChrome()` — the twelfth chrome key, added stage 6.
   * REQUIRED, never `?` — on the WIRE this is never absent (the toolbar
   * draws on all four views, unlike `boardChrome`/`calendarChrome`/
   * `timelineChrome`), and typing it optional was only ever a stopgap:
   * `Mine.test.tsx`'s own four fixtures (`fixture()`/`boardFixture()`/
   * `calendarFixture()`/`timelineFixture()`, all built off one shared
   * `commonFixture()`) predated this key when it first landed. The stage 6
   * fix round gave `commonFixture()` a `toolbarChrome` of its own, which
   * flows into all four, so nothing may assemble this page any more without
   * the wire actually carrying it.
   */
  toolbarChrome: MineToolbarChrome;
  /**
   * `MineScreen::duplicateDestinations()` — the thirteenth chrome key, where
   * "Duplicate section" may send a copy.
   *
   * ⚠️ `null` AND `[]` MEAN DIFFERENT THINGS, AND THE DIFFERENCE IS A SHIPPED
   * DEFECT'S OWN LESSON — `list.blade.php:1186-1202`. `null` is "this page
   * draws no duplicate dialog at all" (`/mine`, and every board view that is
   * not the section-grouped list for a reader who may arrange), which is
   * Blade's own `isset($duplicateSpaces)`. `[]` is "the dialog is drawn and
   * this reader has no OTHER board to copy to" — which still offers "In this
   * space" and "In a new space…", and is exactly the reader whose only other
   * board is archived. A consumer that treats the empty array as "no
   * duplicate" reproduces the defect that guard was rewritten to fix.
   */
  duplicateSpaces: MineDuplicateSpace[] | null;
  /**
   * `MineScreen::columnsChrome()` — the heading row's own chrome, of which
   * "Manage custom fields" (`list.blade.php:781-793`) is the only member.
   *
   * ⚠️ REQUIRED, LIKE `duplicateSpaces` BESIDE IT. `MineScreen::chrome()`
   * returns this key on EVERY view of EVERY surface, so the wire never omits
   * it; what varies is `manageFields`, which is `null` unless the reader may
   * manage a board — and therefore `null` on `/mine` for ever, where
   * `MyTasksController` sets neither half of `list.blade.php:781`'s own
   * `!empty($canManage) && isset($space)`.
   *
   * `ListHost` still reads it as `columnsChrome?.manageFields ?? null`, and
   * that is about its own FIXTURES rather than about the wire — the same
   * bargain `schedule?` keeps there.
   */
  columnsChrome: MineColumnsChrome;
}

/** `view: 'list'` — `MineListProps` plus the list's own two chrome strings `MineScreen::chrome()` adds beside the eight common ones. */
type ListScreenProps = AppScreenProps & MineScreenChrome & MinePropsFor<'list'> & { emptyText: string; truncatedNote: string | null };

/**
 * `view: 'board'` — `MineBoardProps` plus `MineScreen::boardChrome()`'s own
 * bundle (contract §2.3), merged onto this response ONLY — never present
 * when `view === 'list'`, which is exactly what makes `props.boardChrome`
 * type-narrow correctly inside the `props.view === 'board'` branch below.
 *
 * ⚠️ `boardChrome`, NEVER `chrome` — N1, stage 3's fix round. This union
 * member used to name the field `chrome`, which typechecks against nothing
 * `BoardHost` actually reads: `chrome` is ALREADY taken on every Inertia
 * screen by `App\Services\Chrome`'s own shared prop (the rail, its lights
 * and its sections, `MineScreenChrome` has no member of that name because
 * it is not THIS screen's to declare), and `MineScreen::boardChrome()`'s
 * bundle travels as the wire's own `boardChrome` key — `BoardHost.tsx`'s
 * own `BoardHostProps.page.boardChrome`, fixed the same round after crashing
 * a real render. `tsc` was red over the mismatch (`<BoardHost page={props}
 * .../>` could not satisfy a `page` type `BoardHost` had already corrected)
 * before this line was.
 */
type BoardScreenProps = AppScreenProps & MineScreenChrome & MinePropsFor<'board'> & { boardChrome: MineBoardChrome };

/**
 * ⚠️ A DISCRIMINATED UNION, NOT THE FLAT `MineListProps` THIS INTERFACE USED
 * TO EXTEND — stage 3's own widening, then stage 4a's, then stage 4b's
 * `day`/`days`, and now stage 5's `timeline`. A single flat shape could not
 * type any of the four: `MineBoardProps` carries `byArea`/`laneOrder`/
 * `hiddenLanes`, `MineListProps` carries `columnOrder`/`subtasks`,
 * `MineCalendarProps` carries `byDate`/`spanRows`/`undated`,
 * `MineTimelineProps` carries `window`/`dependencyLinks`/`subtasksByParent`,
 * and no view ships another's keys.
 *
 * ⚠️ AND THE FOURTH MEMBER IS TYPED AHEAD OF `rendersReact()`, ON PURPOSE.
 * That method still answers `false` for `timeline`
 * (`MyTasksController.php`'s own `rendersReact()`), so this branch is
 * unreachable from a real request until the lead flips it — deliberately the
 * LAST step of stage 5, so a half-wired chart cannot ship. Everything below
 * it is complete; the flip is one line, in one file this batch does not own.
 */
/**
 * `view: 'calendar'` — `MineCalendarProps` plus `MineScreen::calendarChrome()`'s
 * own bundle, merged onto this response ONLY.
 *
 * ⚠️ ALL FIVE `CalendarWindow` MODES NOW, STAGE 4B. `MyTasksController::
 * rendersReact()` answers true for `year`/`month`/`week`/`day`/`days` alike;
 * `day`/`days` (the hour grid) render through `AgendaHost.tsx`, a SIBLING of
 * `CalendarHost.tsx` chosen below by `props.calendar.mode` — never a Blade
 * fallback any more.
 *
 * ⚠️ `calendarChrome`, NEVER `chrome` — the same trap the board fell into and
 * was renamed out of. See `MineCalendarChrome`'s own note.
 *
 * ⚠️ `emptyText`/`boardChrome` ARE HERE TOO, FIX ROUND — server review
 * finding 6. `MineScreen::chrome()` returns all ten of its keys
 * unconditionally, on every view, so a calendar response carries a real
 * `emptyText` string (the list's own empty-state sentence, unused here) and
 * a `boardChrome` that is always exactly `null` off this view — both were on
 * the wire and typed nowhere, which is how the `boardChrome`/`chrome`
 * collision this same note refers to got in last time: a union that no
 * longer describes its own response cannot be relied on to catch the next
 * one either.
 */
type CalendarScreenProps = AppScreenProps & MineScreenChrome & MinePropsFor<'calendar'> & {
  calendarChrome: MineCalendarChrome;
  truncatedNote: string | null;
  emptyText: string;
  boardChrome: null;
};

/**
 * `view: 'timeline'` — `MineTimelineProps` plus `MineScreen::timelineChrome()`'s
 * own nine strings, merged onto this response ONLY.
 *
 * ⚠️ `timelineChrome`, NEVER `chrome` — the trap the board fell into once and
 * the calendar was renamed out of before it could. See `MineCalendarChrome`'s
 * own note.
 *
 * ⚠️ AND `emptyText`/`boardChrome` ARE DECLARED HERE FOR THE SAME REASON THE
 * CALENDAR DECLARES THEM: `MineScreen::chrome()` returns all ten of its keys
 * unconditionally on every view, so a timeline response really does carry the
 * list's empty-state sentence (unused here) and a `boardChrome` that is always
 * exactly `null` off the board. "A union that no longer describes its own
 * response cannot be relied on to catch the next one either."
 */
type TimelineScreenProps = AppScreenProps & MineScreenChrome & MinePropsFor<'timeline'> & {
  timelineChrome: MineTimelineChrome;
  truncatedNote: string | null;
  emptyText: string;
  boardChrome: null;
};

type MatrixScreenProps = AppScreenProps & MineScreenChrome & MinePropsFor<'matrix'> & {
  truncatedNote: string | null;
  boardChrome: null;
};

type Props = ListScreenProps | BoardScreenProps | CalendarScreenProps | TimelineScreenProps | MatrixScreenProps;

export default function Mine(props: Props): React.ReactElement {
  // ⚠️ `total` READ BEFORE ANY NARROWING, BUT NOT `tasks`/`assignedGroup` ANY
  // MORE — stage 4a's own correction. `MineListProps` and `MineBoardProps`
  // both declare those two arrays with the identical type, which is what let
  // stage 3 read them across the whole union; `MineCalendarProps` declares
  // NEITHER. Verified against a real response rather than the types: a
  // `?view=calendar&cal=month` payload has 75 props and `tasks` and
  // `assignedGroup` are not among them. They are narrowed for below.
  const { title, url, flash, mast, tabs, notices, lensNote, rememberSpaceId } = props;

  /**
   * ⚠️ HOISTED FROM `ListHost`/`BoardHost`, STAGE 5C — the defect this batch
   * fixes. Both hosts used to call `useMineFetchMore(props.page)` themselves,
   * which folded fetched pages for their OWN render but left this screen's
   * own count chip below reading the raw Inertia `props` straight —
   * `props.tasks` holds page 2's rows ALONE once a reader has fetched more
   * (`/mine` ships no `Inertia::merge()` prop, see that hook's own docblock),
   * so the chip under-reported the instant a page was appended. Calling the
   * hook ONCE, here, and handing every view the SAME folded `page` fixes the
   * chip and both hosts from one fold rather than three that could disagree.
   *
   * ⚠️ WIDENED AT THE CALL SITE, NOT THE HOOK'S CONTRACT. `useMineFetchMore`'s
   * `P extends MineFetchMorePage` needs `tasks: MineTaskRow[]`; `MineListProps`,
   * `MineBoardProps` and `MineTimelineProps` all carry it but `MineCalendarProps`
   * does not (this file's own note above, verified against a real response),
   * so `Props` as a whole union does not satisfy the constraint on its own.
   * The cast below adds it for typing purposes only — `fetch.fetchMore()` is
   * never called from a calendar or timeline render (no control is wired to
   * either, see the branches below), so the hook stays exactly as inert for
   * those views as its own docblock requires.
   */
  const fetch = useMineFetchMore(props as Props & MineFetchMorePage);
  const page: Props = fetch.page;
  const { total, ownSummary, assignedSummary } = page;

  useChrome(url, title, null);
  useFlash(flash);

  /**
   * WHICH SURFACE THIS SCREEN IS DRAWING, DECIDED ONCE HERE AND HANDED DOWN.
   *
   * ⚠️ THE PAGE ANSWERS IT; NO WRITER MAY INFER IT. `/mine` and
   * `/spaces/{space}` share this screen from work-surfaces page 12 on, and a
   * placement means a different act on each — `mine_links` (the reader's own
   * arrangement of tasks from many boards) against `space_links` (one board,
   * as everybody who can see it sees it). Four call sites write a placement
   * (`cardDrag.ts`, `BoardHost.tsx`'s freshly composed card,
   * `useMineRowMove.ts`, `useMineRowEdit.ts`); none of them may work the answer
   * out for itself, or the four can disagree — and two of the ways they can
   * disagree are SILENT (a personal row written on a board that nobody else can
   * see, and a `/items/{id}/move` with no `space_id`, which reorders the task's
   * HOME board with a 200). `minePlacement.ts` carries both arguments in full.
   *
   * ⚠️ AND IT IS READ OFF `url`, THE PATH THE READER ARRIVED BY —
   * `RendersAppScreen::appScreen()`'s `$request->getPathInfo()`. That is the
   * design doc's own lean over a new `surface` wire key
   * (dev-docs/2026-09-14-pijuapp-board-design.md §3d, open question 3: "a
   * screen that knows its base path is `/mine` vs `/spaces/13-… ` knows which
   * surface it is"), and it is the same fact this screen's own hrefs are built
   * from below. `mineSurfaceOf()` mirrors `App\Support\SpacePath::isBoardPath()`
   * exactly, so `/mine`, `/spaces`, `/spaces/new` and a board's own settings
   * page all answer `'mine'` — INERT until a real board path renders this
   * screen.
   */
  const surface = mineSurfaceOf(url);

  // ⚠️ FIX ROUND — server review finding 7. Blade's view switcher has
  // remembered which view a reader chose since it existed —
  // `view-preference.js`'s document-level click delegate, posting
  // `/preferences/view` alongside the link — and this page never has:
  // that module early-returns unless `window.TASKS_SPACE_ID` is set (nothing
  // on this Inertia render ever sets it), and it is not even loaded here —
  // it ships on the vanilla `/mine` bundle, a different Vite entry from this
  // one. Rather than wire a global this render has no other use for, or
  // reach into `Toolbar.tsx` (another batch's file) to bind a click handler
  // on tabs this component does not render itself, this posts the SAME
  // endpoint with the SAME body whenever `props.view` changes — a superset
  // of "the reader clicked the switcher" that also covers a saved view or a
  // stored default landing here, both real view changes Blade's own
  // click-only listener does not remember either. `rememberSpaceId` is
  // `MyTasksController`'s own `$personalId` — the same "this page's personal
  // space" value `useMineCalendarCreate.ts` already draws on for its own
  // endpoint choice.
  //
  // ⚠️ THROUGH `write.ts`'s `post()`, NEVER A BARE `fetch()`. This was a raw
  // `fetch` and `WorkSurfacesWriteWithFetchTest` caught it — a governed file
  // may not call `fetch` directly, because `post()` is what supplies the CSRF
  // token, `X-Requested-With`, and the outbox's own interception. A bare
  // `fetch` here would have been a write nothing could queue and nothing could
  // see. `keepalive` is true for the same reason the details toggle uses it:
  // this fires as the reader is leaving for another view.
  React.useEffect(() => {
    // Fire-and-forget, `view-preference.js`'s own stance: nothing to say, the
    // view still changed.
    void post('/preferences/view', { space_id: rememberSpaceId, view: props.view }, undefined, true);
  }, [props.view, rememberSpaceId]);

  React.useEffect(() => {
    if (props.rememberState === null) return;
    void post('/preferences/view-state', {
      space_id: rememberSpaceId, view: props.view, state: props.rememberState,
    }, undefined, true);
  }, [props.view, props.rememberState, rememberSpaceId]);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  const [settingsHref, setSettingsHref] = React.useState<string | null>(null);

  /**
   * Show a settings screen OVER the current view — `/mine`'s gear, and the
   * board masthead's last-resort destination.
   *
   * ⚠️ ONE OPENER FOR BOTH ARMS, NOT A SECOND ONE FOR THE BOARD. The board's
   * two real destinations never get here: `MastHost`'s own `navigate()` routes
   * `settingsHref` into ITS modal and `bin.href` into an Inertia visit (see
   * that function's docblock, which checked each against its controller). What
   * would reach this is a destination none of its branches knows — and opening
   * it over the page is the same answer this screen already gives for the one
   * destination it does know, rather than a full document load that tears the
   * shell down.
   */
  const open = (href: string): void => setSettingsHref(href);

  /**
   * ⚠️ `window.TASKS_SPACE_ID`, WHICH AN INERTIA DOCUMENT DOES NOT SET.
   * `space.blade.php:608` writes it in a `@push('scripts')` block;
   * `inertia.blade.php` has no such block, so on a React board the global is
   * simply absent — and three other modules read it:
   *
   *   - `seams.ts:1139`'s `pageSpaceId()` answers `null`, so
   *     `TaskSurface.tsx:3911` stops suppressing the "which board is this on"
   *     line and the task panel prints the board's own name under EVERY task
   *     on that board. A visible regression Blade does not have.
   *   - `web/quickAdd/box.ts:3925,5761` — `destinationFor(null, window.TASKS_SPACE_ID,
   *     state.boards)` stopped pre-selecting the board the reader is looking
   *     at, until round 4b-ii (2026-09-18) deleted the file. The same call
   *     lives in `web/chrome/quickAddStore.ts` now (`:932`, `:2817`), reading
   *     the space through its own `pageBoardId()` rather than off `window`
   *     directly — the loss is the same.
   *   - `web/planWithAi.ts:767` — the same shape, the same loss, until round 6
   *     (2026-09-18) deleted the file. `web/app/plan/PlanWithAiHost.tsx:313`
   *     reads it now, the same way.
   *
   * ⚠️ SAVED AND RESTORED, NOT SET AND LEFT — `Notes.tsx:964-984`'s own
   * pattern. The global outlives an Inertia visit, so a screen that writes one
   * and unmounts without putting back what was there answers for whichever
   * page happened to be up first. `seams.ts:1134-1137` states the other half
   * of the same fact: the panel re-reads this on EVERY call precisely because
   * it outlives the visit.
   *
   * ⚠️ THE BOARD BRANCH ONLY, AND THAT IS THE WHOLE OF THE GATE. `/mine` has
   * never had a `TASKS_SPACE_ID` — `Mine.tsx`'s own view-preference effect
   * says so in as many words ("nothing on this Inertia render ever sets it")
   * — and the panel's suppression rule is exactly what makes `/mine` print the
   * board name under a row, which is right there and wrong on a board. A
   * `null` id skips the effect entirely rather than writing a falsy value.
   */
  const publishedSpaceId = mast.kind === 'board' ? mast.spaceId : null;

  React.useLayoutEffect(() => {
    if (publishedSpaceId === null) {
      return undefined;
    }

    const holder = window as unknown as Record<string, unknown>;
    const was = holder.TASKS_SPACE_ID;

    holder.TASKS_SPACE_ID = publishedSpaceId;

    return () => {
      holder.TASKS_SPACE_ID = was;
    };
  }, [publishedSpaceId]);

  // See this file's own docblock on the count chip.
  //
  // ⚠️ THE CALENDAR NEVER READS THE PAGE'S `total` — stage 4a fix round,
  // server review finding 2. `total` is `MineWire::commonProps()`'s
  // `$kept`/`$relevant`, seated by `windowedOwnAssigned()` for a calendar
  // response, so it is the WINDOW's own size — the undated pile included
  // — never the reader's workload. It is real (never `null`) for the exact
  // reason the old comment here gave: a calendar is never handed a
  // `MyTaskWindow` (`MyTasksController::rendersReact()` answers `false` for
  // the view before `$window` is built), so `wholeSetInHand()` is always
  // true. Being real is not being right: measured on one fixture, Blade
  // prints "25 tasks" on month, week AND year; React printed 25 / 12 / 6 —
  // the year's 6 being the literal size of the "No due date" pile, on a
  // screen that draws no such pile.
  //
  // `ownSummary.total`/`assignedSummary.total` are the SAME whole-arm
  // counts Blade's own masthead sums (`count($tasks) + count($assignedGroup['tasks'])`,
  // `my-tasks.blade.php:28-30`) — computed in `commonProps()` from
  // `$data['tasks']`/`$data['assignedGroup']['tasks']` BEFORE either arm is
  // windowed, so they answer the workload question regardless of view. The
  // same `wholeSetInHand()` gate applies to them, so on a calendar — where
  // it is always true — neither is ever `null` either.
  const calendarWorkload = (ownSummary.total ?? 0) + (assignedSummary.total ?? 0);
  const countTotal = page.view === 'calendar' ? calendarWorkload : total;

  // ⚠️ FIXED — READS `page`, THE FOLDED PROP, NEVER RAW `props`. This is the
  // defect stage 5c exists to close: `props.tasks` is page 2's rows ALONE
  // once a reader has fetched more, so counting off it under-reports the
  // moment a page is appended. `page` carries every page folded in so far
  // (`useMineFetchMore.ts`'s own docblock), so this docblock's own words
  // above hold again: `loaded` is "the rows ACTUALLY on screen".
  const loaded = page.view === 'calendar'
    ? calendarWorkload
    : page.tasks.length + page.assignedGroup.tasks.length;

  /**
   * ⚠️ A FETCHED PAGE'S `total` IS ALWAYS `null`, EVEN THE LAST ONE — which
   * is why `task_count_more` alone was not enough and this boolean exists.
   * `MineWire::wholeSetInHand()` is `$window === null || (!$window->hasMore()
   * && $window->cursor === null)`, and `$window->cursor` is the INCOMING
   * cursor — non-null on every page after the first. So a reader who has
   * pressed "Load more" until the server answered `hasMore: false` gets
   * `total: null` on that final response and the chip said "600+ tasks" over
   * exactly 600 rows, with nothing left to fetch.
   *
   * `hasMore: false` is the server stating there is no further row, so the
   * rows folded into `page` ARE the whole matching set and `loaded` is its
   * exact size: the honest key is `task_count`, the same one a first response
   * that held everything already takes through `countTotal`.
   *
   * ⚠️ THE DISPLAY CAP IS NOT THIS CASE AND MUST KEEP ITS `+`. `truncated` is
   * `hasMore: true` with a NULL cursor — more rows genuinely exist and no
   * cursor can reach them — so the test below is on `hasMore` alone and never
   * on `cursor`, which would fold the cap into the complete case and claim a
   * capped board holds everything.
   *
   * ⚠️ AND IT CANNOT MISFIRE ON A FIRST PAGE. `total === null` with
   * `hasMore: false` is unreachable on page 1: with no incoming cursor,
   * `wholeSetInHand()` is true the moment `hasMore()` is false, so the server
   * sends a real `total` and this branch is never consulted.
   */
  const wholeSetLoaded = page.view !== 'calendar' && !page.hasMore;
  const countChip = countTotal !== null
    ? tChoice('task_count', countTotal)
    : wholeSetLoaded ? tChoice('task_count', loaded) : tChoice('task_count_more', loaded);

  // See this file's own docblock on quick add / AI assist — both now call the
  // real `window.Tasks*` door through `web/seams.ts`, never a no-op.
  const onQuickAdd = (): void => quickAdd()?.open?.();
  const onAiAssist = (): void => planWithAi()?.open?.();

  return (
    <>
      {/*
        ⚠️ OUTSIDE THE BRANCH, BECAUSE `open` NOW SERVES BOTH ARMS. It used to
        sit inside the `'mine'` arm, which was fine while that was the only
        caller of `open`; since the board arm hands `open` to `MastHost` as its
        last-resort destination (see `open`'s own docblock), a modal that
        renders on only one arm would leave `settingsHref` set with nothing
        drawing it. The label is whichever masthead's own word for it —
        `MineScreen::mast()` puts it under `settings.label`, `SpaceMast::for()`
        under `labels.settings`.
      */}
      {settingsHref !== null && (
        <SpaceSettingsModal
          href={settingsHref}
          label={mast.kind === 'board' ? mast.labels.settings : mast.settings.label}
          onClose={() => setSettingsHref(null)}
        />
      )}

      {/*
        ⚠️ TWO MASTHEADS, CHOSEN ON `mast.kind` AND ON NOTHING ELSE — see
        `MineMastWire`'s own docblock. `/mine` is the reader's own board seen a
        different way and draws a plain `<h1>` with a "Personal" chip beside
        it; a BOARD draws an identity (a face, an editable name), an audience,
        a pin and a chevron out. They are not the same masthead with a field
        or two missing, which is why this is a branch and not a set of
        conditionals inside one component.

        ⚠️ AND THE `'mine'` ARM IS BYTE-FOR-BYTE WHAT SHIPPED. `/mine` is live
        in production; the only change on that side of this ternary is the
        indentation this wrapper cost it.
      */}
      {mast.kind === 'board' ? (
        /*
          ⚠️ `MastHost` IS THE BOARD MASTHEAD, WHOLE, AND `Files.tsx:401-430`
          IS THE WORKED EXAMPLE THIS FOLLOWS. It owns every one of the mast's
          writes, both measured popovers (identity, audience) and its own
          settings modal — this screen supplies only the wire, the two chips
          and a way to leave the page. `children` is a render prop handing
          back three finished nodes for `AppBarPage`'s three matching props;
          handing the lot to `heading` alone is the 107px column that file's
          own docblock records.

          ⚠️ `totalChip={null}` — THE CABINET'S PROP, AND A BOARD HAS NO
          CABINET. `MastChips` draws it as "22.1 MB in all" beside the count;
          it belongs to Files (`FilesProps`, per that component's own note),
          and `space.blade.php`'s chips row has no such fact. `null` is the
          same value Files itself sends for an empty cabinet.

          ⚠️ `countChip` IS THIS SCREEN'S, ON BOTH ARMS. It is derived here
          (see this file's own docblock and `wholeSetLoaded`), never on the
          wire, and `MastHost` takes it as its own prop for exactly that
          reason — so the paging arithmetic keeps working unchanged on a
          board.
        */
        <MastHost
          mast={mast}
          identityCatalogue={props.identityCatalogue}
          access={props.access}
          countChip={countChip}
          totalChip={null}
          icon={icon}
          onNavigate={open}
        >
          {({ heading, chips, actions }) => (
            <AppBarPage
              title={title}
              heading={heading}
              chips={chips}
              actions={actions}
              /* ⚠️ `.app-bar-back`, PLAIN DOM, THE CLASS THE BAR'S OWN
                 STYLESHEET NAMES — `Files.tsx`'s own chevron verbatim, and
                 for its stated reason: it belongs to the bar's layout, not to
                 the portable screen. `space.blade.php:43-49` draws the same
                 anchor with `uk-tooltip`, which is deliberately not
                 reproduced (no UIkit on this host); the accessible name and
                 the native `title` carry the whole of it. */
              back={
                <a className="app-bar-back" href={mast.back.href} aria-label={mast.back.label} title={mast.back.label}>
                  <i className="fas fa-chevron-left" aria-hidden="true" />
                </a>
              }
            />
          )}
        </MastHost>
      ) : (
        <>
          <AppBarPage
            title={title}
            chips={<MineMastChips personalNote={mast.personalNote} countChip={countChip} icon={icon} />}
            actions={
              <MineMastActions
                quickAdd={mast.quickAdd}
                settings={mast.settings}
                icon={icon}
                onQuickAdd={onQuickAdd}
                onAiAssist={onAiAssist}
                onNavigate={open}
              />
            }
          />
        </>
      )}

      {/*
        ⚠️ THE PROVIDER WRAPS THE SHELL, NOT THE TOOLBAR — stage 6 assembly.
        `MinePickerGroup.tsx`'s own docblock states the requirement:
        `Toolbar` and the board/calendar hosts are SIBLINGS here, and the
        board's and calendar's own pickers reach the toolbar through a portal
        into its view-tool slot. A context follows the COMPONENT tree rather
        than the rendered one, so one provider above both arms is what lets a
        portalled panel and a toolbar panel close each other; a provider
        inside `Toolbar` would reach neither host.

        ⚠️ AND EVERY MEMBER READS `null` WITHOUT IT. `useMinePickerGroup()`
        answers `null` outside a provider and each member then manages its own
        `open` exactly as it did before — which is why `ViewSwitch`,
        `MineBoardDetails` and `MineCalendarDetails` kept passing their own
        tests unmodified through the whole of stage 6, and why the toolbar's
        Escape half (`useMinePickerEscape`, called inside `Toolbar`) did
        nothing at all until this line existed.
      */}
      <MinePickerGroupProvider>
      <div className="tasks-shell tasks-shell--page" data-testid="mine-surface">
        {/*
          ⚠️ DOM ORDER IS TAB ORDER, AND IT IS THE PLAN'S §2.2 CONTRACT:
          saved views, filters, sort, group — `my-tasks.blade.php:280,289,325,338`
          — then the view-tool slot, then the search box (`:439`). `pickers` is
          ONE prop naming a fixed sequence rather than four a caller could
          reorder, for exactly that reason. The lead's `order` twins in
          `app.css` place the four TRIGGERS against the view tabs; they do not
          rescue a wrong source order for anything keyboard-reachable.

          ⚠️ `GroupPicker` DRAWS NOTHING OFF LIST AND BOARD and still renders
          here unconditionally — it owns that gate itself, reading `view`,
          because `toolbarChrome.groupOptions` arrives non-empty on all four
          views (`MyTasksController.php:878` computes it with no `$view`
          check). Gating it a second time here would be two statements of one
          rule, the shape the sort/group fix round had just finished removing.
        */}
        <Toolbar
          tabs={tabs}
          lensNote={lensNote}
          pickers={
            <>
              <SavedViewsPicker
                view={props.view}
                scope={props.scope}
                savedViews={props.savedViews}
                savedViewCurrent={props.savedViewCurrent}
                savedViewState={props.savedViewState}
                calendarMode={props.view === 'calendar' ? props.calendar.mode : null}
                chrome={props.toolbarChrome.savedViews}
                icon={icon}
              />
              <FilterPicker
                filters={props.filters}
                labels={props.labels}
                /*
                  ⚠️ `page.spaces`, NEVER `props.spaces` — the toolbar reads
                  the FOLDED page for every key a later page can widen, the
                  same object both hosts draw from. `spaces` is one of
                  `MineWire::MERGED_KEYS` and rides in `fetchMoreOnly()`, so a
                  fetch-more RE-SENDS it: the raw Inertia prop then holds page
                  N's `completeSpaces()` output ALONE while the fold holds the
                  union. The board that vanishes is precisely the one
                  `completeSpaces()` exists for — a `Task::visibleTo()` row
                  whose HOME board the reader is not a member of, named by a
                  page-1 row and by nothing on page 2 — so the Board filter
                  lost the only board some rows on screen belong to.

                  ⚠️ EVERY OTHER PROP ON THIS TOOLBAR IS ALREADY IDENTICAL ON
                  BOTH OBJECTS, checked key by key rather than assumed:
                  `filters`, `labels`, `workspaces`, `scope`, `sort`,
                  `grouping`, `view`, `savedView*` are `MineWire::COMMON_KEYS`
                  and are not in `fetchMoreOnly()` at all; `fields` and
                  `assignable` ARE re-sent but are neither appended nor merged
                  (`$canonicalFields` / `personalAssignable($adminId)` —
                  whole-set values a page never narrows), so the fold takes
                  the response's own and `page.X === props.X` by reference;
                  `toolbarChrome` is `MineScreen` chrome the fetch never asks
                  for.
                */
                spaces={page.spaces}
                workspaces={props.workspaces}
                fields={props.fields}
                assignable={props.assignable}
                view={props.view}
                scope={props.scope}
                sort={props.sort}
                grouping={props.grouping}
                calendar={props.view === 'calendar' ? props.calendar : undefined}
                quickChips={props.toolbarChrome.quickChips}
                filtersClearHref={props.toolbarChrome.filtersClearHref}
                /*
                  ⚠️ `url`, NEVER THE `/mine` LITERAL THIS PANEL USED TO BUILD
                  ITS OWN URLS FROM — `AppScreenProps.url`, the path the reader
                  arrived by (`RendersAppScreen::appScreen()`'s
                  `$request->getPathInfo()`; the query string is not in it). It
                  is the same base `toolbarChrome.filtersClearHref` one line
                  above is already built from server-side, so the panel's
                  client-built URLs and its server-built one now agree about
                  which page they belong to on either surface.
                */
                basePath={url}
                toolbarLabels={props.toolbarChrome.labels}
                filtersCountLabel={props.toolbarChrome.filtersCountLabel}
                icon={icon}
              />
              <SortPicker
                sortRows={props.toolbarChrome.sortRows}
                sortAdd={props.toolbarChrome.sortAdd}
                sortClearHref={props.toolbarChrome.sortClearHref}
                sortsCountLabel={props.toolbarChrome.sortsCountLabel}
                labels={props.toolbarChrome.labels}
                icon={icon}
              />
              {props.view !== 'matrix' && <GroupPicker
                groupOptions={props.toolbarChrome.groupOptions}
                groupClearHref={props.toolbarChrome.groupClearHref}
                view={props.view}
                labels={props.toolbarChrome.labels}
                icon={icon}
              />}
            </>
          }
          search={<MineSearchBox page={page} basePath={url} />}
        />

        {/*
          ⚠️ NOTICES ARE `.tasks-pane`'s OWN FIRST CHILDREN, NOT `Toolbar`'s —
          see `Toolbar.tsx`'s own `MineNotices` docblock: `app.css:10263`
          demands a direct `.tasks-pane > .tasks-sort-notice:first-child` for
          the right (positive) top margin.

          ⚠️ FIX ROUND — PLAIN `.tasks-pane`, NEVER `--stack`. That modifier's
          own comment (`app-shell.css:117-119`) says what it actually does:
          `padding-top: var(--app-pane-pad)`, a whole extra top gutter — it
          is NOT what the `:first-child` rule above needs, which reads off
          `.tasks-pane` alone and fires the same with or without the
          modifier. `my-tasks.blade.php:456` draws this pane as plain
          `class="tasks-pane"` for list view; `--stack` had been added on the
          mistaken belief the selector required it, and its only real effect
          was a gutter Blade's own list never had.

          ⚠️ AND `--board` ON THE BOARD, WHICH IS NOT COSMETIC — added
          2026-09-10, found by shooting the two implementations side by side.
          `my-tasks.blade.php:456` draws this pane as
          `class="tasks-pane {{ $view === 'board' ? 'tasks-pane--board' : '' }}"`,
          and `app-shell.css:145-190` is what that modifier buys: the pane stops
          scrolling (`overflow: hidden`) and becomes a flex COLUMN, so
          `.tasks-board-scroll`'s `flex: 1 1 auto` resolves to the leftover
          height after the notices and the hint, and each column scrolls INSIDE
          itself. Without it the pane keeps its own vertical scroll, every column
          grows to its tallest sibling's content — measured at 3,666px against a
          900px viewport — and the strip at the bottom of each column goes off
          screen. That strip is `+ Add task`, and `app-shell.css:164-172` names
          this exact failure from the other direction: "the board box ran 38px
          past the pane's own bottom edge, which the pane's `overflow: hidden`
          then cut off — and 38px is precisely the strip with `+ Add task` on
          it." The list keeps the plain pane, exactly as Blade does.
        */}
        <div className={props.view === 'board' ? 'tasks-pane tasks-pane--board' : 'tasks-pane'}>
          <MineNotices notices={notices} />

          {/*
            ⚠️ THE DATE CELL OPENS THE PRODUCT'S OWN PANEL, NOT THE BROWSER'S —
            and the first port of this page had that wrong. `date-field.blade.php`
            does put a real `<input type="date">` in every list row, and this
            page's own date cell IS drawn from that partial, so reading the
            markup alone says "native picker". It is not what happens.
            `app-my-tasks-6.js:55-68` loads `web/schedule/picker.ts` and then
            `schedule-cell.js`, and `schedule-cell.js:297` binds its click on the
            DOCUMENT IN THE CAPTURE PHASE and calls `preventDefault()` +
            `stopPropagation()` — so it runs BEFORE `date-field.js:239`'s
            bubble-phase handler, which never fires, and `showPicker()` is never
            reached. Proven in a browser against the Blade page on 2026-09-10:
            pressing the words opens `[data-schedule-pop]` and the cell's own
            `.is-editing` stays off. The native input is storage, not the
            control.

            ⚠️ THE PROVIDER IS THE HOST'S, NOT THIS FILE'S — moved on review.
            `props.schedule` rides through in the props object this screen hands
            down whole, and the panel is mounted beside the rows (by whichever
            host below is rendered) because `SchedulePickerHost.onSaved`
            reports whether the task now REPEATS, which only something
            holding the rows can act on.

            ⚠️ EXACTLY ONE OF THE TWO HOSTS, NEVER BOTH — `BoardHost` is the
            SIBLING of `ListHost` stage 3 built, not a caller of it (contract
            §4.1/§4.2). `props.view` is this union's own discriminant, so
            `props` narrows to `BoardScreenProps`/`ListScreenProps` inside
            each arm without a cast.
          */}
          {page.view === 'board' ? (
            <BoardHost page={page} fetchMore={fetch} surface={surface} icon={icon} />
          ) : page.view === 'timeline' ? (
            /*
              ⚠️ THE CHART DRAWS NO LINK OF ITS OWN, WHICH IS WHY THIS BRANCH
              IS ONE LINE WHERE THE CALENDAR'S IS A HOST FULL OF HREFS. Every
              control the timeline has — the zoom pair, the detail switch, the
              critical-path toggle — rewrites state in the browser and asks the
              server nothing (`timeline-menu.blade.php:18-26`: "Nothing here
              navigates"), so the hazard those hosts carry — `@inertiajs/core`
              opening its error dialog on a non-Inertia 200, so a link to a
              still-Blade URL must be a real document load (`fullLoad` in
              `CalendarHost.tsx`/`AgendaHost.tsx`'s own `renderLink`, which is
              what is left of the deleted `pointsAtBladeCalendarWindow()`) —
              has nothing to bite on here. The view tabs above are
              `Toolbar.tsx`'s, and all four views answer React once the flip
              lands.
            */
            <TimelineHost page={page} icon={icon} />
          ) : page.view === 'matrix' ? (
            <MatrixHost page={page} icon={icon} />
          ) : page.view === 'calendar' ? (
            // ⚠️ TWO SIBLING HOSTS FOR ONE VIEW, STAGE 4B — `AgendaHost.tsx`
            // (day/days, the hour grid) and `CalendarHost.tsx` (year/month/
            // week, the day-cell grid) never both mount at once; `page`
            // narrows to `CalendarScreenProps` either way, so both read the
            // identical wire. See `AgendaHost.tsx`'s own top docblock for why
            // this is a sibling rather than a fourth arm inside
            // `CalendarHost.tsx`.
            page.calendar.mode === 'day' || page.calendar.mode === 'days' ? (
              <AgendaHost page={page} icon={icon} />
            ) : (
              <CalendarHost page={page} icon={icon} />
            )
          ) : (
            /* ⚠️ `onOpenSettings` IS `open`, THE ONE THIS SCREEN ALREADY HAS
               — see `open`'s own docblock. The list's column panel has a
               "Manage custom fields" row on a board (`list.blade.php:781-793`)
               and Blade opens it as a PANEL OVER the columns rather than as a
               page, because leaving loses their horizontal scroll. Handing
               down the opener this screen already owns keeps one
               `SpaceSettingsModal` on the page instead of a second one
               mounted from inside the list. */
            <ListHost page={page} fetchMore={fetch} surface={surface} onOpenSettings={open} icon={icon} />
          )}
        </div>
      </div>
      </MinePickerGroupProvider>
    </>
  );
}
