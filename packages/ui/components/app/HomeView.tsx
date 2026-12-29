/**
 * `GET /` — the product's front page, drawn as a DAY SHEET: a masthead with the
 * day's headline, one setup strip, Needs you beside a 340px Today card, Coming
 * up, Waiting on others beside New for you, Your spaces, and a footer with
 * Customise. The Tier A view for the web (a Tier B container supplies every
 * callback); `dev-docs/2026-10-15-home-day-sheet.md` is the plan this file is
 * built against, and `App\Services\HomeScreen` is the authority for the shapes.
 *
 * ⚠️ THE HOST-SPECIFIC PARTS ARRIVE AS SLOTS, NOT AS IMPORTS. `actions` (the
 * masthead buttons), `pinned` (the pinned band) and `renderCard` (every card
 * body) are Tier B on the web; `renderDue` is the date cell, as it always was.
 * `renderCard` is a plain function and not a component for a reason: wrapping a
 * host's `switch` in a component created during render would be a new type on
 * every render, and the subtree would remount each time.
 *
 * ⚠️ `shift` (THE DIALOG'S OWN CONTENT) IS NOT DRAWN HERE EITHER. This file only
 * fires `onShift`; the dialog is the container's, a sibling of this component.
 *
 * ⚠️ EVERY SECTION BUT THE CARDS IS FIXED. Needs you, Coming up and Your spaces
 * have no card name and cannot be hidden. The cards that can are Today,
 * Approvals, Waiting, New for you (the `assigned` and `mentions` names are ONE
 * section here; the container writes both when the ✕ is pressed), the space
 * slot tiles (`canHideSpaces`), and the foot cards in saved order. Every one is
 * a handle-less `FoldCard`: there is no drag arrangement any more.
 *
 * ⚠️ THE TWO COLUMNS SPLIT ON THE PANE'S OWN MEASURED WIDTH, never the
 * window's: the rail collapses under the reader's hand. A first measurement can
 * report width 0 (a hidden ancestor, a server render) and is ignored, so the
 * page starts stacked, which is never wrong-looking.
 *
 * ⚠️ `data-menu-offers="dates ranks book"`, `homeScope` AND `homeArranging` ARE
 * ON THIS FILE'S ROOT: the pane declares what the right-click flyout may draw,
 * and `offline/view.ts`'s SURFACES and the stylesheet read the other two.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutEvent } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { LensNote } from './LensNote';
import type { SpaceFace } from './Mast';
import { BoardsStrip, type HomeBoardsShape, type BoardsStripProps } from './home/BoardsStrip';
import type { BoardTileShape } from './home/BoardTile';
import { ComingUp, type ComingUpShape } from './home/ComingUp';
import { CustomisePanel, type CustomisePanelShape } from './home/CustomisePanel';
import { DayHead } from './home/DayHead';
import type { CardChromeShape } from '@piju/ui/components/app/home/CardChrome';
import { FoldCard } from '@piju/ui/components/app/home/FoldCard';
import type { HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';
import type { HomeFileRowShape } from '@piju/ui/components/app/home/HomeFileRow';
import type { HomeNoteRowShape } from './home/HomeNoteRow';
import { type HomeRowDue, type HomeTaskRowShape } from './home/HomeTaskRow';
import { LateBar } from './home/LateBar';
import { GettingStarted, type GettingStartedShape } from './home/GettingStarted';
import { HomeIntentions, type HomeIntentionsProps } from './home/HomeIntentions';
import { SectionHead } from './home/SectionHead';
import type { ShowMoreShape } from '@piju/ui/components/app/home/ShowMore';
import type { SpaceCardShape } from './home/cards/space';
import { ListsRow } from './home/StackGrid';
import { WorkList } from './home/WorkList';

export type { SpaceFace, HomeRowDue, HomeTaskRowShape, HomeEventRowShape, HomeNoteRowShape, HomeFileRowShape, CardChromeShape, ShowMoreShape };

/* ── a saved arrangement's skeleton — §3.1's HomeStackEntry/HomeLayout ───── */

