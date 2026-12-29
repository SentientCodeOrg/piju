/**
 * Where a sheet route's own props live (D23).
 *
 * ⚠️ A ROUTE'S PARAMS CARRY ONLY A TICKET. React Navigation's rule against
 * callbacks in params protects state persistence and deep links — this app
 * has neither (D6) — but a callback still cannot round-trip through
 * navigation state, so it is kept here instead, in a module map keyed by a
 * fresh ticket per open. `useSheet` pushes and writes the entry;
 * `useSheetRoute`, on the route the other end, reads it back and deletes it
 * when the route is removed.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  CommonActions, StackActions, createNavigationContainerRef, useNavigation, useRoute, usePreventRemove,
  type NavigationProp, type NavigationState, type ParamListBase, type PartialState,
} from '@react-navigation/native';

/** The one container ref every door in the app navigates through (D6). */
export const nav = createNavigationContainerRef<ParamListBase>();

interface TaskRouteParams { tenantId: number; id: number; clientToken?: string | null; real?: number }

/** D21: the most drawers stacked at once; the next one replaces the top. */
export const MAX_DRAWERS = 5;

/**
 * Open a task's drawer (D21). Already stacked: pop back to it. From inside a
 * drawer: another one over it, up to {@link MAX_DRAWERS}, then the top one is
 * replaced. From outside (a row, a notification, quick add's Open): it
 * replaces the topmost drawer, as the one shared drawer always did.
 *
 * ⚠️ "ALREADY STACKED" IS THE SAME TASK UNDER ANY OF ITS NAMES: the id it was
 * opened with, the real id it settled to (`real`), or its create token — or a
 * local drawer reached again by its real id would be stacked twice.
 *
 * ⚠️ EVERY DRAWER THIS REMOVES SAVES FIRST — its own `beforeRemove` holds the
 * action until the save lands (D22) — so each is ONE action, never a pop then
 * a replace that would land on whatever the held pop left on top.
 */
export function showTask(task: TaskRouteParams, inside: boolean): void {
  const root = nav.getRootState();
  const routes = root?.routes ?? [];
  const drawers = routes.filter((one) => one.name === 'task');
  const same = (one: { params?: object }) => {
    const was = one.params as TaskRouteParams;

    return was.tenantId === task.tenantId && (was.id === task.id || was.real === task.id
      || (task.clientToken != null && was.clientToken === task.clientToken));
  };
  const found = drawers.find(same);

  // ⚠️ `popTo` WITH THE FOUND ROUTE'S OWN PARAMS: a navigate would swap in
  // these, and a notification's null token would re-key its kept comment.
  if (found) {
    nav.dispatch({ ...StackActions.popTo('task', found.params), target: root?.key });

    return;
  }

  if (drawers.length === 0 || (inside && drawers.length < MAX_DRAWERS)) {
    nav.dispatch({ ...StackActions.push('task', task), target: root?.key });

    return;
  }

  // ⚠️ THE TOPMOST DRAWER, NOT THE TOP ROUTE: a picker over it goes too.
  const at = routes.lastIndexOf(drawers[drawers.length - 1]);
  const state = { index: at, routes: [...routes.slice(0, at), { name: 'task', params: task }] } as unknown as PartialState<NavigationState>;

  nav.dispatch({ ...CommonActions.reset(state), target: root?.key });
}


function sameTask(route: { name: string; params?: object }, task: { tenantId: number; id: number }): boolean {
  if (route.name !== 'task') return false;
  const was = route.params as TaskRouteParams;

  return was.tenantId === task.tenantId && (was.id === task.id || was.real === task.id);
}

/**
 * A merge's aftermath on the root stack (D21's "one drawer per task"), called
 * once the merge sheet is already popped (fix round, finding 1):
 *
 * - the CURRENT drawer's own task was absorbed: its route is REPLACED with
 *   the survivor's, the same "topmost drawer" reset `showTask` (`Shell.tsx`)
 *   uses for a task made elsewhere — never pushed over it, which would leave
 *   a dead drawer one back-tap away.
 * - a DIFFERENT drawer, lower in the stack, named the absorbed task (open A,
 *   open B on top, merge A into B from B): dropped outright, so a later back
 *   never lands on a task that is gone.
 */
