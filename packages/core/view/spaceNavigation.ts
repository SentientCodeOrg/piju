import type { Db } from '../store/db';
import { storedSpaceVisits, mergeSpaceVisits, spaceVisitStatement, legacyVisitQueueStatement, forgetSpaceVisitsStatement } from '../store/spaceVisits';
import { defaultWorkspaceOf } from '../store/store';
export { SPACE_VISITS, MAX_SPACE_VISITS } from '../store/spaceVisits';
import { fold } from '../prose/fold';
import { boards, type BoardsList, type BoardSummary } from './boards';

export interface NavigationSpace {
  key: string;
  id: number;
  tenantId: number;
  name: string;
  workspace: string;
  pinned: boolean;
  taskCount: number;
  href?: string;
  face?: { kind: 'image' | 'emoji' | 'class'; class: string; emoji: string | null; url: string | null };
  color?: string | null;
  lateText?: string | null;
  lateTitle?: string | null;
  canManage?: boolean;
  canPin?: boolean;
}

export type SpaceQuickFilter = 'all' | 'pinned' | 'recent';

export function navigationFace(board: BoardSummary): NonNullable<NavigationSpace['face']> {
  return { kind: board.image ? 'image' : board.emoji ? 'emoji' : 'class', url: board.image ?? null,
    emoji: board.emoji, class: board.icon || 'fas fa-table-columns' };
}

export async function recentSpaceKeys(db: Db): Promise<string[]> {
  return Object.keys(mergeSpaceVisits(await storedSpaceVisits(db)));
}

export async function rememberSpaceVisit(db: Db, tenantId: number, id: number, now = Date.now()): Promise<void> {
  // A visit has no minted IDs or collapse behavior. Queue and overlay are plain
  // statements so navigation waits behind sync, rather than opening a nested tx.
  await db.alone([
    legacyVisitQueueStatement(),
    { sql: "insert into queue (tenant_id, type, args, at) values (?, 'space.visit', ?, ?)",
      params: [tenantId, JSON.stringify({ space_id: id, at: now }), now] },
    spaceVisitStatement(`${tenantId}:${id}`, now),
  ]);
}

/** Omit keys to clear the whole recent history, across workspaces. */
export async function forgetSpaceVisits(db: Db, keys?: readonly string[]): Promise<void> {
  const visits = Object.fromEntries(Object.entries(await storedSpaceVisits(db))
    .filter(([key]) => keys === undefined || keys.includes(key)).map(([key, at]) => [key, Math.max(0, at)]));
  if (Object.keys(visits).length === 0) return;
  const workspace = await defaultWorkspaceOf(db);
  if (!workspace) return;
  await db.alone([
    legacyVisitQueueStatement(),
    { sql: "insert into queue (tenant_id, type, args, at) values (?, 'space.visits.forget', ?, ?)",
      params: [workspace.tenantId, JSON.stringify({ visits }), Date.now()] },
    forgetSpaceVisitsStatement(visits),
  ]);
}

/** Uses the device's access-reconciled directory. */
export async function navigationSpaces(db: Db): Promise<NavigationSpace[]> {
  return (await boards(db)).workspaces.flatMap(workspace => workspace.boards
    .filter(board => !board.personal)
    .map(board => ({ key: `${board.tenantId}:${board.spaceId}`, id: board.spaceId, tenantId: board.tenantId,
      name: board.name, workspace: workspace.name, pinned: board.pinned, taskCount: board.open, face: navigationFace(board), color: board.color })));
}

export function matchingSpaces(spaces: readonly NavigationSpace[], query: string): NavigationSpace[] {
  const term = fold(query.trim());
  return spaces.filter(space => fold(`${space.name} ${space.workspace}`).includes(term));
}

/** History is intersected with today's directory: lost access never leaves a shortcut. */
export function recentSpaces(spaces: readonly NavigationSpace[], keys: readonly string[]): NavigationSpace[] {
  const visible = new Map(spaces.map(space => [space.key, space]));
  return keys.flatMap(key => visible.has(key) ? [visible.get(key)!] : []);
}

/** One workspace entry per visited board preserves order across workspaces. */
export async function recentlyOpenedBoards(db: Db): Promise<BoardsList> {
  const [directory, keys] = await Promise.all([boards(db), recentSpaceKeys(db)]);
  const visible = new Map<string, BoardsList['workspaces'][number]>(directory.workspaces.flatMap(workspace => workspace.boards.filter(board => !board.personal)
    .map(board => [`${board.tenantId}:${board.spaceId}`, { tenantId: workspace.tenantId, name: workspace.name, boards: [board] }] as [string, BoardsList['workspaces'][number]])));
  return { workspaces: keys.flatMap(key => visible.has(key) ? [visible.get(key)!] : []) };
}

export function filterSpaces(spaces: readonly NavigationSpace[], filter: SpaceQuickFilter, visits: readonly string[]): NavigationSpace[] {
  return filter === 'recent' ? recentSpaces(spaces, visits) : spaces.filter(space => filter !== 'pinned' || space.pinned);
}
