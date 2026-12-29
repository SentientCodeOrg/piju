/**
 * Name → card body. The front page's card registry, and the one place the
 * Today card's wider prop bag is filled in.
 *
 * ⚠️ THE GLOB IS TIER B AND THE REASON IS METRO, NOT VITE (§6 of the props
 * contract). `import.meta.glob` is a bundler feature with no React Native
 * equivalent: a Tier A file carrying one compiles under Vite and dies under
 * Metro, which is the single thing `resources/js/ui/` exists to prevent —
 * and `TierAStaysPortableTest`'s `REFUSED` list would not catch it, which is
 * a gap rather than a permission. `HomeView` (Tier A) takes the resolved
 * component through its `cardFor` prop and resolves no module of its own.
 *
 * ⚠️ THE PATTERN IS A SINGLE-QUOTED LITERAL, AND THAT IS LOAD-BEARING.
 * `EveryViteEntryExistsTest`'s orphan walker reads `import.meta.glob(...)`
 * with `/import\.meta\.glob<?[^>]*>?\(\s*(\[[^\]]*\]|'[^']+')/` — a template
 * literal or a double-quoted specifier escapes it and all nine card files
 * read as unreachable from every entry. The `*` matches ONE segment, so
 * `cards/__tests__/*.test.tsx` is not swept in. The walker's own regex
 * already anticipates the array form below (`\[[^\]]*\]`), which is what
 * lets this stay one `import.meta.glob` call rather than two swept
 * separately.
 *
 * ⚠️ TWO PATTERNS, NOT ONE, SINCE THE 2026-09-22 PROMOTION SWEEP. Seven of
 * the nine card files (everything but `files.tsx`/`mentions.tsx`) moved to
 * `packages/ui/components/app/home/cards/`; the other two stay under
 * `resources/js/ui/` as compatibility shims because — per their own header —
 * each rebuilds a `default` export the promoted `FilesCardBody`/
 * `MentionsCardBody` deliberately don't carry (`@piju/ui`'s named-export-only
 * convention). `moduleFor()` below tries the promoted location first, then
 * the shim.
 *
 * ⚠️ AN UNKNOWN NAME RESOLVES TO `null` AND `HomeView` DRAWS NOTHING — no
 * placeholder, no error box. That matches Blade: `HomeCardPreference` is the
 * allow-list on the server and drops an unknown name before the layout is
 * built, so a name reaching here is already one of the ten. `null` is the
 * belt to those braces and must not become a visible artefact.
 *
 * ⚠️ AND THE NUMERIC SLOT LIVES HERE, NOT IN THE GLOB. `home-stack.blade.
 * php:33-35` asked `HomeSpaceCards::slotOf($entry['card'])` and included one
 * shared partial with a slot number; `space{N}` resolves to `space.tsx` for
 * the same reason — one file for three slots, exactly as `LIMIT` is 3.
 */

import React from 'react';

import type { HomeCardComponent, HomeCardComponentProps } from '@piju/ui/components/app/HomeView';

const DIRECTORY = '../../../../../packages/ui/components/app/home/cards/';
const SHIM_DIRECTORY = '../../../ui/app/home/cards/';

const CARDS = import.meta.glob<{ default: HomeCardComponent }>(
  ['../../../../../packages/ui/components/app/home/cards/*.tsx', '../../../ui/app/home/cards/*.tsx'],
  { eager: true }
);

/** `CARDS`, indifferent to which of the two directories actually has `name`. */
function moduleFor(name: string): { default: HomeCardComponent } | undefined {
  return CARDS[`${DIRECTORY}${name}.tsx`] ?? CARDS[`${SHIM_DIRECTORY}${name}.tsx`];
}

/**
 * What the Today card needs that `HomeCardComponentProps` cannot carry.
 *
 * ⚠️ THIS IS THE WIDENING BATCH 8c ASKED FOR, AND IT IS DONE HERE RATHER THAN
 * ON `HomeCardComponentProps`. `HomeView.tsx` belongs to batch 8b and its bag
 * is a first cut built for the other eight cards, none of which draws a
 * ticking clock, a done tick on a time block, a meeting, or a run control.
 * Widening it would put twelve fields on every card that has no use for them
 * and would mean two batches editing one file in a shared checkout — so the
 * REGISTRY special-cases `today_plan` instead, which is the seam the contract
 * already puts in Tier B.
 *
 * ⚠️ AND IT TRAVELS BY CONTEXT, NOT BY CLOSURE. `cardFor` must return the
 * SAME component identity on every render or React unmounts and remounts each
 * card's subtree — losing the tab a reader had chosen inside the notes and
 * assigned cards, and restarting every fold animation. A closure over the
 * container's callbacks would produce a fresh function per render; a stable
 * host reading a context does not.
 *
 * ⚠️ `run` IS NOT HERE. It already rides on `card.run`
 * (`HomeScreen::todayPlanCard()`), so it reaches the card through the
 * ordinary `card` prop. Only the LIVE, ticked face and the writes are new.
 */
