/**
 * O14/O15: the phone's workspace lens, its list of workspaces and their pictures.
 *
 * ⚠️ ONE PROCESS-WIDE STORE, HYDRATED BY `Shell`, NOT A FIELD OF `App`. Home,
 * My tasks, Spaces, Notes, Plan, Focus and the task drawer all read the lens
 * (and the drawer, the picture), and none of them should have to ask SQLite for
 * a directory of a handful of rows — `Shell` reads it once and writes it here.
 *
 * ⚠️ THE LENS NARROWS WHAT A SCREEN SHOWS, NEVER WHERE A NEW TASK LANDS
 * (`captureTarget`, the composer's own picker) — desktop's `useRailLens`
 * semantics. A lens naming a workspace the reader no longer belongs to, or
 * any lens with fewer than two workspaces, reads as "every workspace".
 */

import React, { useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';

import { mobileLabels } from '@piju/ui/mobile-labels';
import type { StoredWorkspace } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { writeLens } from './nav';
import { useApp } from './state';
import { colour, space, text, themed } from './theme';

interface LensState {
  lens: number | null;
  workspaces: StoredWorkspace[];
  /** Local file URIs of the workspaces' pictures, by tenant id. */
  pictures: Record<number, string>;
  /** Whether `workspaces` has been read at all — before that a stored lens is trusted as it is. */
  loaded: boolean;
}

const EMPTY: LensState = { lens: null, workspaces: [], pictures: {}, loaded: false };
let state: LensState = EMPTY;
const listeners = new Set<() => void>();

export function patchLens(next: Partial<LensState>): void {
  state = { ...state, ...next };
  listeners.forEach((one) => one());
}

const subscribe = (one: () => void): (() => void) => { listeners.add(one); return () => { listeners.delete(one); }; };
export const currentLens = (): LensState => state;
const snapshot = (): LensState => state;

/** Tests are many mounts in one process; this is the process boundary they lack. */
export function forgetLens(): void {
  state = EMPTY;
  listeners.forEach((one) => one());
}

/** Seeds the directory directly — the tests' way in, and `Shell`'s once it has read it. */
export function setWorkspaceDirectory(workspaces: StoredWorkspace[]): void {
  patchLens({ workspaces, loaded: true });
}

/** The tap: this process changes at once, the mark follows. */
export function chooseLens(db: Db, tenantId: number | null): Promise<void> {
  patchLens({ lens: tenantId });

  return writeLens(db, tenantId);
}

/** The workspace every lens-aware screen is narrowed to, or `null` for all of them. */
export function useWorkspaceLens(): number | null {
  const { lens, workspaces, loaded } = useSyncExternalStore(subscribe, snapshot);

  if (lens === null || !loaded) return lens;

  return workspaces.length > 1 && workspaces.some((one) => one.tenantId === lens) ? lens : null;
}

export function useWorkspaces(): { workspaces: StoredWorkspace[]; pictures: Record<number, string> } {
  return useSyncExternalStore(subscribe, snapshot);
}

/** Alphabetical, as desktop's `lensFor` — never the store's default-first order. */
export const sortedByName = (list: readonly StoredWorkspace[]): StoredWorkspace[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name) || a.tenantId - b.tenantId);

/** Inbox news per workspace: the refusals the Inbox names plus the things that moved, each by its own `tenantId`. */
export function unreadByWorkspace(...lists: readonly (readonly { tenantId: number }[] | undefined)[]): Record<number, number> {
  const counts: Record<number, number> = {};

  for (const list of lists) for (const one of list ?? []) counts[one.tenantId] = (counts[one.tenantId] ?? 0) + 1;

  return counts;
}

/** What the header button and the rows say for a lens. */
export function lensName(words: ReturnType<typeof mobileLabels>, workspaces: readonly StoredWorkspace[], lens: number | null): string {
  return lens === null ? words.allWorkspaces : workspaces.find((one) => one.tenantId === lens)?.name ?? words.allWorkspaces;
}

/** "Showing :name only." with the way back — desktop's `LensNote`, at the top of each narrowed screen's content. */
export function LensNote(): React.ReactElement | null {
  const app = useApp();
  const lens = useWorkspaceLens();
  const { workspaces } = useWorkspaces();
  const words = mobileLabels(app.locale);

  if (lens === null) return null;

  return (
    <View style={noteStyles.note} testID="workspace-lens-note">
      <Text style={[text.small, noteStyles.said]} numberOfLines={2}>{words.lensNarrowed.replace(':name', lensName(words, workspaces, lens))}</Text>
      <Pressable onPress={() => { void chooseLens(app.db, null); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={words.lensClear} testID="workspace-lens-clear">
        <Text style={[text.small, { color: colour.accentDeep }]}>{words.lensClear}</Text>
      </Pressable>
    </View>
  );
}

const noteStyles = themed(() => ({
  note: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  said: { flex: 1 },
}));