export type HomeStackEntry = { kind: 'card'; card: string } | { kind: 'slot'; card: string } | { kind: 'place'; card: string };

/**
 * Every name in a stored `home_cards` layout (`storedHomeCards()`'s own
 * `stacks`) turned into an entry, purely from the name itself and what the
 * caller says it can actually draw right now (`drawable`) — `-name` is a
 * hidden card (`kind: 'slot'`), a name in `drawable` is a real card,
 * anything else is a known-but-undrawable placeholder (a name the reader's
 * OWN layout mentions that this container does not, right now, have data
 * for).
 *
 * ⚠️ MOVED OUT OF `apps/desktop/src/views/Home.tsx`, where it was a private,
 * un-exported function (review round, batch H) — the phone needed the same
 * "which cards are hidden, and in what order" answer over the same stored
 * preference, and porting it a second time was the thing this move avoids.
 */
export function toEntries(stacks: readonly (readonly string[])[], drawable: ReadonlySet<string>): HomeStackEntry[][] {
  return stacks.map(stack => stack.map((name): HomeStackEntry =>
    name.startsWith('-')
      ? { kind: 'slot', card: name.slice(1) }
      : { kind: drawable.has(name) ? 'card' : 'place', card: name }
  ));
}

export interface HomeLayoutShape {
  stacks: HomeStackEntry[][];
}

/* ── a card's own data, loosely typed — see this file's own docblock ────── */

/**
 * ⚠️ DELIBERATELY LOOSE. `HomeScreen::cards()` sends ten different shapes
 * behind one registry key each (`TodayPlanCard`, `BadgesCard`,
 * `SpaceOverviewCard`, …), and this file draws none of their bodies — only
 * `CardChrome`'s three fields are read here, to build the fold's summary.
 * The host's `renderCard` narrows the rest.
 */
export interface HomeCard extends CardChromeShape {
  card: string;
  [key: string]: unknown;
}

/** What every card body but Today's needs from its container — see `today_plan.tsx` for why Today is the exception. */
export interface HomeCardComponentProps {
  card: HomeCard;
  open: boolean;
  arranging: boolean;
  revealed: boolean;
  onReveal: () => void;
  /** The remembered tab for THIS card, and where a press goes. See `HomeViewProps`. */
  initialTab?: string | null;
  onTabChange?: (name: string) => void;
  icon: (glyph: string) => React.ReactNode;
  rowMenuLabel: string | null;
  markCompleteLabel: string;
  onOpenTask: (id: number) => void;
  onOpenParent: (id: number) => void;
  /** `rowKey` rides along from the event rows (New for you), where the bare id is ambiguous across workspaces. */
  onRowMenu: (id: number, rowKey?: string) => void;
  onComplete: (id: number) => void;
  onOpenEvent: (taskId: number) => void;
  onOpenNote: (id: number) => void;
  onOpenFile: (id: number) => void;
  testID?: string;
}

export type HomeCardComponent = (props: HomeCardComponentProps) => React.ReactElement | null;

/* ── the two work lists ──────────────────────────────────────────────────── */

export interface NeedsYouShape {
  heading: string;
  shift: { label: string; overdue: number } | null;
  more: { href: string; label: string } | null;
  /** "Review N stale" — the button beside the shift button; opens the host's one-at-a-time review. Absent on the desktop. */
  review?: { label: string; count: number } | null;
  /** The late bar's title and oldest date — the headline's own late set. Null draws no bar (the late rows then stay in the list). */
  lateBar?: { title: string; oldest: string } | null;
  rows: HomeTaskRowShape[];
  /** Subheadings by `row.urgency` ('today' | 'overdue'); see `WorkList`. */
  groups?: { today: string; overdue: string };
  empty: string | null;
}

export interface DueSoonShape {
  heading: string;
  count: number | null;
  rows: HomeTaskRowShape[];
  empty: string | null;
}