export function settleMergedDrawers(
  current: { tenantId: number; id: number },
  survivor: TaskRouteParams,
  absorbed: { tenantId: number; id: number },
): void {
  const root = nav.getRootState();
  const routes = root?.routes ?? [];

  if (current.id === absorbed.id) {
    const at = routes.findIndex((one) => sameTask(one, current));

    if (at === -1) return;

    const state = { index: at, routes: [...routes.slice(0, at), { name: 'task', params: survivor }] } as unknown as PartialState<NavigationState>;

    nav.dispatch({ ...CommonActions.reset(state), target: root?.key });

    return;
  }

  const at = routes.findIndex((one) => sameTask(one, absorbed));

  if (at === -1) return;

  const next = routes.filter((_, index) => index !== at);
  const state = { index: next.length - 1, routes: next } as unknown as PartialState<NavigationState>;

  nav.dispatch({ ...CommonActions.reset(state), target: root?.key });
}

interface Entry { props: unknown; listeners: Set<() => void>; mounted: boolean }

const registry = new Map<string, Entry>();
let seq = 0;

function ticketsIn(state: NavigationState | PartialState<NavigationState> | undefined, out = new Set<string>()): Set<string> {
  for (const route of state?.routes ?? []) {
    const ticket = (route.params as { ticket?: unknown } | undefined)?.ticket;

    if (typeof ticket === 'string') out.add(ticket);
    ticketsIn(route.state, out);
  }

  return out;
}

// ⚠️ A ROUTE PUSHED AND REMOVED BEFORE IT EVER MOUNTED has no cleanup to drop
// its ticket, so every state change sweeps the unmounted ones. `getRootState()`,
// NOT the event's own state: the store is synchronous, the event can be a
// commit behind, and a stale one would sweep a push that has not drawn yet.
nav.addListener('state', () => {
  const live = ticketsIn(nav.getRootState());

  for (const [ticket, entry] of registry) {
    if (!entry.mounted && !live.has(ticket)) registry.delete(ticket);
  }
});

/**
 * Pop the route `key` itself, if it is still there.
 *
 * ⚠️ NEVER `goBack()` FOR A ROUTE THAT MAY NOT BE ON TOP: StackRouter honours
 * `source` only when `target` names its own state, so a bare pop removes
 * whatever is on top — a note pushed a moment ago, another drawer.
 */
export function popRoute(navigation: { getState(): NavigationState | undefined; dispatch: NavigationProp<ParamListBase>['dispatch'] }, key: string): void {
  const state = navigation.getState();

  if (state?.routes.some((one) => one.key === key)) {
    navigation.dispatch({ ...StackActions.pop(), source: key, target: state.key });
  }
}

/** Test seam only — how many tickets are still held, to prove one is dropped on removal. */
export function _sheetRegistrySize(): number {
  return registry.size;
}

/**
 * ⚠️ PUSH, NEVER NAVIGATE: a second open of the same route name would swap
 * the first one's params in place. And ONE AT A TIME PER OPENER — a double
 * tap while its ticket is still held (pushed, not yet gone) is ignored. Not
 * ready means nothing registered and nothing pushed: a sheet is only ever
 * opened by a tap inside the container.
 */
function open(route: string, props: unknown, held: { current: string | null }): boolean {
  if ((held.current && registry.has(held.current)) || !nav.isReady()) return false;

  seq += 1;
  const ticket = `sheet${seq}`;

  nav.dispatch(StackActions.push(route, { ticket }));
  registry.set(ticket, { props, listeners: new Set(), mounted: false });
  held.current = ticket;

  return true;
}

