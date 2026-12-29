/**
 * Who else is writing a comment on, or editing the description of, the task
 * open on this screen — the web's `TaskSurface.tsx` rules, shared by both apps.
 *
 * ⚠️ NAMES COME FROM `resolve`, NEVER FROM THE WIRE. The caller passes the
 * board's own people (the store's `storedPeople`); an id it does not know is
 * dropped, so a whisper can at worst name another member of the same board.
 *
 * ⚠️ PURE. No socket, no React, an injected clock: `wire/live`'s
 * `createLiveSocket` feeds `arrive`, a screen reads `names` and asks
 * `shouldSay` before each whisper it sends, and `said` once one went out.
 */

import { EDITING, TYPING, type Doing, type Whisper } from '../wire/live';

/** A notice outlives its last whisper by this long — the web's `TYPING_GOOD_FOR`. */
export const GOOD_FOR = 5000;
/** At most one whisper per kind this often — the web's `TYPING_EVERY`. */
export const EVERY = 2500;

export interface PresenceOptions {
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  now?: () => number;
  goodFor?: number;
  every?: number;
}

export interface Presence {
  /** Forget everybody and listen for this task; `viewerId`'s own whispers are dropped. */
  forTask(taskId: number | null, viewerId: number | null, resolve: (by: number) => string | undefined): void;
  arrive(kind: string, payload: Whisper): void;
  /** In arrival order; the same array until something changes. */
  names(kind: Doing): string[];
  /** True unless this kind was `said` less than `every` ago. */
  shouldSay(kind: Doing): boolean;
  /** A whisper of this kind actually went out: the throttle starts now. */
  said(kind: Doing): void;
  clear(): void;
  onChange(listener: () => void): () => void;
}

export function createPresence(options: PresenceOptions): Presence {
  const { setTimer, clearTimer, now = Date.now, goodFor = GOOD_FOR, every = EVERY } = options;
  const kinds = [TYPING, EDITING] as const;
  const people = { typing: new Map<number, string>(), editing: new Map<number, string>() };
  const timers = { typing: new Map<number, unknown>(), editing: new Map<number, unknown>() };
  const shown: Record<Doing, string[]> = { typing: [], editing: [] };
  const saidAt: Record<Doing, number> = { typing: -Infinity, editing: -Infinity };
  const listeners = new Set<() => void>();

  let taskId: number | null = null;
  let viewerId: number | null = null;
  let resolve: (by: number) => string | undefined = () => undefined;

  const changed = (kind: Doing): void => {
    shown[kind] = Array.from(people[kind].values());
    listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // One screen's bug is not the next one's.
      }
    });
  };

  const clear = (): void => {
    for (const kind of kinds) {
      timers[kind].forEach((timer) => clearTimer(timer));
      timers[kind].clear();

      if (people[kind].size > 0) {
        people[kind].clear();
        changed(kind);
      }
    }
  };

  return {
    forTask(task, viewer, names) {
      clear();
      taskId = task;
      viewerId = viewer;
      resolve = names;
      saidAt.typing = saidAt.editing = -Infinity;
    },

    arrive(kind, payload) {
      if (kind !== TYPING && kind !== EDITING) return;
      if (taskId === null || payload.task_id !== taskId || payload.by === viewerId) return;

      let name: string | undefined;

      try {
        name = resolve(payload.by);
      } catch {
        return;
      }

      if (typeof name !== 'string' || name === '') return;

      const by = payload.by;
      const running = timers[kind].get(by);

      if (running !== undefined) clearTimer(running);

      timers[kind].set(by, setTimer(() => {
        timers[kind].delete(by);
        people[kind].delete(by);
        changed(kind);
      }, goodFor));

      if (people[kind].get(by) !== name) {
        people[kind].set(by, name);
        changed(kind);
      }
    },

    names: (kind) => shown[kind],

    shouldSay: (kind) => now() - saidAt[kind] >= every,

    said(kind) {
      saidAt[kind] = now();
    },

    clear,

    onChange(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}
