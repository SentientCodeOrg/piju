import type { HomeFile, HomeLatestRow, HomeMention, HomeSpaceOverview } from '@piju/core/view/homeCards';
import { dayLabel, localMoment } from '@piju/core/when/format';
import type { HomeFileRowShape } from '@piju/ui/components/app/home/HomeFileRow';
import type { HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';
import type { AssignedCardShape } from '@piju/ui/components/app/home/cards/assigned';
import type { SpaceCardShape } from '@piju/ui/components/app/home/cards/space';
import type { HomeLabels } from '@piju/ui/home-labels';
// ⚠️ IMPORTED, NOT DEFINED HERE — the desktop had a byte-identical copy of
// every one of these (`apps/desktop/src/views/homeCardModels.ts`); both now
// read `@piju/ui/components/app/home/cards/shapes`, moved there in the
// review round that found the duplication (batch H).
import { HOME_FOLD_ROWS, homeShowMore, homeLatestKey, latestCard, spaceCard } from '@piju/ui/components/app/home/cards/shapes';
export { HOME_FOLD_ROWS, homeShowMore, homeLatestKey, latestCard as homeLatestCard };

/**
 * A row's own identity, which on this device is NOT its number.
 *
 * ⚠️ `homeFiles()`/`homeMentions()` SPAN EVERY WORKSPACE THIS PHONE HOLDS, so
 * two attachments — or two entirely different tasks — can carry the same id.
 * The web's rows are one tenant's and never could. This is what the shared row
 * uses as its React key and its testID, and what it hands back to
 * {@link HomeScreen}'s `onOpen` so the container resolves the row that was
 * actually pressed rather than the first one wearing that number.
 */
export function homeFileKey(file: HomeFile): string {
  return `${file.task.tenantId}:${file.id}`;
}

/** {@link homeFileKey}, for a mention — whose row is keyed by its task, one row per task. */
export function homeMentionKey(mention: HomeMention): string {
  return `${mention.card.tenantId}:${mention.card.id}`;
}

/** `dayLabel` is day-level — the closest this client gets to `Carbon::diffForHumans()`'s hour precision. */
function dayOf(iso: string | null, today: string, locale?: string): string | null {
  const moment = iso === null ? null : localMoment(iso);

  return moment === null ? null : dayLabel(moment.day, today, locale);
}

/**
 * `HomeFile` (packages/core/view/homeCards.ts) as `HomeFileRow` needs it.
 *
 * Web facts this device cannot answer, left explicit rather than guessed:
 * - `previewKind`: always `null` — no authenticated bytes route exists on the
 *   phone yet (parity plan capability follow-on 1), so there is never
 *   anything to preview here.
 * - `by`: always `null` — `attachments` carries no uploader column locally.
 * - `openHref`/`href`/`taskHref`: all point at the parent task. There is no
 *   local route that serves file bytes to open instead, and the row's own
 *   `onOpen` already always opens the task on this device (see
 *   `HomeScreen.tsx`'s `onOpenFile`); the string value is otherwise inert on
 *   native (`primitives.native.tsx` reads `href` only to choose an
 *   accessibility role, never to navigate).
 * - `when`: day-level, not hour-precision — see {@link dayOf}.
 *
 * `rowKey` and `workspace` are the two fields the web leaves out and this
 * client fills: the first because a number is not an identity across
 * workspaces ({@link homeFileKey}), the second because a flattened list has to
 * say which workspace a row came from — `taskRowModel`'s own rule, only where
 * the account has several.
 */
export function homeFileRowModel(file: HomeFile, today: string, manyWorkspaces = true, locale?: string): HomeFileRowShape {
  const taskHref = `/items/${file.task.id}/open`;

  return {
    id: file.id,
    rowKey: homeFileKey(file),
    name: file.name,
    sizeBytes: file.sizeBytes,
    previewKind: null,
    openHref: taskHref,
    taskHref,
    href: taskHref,
    taskTitle: file.task.title,
    by: null,
    when: dayOf(file.createdAt, today, locale),
    workspace: manyWorkspaces ? file.task.workspaceName : null,
  };
}

/**
 * `HomeMention` as `HomeEventRow` needs it.
 *
 * Web facts this device cannot answer:
 * - `canEdit`: `false` — no local per-task permission cache exists yet, and
 *   it matches what the row actually offers here: `HomeScreen.tsx` passes no
 *   row-menu label for this card, so the ⋯ this flag would otherwise gate
 *   never renders in the first place.
 * - `when`: day-level, from the mentioning comment's own timestamp — see
 *   {@link dayOf}.
 *
 * `rowKey`/`workspace` are this client's own two — see {@link homeFileRowModel}.
 */
export function homeMentionRowModel(mention: HomeMention, today: string, manyWorkspaces = true, locale?: string): HomeEventRowShape {
  return {
    taskId: mention.card.id,
    rowKey: homeMentionKey(mention),
    title: mention.card.title,
    done: mention.card.done,
    kind: mention.card.type,
    canEdit: false,
    priority: mention.card.priority,
    href: `/items/${mention.card.id}/open`,
    where: mention.card.spaceName ?? '',
    when: dayOf(mention.commentedAt, today, locale) ?? '',
    snippet: mention.snippet,
    workspace: manyWorkspaces ? mention.card.workspaceName : null,
  };
}

/**
 * "Spaces" — `HomeScreen::spaceCard()`, shaped for the phone's own
 * `SpaceCardBody` through the shared `spaceCard()` (`@piju/ui/components/
 * app/home/cards/shapes`). `knownClass` answers whether this device's own
 * icon map (`HomeScreen.tsx`'s `cardGlyphs`) has the board's bare Font
 * Awesome class; when it does not, or the board's face is an uploaded
 * picture (`kind: 'image'`) — a session-authed web route this app never
 * fetches — the fallback face drops to the board's default glyph rather
 * than draw an empty box. See `shapes.ts`'s own note on `safeFace`.
 */
export function homeSpaceCardShape(overview: HomeSpaceOverview, words: HomeLabels, knownClass: (cls: string) => boolean): SpaceCardShape {
  return spaceCard(overview, words, (face) => ({
    kind: face.kind === 'emoji' ? 'emoji' : 'class',
    class: knownClass(face.class) ? face.class : 'fas fa-table-columns',
    emoji: face.emoji,
    url: null,
  }));
}
