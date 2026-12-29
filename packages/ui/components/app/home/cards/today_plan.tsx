/**
 * The Home page's "Today" card — the one card that changes what the reader
 * does next: a compressed vertical timeline of today (this reader's own time
 * blocks, their timed meetings, their due-timed tasks), a now-line, the next
 * row emphasised, and one door out. The Tier A twin of `app.partials.
 * home-card-today_plan.blade.php`, minus the `<details>`/`<summary>` shell —
 * `FoldCard` (batch 8b) already draws that; this file is the BODY it wraps,
 * reached through `HomeView`'s `cardFor('today_plan')` (§6 of the props
 * contract — the registry glob, not this barrel).
 *
 * ⚠️ THIS FILE'S PROPS ARE WIDER THAN `HomeCardComponentProps`, AND
 * DELIBERATELY OPTIONAL WHERE THEY ARE — `HomeView.tsx`'s own docblock flags
 * exactly this ("Today's card additionally needs the running clock … and is
 * expected to read those off its OWN wider prop bag — this file's own report
 * flags that `HomeCardComponentProps` is a first cut for the other eight and
 * may need widening once 8c is built"). This batch owns none of `HomeView.
 * tsx`, the registry (`web/app/home/registry.ts`, batch 8h) or the run host
 * (`RunHost`, batch 8h/8n), so it cannot wire the extra props itself — every
 * one below is OPTIONAL, with a safe fallback, so this component still
 * type-checks as a `HomeCardComponent` and renders correctly (run cluster
 * gated off, but never crashing) if resolved through today's unwidened
 * `renderCard()`. See this batch's own report for exactly what the
 * container needs to add.
 *
 * ⚠️ `run` IS **NOT** ONE OF THE EXTRAS — it already rides on `card.run`
 * (`HomeScreen::todayPlanCard()` — `'run' => $this->openRun()`), so it
 * reaches this file through the ordinary `card` prop every card gets. Only
 * the LIVE, TICKED face (`runFace`) and the three write callbacks are
 * genuinely new — a clock that advances every second is Tier B's `setInterval`
 * to own, never Tier A's.
 *
 * ⚠️ TIER A. No `fetch`, no `router`, no `window`, no `document`, no timers.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';
import { RunPresence, type OpenRun } from '../../run/RunPresence';
import { TodayRow, type TodayPlanRowShape } from '../TodayRow';

export interface TodayPlanOverflowShape {
  count: number;
  text: string;
  href: string;
  upcoming: boolean;
}

export interface TodayPlanLinkShape {
  href: string;
  text: string;
}

export interface TodayPlanCtaShape {
  href: string;
  label: string;
}

export interface TodayPlanCardShape {
  rows: TodayPlanRowShape[];
  nowLineIndex: number | null;
  overflow: TodayPlanOverflowShape | null;
  empty: string | null;
  run: OpenRun | null;
  unclosed: TodayPlanLinkShape | null;
  lastWeek: TodayPlanLinkShape | null;
  /** The daily note's door (`HomeScreen::todayPlanCard()`): a redirect that writes nothing. Absent on a host that has none. */
  journal?: TodayPlanLinkShape | null;
  cta: TodayPlanCtaShape;
  /** The whole day, uncapped and compact, for a host that computes the glance (the drawn `rows` stop at eight). */
  spans?: Array<{ type: string; title: string; time: string; minutes: number; done: boolean }>;
  /** A host that ticks its own glance line may carry it on the card instead of the prop. */
  glance?: { next: string | null; free: string | null };
}