/** The section words the day sheet adds to the old `labels` (`HomeScreen::labels()`). */
export interface HomeWords {
  lateShow: string;
  lateHide: string;
  dayNone: string;
  newForYou: string;
  yourSpaces: string;
  yourSpacesAll: string;
  /** `labels.seeAll` — the Needs-you link's words while the late bar is shut and its rows are not on the page to be counted. */
  seeAll?: string;
  spaceFigures: { open: string; late: string; done: string };
}

/** The masthead, as the host composes it: the date line, the headline sentence and one subline. */
export interface DayHeadShape {
  date: string | null;
  doneText?: string | null;
  headline: string;
  subline?: string | null;
}

/** The card names the page draws by position; every other 'card' entry is a foot card. */
const SHEET = new Set(['today_plan', 'approvals', 'blocked', 'assigned', 'mentions']);
const isSlot = (name: string): boolean => /^space[1-9]\d*$/.test(name);

const SPLIT = 900;
const DUO = 640;
const ASIDE = 340;
const TILES = 6;

/* ── the page ─────────────────────────────────────────────────────────────── */

export interface HomeViewProps {
  lensNote: { text: string; clear: { label: string; href: string } } | null;
  /** "Your spaces": the recent tiles (with `figures` where known). The slot spaces from `cards.spaceN` come first. */
  boards: HomeBoardsShape | null;
  recentActions?: Pick<BoardsStripProps, 'clearRecentLabel' | 'onClearRecent' | 'renderRecentBoard' | 'onOpenBoard' | 'onAllBoards' | 'boardLabel'>;
  dayHead: DayHeadShape;
  /** The masthead buttons — plain Tier B nodes, see the docblock. */
  actions?: React.ReactNode;
  /** The pinned band, top of the Needs-you column. */
  pinned?: React.ReactNode;
  needsYou: NeedsYouShape;
  /** The headline's "Clear for today" when nothing is late or due on ITS counts, else null. */
  clear: string | null;
  comingUp: ComingUpShape;
  dueSoon: DueSoonShape;
  words: HomeWords;
  /** The late bar's Show state, remembered per device by the host; absent means collapsed. */
  lateOpen: boolean;
  onToggleLate: () => void;
  /** Coming up's rows, the same. */
  soonOpen: boolean;
  onToggleSoon: () => void;
  /**
   * Coming up's rows, when the host resolves a press among THEM alone: the desktop's two workspaces number their tasks
   * independently, so an id found in Needs you must not answer a press in this list. Absent uses the page's own callbacks.
   */
  soonActions?: Pick<HomeViewProps, 'onOpenTask' | 'onOpenParent' | 'onRowMenu' | 'onComplete'>;
  onOpenDay?: (day: string) => void;
  onWeek?: () => void;
  onPullOne?: () => void;
  customise: CustomisePanelShape;
  layout: HomeLayoutShape;
  cards: Record<string, HomeCard>;
  /** Whether the space slot tiles carry a ✕ (web yes; the desktop has no picker to put one back). */
  canHideSpaces: boolean;
  /** `labels.customise` / `.customiseDone` — the Customise button's own two words. */
  customiseLabel: string;
  customiseDoneLabel: string;
  /** `labels.quiet` — "All quiet:", the lead-in to the declined cards' `quiet` phrases. */
  quietLabel: string;
  /** `labels.rowMenu` / `.markComplete` — shared by every row this file or a card draws. */
  rowMenuLabel: string | null;
  markCompleteLabel: string;
  /** `localStorage['app.home.folded']`, read/written by the container — Tier A holds no storage of its own. */
  folded: Record<string, boolean>;
  /** Per-card "show the rest" act — in memory only, never persisted. */
  revealed: Record<string, boolean>;
  arranging: boolean;
  /** Customise is greyed and does nothing (the desktop before its first pull: there is no workspace to save an arrangement against). */
  customiseDisabled?: boolean;
  icon: (glyph: string) => React.ReactNode;
  /** Draws one card's body; null draws the card as nothing. */
  renderCard: (name: string, props: HomeCardComponentProps) => React.ReactNode;
  onClearLens: () => void;
  onOpenTask: (id: number) => void;
  onOpenParent: (id: number) => void;
  onRowMenu: (id: number) => void;
  onComplete: (id: number) => void;
  onOpenEvent: (taskId: number) => void;
  onOpenNote: (id: number) => void;
  onOpenFile: (id: number) => void;
  /** `needsYou.shift !== null` is what decides whether this can fire at all. */
  onShift: () => void;
  onToggleFold: (name: string) => void;
  onReveal: (name: string) => void;
  /** The card's own ✕ — removes it from the arrangement, never a fold toggle. */
  onHideCard: (name: string) => void;
  onToggleArrange: () => void;
  onRestoreCard: (card: string) => void;
  onAddBoardCard: (spaceId: number) => void;
  onResetCards: () => void;
  /** Customise's "Swipe rows on a phone" switch (web only). */
  swipes?: { label: string; on: boolean; onToggle: (on: boolean) => void };
  /** `due.kind === 'edit'` rows only — see `HomeTaskRow.tsx`'s own docblock on why the control itself is not imported here. */
  renderDue?: (task: HomeTaskRowShape) => React.ReactNode;
  /**
   * Which tab a section should open on, and where a press is remembered.
   *
   * ⚠️ TIER A CANNOT ANSWER THIS ITSELF. The answer lives in `localStorage`
   * (`web/app/home/tabs.ts`), so the container reads it and hears the press
   * back. `section` is `''` for the spaces strip and the card's own name for a
   * card. OPTIONAL, AND ABSENT MEANS "DO NOT REMEMBER".
   */
  initialTab?: (section: string) => string | null;
  onTabChange?: (section: string, name: string) => void;
  /**
   * Today's top priority and what this week is for, under the masthead
   * (2026-10-19-home-week-and-day-focus.md). Optional: a host that passes none draws as before.
   */
  intentions?: HomeIntentionsProps | null;
  /** The new-account checklist, drawn as one strip. */
  gettingStarted?: GettingStartedShape | null;
  onDismissGettingStarted?: () => void;
  onOpenStep?: (href: string) => void;
  /** Opens the stale review. `needsYou.review !== null` decides whether the button exists. */
  onReview?: () => void;
  testID?: string;
}

