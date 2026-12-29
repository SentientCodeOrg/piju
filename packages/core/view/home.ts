/**
 * Home: the day, the backlog, and the one control neither competitor has.
 *
 * ⚠️ FOUR OF THE WEB'S CARDS CROSS AND FOUR DO NOT, and which is which is a
 * fact about the feed rather than about the phone. Overdue, today's plan and
 * approvals read columns `TaskSyncFeed` already sends. Mentions, comments,
 * notes and blocked read four tables it does not send at all — each of those is
 * a server change and a contract test before a screen can draw it, and they are
 * listed in §9 of the design rather than half-built here.
 *
 * ⚠️ AND ASSIGNED-TO-ME IS MISSING FOR A FIFTH REASON, WHICH IS WORSE. The feed
 * sends `assigned_to` as a user id and nothing anywhere tells this client which
 * user it is. There is no `/me` and no directory endpoint, so "mine" cannot be
 * computed at all — not drawn wrongly, not approximated: computed. That is the
 * people endpoint §9 asks for, and it also unblocks avatars and the assignee
 * chip.
 */

import type { Db } from '../store/db';
import { APPROVAL, byWhen, cardsWhereEditable, pendingKeys, type Card } from './cards';
import { notHeldWhere } from './flags';
import { mineWhere } from './mine';
import { storedMe } from '../store/store';
import { addDays, compareDays, nextWeekday } from '../when/day';
import { datedDay } from '../when/format';
import { shiftPlan } from '../when/shift';

/**
 * ⚠️ NO `label` HERE. Core carries no English — see `when/format.ts`'s own
 * warning — so a option names itself by `key` only and the client that draws
 * it (the phone; the web's own `shift()` is a separate, PHP-driven dialog and
 * never reads this) supplies the word from its own lang keys.
 */
export interface ShiftOption {
  key: 'today' | 'tomorrow' | 'monday' | 'next-week';
  day: string;
  /**
   * How many tasks this option actually moves — `shiftPlan(due, day)`'s own
   * size, NOT the late count. Starting later can move a task that starting
   * today would leave where it is, so the count is per option.
   */
  count: number;
  /** Where the last task lands if this is pressed — said BEFORE it is pressed. */
  lastLands: string | null;
  lastLandsLabel: string | null;
}

export interface LateBacklog {
  cards: Card[];
  count: number;
  /** The earliest date in the backlog — the anchor the whole run slides from. */
  oldest: string | null;
  oldestLabel: string | null;
  options: ShiftOption[];
  /** Late by more than {@link STALE_DAYS} days, oldest first, at most {@link STALE_LIMIT} — the "Still relevant?" review. */
  stale: Card[];
  /** The whole set `stale` was capped from — "Review N stale" says this, not 20. */
  staleCount: number;
  /** How many of the late tasks are the reader's own (`mineOpen`) — `count` also holds teammates' tasks they can edit. */
  mineCount: number;
  /** The oldest of THOSE, named like `oldestLabel` — the late bar's "Oldest from", which must count what the headline counts. */
  mineOldestLabel: string | null;
}

/** One day of the week ahead: how many of the reader's open, unblocked tasks fall on it, and the first of them. */
export interface ComingUpDay {
  day: string;
  count: number;
  first: Card | null;
}

/** `HomeStale`'s window: a task is stale when it is due MORE than this many days ago. */
export const STALE_DAYS = 14;
const STALE_LIMIT = 20;

export interface Home {
  late: LateBacklog;
  /**
   * Today's slice of My tasks: open, not an approval, due today — timed and
   * all-day — in time order.
   *
   * ⚠️ ON THE PHONE (`home(…, { mineOnly: true })`): MY TASKS' MEMBERSHIP,
   * NOT THE WEB'S `mineOpen()`. The owner's call
   * (2026-09-22): the web card is assigned-and-timed only, but a task on the
   * reader's own board is theirs whether or not anybody is named on it, and
   * an all-day task is still today's work. Other people's tasks and what was
   * already ticked off stay out.
   */
  today: Card[];
  /** `tasks.type = 'approval'` — somebody else's task until you touch it. */
  waiting: Card[];
  /**
   * The web's "Needs you now" card — `OverviewDigest::needsYouNow()`
   * (`app/Services/OverviewDigest.php:242-259`): assigned to me, open,
   * unblocked, `due_date <= today`, ordered by due date then id, capped at
   * {@link WORK_ROWS}. Empty (`cards: []`, `count: 0`) without a stored
   * identity — there is no "assigned to me" to answer without one.
   */
  needsYou: WorkLens;
  /**
   * The web's "Due soon" card — `OverviewDigest::dueSoon()`
   * (`app/Services/OverviewDigest.php:314-327`): the same four clauses, over
   * `today < due_date <= today + WORK_SOON_DAYS`.
   */
  dueSoon: WorkCount;
  /**
   * `OverviewDigest::comingUp()` — `today + 1` through `today + {@link WORK_SOON_DAYS}`, one entry each, counted over
   * the same set as `dueSoon` BEFORE its cap, the first of a day in due-then-id order.
   */
  comingUp: ComingUpDay[];
}