export interface TodayPlanCardProps extends HomeCardComponentProps {
  /** Leave the footer door out: the host's masthead already carries it (the web's day sheet). Absent draws it, as the desktop and phone do. */
  ctaInMasthead?: boolean;
  /**
   * The ticked clock face for whichever run `card.run` names — recomputed
   * every second by the Tier B host's own `setInterval` (`RunHost`, batch
   * 8h/8n). Falls back to `card.run.elapsedSaid` — the server's own
   * first-paint reading, `run-presence.blade.php`'s own rule for "before the
   * ticker's first pass" — while the container has not been widened to pass
   * a live one yet.
   */
  runFace?: string;
  /** `labels.timeBlockDone` — not threaded by `HomeCardComponentProps` (built for the other eight cards, none of which draw a done tick). */
  timeBlockDoneLabel?: string;
  /** `labels.repeat`. */
  repeatLabel?: string;
  /** `labels.runStart` / `.runStop` / `.runDiscard` / `.runPresence` — the run cluster's own four words, page-level facts none of the other nine cards need. */
  runStartLabel?: string;
  runStopLabel?: string;
  runDiscardLabel?: string;
  runPresenceLabel?: string;
  runPauseLabel?: string;
  runResumeLabel?: string;
  /** A meeting row's press — opens the event detail panel. NOT `onOpenEvent`: that inherited callback takes a `taskId` for `HomeEventRow`, and a meeting has none. */
  onOpenMeeting?: (eventId: string) => void;
  /** The ⋯ on a block or a meeting row. `onRowMenu` (inherited) is task rows only, exactly as `HomeTaskRow`/`HomeEventRow` already use it. */
  onBlockMenu?: (blockId: number) => void;
  onEventMenu?: (eventId: string) => void;
  /** The run cluster's three writes — see `RunChip.tsx`/`RunPresence.tsx`'s own docblocks for why a swap is sequenced and a stop's identity matters. */
  onRunStart?: (taskId: number, blockId: number) => void;
  onRunStop?: (blockId: number | null) => void;
  onRunDiscard?: (blockId: number | null) => void;
  onRunTogglePause?: () => void;
  /** Server/core-made "next" and "free" phrases; the host ticks them. One muted line, nothing when both are null. */
  glance?: { next: string | null; free: string | null };
}

const noopRunStop = (_blockId: number | null): void => {};
const noopRunDiscard = (_blockId: number | null): void => {};
const noopRunTogglePause = (): void => {};