export interface TodayExtras {
  /** The ticked clock face. `undefined` falls back to `card.run.elapsedSaid`, the server's own first-paint reading. */
  runFace?: string;
  /**
   * ⚠️ EVERY FIELD IS OPTIONAL, MIRRORING `TodayPlanCardProps` EXACTLY, AND
   * THAT IS NOT LAZINESS. Batch 8c made each one optional with a safe
   * fallback so the card still renders correctly — run cluster idle, never
   * broken — when resolved through a registry nobody has widened. Declaring
   * them required here would make this file's own "no provider" branch
   * impossible to type without a cast that lies about what reaches the card.
   */
  timeBlockDoneLabel?: string;
  repeatLabel?: string;
  runStartLabel?: string;
  runStopLabel?: string;
  runDiscardLabel?: string;
  runPresenceLabel?: string;
  /** `t('run_pause')` — see `Home.tsx`'s own comment on why this one is read through `t()` rather than threaded as a controller label like its four neighbours. */
  runPauseLabel?: string;
  /** `t('run_resume')`. */
  runResumeLabel?: string;
  /** A meeting row's press. NOT `onOpenEvent`: that one takes a task id and a meeting has none. */
  onOpenMeeting?: (eventId: string) => void;
  /** The ⋯ on a block row and on a meeting row. `onRowMenu` (inherited) is task rows only. */
  onBlockMenu?: (blockId: number) => void;
  onEventMenu?: (eventId: string) => void;
  onRunStart?: (taskId: number, blockId: number) => void;
  onRunStop?: (blockId: number | null) => void;
  onRunDiscard?: (blockId: number | null) => void;
  /** No block, no separate gate — see `RunHost.tsx`'s own docblock on `togglePause()`. */
  onRunTogglePause?: () => void;
}

/**
 * The extras the Today card is rendered with, published by the container.
 *
 * `null` — the value outside any provider — leaves the card on its own
 * fallbacks, which is exactly what batch 8c built them for: every extra is
 * optional there, so an unwired registry renders the card correctly with the
 * run cluster idle rather than breaking.
 */
export const TodayExtrasContext = React.createContext<TodayExtras | null>(null);

/**
 * ⚠️ THE CAST IS THE WHOLE POINT OF THIS TYPE, AND IT IS SAFE IN BOTH
 * DIRECTIONS. `today_plan.tsx` declares every extra OPTIONAL, so it satisfies
 * `HomeCardComponent` (which is how `HomeView` may call it at all) while
 * accepting the wider bag this file hands it. Structural typing cannot see
 * that through the glob's declared element type, which is the narrow one.
 */
type WidenedCard = (props: HomeCardComponentProps & TodayExtras) => React.ReactElement | null;

/**
 * The Today card, with the container's extras folded in.
 *
 * ⚠️ ONE MODULE-LEVEL COMPONENT, NEVER ONE PER RENDER. See `TodayExtras`.
 */
const TodayPlanHost: HomeCardComponent = (props: HomeCardComponentProps) => {
  const extras = React.useContext(TodayExtrasContext);
  const found = moduleFor('today_plan');

  if (found === undefined) {
    return null;
  }

  const Card = found.default as unknown as WidenedCard;

  return React.createElement(Card, extras === null ? props : { ...props, ...extras });
};

/** `space1`, `space2`, `space3` — `HomeSpaceCards::nameFor()`'s own spelling. */
const SPACE_SLOT = /^space[1-9]\d*$/;

/**
 * Which component draws the card called `name`, or `null` for one nothing
 * answers to.
 *
 * ⚠️ A STABLE FUNCTION, PASSED STRAIGHT TO `HomeView`. It closes over nothing
 * the container renders, so `cardFor` is referentially stable for the life of
 * the document and every card's own state survives every re-render of the
 * page around it.
 */
export function cardFor(name: string): HomeCardComponent | null {
  if (name === 'today_plan') {
    return TodayPlanHost;
  }

  const direct = moduleFor(name);

  if (direct !== undefined) {
    return direct.default;
  }

  if (SPACE_SLOT.test(name)) {
    return moduleFor('space')?.default ?? null;
  }

  return null;
}
