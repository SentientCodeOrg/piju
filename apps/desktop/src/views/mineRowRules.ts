/**
 * My Tasks' per-row rules, UI-free, for the row's inline priority/due/assignee
 * cells and the row menu to share: who may be assigned, the quick due dates,
 * and whether the reader may edit the task at all.
 */

import { addDays, nextWeekday, weekdayOf } from '@piju/core/when/day';
import { ROLE_RANK, strongestRole } from '@piju/core/view/drawer';

export interface Person { id: number; name: string; initials?: string | null; avatar?: string | null }

/**
 * `row.ts`'s `quickDates()` over a `Y-m-d` day. "This weekend" is today on a
 * Saturday or Sunday; "Next Monday" is tomorrow on a Sunday.
 */
export function quickDates(today: string): { today: string; tomorrow: string; weekend: string; monday: string; week: string } {
  return {
    today,
    tomorrow: addDays(today, 1),
    weekend: weekdayOf(today) >= 6 ? today : nextWeekday(today, 6),
    monday: nextWeekday(today, 1),
    week: addDays(today, 7),
  };
}

/**
 * Who a row's task may be assigned to, besides nobody. A task at home on the
 * reader's personal board offers the reader alone — the board is private
 * (`MyTasksController::personalAssignable`); any other board offers its
 * workspace's people (`team`, already one workspace's — never another's).
 */
export function assignablePeople(homeIsPersonal: boolean, me: Person | null, team: readonly Person[]): Person[] {
  if (homeIsPersonal) {
    if (!me) return [];
    // One lookup for the single "me" entry, never one per drawn option —
    // `team` already carries the initials the row's own disc wants.
    const found = team.find(person => person.id === me.id);
    return [{ id: me.id, name: me.name, initials: found?.initials ?? null, avatar: found?.avatar ?? null }];
  }
  return team.map(({ id, name, initials, avatar }) => ({ id, name, initials: initials ?? null, avatar: avatar ?? null }));
}

/**
 * `team` narrowed to who can see board `spaceId` — `SpaceController::assignableAdmins()`,
 * which `TaskService::assign()` enforces. No `spaces` (an older server) keeps the person.
 */
export function viewersOf<P extends { spaces?: number[] | null }>(team: readonly P[], spaceId: number): P[] {
  return team.filter(person => !person.spaces || person.spaces.includes(spaceId));
}

/** The assign choices in order: Unassigned (`id: null`) first, then {@link assignablePeople}. */
export function assignOptions(people: readonly Person[], unassigned: string): { id: number | null; name: string; initials?: string | null; avatar?: string | null }[] {
  return [{ id: null, name: unassigned, initials: null, avatar: null }, ...people];
}

/**
 * The drawer's `canEdit` off the reader's roles on the task's boards
 * (`taskRoles()`): null when the server never sent roles.
 */
export function canEditFrom(roles: readonly string[] | null): boolean | null {
  const strongest = strongestRole(roles);
  return strongest === null ? null : strongest >= ROLE_RANK.editor;
}

/** Whether a write is offered: "cannot say" (null) keeps it, the way an older server's rows always were. */
export function mayEdit(canEdit: boolean | null | undefined): boolean {
  return canEdit !== false;
}
