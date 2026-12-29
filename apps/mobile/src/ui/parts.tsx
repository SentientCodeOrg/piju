/**
 * The pieces every screen is built from.
 *
 * ⚠️ THE CHIP IS THE APP'S WHOLE VOCABULARY FOR A FACT. The composer produces
 * chips from a sentence, the drawer draws the same chips over the same columns,
 * and tapping either opens the same sheet — which is the difference between
 * this and both competitors, whose detail view and composer are two unrelated
 * interfaces. One component is how that stays true.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View,
  type GestureResponderEvent, type PanResponderGestureState, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Db } from '@piju/core/store/db';
import { openChildIds, type Card as TaskCard } from '@piju/core/view/cards';
import { completeTask, reopenTask } from '@piju/core/actions/write';
import { choice } from '@piju/ui/mine-labels';
import { taskDetailT } from '@piju/ui/task-detail-labels';
import { knock } from './haptics';
import { markClosed, markOpen } from './swipeOpen';
import { Glyph, ICON, type IconName } from './icons';
import { useReduceMotion } from './reduceMotion';
import { Chrome, useMaterial } from './surface';
import { barClearance } from './tabBarInset';
import { colour, radius, shadow, space, text, themed } from './theme';

export function Chip({ label, onPress, tone = 'plain', icon, on, testID }: {
  label: string;
  /**
   * Fix round, finding 9: the event, when the caller wants to anchor a menu
   * at the chip itself (`DrawerSheet`'s own `ask(kind, event)` pattern)
   * rather than a fixed corner.
   */
  onPress?: (event?: GestureResponderEvent) => void;
  testID?: string;
  tone?: 'plain' | 'accent' | 'gold' | 'brick' | 'forest' | 'outline';
  /**
   * ⚠️ A GLYPH IN FRONT OF THE WORDS, WHICH IS HOW TODOIST'S COMPOSER READS ITS
   * OWN CHIPS. "Inbox" and "Today" sit side by side there and are told apart at
   * a glance by an icon, not by reading them — which matters most in the one
   * row somebody looks at while the keyboard is covering half the screen.
   */
  icon?: IconName;
  /** A toggle that is ON: draws the tick (unless it has its own glyph) and says so to VoiceOver. */
  on?: boolean;
}): React.ReactElement {
  const tones = {
    plain: { background: colour.surface2, border: colour.line, ink: colour.inkSoft },
    accent: { background: colour.accentTint, border: colour.accentTint, ink: colour.accentDeep },
    gold: { background: colour.goldTint, border: colour.goldTint, ink: colour.goldInk },
    brick: { background: colour.brickTint, border: colour.brickTint, ink: colour.brickInk },
    forest: { background: colour.forestTint, border: colour.forestTint, ink: colour.forestInk },
    // The detail-add pill row (Todoist's "Description"/"Priority"/…
    // outlined chips): transparent, a plain line around the icon and word.
    outline: { background: 'transparent', border: colour.lineStrong, ink: colour.inkSoft },
  }[tone];

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={on === undefined ? undefined : { selected: on }}
      aria-selected={on}
      // ⚠️ THE CHIP ITSELF IS SMALL (~28pt): hitSlop brings its tap target up
      // to the ~44pt minimum without widening the pill on screen.
      hitSlop={8}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: tones.background, borderColor: tones.border, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      {icon || on ? <Glyph name={icon ?? 'tick'} size={ICON.tiny} color={tones.ink} weight="bold" /> : null}
      <Text style={[text.chip, { color: tones.ink }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * ⚠️ A FACT THAT IS NOT SET YET, OFFERED RATHER THAN HIDDEN IN A MENU. An empty
 * row is worse than no row — it takes space to say nothing — and a field behind
 * a menu is a field nobody finds. This is the third option.
 */
export function GhostChip({ label, onPress }: { label: string; onPress: (event?: GestureResponderEvent) => void }): React.ReactElement {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.ghost, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[text.chip, { color: colour.faint }]}>{`+ ${label}`}</Text>
    </Pressable>
  );
}

export function Pill({ label, count, on, tick, onPress }: {
  label: string;
  count?: number;
  on: boolean;
  tick?: boolean;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.pill, on ? { backgroundColor: colour.ink, borderColor: colour.ink } : null]}
    >
      {tick ? <Glyph name="tick" size={ICON.tiny} color={on ? colour.onAccent : colour.forestInk} weight="bold" /> : null}
      <Text style={[text.chip, { color: on ? colour.onAccent : colour.inkSoft }]}>
        {`${label}${count === undefined ? '' : ` · ${count}`}`}
      </Text>
    </Pressable>
  );
}