/**
 * Opens `route` on the root stack with `{ ticket }` only, and registers
 * `props` — callbacks included — under a fresh ticket (D23). False when
 * nothing was pushed (see `open`).
 */
export function useSheet<P extends object>(route: string): (props: P) => boolean {
  const held = useRef<string | null>(null);

  return useCallback((props: P) => open(route, props, held), [route]);
}

/**
 * `useSheet`, for a sheet that stays open across several interactions while
 * ITS OWN OPENER's state keeps changing under it — a filter panel toggling
 * several facets in one sitting, unlike a single choice that closes on the
 * first pick. `props` is passed every render, like a controlled component's:
 * this keeps the ticket's registered entry current for as long as the route
 * stays open, AND wakes the route (`useSheetRoute` subscribes below) so its
 * own "which one is on" redraws — not just the write, the second toggle in
 * one session would otherwise show the tick from the first.
 */
export function useControlledSheet<P extends object>(route: string, props: P): () => boolean {
  const held = useRef<string | null>(null);
  const latest = useRef(props);

  latest.current = props;

  useEffect(() => {
    const entry = held.current ? registry.get(held.current) : undefined;

    if (!entry) return;

    entry.props = props;
    entry.listeners.forEach((notify) => notify());
  });

  return useCallback(() => open(route, latest.current, held), [route]);
}

/**
 * The other half, read on the route itself. `settle(then)` runs `then` and
 * pops THIS route — by its own key, never "the top one", which in a chain is
 * somebody else's. Back or a swipe calls neither, so the cleanup below fires
 * the opener's own `onClose` instead — exactly once, either way — and always
 * drops the ticket (D23's "the route's removal deletes the entry"). After
 * that, `settle` is a no-op. Subscribed through `useSyncExternalStore`, so a
 * `useControlledSheet` opener's later re-render redraws this route too.
 *
 * ⚠️ `hold(work)` BLOCKS REMOVAL WHILE `work` RUNS — back, and on iOS the
 * native swipe (`usePreventRemove` sets `preventNativeDismiss`). A `settle`
 * made while held waits for the commit that releases it: the guard reads the
 * last RENDER's value, so an immediate pop would be refused.
 */
export function useSheetRoute<P extends { onClose: () => void }>(): {
  props: P | undefined;
  settle: (then?: () => void) => void;
  hold: <T>(work: () => T | Promise<T>) => Promise<T>;
} {
  const route = useRoute();
  const navigation = useNavigation();
  const ticket = (route.params as { ticket?: string } | undefined)?.ticket;
  const done = useRef(false);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // ⚠️ THE LAST RENDER'S `busy`, which is what the guard reads — NOT the
  // closure's: When's commit calls a `settle` from the render before its save.
  const guarded = useRef(busy);
  guarded.current = busy;
  const entry = ticket ? registry.get(ticket) : undefined;

  const props = useSyncExternalStore(
    useCallback((onStoreChange) => {
      entry?.listeners.add(onStoreChange);

      return () => entry?.listeners.delete(onStoreChange);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ticket]),
    () => entry?.props as P | undefined,
  );

  usePreventRemove(busy, () => {});

  const pop = () => popRoute(navigation, route.key);

  useEffect(() => {
    if (entry) entry.mounted = true;

    return () => {
      // ⚠️ THE ENTRY'S PROPS AT REMOVAL, not this effect's first render: a
      // controlled opener's `onClose` may have changed since.
      const last = entry?.props as P | undefined;

      if (ticket) registry.delete(ticket);
      if (!done.current) {
        done.current = true;
        last?.onClose();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket]);

  useEffect(() => {
    if (leaving && !busy) pop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, busy]);

  return {
    props,
    settle: (then) => {
      if (done.current) return;
      done.current = true;
      then?.();
      if (guarded.current) setLeaving(true);
      else pop();
    },
    hold: async (work) => {
      setBusy(true);
      try {
        return await work();
      } finally {
        setBusy(false);
      }
    },
  };
}