/** `OverviewDigest::ROWS` — the fetch cap of a card of work. Six on the web; the same six here. */
export const WORK_ROWS = 6;

/** Late rows the needs-you card keeps when today's work could fill the cap. */
const NEEDS_YOU_LATE_SHARE = 3;

/** `DueBucket::SOON_DAYS` — the window "Due soon" opens with. */
export const WORK_SOON_DAYS = 7;

export interface WorkCount {
  /** Capped at {@link WORK_ROWS}. */
  cards: Card[];
  /** Uncapped — the whole set `cards` was capped from. */
  count: number;
}

export interface WorkLens extends WorkCount {
  /**
   * `HomeScreen::needsYou()`'s `more` — `urgency['overdue'] + urgency['today']
   * > $rows->count()`. ⚠️ Here `count` IS that urgency sum, blocked tasks
   * INCLUDED (`dueCount()` never asks `unblocked()`), so it can exceed the
   * unblocked set `cards` is drawn from: `seeAll` is `count > cards.length`
   * over those two different sets, exactly as the server compares them.
   */
  seeAll: boolean;
  /** Uncapped, in plain due-then-id order (overdue first) — the desktop tray's list; `cards` is today-first. Only `shapeHome` fills it. */
  dueOrder?: Card[];
}

/**
 * The three cards, and what the shift control would do.
 *
 * ⚠️ THE PHONE COMPUTES THE LANDING DATES. The web sends a verb and lets the
 * server do the arithmetic, deliberately, to keep one clock in play; a phone
 * with no signal has no server clock, so it computes its own and queues
 * absolute `task.schedule` commands. Right for a command log — the server never
 * re-derives what a command says — and a real divergence from the web, written
 * down here rather than discovered later.
 */
export async function home(
  db: Db, today: string,
  {
    mineOnly = false, tenantId = null, first = 1,
    /** `24h`/`12h` (plan D9) — defaults to `24h`, which reproduces every existing caller's output unchanged. */
    clock = '24h',
  }: { mineOnly?: boolean; tenantId?: number | null; first?: number; clock?: '24h' | '12h' } = {}
): Promise<Home> {
  const pending = await pendingKeys(db);
  // The rail's workspace lens: one workspace, or every one (`null`) — and never
  // what the reader snoozed or parked, so "N late" and its shift leave them be
  // (the web's `mineOpen()` and desktop's `mineOpenWhere()` hide them too).
  const held = notHeldWhere('t', today);
  const narrowed = tenantId === null
    ? { sql: held.sql, params: held.params }
    : { sql: `t.tenant_id = ? and ${held.sql}`, params: [tenantId, ...held.params] };
  const cards = await cardsWhereEditable(db, narrowed.sql, narrowed.params, today, pending, clock);

  if (!mineOnly) {
    return shapeHome(cards, today, undefined, undefined, first);
  }

  const me = await storedMe(db);
  const mine = mineWhere(me?.id ?? null, 'all', today);

  return shapeHome(
    cards, today,
    await cardsWhereEditable(db, `(${mine.sql}) and ${narrowed.sql}`, [...mine.params, ...narrowed.params], today, pending, clock),
    me?.id ?? null,
    first
  );
}

/**
 * The same three cards, over cards that came from anywhere.
 *
 * ⚠️ THE WHOLE OF `home()` EXCEPT ITS FIRST TWO LINES, AND THAT IS THE POINT.
 * The query is the only half that needs the phone's local store; the rules —
 * what counts as late, which day the shift control lands on, what the backlog
 * is called — are the product's and belong to both clients. The web reaches
 * this with rows out of Postgres and draws the same screen from the same
 * decisions. See piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 *
 * ⚠️ AND THE WEB'S HOME IS WIDER THAN THIS ONE. Four of its eight cards read
 * tables the sync feed does not send, so they are not here and must keep
 * coming from the server — this shapes the three that ARE shared, and a caller
 * drawing more composes rather than replaces.
 */
