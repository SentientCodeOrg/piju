import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';

/**
 * Where the work screen stood, and its unsent words, across a keyed remount —
 * a language switch or B2's launch refresh (`DesktopRoot` keys the tree on the
 * locale). The web's switch is `redirect()->back()`: same page, same drafts.
 * Keyed on the profile (its name and its own `Db`), so another account never
 * inherits it; the runtime forgets it whenever a profile closes.
 */
let held: { db: object; profileId: string | undefined; route: unknown; drafts: Record<string, unknown>; settings?: string | null; sectionBack?: unknown } | null = null;

export function keptPlace<Route, Draft, Tab = string>(db: object, profileId: string | undefined): { route: Route; drafts: Record<string, Draft>; settings?: Tab | null; sectionBack?: Route } | null {
  return held?.db === db && held.profileId === profileId ? held as { route: Route; drafts: Record<string, Draft>; settings?: Tab | null; sectionBack?: Route } : null;
}

/**
 * `settings`: the Settings tab open over the route — Profile's language
 * change remounts back onto it. `sectionBack`: Workspace settings' own way
 * out (S0), kept the same way.
 */
export function keepPlace(db: object, profileId: string | undefined, route: unknown, drafts: Record<string, unknown>, settings: string | null = null, sectionBack?: unknown): void {
  held = { db, profileId, route, drafts, settings, sectionBack };
}

/** One draft a task window handed over, kept at once: a quit does not wait for the screen to redraw. */
export function keepDraftNow(db: object, key: string, draft: unknown): void {
  if (held?.db === db) held = { ...held, drafts: { ...held.drafts, [key]: draft } };
}

/** Unsent comments across a quit: names of the draft fields nothing else saves as the box is left. */
const COMMENT_FIELDS = ['comment', 'commentPersonal', 'editComment'];
const COMMENTS_MARK = 'kept_comments';

/** The half-written comments on the tasks of `db`'s profile, by draft key. */
export function keptComments(db: object): Record<string, Record<string, unknown>> {
  if (held?.db !== db) return {};
  return Object.fromEntries(Object.entries(held.drafts).flatMap(([key, draft]) => {
    const fields = Object.entries((draft ?? {}) as Record<string, unknown>).filter(([name, value]) => COMMENT_FIELDS.includes(name) && value !== undefined);
    return fields.some(([name]) => name !== 'commentPersonal') ? [[key, Object.fromEntries(fields)]] : [];
  }));
}

export function saveComments(db: Db): Promise<void> {
  const comments = keptComments(db);
  return writeMark(db, COMMENTS_MARK, Object.keys(comments).length === 0 ? '' : JSON.stringify(comments));
}

/** Read once and cleared: from here they live in memory, and a comment sent since must not come back. */
export async function restoreComments(db: Db, profileId: string): Promise<void> {
  const raw = await readMark(db, COMMENTS_MARK);
  if (!raw) return;
  keepPlace(db, profileId, { kind: 'home' }, JSON.parse(raw) as Record<string, unknown>);
  await writeMark(db, COMMENTS_MARK, '');
}

export function forgetPlace(): void {
  held = null;
}
