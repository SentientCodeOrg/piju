/**
 * "Latest tasks" and "Spaces" — the shapers, not the bodies. Pure functions
 * turning what `packages/core/view/homeCards.ts` reads (`HomeLatestRow`,
 * `HomeSpaceOverview`) into the props `AssignedCardBody`/`SpaceCardBody`
 * (this same directory) draw — `HomeScreen::assignedCard()`/`spaceCard()`'s
 * own arithmetic, shared by the desktop and the phone so neither ports the
 * other's copy of it.
 *
 * ⚠️ MOVED HERE FROM `apps/desktop/src/views/homeCardModels.ts` (review
 * round, batch H). The phone had grown a byte-for-byte twin of `latestRow()`/
 * `latestCard()`/`spaceCard()` in its own `homeCardModels.ts` — exactly the
 * "port it twice" this repo's own rule forbids. Both apps' `homeCardModels.ts`
 * now re-export these under the same names their own callers already use, so
 * neither call site needed to change.
 *
 * ⚠️ DOM-FREE. No React, no platform import — only types from `@piju/core`
 * and this package's own shape/label types. A container's OWN facts (which
 * rows this reader may edit, which Font Awesome classes it can actually
 * draw) come in as parameters rather than being decided here.
 */

import type { Card } from '@piju/core/view/cards';
import type { ComingUpDay } from '@piju/core/view/home';
import { newForYou, type HomeLatestRow, type HomeMention, type HomeSpaceOverview } from '@piju/core/view/homeCards';
import { dayLabel, localMoment } from '@piju/core/when/format';
import type { HomeLabels } from '@piju/ui/home-labels';
import type { HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';
import type { ShowMoreShape } from '@piju/ui/components/app/home/ShowMore';
import type { ComingUpShape } from '@piju/ui/components/app/home/ComingUp';
import type { AssignedCardShape } from './assigned';
import type { SpaceCardShape } from './space';

/** `HomeScreen::FOLD_ROWS` — the web's own draw cap, shared by every card here. */
export const HOME_FOLD_ROWS = 3;

/** A cap on what is DRAWN, never on what was fetched — see `ShowMore.tsx`'s own docblock. */
export function homeShowMore(total: number, label: (count: number) => string): ShowMoreShape | null {
  if (total <= HOME_FOLD_ROWS) {
    return null;
  }

  return { text: label(total - HOME_FOLD_ROWS), from: HOME_FOLD_ROWS };
}

/** `dayLabel` is day-level, and English unless the client calls `setDateLocale` (desktop and phone do, the web does not) — the closest either client gets to `Carbon::diffForHumans()`'s hour precision. */
function dayOf(iso: string | null, today: string, locale?: string): string | null {
  const moment = iso === null ? null : localMoment(iso);

  return moment === null ? null : dayLabel(moment.day, today, locale);
}

/** A "Latest tasks" row's own identity — `homeFileKey()`'s twin, one row per task. */
export function homeLatestKey(row: HomeLatestRow): string {
  return `${row.card.tenantId}:${row.card.id}`;
}

/** `HomeScreen::eventRows($rows, false)` — `canEdit` is the caller's own permission check: the desktop's `mineRowFacts()`, the phone's own `() => true` (no local permission cache yet — the row offers nothing a `rowMenuLabel` of `null` would gate anyway). */
export function latestRow(row: HomeLatestRow, today: string, manyWorkspaces: boolean, canEdit: (card: Card) => boolean, locale?: string): HomeEventRowShape {
  const { card } = row;

  return {
    taskId: card.id, rowKey: homeLatestKey(row), title: card.title, done: card.done, kind: card.type || 'task',
    canEdit: canEdit(card), priority: card.priority, href: `/items/${card.id}/open`, where: row.spaceName,
    when: dayOf(row.at, today, locale) ?? '', snippet: null, workspace: manyWorkspaces ? card.workspaceName : null,
  };
}

/** What {@link latestCard} needs from its caller — a subset of the desktop's own `HomeRowFacts` (its `parents` map is `homeTaskRowModel`'s alone), so the desktop's existing `facts` object satisfies this as-is. */
export interface LatestCardFacts {
  today: string;
  words: HomeLabels;
  canEdit: (card: Card) => boolean;
  /** The reader's language for a row's "when"; absent, `dayLabel`'s own default. */
  locale?: string;
}

/** `HomeScreen::assignedCard()` — the badge is the assigned list's, whichever tab shows. */
export function latestCard(
  assigned: readonly HomeLatestRow[], added: readonly HomeLatestRow[], facts: LatestCardFacts, manyWorkspaces: boolean, showMoreLabel: (count: number) => string
): AssignedCardShape {
  const { today, words, canEdit, locale } = facts;
  const panel = (rows: readonly HomeLatestRow[], empty: string) => ({
    rows: rows.map(row => latestRow(row, today, manyWorkspaces, canEdit, locale)), empty, showMore: homeShowMore(rows.length, showMoreLabel),
  });

  return {
    card: 'assigned', name: words.assigned, glyph: 'fas fa-inbox', count: assigned.length, face: null,
    tabs: { assigned: words.assignedToYou, added: words.addedByYou, label: words.assigned },
    assigned: panel(assigned, words.noneAssigned),
    added: panel(added, words.noneAdded),
  };
}

/**
 * `HomeScreen::forYou()` — a hand-over or a mention as one row, newest first. A mention keeps its snippet and is
 * never editable here (the desktop's own `homeMentionRowModel` says the same); it is the same shape `latestRow` draws.
 */
export function forYouRow(entry: ReturnType<typeof newForYou>[number], today: string, manyWorkspaces: boolean, canEdit: (card: Card) => boolean, locale?: string): HomeEventRowShape {
  if (entry.kind === 'assigned') {
    return latestRow(entry.row, today, manyWorkspaces, canEdit, locale);
  }

  const { card } = entry.mention;

  return {
    taskId: card.id, rowKey: `${card.tenantId}:${card.id}`, title: card.title, done: card.done, kind: card.type || 'task',
    canEdit: false, priority: card.priority, href: `/items/${card.id}/open`, where: card.spaceName ?? '',
    when: dayOf(entry.mention.commentedAt, today, locale) ?? '', snippet: entry.mention.snippet, workspace: manyWorkspaces ? card.workspaceName : null,
  };
}

/**
 * `HomeScreen::assignedCard()` with its `forYou` panel (Q11): assigned and mentions merged newest first under the
 * "For you" tab, "Added by you" kept. `latestCard()` is untouched — it still reaches the phone, which never sends `forYou`.
 */
export function forYouCard(
  assigned: readonly HomeLatestRow[], added: readonly HomeLatestRow[], mentions: readonly HomeMention[],
  facts: LatestCardFacts, manyWorkspaces: boolean, showMoreLabel: (count: number) => string
): AssignedCardShape {
  const base = latestCard(assigned, added, facts, manyWorkspaces, showMoreLabel);
  const rows = newForYou(assigned, mentions).map(entry => forYouRow(entry, facts.today, manyWorkspaces, facts.canEdit, facts.locale));

  return {
    ...base,
    tabs: { ...base.tabs, forYou: facts.words.forYou },
    forYou: { rows, empty: facts.words.noneAssigned, showMore: homeShowMore(rows.length, showMoreLabel) },
  };
}

/**
 * `HomeScreen::comingUp()` for a client with no server: the seven days `shapeHome().comingUp` counted, each as a cell.
 * The weekday and the day number come from `toLocaleDateString`, like `dayMonth`. `href` is '' — desktop and phone
 * route a cell through `onOpenDay`, never a link — and `pull` is the first day's first task with the due date and time
 * it holds NOW, which is what an undo posts back.
 */
export function comingUpShape(days: readonly ComingUpDay[], words: HomeLabels, locale: string): ComingUpShape {
  const pull = days.find(day => day.first !== null);

  return {
    heading: words.comingUp,
    week: { label: words.weekView, href: '' },
    days: days.map(({ day, count, first }) => {
      const [year, month, date] = day.split('-').map(Number);

      return {
        day, name: new Date(year, month - 1, date).toLocaleDateString(locale, { weekday: 'short' }), date: String(date),
        first: first?.title ?? null, firstId: first?.id ?? null, more: count > 1 ? words.dayMore(count - 1) : null, href: '',
      };
    }),
    pull: pull?.first ? { label: words.pullOne, taskId: pull.first.id, day: pull.day, time: pull.first.dueTime } : null,
  };
}

/** The href "See all" carries on a space card — answered by the desktop's own link guard, never navigated; inert on native. */
export const spaceHref = (spaceId: number): string => `/spaces/${spaceId}`;

/**
 * `HomeScreen::spaceCard()` for a board this device holds. `safeFace`
 * defaults to the identity — the desktop's own webview can draw any Font
 * Awesome class and load an uploaded picture through its authenticated
 * session, so it passes nothing and gets the board's real face back
 * unchanged. A native container CANNOT load a picture at all (the upload
 * route is session-authed HTTP the app never fetches) and can only draw the
 * handful of classes its own icon set maps — it passes a `safeFace` that
 * drops `kind: 'image'` to the default glyph and falls the same way for an
 * unmapped class, rather than draw an empty box.
 */
export function spaceCard(
  overview: HomeSpaceOverview, words: HomeLabels, safeFace: (face: HomeSpaceOverview['face']) => HomeSpaceOverview['face'] = (face) => face
): SpaceCardShape {
  const { open, late, doneWeek, unassigned, others } = overview;
  const total = Math.max(1, open);
  const share = (count: number) => Math.min(100, Math.round((count / total) * 100));
  const shares = overview.members.map(member => ({ name: member.name, open: member.open, share: share(member.open), elsewhere: false }));

  if (unassigned > 0) {
    shares.push({ name: words.space.unassigned, open: unassigned, share: share(unassigned), elsewhere: true });
  }

  const href = spaceHref(overview.spaceId);
  const face = safeFace(overview.face);

  return {
    card: `space${overview.slot}`, name: overview.name, glyph: face.class, count: open, face,
    board: { id: overview.spaceId, name: overview.name, href, face },
    noneText: null,
    figures: [
      { value: open, label: words.space.open, tone: 'plain' },
      { value: late, label: words.space.late, tone: late > 0 ? 'late' : 'plain' },
      { value: overview.soon, label: words.space.soon, tone: 'plain' },
      { value: doneWeek, label: words.space.done, tone: doneWeek > 0 ? 'done' : 'plain' },
    ],
    quiet: open === 0 ? words.space.quiet : null,
    loadHeading: open === 0 ? null : words.space.load,
    shares: open === 0 ? [] : shares,
    others: open !== 0 && others > 0 ? words.space.others(others) : null,
    more: { href, label: words.seeAll },
  };
}