/**
 * @param mine The reader's own cards (see {@link mineWhere}). Given, Today is
 *   the phone's plan (open, not approvals, mine only); absent, it is every card
 *   due today, finished ones included — the desktop's reading, until that
 *   client decides otherwise.
 * @param first The reader's first day of the week, as an ISO weekday (1|6|7)
 *   — plan D6. Defaults to Monday, which reproduces every existing caller's
 *   output unchanged; the shift options' "next week" formula follows it.
 */
export function shapeHome(cards: Card[], today: string, mine?: Card[], assignedTo?: number | null, first = 1): Home {
  const late = cards.filter((card) => card.late).sort(byWhen);
  const oldest = late.length > 0 ? late[0].dueDate : null;

  // ⚠️ KEYED BY POSITION IN `late`, NEVER BY TASK ID. This is the one control
  // that reads across every membership at once, and two workspaces are two id
  // spaces — a task 12 in each of them is two different tasks, and a plan keyed
  // by id would drop one and move the other to the wrong day.
  const due: Record<number, string> = {};

  late.forEach((card, at) => {
    if (card.dueDate) {
      due[at] = card.dueDate;
    }
  });

  // ⚠️ ISO `1`, NEVER `first` — plan §3: "the 'Monday' shortcut stays
  // Monday." Only the "next week" anchor below follows the reader's own
  // week start.
  const monday = nextWeekday(today, 1);
  const weekStart = nextWeekday(today, first);

  // ⚠️ TOMORROW, ALONGSIDE TODAY — `HomeScreen::shift()` offers exactly these
  // two on the web; Monday and Next week are the phone's own wider reach for
  // a backlog old enough that "tomorrow" barely dents it.
  //
  // ⚠️ DEDUPED BY DAY, NOT DROPPED BY POSITION. On a Sunday the next Monday IS
  // tomorrow — two options landing on the same date is a control that looks
  // broken the moment somebody notices, so the later one is skipped.
  const wanted: { key: ShiftOption['key']; day: string }[] = [
    { key: 'today', day: today },
    { key: 'tomorrow', day: addDays(today, 1) },
    { key: 'monday', day: monday },
    { key: 'next-week', day: addDays(weekStart, 7) },
  ];

  const seenDays = new Set<string>();
  const options: ShiftOption[] = [];

  for (const { key, day } of wanted) {
    if (seenDays.has(day)) {
      continue;
    }

    seenDays.add(day);

    // ⚠️ ONE PLAN, TWO ANSWERS. The count and the last landing come out of the
    // same `shiftPlan(due, day)` the write itself queues from — never a
    // separate tally — so the preview can never say a number the write does
    // not deliver.
    const plan = shiftPlan(due, day);
    const landings = Object.values(plan);
    const lastLands = landings.length === 0 ? null : landings.reduce((latest, land) => (land > latest ? land : latest));

    options.push({
      key, day,
      count: Object.keys(plan).length,
      lastLands,
      lastLandsLabel: lastLands ? datedDay(lastLands, today) : null,
    });
  }

  // ⚠️ "MINE, OPEN, NOT AN APPROVAL" — `OverviewDigest::mineOpen()`
  // (`app/Services/OverviewDigest.php:1136`), the query every one of that
  // class's work cards starts from. Without a `mine` set (a caller that asked
  // `home()` for no identity, or the desktop's whole-board reading) neither
  // card can honestly answer "assigned to me" and both stay empty, same as
  // `today` above answers for the identity-less half of its own split.
  //
  // ⚠️ AND `mineOpen()` IS `assigned_to = me` ALONE — narrower than My tasks'
  // membership, which also counts the personal board's unassigned tasks. A
  // caller passing that wider set (the phone's `home()`) names the reader in
  // `assignedTo`; one that already passed `mineWhere(me, 'assigned')` leaves it out.
  const mineOpen = (mine ?? []).filter((card) => !card.done && card.type !== APPROVAL
    && (assignedTo === undefined || (assignedTo !== null && card.assignedTo === assignedTo)));

  // ⚠️ `card.blockedCount === 0` IS `unblocked()`
  // (`app/Services/OverviewDigest.php:1185`) ON THIS DEVICE: both read "does
  // an open dependency still name this task", the web's over
  // `task_dependencies`, this one over `withBlocked()`'s own
  // `blocker_open = 1` count — see `cards.ts`.
  const needsYouDue = mineOpen
    .filter((card) => card.dueDate !== null && card.blockedCount === 0 && compareDays(card.dueDate, today) <= 0)
    .sort(byDueThenId);
  // ⚠️ MIRROR OF `OverviewDigest::needsYouNow()`: the cap is split so late work shows even with plenty due today;
  // up to NEEDS_YOU_LATE_SHARE late rows (oldest first) are kept, a short group gives its slots to the other.
  const dueToday = needsYouDue.filter((card) => compareDays(card.dueDate as string, today) === 0);
  const dueLate = needsYouDue.filter((card) => compareDays(card.dueDate as string, today) < 0);
  const lateTake = Math.min(dueLate.length, Math.max(WORK_ROWS - dueToday.length, Math.min(NEEDS_YOU_LATE_SHARE, WORK_ROWS)));
  const needsYouAll = [...dueToday.slice(0, WORK_ROWS - lateTake), ...dueLate.slice(0, lateTake)];
  const dueSoonAll = mineOpen
    .filter((card) => card.dueDate !== null && card.blockedCount === 0
      && compareDays(card.dueDate, today) > 0 && compareDays(card.dueDate, addDays(today, WORK_SOON_DAYS)) <= 0)
    .sort(byDueThenId);
  const comingUp = Array.from({ length: WORK_SOON_DAYS }, (_, at): ComingUpDay => {
    const day = addDays(today, at + 1);
    const due = dueSoonAll.filter((card) => compareDays(card.dueDate as string, day) === 0);

    return { day, count: due.length, first: due[0] ?? null };
  });
  const needsYouCards = needsYouAll.slice(0, WORK_ROWS);
  // ⚠️ THE COUNT IS `urgency()`'s, NOT THE LIST'S — `OverviewDigest::dueCount()`
  // (`app/Services/OverviewDigest.php:1202`) counts overdue + today over
  // `mineOpen()` WITHOUT `unblocked()`, so a blocked task still owes the
  // reader a "See all" even though it is never one of the rows.
  const dueByToday = mineOpen
    .filter((card) => card.dueDate !== null && compareDays(card.dueDate, today) <= 0)
    .length;

  const mineLate = mineOpen.filter((card) => card.late).sort(byWhen);

  // ⚠️ STALE IS THE READER'S OWN OPEN TASKS (`OverviewDigest::overdueDates()` → `mineOpen()`), NOT `late` —
  // `late` is everything the reader can EDIT, teammates' tasks included, and a review would let them drop those.
  const staleAll = mineOpen
    .filter((card) => card.late && card.dueDate !== null && compareDays(card.dueDate, addDays(today, -STALE_DAYS)) < 0)
    .sort(byWhen);

  return {
    late: {
      cards: late,
      count: late.length,
      oldest,
      // ⚠️ THE OLDEST IS NAMED, because "7 tasks are late" without it is a
      // number somebody has to open a list to understand. "oldest 12 Aug" is
      // the difference between a backlog and a crisis.
      oldestLabel: oldest ? datedDay(oldest, today) : null,
      options,
      stale: staleAll.slice(0, STALE_LIMIT),
      staleCount: staleAll.length,
      mineCount: mineLate.length,
      mineOldestLabel: mineLate[0]?.dueDate ? datedDay(mineLate[0].dueDate, today) : null,
    },
    today: (mine === undefined
      ? cards.filter((card) => card.dueDate === today)
      : mine.filter((card) => card.dueDate === today && !card.done && card.type !== APPROVAL)
    ).sort(byWhen),
    waiting: cards
      .filter((card) => card.type === APPROVAL && !card.done)
      .sort(byWhen),
    needsYou: {
      cards: needsYouCards,
      count: dueByToday,
      seeAll: dueByToday > needsYouCards.length,
      dueOrder: needsYouDue,
    },
    dueSoon: {
      cards: dueSoonAll.slice(0, WORK_ROWS),
      count: dueSoonAll.length,
    },
    comingUp,
  };
}

/**
 * `OverviewDigest::needsYouNow()`/`dueSoon()`'s own order — `orderBy('due_date')
 * .orderBy('id')` — never `byWhen()`'s finer time/priority/title tie-break,
 * which those two queries do not ask for.
 */
function byDueThenId(a: Card, b: Card): number {
  const day = compareDays(a.dueDate as string, b.dueDate as string);

  return day !== 0 ? day : a.id - b.id;
}