export default function TodayPlanCard(props: TodayPlanCardProps): React.ReactElement {
  // ⚠️ THE ARROW LEANS IN, and the words go accent — `.tasks-home-more:hover`
  // and `.tasks-home-more:hover i` (app.css:19342, 19347), which app.css calls
  // "the one flourish on the page… on the control whose whole meaning is
  // 'there is more this way'". `BoardsStrip.tsx` carries the same three lines;
  // a Tier A control could not say any of it until `Pressable` took a style
  // function of `{hovered, pressed, focused}`.
  const [moreOn, setMoreOn] = useState(false);
  // `.tasks-today-overflow:hover { color: --accent; text-decoration:
  // underline; }` (app.css:14701) — one instance, so a plain boolean.
  const [overflowHovered, setOverflowHovered] = useState(false);
  // `.tasks-today-unclosed:hover, .tasks-today-lastweek:hover { color:
  // --ink; text-decoration: underline; }` (app.css:14686) — the glyph
  // keeps its own explicit `color: --accent` even then (`.fa-moon`'s
  // own rule, on the element itself, beats an ancestor's `:hover`
  // inheriting down), so only the text answers; two rows, two booleans.
  const [unclosedHovered, setUnclosedHovered] = useState(false);
  const [lastWeekHovered, setLastWeekHovered] = useState(false);
  const [journalHovered, setJournalHovered] = useState(false);
  const tokens = useTokens();
  // ⚠️ `HomeCard` IS DELIBERATELY LOOSE (`HomeView.tsx`'s own docblock) — the
  // registry hands every card body its own slice of `cards`, and this is
  // the one place `today_plan`'s own shape is asserted rather than merely
  // typed as `unknown`.
  const card = props.card as unknown as HomeCard & TodayPlanCardShape;

  const run = card.run;
  const runFace = props.runFace ?? run?.elapsedSaid ?? '';
  const runLabels = {
    runStart: props.runStartLabel ?? '',
    runStop: props.runStopLabel ?? '',
    runDiscard: props.runDiscardLabel ?? '',
    runPause: props.runPauseLabel ?? '',
    runResume: props.runResumeLabel ?? '',
  };
  const presenceLabels = {
    runStop: props.runStopLabel ?? '',
    runDiscard: props.runDiscardLabel ?? '',
    runPresence: props.runPresenceLabel ?? '',
    runPause: props.runPauseLabel ?? '',
    runResume: props.runResumeLabel ?? '',
  };

  const onRunStop = props.onRunStop ?? noopRunStop;
  const onRunDiscard = props.onRunDiscard ?? noopRunDiscard;
  const onRunTogglePause = props.onRunTogglePause ?? noopRunTogglePause;

  const styles = StyleSheet.create({
    // `.tasks-home-none` (app.css:19122-19126).
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
    // `.tasks-today-rows` (app.css:13874-13881).
    glance: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.muted,
      marginBottom: 6.4,
    },
    rows: {
      gap: 4.8,
    },
    // `.tasks-today-now` + `::before` (app.css:14072-14088), read in flow —
    // `@piju/ui`'s `Style` has no pseudo-element hook, so the dot is a
    // sibling node rather than an absolutely-positioned one.
    nowLine: {
      flexDirection: 'row',
      alignItems: 'center',
      marginVertical: 1.6,
    },
    nowDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: tokens.brick,
    },
    nowRule: {
      flex: 1,
      height: 2,
      backgroundColor: tokens.brick,
      marginLeft: -4,
    },
    // `.tasks-today-overflow` (app.css:14127-14135).
    overflow: {
      marginTop: 5.6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.muted,
    },
    overflowNext: {
      color: tokens.accent,
    },
    overflowHovered: {
      color: tokens.accent,
      textDecorationLine: 'underline',
    },
    // `.tasks-today-unclosed`/`.tasks-today-lastweek` (app.css:14105-14118).
    nudge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      marginTop: 7.2,
    },
    nudgeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.128,
      color: tokens.accent,
    },
    nudgeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.muted,
    },
    nudgeTextHovered: {
      color: tokens.ink,
      textDecorationLine: 'underline',
    },
    // `.tasks-home-more`/`.tasks-today-plan-cta` (app.css:19299-19318, 14141).
    cta: {
      marginTop: 9.6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
    },
    ctaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      fontWeight: 600,
      color: tokens.muted,
    },
    onAccent: {
      color: tokens.accent,
    },
    ctaGlyphOn: {
      color: tokens.accent,
      transform: 'translateX(2px)',
    },
    ctaGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.28,
      lineHeight: 13,
      color: tokens.muted,
    },
  });

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const glance = props.glance ?? card.glance;
  const glanceText = [glance?.next, glance?.free].filter(Boolean).join(' · ');

  return (
    <View testID={props.testID}>
      {glanceText !== '' && (
        <Text style={styles.glance} dataSet={{ todayGlance: '' }} testID={part('glance')}>{glanceText}</Text>
      )}
      {card.rows.length === 0 ? (
        <Text style={styles.empty} testID={part('empty')}>
          {card.empty}
        </Text>
      ) : (
        <>
          <View style={styles.rows} testID={part('rows')}>
            {card.rows.map((row, index) => (
              <React.Fragment key={index}>
                {/* ⚠️ NULL WHENEVER EVERY ROW HAS PASSED OR THERE ARE NO ROWS
                    — `TodayPlanCard::build()` decides it; this file draws it
                    nowhere else. */}
                {card.nowLineIndex === index && (
                  <View style={styles.nowLine} aria-hidden dataSet={{ todayNow: '' }} testID={part('now-line')}>
                    <View style={styles.nowDot} />
                    <View style={styles.nowRule} />
                  </View>
                )}

                <TodayRow
                  row={row}
                  rowMenuLabel={props.rowMenuLabel}
                  timeBlockDoneLabel={props.timeBlockDoneLabel ?? ''}
                  repeatLabel={props.repeatLabel ?? ''}
                  icon={props.icon}
                  onOpenTask={props.onOpenTask}
                  onOpenMeeting={props.onOpenMeeting}
                  onRowMenu={props.onRowMenu}
                  onBlockMenu={props.onBlockMenu}
                  onEventMenu={props.onEventMenu}
                  run={run === null ? null : { taskId: run.taskId, paused: run.paused }}
                  runFace={runFace}
                  runLabels={runLabels}
                  onRunStart={props.onRunStart}
                  onRunStop={(blockId) => onRunStop(blockId)}
                  onRunDiscard={(blockId) => onRunDiscard(blockId)}
                  onRunTogglePause={onRunTogglePause}
                  testID={part(`row-${row.blockId ?? row.taskId ?? row.eventId ?? index}`)}
                />
              </React.Fragment>
            ))}
          </View>

          {card.overflow !== null && (
            <>
              {/* ⚠️ THE THIRD STATE — see `TodayPlanCard::build()`'s own
                  docblock: the next-up row can be real but sliced into the
                  overflow by the cap, and when it is, the now-line and the
                  emphasis move here instead of silently reading as "nothing
                  ahead" on a day that still has something coming. */}
              {card.overflow.upcoming && (
                <View style={styles.nowLine} aria-hidden dataSet={{ todayNow: '' }} testID={part('overflow-now-line')}>
                  <View style={styles.nowDot} />
                  <View style={styles.nowRule} />
                </View>
              )}
              <Pressable
                href={card.overflow.href}
                onHoverIn={() => setOverflowHovered(true)}
                onHoverOut={() => setOverflowHovered(false)}
                testID={part('overflow')}
              >
                <Text
                  style={[
                    styles.overflow,
                    card.overflow.upcoming && styles.overflowNext,
                    overflowHovered && styles.overflowHovered,
                  ]}
                >
                  {card.overflow.text}
                </Text>
              </Pressable>
            </>
          )}
        </>
      )}

      {/* ⚠️ ALWAYS RENDERED, EMPTY STATE OR NOT, AND DRAWING NOTHING AT
          `run === null` — `run-presence.blade.php`'s own rule, restated for
          React: a run started from a chip ABOVE this line must have
          somewhere to appear without a script inventing markup, which means
          this component stays mounted at the same place in the tree on
          every render, never conditionally unmounted. */}
      <RunPresence
        run={run}
        face={runFace}
        labels={presenceLabels}
        icon={props.icon}
        onStop={() => onRunStop(null)}
        onDiscard={() => onRunDiscard(null)}
        onTogglePause={onRunTogglePause}
        testID={part('presence')}
      />

      {/* The daily note: ONE line, a plain link. No prefetch, because the door
          is a redirect and a cached answer would outlive the note it names. */}
      {card.journal != null && (
        <Pressable
          style={styles.nudge}
          href={card.journal.href}
          dataSet={{ todayJournal: '' }}
          onHoverIn={() => setJournalHovered(true)}
          onHoverOut={() => setJournalHovered(false)}
          testID={part('journal')}
        >
          <Text style={styles.nudgeGlyph} aria-hidden>
            {props.icon('fas fa-calendar-day')}
          </Text>
          <Text style={journalHovered ? [styles.nudgeText, styles.nudgeTextHovered] : styles.nudgeText}>{card.journal.text}</Text>
        </Pressable>
      )}

      {/* "Yesterday was never closed" — phase S3. ONE line, ONE day of
          memory — `TodayPlanCard`'s own docblock on why. */}
      {card.unclosed !== null && (
        <Pressable
          style={styles.nudge}
          href={card.unclosed.href}
          dataSet={{ todayUnclosed: '' }}
          onHoverIn={() => setUnclosedHovered(true)}
          onHoverOut={() => setUnclosedHovered(false)}
          testID={part('unclosed')}
        >
          <Text style={styles.nudgeGlyph} aria-hidden>
            {props.icon('fas fa-moon')}
          </Text>
          <Text style={unclosedHovered ? [styles.nudgeText, styles.nudgeTextHovered] : styles.nudgeText}>{card.unclosed.text}</Text>
        </Pressable>
      )}

      {/* "Last week was never closed" — phase W2, the same rule one level up,
          drawn BESIDE the daily nudge rather than instead of it: a Monday on
          which both are true is a Monday on which both are true. */}
      {card.lastWeek !== null && (
        <Pressable
          style={styles.nudge}
          href={card.lastWeek.href}
          dataSet={{ todayLastweek: '' }}
          onHoverIn={() => setLastWeekHovered(true)}
          onHoverOut={() => setLastWeekHovered(false)}
          testID={part('lastweek')}
        >
          <Text style={styles.nudgeGlyph} aria-hidden>
            {props.icon('fas fa-moon')}
          </Text>
          <Text style={lastWeekHovered ? [styles.nudgeText, styles.nudgeTextHovered] : styles.nudgeText}>{card.lastWeek.text}</Text>
        </Pressable>
      )}

      {/* ⚠️ ALWAYS DRAWN, EMPTY STATE OR NOT — the one action this whole card
          exists to lead to. */}
      {props.ctaInMasthead !== true && (
        <Pressable
          style={styles.cta}
          onHoverIn={() => setMoreOn(true)}
          onHoverOut={() => setMoreOn(false)} href={card.cta.href} testID={part('cta')}>
          <Text style={moreOn ? [styles.ctaText, styles.onAccent] : styles.ctaText}>{card.cta.label}</Text>
          <Text style={moreOn ? [styles.ctaGlyph, styles.ctaGlyphOn] : styles.ctaGlyph} aria-hidden>
            {props.icon('fas fa-arrow-right')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