export function Button({ label, onPress, tone = 'quiet', style, testID }: {
  label: string;
  onPress: () => void;
  tone?: 'quiet' | 'solid';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): React.ReactElement {
  const solid = tone === 'solid';

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        solid
          ? { backgroundColor: colour.accent, borderColor: colour.accent }
          : { backgroundColor: colour.surface, borderColor: colour.lineStrong },
        { opacity: pressed ? 0.75 : 1 },
        style,
      ]}
    >
      <Text style={[text.body, styles.buttonLabel, { color: solid ? colour.onAccent : colour.inkSoft }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * ⚠️ `title`/`action` ARE FOR A SCREEN DRAWING ITS OWN TOP BAR STILL (Focus,
 * which keeps its own look on purpose — P3, D9). Every screen that moved onto
 * a native header stopped passing them: the header draws the title now, and
 * the trailing control became `unstable_headerRightItems`, so this bar keeps
 * only what the header cannot show — the note, at the top of the content.
 */
export function AppBar({ title, note, action }: {
  title?: string;
  note?: string | null;
  /**
   * ⚠️ THE SCREEN'S OWN CONTROL, AT THE TRAILING EDGE — which is where both
   * iOS and Android put a view's options, and where a panel belongs instead of
   * over the list it narrows.
   */
  action?: React.ReactNode;
}): React.ReactElement {
  return (
    <View style={styles.appbar}>
      {title ? <Text accessibilityRole="header" style={[text.title, styles.appbarTitle]} numberOfLines={1}>{title}</Text> : null}
      {note ? <Text style={text.small}>{note}</Text> : null}
      {action ?? null}
    </View>
  );
}

/**
 * `limit`: a section's WIP limit, drawn `n / limit` as the web's `wip-count`
 * badge; `over` (past it) draws the count gold, as `MineSectionHead`'s `wipOver`.
 */
export function SectionHeading({ label, count, limit, over = false, style }: {
  label: string; count?: number; limit?: number | null; over?: boolean; style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  return (
    <View style={[styles.heading, style]}>
      <Text accessibilityRole="header" style={text.label}>{label}</Text>
      {count === undefined ? null : <Text style={[text.label, over ? styles.wipOver : null]}>{limit == null ? count : `${count} / ${limit}`}</Text>}
    </View>
  );
}

export function Card({ children, style }: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Muted({ children, style }: {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
}): React.ReactElement {
  return <Text style={[text.small, style]}>{children}</Text>;
}

/**
 * A row whose swipe reveals buttons (O21): When to the right, Priority and
 * Move to the left. Complete is the tick's, never the swipe's.
 *
 * ⚠️ PAST HALF A BUTTON IT SETTLES OPEN, SHORT OF IT IT SPRINGS BACK. A
 * button press runs its act and closes; so does a tap on the open row, a
 * list's scroll start and a drag lift (`closeOpenSwipe()`), and another row
 * opening — one open row app-wide (`swipeOpen.ts`).
 *
 * ⚠️ AND THE PAN IS CLAIMED ONLY ONCE IT IS CLEARLY HORIZONTAL. A responder
 * that grabs on the first pixel takes the list's own scroll away from the
 * thumb, which makes a long list feel broken in a way nobody can describe.
 * A rightward swipe that starts at the screen's left edge is the system's back
 * gesture (iOS back swipe, Android back), never this row's.
 */
export interface SwipeButton {
  key: string;
  label: string;
  glyph: IconName;
  onPress: () => void;
}

export function Swipeable({ children, leading = [], trailing = [], bleed = 0 }: {
  children: React.ReactNode;
  leading?: SwipeButton[];
  trailing?: SwipeButton[];
  /** A row drawn flush inside a padded card (Home): the tray reaches the card's edges and the row surface carries that padding itself. */
  bleed?: number;
}): React.ReactElement {
  const shift = useRef(new Animated.Value(0)).current;
  const quiet = useReduceMotion();
  // ⚠️ READ AT GESTURE TIME, NOT CAPTURED AT MOUNT. The responder is built
  // once, so anything it closed over would be the first render's forever.
  const latest = useRef({ leading, trailing, quiet });
  latest.current = { leading, trailing, quiet };
  const [open, setOpen] = useState(0);
  // Which side's buttons are mounted: -1 right, 1 left, 0 none. Set as the row
  // leaves rest, cleared once it is back — so a press's own scale or a long-press
  // lift can never expose an underlay that is not there.
  const [lean, setLean] = useState(0);
  const row = useRef({ at: 0, close: () => {} }).current;

  // ⚠️ ONE DRIVER, THE JS ONE. The drag is `setValue` from JS; a spring on the
  // native driver takes the value over and the next drag stutters against it.
  const to = (value: number) => {
    const was = row.at;

    row.at = value;
    setOpen(value);
    if (value !== 0) setLean(Math.sign(value));
    if (latest.current.quiet) {
      shift.setValue(value);
      if (value === 0) setLean(0);
    } else {
      Animated.spring(shift, { toValue: value, useNativeDriver: false, bounciness: 0, speed: 20 })
        .start(({ finished }) => { if (finished && row.at === 0) setLean(0); });
    }
    if (value === 0) {
      markClosed(row);
    } else {
      markOpen(row);
      if (was === 0) knock('light');
    }
  };
  row.close = () => to(0);

  useEffect(() => () => markClosed(row), [row]);

  const clamp = (value: number) =>
    Math.max(-trayWidth(latest.current.trailing.length), Math.min(trayWidth(latest.current.leading.length), value));

  const release = (gesture: PanResponderGestureState) => {
    const value = clamp(row.at + gesture.dx);
    const { leading: left, trailing: right } = latest.current;

    to(value > SWIPE_SLOT / 2 && left.length ? trayWidth(left.length)
      : value < -SWIPE_SLOT / 2 && right.length ? -trayWidth(right.length)
        : 0);
  };

  const responder = useRef(
    PanResponder.create({
      // ⚠️ `x0` IS 0 UNTIL THE GRANT — PanResponder only sets it there — so
      // the start is `moveX - dx`. Reading `x0` refused every right swipe from rest.
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5
        && !(row.at === 0 && gesture.dx > 0 && gesture.moveX - gesture.dx < BACK_EDGE),
      // ⚠️ ONCE HORIZONTAL, THE LIST MAY NOT TAKE IT BACK. A thumb drifts a few
      // points vertically on every swipe, and the list claiming it then is a row
      // that springs home without doing anything.
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderMove: (_event, gesture) => {
        const value = clamp(row.at + gesture.dx);

        setLean(Math.sign(value));
        shift.setValue(value);
      },
      onPanResponderRelease: (_event, gesture) => release(gesture),
      // A cancel (a pageSheet's own pan, Android's back edge) settles the same way.
      onPanResponderTerminate: (_event, gesture) => release(gesture),
    })
  ).current;

  // The tile `at` slots from the edge scales 0.9→1 and fades in as the row
  // uncovers it (no scale under Reduce Motion).
  const reveal = (at: number, sign: 1 | -1) => {
    const start = sign * (SWIPE_GUTTER + at * SWIPE_SLOT);
    const end = sign * trayWidth(at + 1);
    const inputRange = sign === 1 ? [start, end] : [end, start];
    const ramp = (a: number, b: number) =>
      shift.interpolate({ inputRange, outputRange: sign === 1 ? [a, b] : [b, a], extrapolate: 'clamp' });

    return { opacity: ramp(0, 1), transform: quiet ? [] : [{ scale: ramp(0.9, 1) }] };
  };

  const side = (buttons: SwipeButton[], edge: 'left' | 'right') => buttons.length === 0 || lean !== (edge === 'left' ? 1 : -1) ? null : (
    <View
      style={[styles.swipeSide, { [edge]: 0 }]}
      accessibilityElementsHidden={open === 0}
      importantForAccessibility={open === 0 ? 'no-hide-descendants' : 'auto'}
    >
      {buttons.map((button, at) => (
        <Animated.View key={button.key} style={[styles.swipeTile, edge === 'left' ? reveal(at, 1) : reveal(buttons.length - 1 - at, -1)]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={button.label}
            testID={`swipe-${button.key}`}
            onPress={() => { row.close(); button.onPress(); }}
            style={[styles.swipeButton, { backgroundColor: SWIPE_FILL[button.key] ?? SWIPE_FILL.when }]}
          >
            {/* Icon only; the label is the button's accessible name. */}
            <Glyph name={button.glyph} size={22} color={SWIPE_INK} weight="bold" />
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );

  return (
    <View style={[styles.swipeBed, bleed ? { marginHorizontal: -bleed } : null]}>
      {side(leading, 'left')}
      {side(trailing, 'right')}
      <Animated.View
        style={[styles.swipeRow, { paddingHorizontal: bleed, transform: [{ translateX: shift }] },
          lean === 1 ? styles.swipeRowLeft : lean === -1 ? styles.swipeRowRight : null]}
        {...responder.panHandlers}
      >
        {children}
        {/* A tap on the open row closes it, and does nothing else. */}
        {open !== 0 ? <Pressable style={styles.swipeShut} onPress={row.close} accessible={false} testID="swipe-shut" /> : null}
      </Animated.View>
    </View>
  );
}

/**
 * ⚠️ FIXED, OPAQUE FILLS WITH WHITE INK IN BOTH SCHEMES (iOS Mail's way). The
 * theme's accent-deep/gold turn pastel in dark mode, so none can carry a white
 * label. Schedule is the brand accent-deep (light), Priority a deep amber, Move
 * slate ink: 5.4 / 5.9 / 10.4 : 1 against #ffffff.
 */
const SWIPE_INK = '#ffffff';
const SWIPE_FILL: Record<string, string> = { when: '#5461c8', priority: '#a34a06', move: '#334155', delete: '#b42318' };
/** One tile's width, and the air round each tile, in points (O21). */
const SWIPE_TILE = 76;
const SWIPE_GUTTER = 8;
const SWIPE_SLOT = SWIPE_TILE + SWIPE_GUTTER;
/** How far a row with `n` tiles opens: a gutter before, between and after them. */
const trayWidth = (n: number) => (n === 0 ? 0 : n * SWIPE_SLOT + SWIPE_GUTTER);
/** A rightward swipe starting this close to the screen's left edge is the system's back gesture. */
const BACK_EDGE = 24;

/**
 * The floating button that opens capture.
 *
 * ⚠️ A REVERSAL, AND THE DESIGN DOCUMENT ARGUES THE OTHER WAY. It says the
 * composer is "pinned, not summoned", because TickTick costs one tap to open
 * one and the fastest capture is the one already open. Built and looked at, the
 * pinned bar was wrong for a reason the drawing could not show: it takes a
 * permanent strip off the bottom of every list, directly above the tab bar,
 * where it is both in the way and easy to hit by mistake — and it is too short
 * to show the parse, which is the whole thing this screen exists to do. As a
 * sheet the composer gets the height the parse, the pickers and the destination
 * actually need, and the keyboard is already there.
 *
 * ⚠️ AND IT IS WHERE ALL THREE COMPETITORS PUT IT. Todoist, TickTick and Asana
 * all float a round button at the bottom right; that is the gesture somebody
 * arrives already knowing, and spending it on a novelty of ours would be
 * charging them to learn what they can already do.
 */
/** The Fab's own size — exported so a banner drawn over the same corner (see `Shell`'s `DoneBanner`) can clear it. */
export const FAB_SIZE = 56;

/** Whether More's panel is open — the Fab steps aside for it (owner: it sat half under the grown bar). */
export const MoreOpenContext = createContext(false);

export function Fab({ onPress, label }: { onPress: () => void; label: string }): React.ReactElement | null {
  // ⚠️ THE BAR'S OWN HEIGHT PLUS THE REAL SAFE-AREA INSET (D10, adversarial
  // review — see `tabBarInset.ts`'s own note on why the inset alone still
  // left the Fab under the bar on both platforms). `barClearance` never
  // answers zero, so there is no separate `RAIL_CLEARANCE` fallback branch
  // to keep in step with it.
  const insets = useSafeAreaInsets();
  const bottom = barClearance(insets.bottom) + space.sm;
  // ⚠️ DIMMING A GLASS ANCESTOR BREAKS IT (D13) — `opacity` under 1 on a
  // parent of a `GlassView` makes the system composite it as translucent
  // paint rather than a material, so the press dim is skipped on glass.
  const material = useMaterial(true);
  const moreOpen = useContext(MoreOpenContext);

  if (moreOpen) return null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.fabWrap, { bottom, opacity: pressed && material !== 'glass' ? 0.85 : 1 }]}
    >
      {/* Glass on iOS 26 (P4, D13); accent below it and on Android, same as before. */}
      <Chrome style={styles.fab} shape="circle" tint={colour.accent}>
        <Glyph name="add" size={ICON.rail} color={colour.onAccent} weight="bold" />
      </Chrome>
    </Pressable>
  );
}

/**
 * The round button that commits a capture.
 *
 * ⚠️ A DISC AT THE END OF THE CONTROL ROW, NOT A WORD BESIDE THE FIELD. Todoist
 * and TickTick both put it there, and the reason is the thumb: the row under
 * the text is where a hand already is once the keyboard is up, and a labelled
 * button in the text row competes with the text for the width it needs. It is
 * also the one control on this sheet that is not a chip, which is what makes it
 * findable without reading anything.
 *
 * ⚠️ AND IT IS DIMMED RATHER THAN HIDDEN WHEN THERE IS NOTHING TO SEND. A
 * control that appears when you start typing moves everything beside it, and a
 * row that reflows under a thumb is a row that gets mis-tapped.
 */
export function SendButton({ onPress, label, enabled }: {
  onPress: () => void;
  label: string;
  enabled: boolean;
}): React.ReactElement {
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      // Nit: `styles.send`'s own 40×40 box is short of a 44pt target.
      hitSlop={4}
      style={({ pressed }) => [
        styles.send,
        { backgroundColor: enabled ? colour.accent : colour.surface2 },
        { opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Glyph
        name="send"
        size={ICON.inline}
        color={enabled ? colour.onAccent : colour.faint}
        weight="fill"
      />
    </Pressable>
  );
}

/**
 * A task a row, a menu or the drawer just completed.
 *
 * ⚠️ THE TOKEN TRAVELS WITH THE NEWS, so undo can follow a create that settled
 * under it. A task made on this phone completes under its local, negative id;
 * a drain can rename that id to the server's real one before the five seconds
 * run out, and `reopenTask` on the stale id then reopens nothing. `clientToken`
 * survives the rename — see `realIdFor` — so undo resolves the real id first.
 *
 * `note`/`action` are the "N sub-tasks still open · Complete them" toast
 * (`completedTaskNews`, below): when set, {@link DoneBanner} shows them
 * INSTEAD of the fixed done note and Undo — existing callers that never set
 * them are unaffected.
 */
export interface DoneNews {
  tenantId: number; id: number; clientToken?: string | null;
  note?: string;
  action?: { label: string; run: () => void };
}

/**
 * Open Focus, on a named task or (given none) on whatever a live run or the
 * ranking picks. `Shell` supplies the value; the default is a no-op so a
 * screen drawn without it (a test) needs nothing — `DoneContext`'s own shape,
 * for the same reason: `TaskActions` is one component reached from five
 * screens, and a context is what lets it open Focus without a new prop on
 * every one of them (D22, `dev-docs/2026-09-23-mobile-focus.md`).
 */
export const OpenFocusContext = createContext<(task?: { tenantId: number; id: number }) => void>(() => {});

export const useOpenFocus = (): ((task?: { tenantId: number; id: number }) => void) => useContext(OpenFocusContext);

/** How long "Task completed · Undo" stands before it goes. */
export const UNDO_MS = 5_000;

/**
 * ⚠️ ONE BANNER, HELD BY `Shell`. Every place that completes a task says so
 * through `useDone()`; a newer completion replaces the standing one. The
 * default is a no-op, so a screen drawn without Shell (a test) needs nothing.
 */
export const DoneContext = createContext<{ news: DoneNews | null; say: (news: DoneNews) => void; undo: () => void; act: () => void }>({
  news: null, say: () => {}, undo: () => {}, act: () => {},
});

export const useDone = (): ((news: DoneNews) => void) => useContext(DoneContext).say;

/** Shell's side: the one standing completion, gone after {@link UNDO_MS}; a fresh object per `say` restarts the clock. */
export function useDoneHost(reopen: (news: DoneNews) => void): React.ContextType<typeof DoneContext> {
  const [news, setNews] = useState<DoneNews | null>(null);
  const reopening = useRef(reopen);
  reopening.current = reopen;
  // Once-guard for `act`: identifies the news object it last ran, so a second
  // press landing before the `setNews(null)` re-render cannot repeat the writes.
  const acted = useRef<DoneNews | null>(null);

  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [news]);

  return useMemo(() => ({
    news,
    say: (next: DoneNews) => setNews({ tenantId: next.tenantId, id: next.id, clientToken: next.clientToken ?? null, note: next.note, action: next.action }),
    undo: () => {
      if (news) reopening.current(news);
      setNews(null);
    },
    // The banner's action press: runs `news.action` once, then clears the news.
    act: () => {
      if (!news?.action || acted.current === news) return;
      acted.current = news;
      news.action.run();
      setNews(null);
    },
  }), [news]);
}

/**
 * The `note`/`action` half of {@link DoneNews}: "N sub-tasks still open ·
 * Complete them", built for a task that was just completed with open direct
 * children. Every `sayDone()` call site awaits this first; a task with none
 * (`openSubtasks` falsy) or none this actor can write to answers the plain
 * `{tenantId, id, clientToken}` news untouched.
 *
 * Editability is core's own rule — {@link openChildIds} (`packages/core/view/
 * cards.ts`, reusing `EDITABLE_SELECT`), not copied here. A read-only child is
 * left off the list entirely, so "Complete them" queues no doomed write — the
 * count and the plural both follow the same, already-filtered list.
 */
export async function completedTaskNews(
  app: { db: Db; locale: string; touch: () => void },
  task: { tenantId: number; id: number; clientToken?: string | null; openSubtasks?: number }
): Promise<DoneNews> {
  const news: DoneNews = { tenantId: task.tenantId, id: task.id, clientToken: task.clientToken ?? null };

  if (!task.openSubtasks) {
    return news;
  }

  const ids = await openChildIds(app.db, task.tenantId, task.id);

  if (ids.length === 0) {
    return news;
  }

  return {
    ...news,
    note: choice(taskDetailT(app.locale)('open_subtasks_note'), ids.length),
    action: {
      label: taskDetailT(app.locale)('complete_open_subtasks'),
      run: () => {
        void (async () => {
          for (const id of ids) await completeTask(app.db, task.tenantId, id);
          app.touch();
        })();
      },
    },
  };
}

/**
 * Complete or reopen a card, the one path every tick on the phone takes (Home's
 * rows, the day priority's tick, Plan): `app.touch()`, then, on a completion,
 * the banner with its open-sub-tasks action.
 */
export async function toggleCard(
  app: { db: Db; locale: string; touch: () => void },
  card: TaskCard,
  sayDone: (news: DoneNews) => void
): Promise<void> {
  await (card.done
    ? reopenTask(app.db, card.tenantId, card.id)
    : completeTask(app.db, card.tenantId, card.id));

  app.touch();
  if (!card.done) sayDone(await completedTaskNews(app, card));
}

/**
 * "Task completed · Undo", while there is news. Shell draws it above the
 * rail; the drawer inside its own modal.
 *
 * ⚠️ `accessibilityLiveRegion` IS ANDROID ONLY. iOS has no equivalent prop —
 * VoiceOver has to be told with `AccessibilityInfo.announceForAccessibility`,
 * fired the moment the news arrives, or a banner that popped in silently
 * under the finger is a banner VoiceOver never mentions.
 */
export function DoneBanner({ label, undoLabel, style }: {
  label: string;
  undoLabel: string;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement | null {
  const { news, undo, act } = useContext(DoneContext);
  const bannerLine = news?.note ?? label;

  useEffect(() => {
    if (news && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(bannerLine);
  }, [news, bannerLine]);

  if (!news) {
    return null;
  }

  const actionLabel = news.action?.label ?? undoLabel;
  const onPress = news.action ? act : undo;

  return (
    // Glass on iOS 26 (P4, D13); ink below it and on Android, same as before.
    // ⚠️ NOT INTERACTIVE — nobody presses the card, only the Undo text inside
    // it, and the press bloom belongs to a piece that is itself the target.
    <Chrome style={[styles.banner, style]} shape="rounded" tint={colour.ink} isInteractive={false}>
      <View testID="done-banner" accessibilityLiveRegion="polite" style={styles.bannerRow}>
        <Text style={[text.body, styles.bannerLine]}>{bannerLine}</Text>
        <Pressable testID="done-banner-undo" accessibilityRole="button" onPress={onPress} hitSlop={8}>
          <Text style={[text.body, styles.bannerUndo]}>{actionLabel}</Text>
        </Pressable>
      </View>
    </Chrome>
  );
}

/**
 * Fix round, finding 8 (owner): a GENERIC transient banner, any screen can
 * call — `useNotice()('3 completed')` — for the plain "said and gone" case
 * `DoneBanner`'s own undo does not fit (a bulk act's own tally, ponytail's
 * own choice over adding a `dismissible: false` mode to `DoneContext`, which
 * would need every EXISTING caller of `useDone()` touched to stay behaving
 * the same). Same pattern as `DoneContext`/`useDoneHost`/`DoneBanner` above:
 * one context, one standing message, a fresh `say()` replaces it and its own
 * clock. `NOTICE_MS` is shorter than `UNDO_MS` — there is nothing to press.
 */
export const NOTICE_MS = 3_000;

export const NoticeContext = createContext<{ message: string | null; nonce: number; say: (message: string) => void }>({
  message: null, nonce: 0, say: () => {},
});

export const useNotice = (): ((message: string) => void) => useContext(NoticeContext).say;

/**
 * Shell's side: the one standing notice, gone after {@link NOTICE_MS}.
 *
 * ⚠️ WHOLE-ROUND REVIEW, ITEM 12 — `nonce`, ALONGSIDE `message`, NOT
 * `message` ALONE. `say('Removed')` twice in a row with the SAME string is
 * `setState` handed the identical value twice; React bails out of the
 * second render, so a timer and an announce keyed on `message` never fire
 * again — the clock does not restart and the second press reads as
 * nothing happening. `nonce` increments on every `say()` regardless, so the
 * state is never mistaken for unchanged.
 */
export function useNoticeHost(): React.ContextType<typeof NoticeContext> {
  const [state, setState] = useState<{ message: string | null; nonce: number }>({ message: null, nonce: 0 });

  useEffect(() => {
    if (!state.message) return undefined;
    const timer = setTimeout(() => setState((was) => ({ ...was, message: null })), NOTICE_MS);

    return () => clearTimeout(timer);
  }, [state.nonce]);

  const say = useCallback((message: string) => {
    setState((was) => ({ message, nonce: was.nonce + 1 }));
  }, []);

  return useMemo(() => ({ message: state.message, nonce: state.nonce, say }), [state, say]);
}

/** "3 completed", while there is one — no Undo, `DoneBanner`'s own shape otherwise. */
export function NoticeBanner({ style }: { style?: StyleProp<ViewStyle> }): React.ReactElement | null {
  const { message, nonce } = useContext(NoticeContext);

  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
    // `nonce` alone decides whether this fires again — see `useNoticeHost`'s own note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  if (!message) {
    return null;
  }

  return (
    <Chrome style={[styles.banner, style]} shape="rounded" tint={colour.ink} isInteractive={false}>
      <View testID="notice-banner" accessibilityLiveRegion="polite" style={styles.bannerRow}>
        <Text style={[text.body, styles.bannerLine]}>{message}</Text>
      </View>
    </Chrome>
  );
}

const styles = themed(() => ({
  // Corner radius and colour are `Chrome`'s (`shape="rounded"`, `tint`, P4); this is only the shadow.
  banner: { ...shadow },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  bannerLine: { color: colour.paper, flexShrink: 1 },
  bannerUndo: { color: colour.accentTint, fontWeight: '600' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md - 2,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ghost: {
    paddingHorizontal: space.md - 2,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.line,
    borderStyle: 'dashed',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm - 1,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    backgroundColor: colour.surface,
    marginRight: space.sm,
  },
  button: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md - 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  buttonLabel: { fontWeight: '600' },
  appbar: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.md,
  },
  // ⚠️ THE TITLE GIVES WAY, NOT THE CONTROL. Without this a long title in
  // Italian pushes the action off the trailing edge instead of truncating.
  appbarTitle: { flexShrink: 1 },
  wipOver: { color: colour.gold },
  heading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
  },
  card: {
    backgroundColor: colour.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.line,
    padding: space.lg,
    ...shadow,
  },
  fabWrap: {
    position: 'absolute',
    right: space.lg,
    // ⚠️ `bottom` IS SET INLINE, FROM THE REAL SAFE-AREA INSET (D10, adversarial review).
    width: FAB_SIZE,
    height: FAB_SIZE,
  },
  // Shape and colour are `Chrome`'s (`shape="circle"`, `tint`, P4); this
  // centres the glyph. ⚠️ THE SHADOW LIVES HERE, NOT ON `fabWrap` — Android's
  // `elevation` only draws a shadow for the view that actually paints a
  // background, and that view is the one `style` reaches inside `Chrome`
  // (`Chrome` drops it again for glass, which has its own look).
  fab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 6,
  },
  send: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeBed: { backgroundColor: colour.surface2 },
  swipeSide: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', paddingHorizontal: SWIPE_GUTTER, paddingVertical: 6, gap: SWIPE_GUTTER },
  swipeTile: { width: SWIPE_TILE },
  swipeButton: { flex: 1, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 4 },
  swipeRow: { backgroundColor: colour.surface },
  // The edge facing the tiles rounds while the row leans; `overflow` so the row's own fill follows it.
  swipeRowLeft: { borderTopLeftRadius: 12, borderBottomLeftRadius: 12, overflow: 'hidden' },
  swipeRowRight: { borderTopRightRadius: 12, borderBottomRightRadius: 12, overflow: 'hidden' },
  swipeShut: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
}));