export function HomeView(props: HomeViewProps): React.ReactElement {
  const tokens = useTokens();
  const [contentWidth, setContentWidth] = useState<number | null>(null);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the Customise toggle's own
  // glyph/label colour — see `NoteGroup.tsx`'s own `renameHovered`/
  // `deleteHovered` for the same fix.
  const [arrangeHovered, setArrangeHovered] = useState(false);
  const id = (part: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${part}`);

  function onContentLayout(event: LayoutEvent): void {
    const measured = event.nativeEvent.layout.width;

    if (measured > 0) {
      setContentWidth(measured);
    }
  }

  const font = { fontFamily: tokens['font-sans'] };
  const styles = StyleSheet.create({
    pane: { paddingHorizontal: 20 },
    measured: { gap: 32 },
    head: { gap: 12 },
    col: { gap: 18, minWidth: 0 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
    cell: { flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0 },
    clear: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 18, paddingVertical: 24, paddingHorizontal: 24, borderRadius: 14, backgroundColor: tokens['forest-tint'] },
    clearMark: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.forest },
    clearGlyph: { ...font, fontSize: 22, lineHeight: 22, color: tokens.surface },
    clearTitle: { ...font, flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 160, fontSize: 18, lineHeight: 27, fontWeight: 700, color: tokens['forest-ink'] },
    pull: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderStyle: 'solid', borderColor: tokens['line-strong'], backgroundColor: tokens.surface },
    pullText: { ...font, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens.ink },
    empty: { ...font, fontSize: 13.76, lineHeight: 19.264, color: tokens.forest },
    corner: { position: 'absolute', top: 6, right: 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    cornerGlyph: { ...font, fontSize: 11.84, lineHeight: 11.84, color: tokens.faint },
    footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 14, borderTopWidth: 1, borderTopColor: tokens.line },
    bar: { flexDirection: 'row', alignItems: 'center', gap: 9.6, flexShrink: 0 },
    arrange: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: props.arranging ? tokens.accent : tokens.line,
      backgroundColor: props.arranging ? tokens.accent : tokens.surface,
    },
    arrangeHovered: { borderColor: tokens['line-strong'] },
    arrangeGlyphHovered: { ...font, fontSize: 11.84, lineHeight: 11.84, color: tokens.ink },
    arrangeTextHovered: { ...font, fontSize: 12.16, lineHeight: 18.24, fontWeight: 600, color: tokens.ink },
    arrangeGlyph: { ...font, fontSize: 11.84, lineHeight: 11.84, color: props.arranging ? tokens['on-accent'] : tokens.muted },
    arrangeText: { ...font, fontSize: 12.16, lineHeight: 18.24, fontWeight: 600, color: props.arranging ? tokens['on-accent'] : tokens.muted },
    hint: { ...font, flexShrink: 1, fontSize: 12, lineHeight: 16.8, color: tokens.faint },
  });

  const entries = props.layout.stacks.flat();
  const drawn = (name: string): boolean => entries.some((entry) => entry.kind === 'card' && entry.card === name) && props.cards[name] !== undefined;

  function card(name: string, opts: { flat?: boolean; title?: string } = {}): React.ReactElement | null {
    const data = props.cards[name];
    const body = data === undefined ? null : props.renderCard(name, {
      card: data,
      open: props.folded[name] !== true,
      arranging: props.arranging,
      revealed: props.revealed[name] === true,
      onReveal: () => props.onReveal(name),
      initialTab: props.initialTab?.(name),
      onTabChange: (chosenName) => props.onTabChange?.(name, chosenName),
      icon: props.icon,
      rowMenuLabel: props.rowMenuLabel,
      markCompleteLabel: props.markCompleteLabel,
      onOpenTask: props.onOpenTask,
      onOpenParent: props.onOpenParent,
      onRowMenu: props.onRowMenu,
      onComplete: props.onComplete,
      onOpenEvent: props.onOpenEvent,
      onOpenNote: props.onOpenNote,
      onOpenFile: props.onOpenFile,
      testID: id(`card-${name}-body`),
    });

    // ⚠️ THE FALLBACK FOR AN UNKNOWN NAME IS NOTHING — `HomeCardPreference` is the allow-list on the server.
    if (data === undefined || body === null) {
      return null;
    }

    const open = props.folded[name] !== true;
    // ⚠️ THE BADGE HIDES WHILE OPEN AND EMPTY, NEVER WHILE SHUT: `count === null` already draws none, and
    // this is the one place that turns a real nought into that same answer.
    const count = open && data.count === 0 ? null : data.count;

    return (
      <FoldCard
        key={name}
        name={name}
        pinned
        flat={opts.flat}
        chrome={{ name: opts.title ?? data.name, glyph: data.glyph, count, face: data.face ?? null }}
        open={open}
        onToggleFold={() => props.onToggleFold(name)}
        arranging={props.arranging}
        hideLabel={props.customise.hideCard}
        onHide={() => props.onHideCard(name)}
        icon={props.icon}
        testID={id(`card-${name}`)}
      >
        {body}
      </FoldCard>
    );
  }

  /* ── Needs you: today's rows, then the one late bar ────────────────── */

  const lateBar = props.needsYou.lateBar ?? null;
  const lateRows = lateBar === null ? [] : props.needsYou.rows.filter((row) => row.urgency === 'overdue');
  const todayRows = lateBar === null ? props.needsYou.rows : props.needsYou.rows.filter((row) => row.urgency !== 'overdue');
  const rowProps = {
    tone: 'late' as const,
    glyph: 'fas fa-fire',
    bare: true,
    menuLabel: props.rowMenuLabel,
    markCompleteLabel: props.markCompleteLabel,
    icon: props.icon,
    onOpenTask: props.onOpenTask,
    onOpenParent: props.onOpenParent,
    onRowMenu: props.onRowMenu,
    onComplete: props.onComplete,
    renderDue: props.renderDue,
  };

  // ⚠️ "SHOWING x OF y" COUNTS THE ROWS DRAWN. With the late bar shut none of its rows is, so the count would head a column
  // that shows fewer: say only where the rest is.
  const shown = todayRows.length + (props.lateOpen ? lateRows.length : 0);
  const needsLink = props.needsYou.more !== null && props.words.seeAll !== undefined && lateBar !== null && shown < props.needsYou.rows.length
    ? { href: props.needsYou.more.href, label: props.words.seeAll }
    : props.needsYou.more;

  const needs = (
    <View style={styles.col} key="needs">
      {props.pinned}

      <SectionHead
        title={props.needsYou.heading}
        id="tasks-home-urgent-title"
        link={needsLink}
        testID={id('needs-head')}
      />

      {props.clear !== null ? (
        <View style={styles.clear} dataSet={{ homeClear: '' }} testID={id('clear')}>
          <View style={styles.clearMark} aria-hidden>
            <Text style={styles.clearGlyph}>{props.icon('fas fa-check')}</Text>
          </View>
          <Text style={styles.clearTitle}>{props.clear}</Text>
          {props.comingUp.pull !== null && props.onPullOne !== undefined && (
            <Pressable style={styles.pull} role="button" onPress={props.onPullOne} dataSet={{ homePull: '' }} testID={id('pull')}>
              <Text style={styles.pullText}>{props.comingUp.pull.label}</Text>
            </Pressable>
          )}
        </View>
      ) : todayRows.length > 0 && (
        <WorkList
          {...rowProps}
          heading={props.needsYou.heading}
          headingId="tasks-home-urgent-list"
          rows={todayRows}
          groups={props.needsYou.groups}
          empty={null}
          testID={id('needs-you')}
        />
      )}

      {lateBar !== null && (
        <LateBar
          title={lateBar.title}
          oldest={lateBar.oldest}
          review={props.needsYou.review != null ? { label: props.needsYou.review.label, onPress: () => props.onReview?.() } : null}
          shift={props.needsYou.shift != null ? { label: props.needsYou.shift.label, count: props.needsYou.shift.overdue, onPress: props.onShift } : null}
          open={props.lateOpen}
          onToggle={props.onToggleLate}
          showLabel={props.words.lateShow}
          hideLabel={props.words.lateHide}
          icon={props.icon}
          testID={id('late')}
        >
          <WorkList {...rowProps} heading={props.needsYou.heading} headingId="tasks-home-late-list" rows={lateRows} empty={null} testID={id('late-rows')} />
        </LateBar>
      )}

      {drawn('approvals') && card('approvals')}
    </View>
  );

  const aside = drawn('today_plan') ? (
    <View key="today" dataSet={{ bookDrop: '' }}>
      {card('today_plan')}
    </View>
  ) : null;

  /* ── Waiting on others beside New for you ──────────────────────────── */

  // ⚠️ ASSIGNED AND MENTIONS ARE ONE SECTION: it draws when either entry is a card, and the data rides on `assigned`.
  const forYouDrawn = props.cards.assigned !== undefined && entries.some((entry) => entry.kind === 'card' && (entry.card === 'assigned' || entry.card === 'mentions'));
  const duo = [
    drawn('blocked') ? card('blocked', { flat: true }) : null,
    forYouDrawn ? card('assigned', { flat: true, title: props.words.newForYou }) : null,
  ].filter((node): node is React.ReactElement => node !== null);

  /* ── Your spaces: slot spaces first, then the recent tiles ─────────── */

  const slotTiles: Array<BoardTileShape & { slot: string }> = [];
  const placeholders: string[] = [];

  for (const entry of entries) {
    const space = entry.kind === 'card' && isSlot(entry.card) ? (props.cards[entry.card] as unknown as SpaceCardShape | undefined) : undefined;

    if (space === undefined) continue;

    if (space.board === null) {
      if (space.noneText !== null) placeholders.push(space.noneText);
      continue;
    }

    // `figures` is `HomeScreen::spaceCard()`'s own order: open, late, next 7 days, done this week.
    const [open, late, , done] = space.figures;

    slotTiles.push({
      slot: entry.card, id: space.board.id, name: space.board.name, face: space.board.face, accent: null, href: space.board.href,
      openText: '', lateText: null, figures: { open: open?.value ?? 0, late: late?.value ?? 0, done: done?.value ?? 0 },
    });
  }

  const slotOf = new Map(slotTiles.map((tile) => [tile.id, tile.slot]));
  const tiles = [...slotTiles, ...(props.boards?.recent ?? []).filter((tile) => !slotOf.has(tile.id))].slice(0, TILES);
  const strip: HomeBoardsShape | null = props.boards ?? (placeholders.length === 0 ? null : {
    heading: props.words.yourSpaces, headingId: 'tasks-home-boards-title', allHref: '/spaces', allLabel: props.words.yourSpacesAll, tabs: null, recent: [], pinned: [],
  });

  /* ── what stepped aside, and the foot cards ────────────────────────── */

  const foot = entries.filter((entry) => entry.kind === 'card' && !SHEET.has(entry.card) && !isSlot(entry.card) && props.cards[entry.card] !== undefined).map((entry) => entry.card);
  // ⚠️ MENTIONS HAVE NO PHRASE OF THEIR OWN WHILE `assigned` IS ON THE PAGE AT ALL (a card or a place): they are its feed, so
  // one phrase says it, and a drawn section never sits above a line claiming it is empty.
  const forYouOnPage = entries.some((entry) => entry.card === 'assigned' && entry.kind !== 'slot');
  const quiet = props.arranging
    ? []
    : entries.flatMap((entry) => (entry.kind === 'place' && !(entry.card === 'mentions' && forYouOnPage) ? [props.cards[entry.card]?.quiet] : []))
      .filter((phrase): phrase is string => typeof phrase === 'string' && phrase !== '');

  return (
    <View
      style={styles.pane}
      dataSet={props.arranging ? { menuOffers: 'dates ranks book', homeArranging: '', homeScope: '' } : { menuOffers: 'dates ranks book', homeScope: '' }}
      testID={props.testID}
    >
      {props.lensNote !== null && (
        <LensNote
          text={props.lensNote.text}
          clearLabel={props.lensNote.clear.label}
          icon={props.icon('fas fa-building')}
          clearIcon={props.icon('fas fa-xmark')}
          onClear={props.onClearLens}
          testID={id('lens')}
        />
      )}

      <View style={styles.measured} onLayout={onContentLayout} testID={id('measured')}>
        {/* ⚠️ ONE WRAPPER, because `measured`'s 32px gap would float the block that far under the subline. */}
        <View style={styles.head}>
          <DayHead
            date={props.dayHead.date}
            doneText={props.dayHead.doneText}
            headline={props.dayHead.headline}
            subline={props.dayHead.subline}
            actions={props.actions}
            testID={id('day-head')}
          />
          {props.intentions != null && <HomeIntentions {...props.intentions} testID={id('intentions')} />}
        </View>

        {props.gettingStarted != null && (
          <GettingStarted
            data={props.gettingStarted}
            icon={props.icon}
            onDismiss={() => props.onDismissGettingStarted?.()}
            onOpen={props.onOpenStep}
            testID={id('getting-started')}
          />
        )}

        <ListsRow width={contentWidth} threshold={SPLIT} aside={ASIDE} gap={28} testID={id('lists')}>
          {aside === null ? [needs] : [needs, aside]}
        </ListsRow>

        <ComingUp
          data={props.comingUp}
          none={props.words.dayNone}
          soon={props.dueSoon.rows.length > 0
            ? {
                heading: props.dueSoon.heading, count: props.dueSoon.count, open: props.soonOpen, onToggle: props.onToggleSoon,
                showLabel: props.words.lateShow, hideLabel: props.words.lateHide,
                children: <WorkList {...rowProps} {...props.soonActions} tone="soon" glyph="fas fa-calendar-day" heading={props.dueSoon.heading} headingId="tasks-home-soon-title" rows={props.dueSoon.rows} empty={null} testID={id('due-soon')} />,
              }
            : null}
          onOpenDay={props.onOpenDay}
          onWeek={props.onWeek}
          icon={props.icon}
          testID={id('coming-up')}
        />

        {duo.length > 0 && (
          <ListsRow width={contentWidth} threshold={DUO} gap={28} testID={id('duo')}>
            {duo}
          </ListsRow>
        )}

        {strip !== null && (
          <BoardsStrip
            {...props.recentActions}
            // A slot tile is not a visit: Hide would forget nothing, and Clear all means nothing with only slot tiles drawn.
            renderRecentBoard={props.recentActions?.renderRecentBoard === undefined
              ? undefined
              : (board, tile) => (slotOf.has(board.id) ? tile : props.recentActions!.renderRecentBoard!(board, tile))}
            onClearRecent={tiles.some((tile) => !slotOf.has(tile.id)) ? props.recentActions?.onClearRecent : undefined}
            boards={{ ...strip, heading: props.words.yourSpaces, allLabel: props.words.yourSpacesAll, recent: tiles, tabs: null }}
            icon={props.icon}
            figureLabels={props.words.spaceFigures}
            placeholders={placeholders}
            // The ✕ is the slot space's alone: a recent tile leaves through its own menu, and the desktop has no picker to put one back.
            tileCorner={(board) => {
              const name = slotOf.get(board.id);

              return props.canHideSpaces && props.arranging && name !== undefined ? (
                <Pressable
                  style={styles.corner}
                  role="button"
                  accessibilityLabel={props.customise.hideCard}
                  title={props.customise.hideCard}
                  dataSet={{ cardHide: '' }}
                  onPress={() => props.onHideCard(name)}
                  testID={id(`hide-${name}`)}
                >
                  <Text style={styles.cornerGlyph} aria-hidden>{props.icon('fas fa-xmark')}</Text>
                </Pressable>
              ) : null;
            }}
            testID={id('boards')}
          />
        )}

        {foot.length > 0 && (
          <View style={styles.grid} testID={id('foot')}>
            {foot.map((name) => <View key={name} style={styles.cell}>{card(name)}</View>)}
          </View>
        )}

        <View style={styles.footer}>
          {props.customise.missing !== null ? <Text style={styles.hint}>{props.customise.missing}</Text> : <View />}

          <View style={styles.bar} dataSet={{ homeBar: '' }}>
            <Pressable
              style={({ hovered }) => [styles.arrange, hovered && !props.arranging && styles.arrangeHovered]}
              role="button"
              accessibilityState={{ expanded: props.arranging }}
              aria-pressed={props.arranging}
              aria-controls="tasks-home-customise"
              onPress={props.onToggleArrange}
              disabled={props.customiseDisabled}
              onHoverIn={() => setArrangeHovered(true)}
              onHoverOut={() => setArrangeHovered(false)}
              dataSet={{ homeArrange: '' }}
              testID={id('arrange')}
            >
              <Text style={arrangeHovered && !props.arranging ? styles.arrangeGlyphHovered : styles.arrangeGlyph} aria-hidden>
                {props.icon('fas fa-sliders')}
              </Text>
              <Text style={arrangeHovered && !props.arranging ? styles.arrangeTextHovered : styles.arrangeText}>
                {props.arranging ? props.customiseDoneLabel : props.customiseLabel}
              </Text>
            </Pressable>
          </View>
        </View>

        <CustomisePanel
          customise={props.customise}
          arranging={props.arranging}
          icon={props.icon}
          onRestoreCard={props.onRestoreCard}
          onAddBoardCard={props.onAddBoardCard}
          onResetCards={props.onResetCards}
          swipes={props.swipes}
          testID={id('customise')}
        />

        {quiet.length > 0 && (
          <Text style={styles.hint} testID={id('quiet')}>
            {props.quietLabel} {quiet.join(', ')}
          </Text>
        )}
      </View>
    </View>
  );
}
