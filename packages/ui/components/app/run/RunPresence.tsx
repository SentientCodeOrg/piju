/**
 * The running line at the Today card's foot — glyph, title, clock, two
 * independently gated verbs and a pause/resume toggle riding the first of
 * them. Ports `resources/views/app/partials/
 * run-presence.blade.php` (+ `resources/js/web/runChip.ts`'s pure half),
 * the user's PORT-not-inject call for the run cluster
 * (`home-props-contract-rev2.md` §3.7.3, 2026-09-07).
 *
 * ⚠️ TIER A. No `fetch`, no `setInterval`, no `window`, no `document`.
 *
 * ⚠️ RENDERED ALWAYS; DRAWS NOTHING AT `run === null`. This is
 * `run-presence.blade.php:11-18`'s own rule, restated for why it exists: a
 * run can be STARTED from a `RunChip` sitting ABOVE this line on the very
 * same card, and a presence line that only existed once the server had
 * already seen a run would have to be built by a script — inventing markup
 * and inventing the two verb labels in a language nobody chose. Blade
 * answers this by drawing the element `hidden` rather than never; the React
 * reading is a component that returns `null` for its own content while
 * staying mounted at the same place in the tree every render — so the
 * PARENT must call `<RunPresence run={openRun} .../>` unconditionally,
 * never `{openRun && <RunPresence .../>}`. That parent-side discipline is
 * the Tier B host's (`RunHost` / batch 8h's card), not enforceable from
 * inside this file, but is the entire reason this file is shaped the way it
 * is — see `TodayPlanCard.run`'s own docblock
 * (`app/Services/HomeScreen.php:1463-1469`).
 *
 * ⚠️ `OpenRun` HAS TEN KEYS ON THE WIRE, NOT NINE AND NOT ELEVEN — and it
 * said NINE until 2026-09-15, when `paused` joined it. That count is not
 * decoration: it is here because the contract and its two revisions have
 * already disagreed once, and a reader who retypes `OpenRun` from a stale
 * count builds the incomplete second copy this paragraph exists to prevent.
 * `app/Services/HomeScreen.php:1603-1620` (`openRun()`, the built code — the
 * authority over both props-contract revisions where they differ) sends
 * `taskId`, `startedAt`, `elapsedSeconds`, `title`, `elapsedSaid`, `canStop`,
 * `canDiscard`, `unattended`, `proposedMinutes`, `paused`. `unattended` and
 * `proposedMinutes` answer what a STOP should propose to bank
 * (`TaskTimeService::proposedMinutes()`, null past the runaway threshold) —
 * §16.52d's business, which lives in the stop confirmation the Tier B host
 * owns, not in this line. Typed here in full anyway, once, so nobody
 * retypes `OpenRun` a second, incomplete way (the exact drift
 * `review8-findings.md` flagged against the contract's own "nine keys; seven
 * cross" count).
 *
 * ⚠️ `face` ARRIVES FINISHED, LIKE `RunChip`'s. `elapsedSaid` rides on
 * `OpenRun` because it is what a first paint can honestly show before any
 * ticking arithmetic has run (`run-presence.blade.php:43-47`'s own
 * reasoning) — but *choosing* between `elapsedSaid` and a ticked reading is
 * the Tier B host's decision, made once before this component ever renders,
 * not this file's. This component prints `face` and never reads
 * `run.elapsedSaid` itself.
 *
 * ⚠️ `title` MAY BE A REDACTION LINE. A run outlives access, and
 * `openRunFacts()` answers the product's own redaction sentence for a task
 * this reader can no longer read (`run-presence.blade.php:31-35`). Drawn
 * exactly as given; never composed, never re-derived from a task id this
 * file does not have.
 *
 * ⚠️ `canStop` AND `canDiscard` ARE TWO GATES, NOT ONE. Stopping WRITES a
 * time entry and needs comment rights on the task; discarding deletes the
 * caller's own row and needs nothing at all — gated together, a reader who
 * lost access mid-run would have a clock they can neither settle nor
 * abandon (`run-presence.blade.php:69-71`). §16.53a: a reader who may not
 * edit still sees the line and can still discard, offered no ⏹.
 *
 * ⚠️ THE PAUSE/RESUME TOGGLE RIDES `canStop`, AND THAT IS A DELIBERATE
 * CHOICE, NOT A GAP — `TaskTimeService::pauseRun()`/`resumeRun()` run the
 * exact same two checks `stopRun()` does, in the same order (view, then
 * comment on the task): both are a claim about this reader's own clock made
 * while they still hold comment rights, never a settlement that outlives
 * them the way stop/discard's own split has to allow for. `OpenRun` gained
 * no eleventh key for a separate `canPause` because there is nothing for one
 * to say that `canStop` does not already say correctly. One button, not two:
 * a run is either going or held, so its glyph and label swap on `run.paused`
 * rather than drawing a pause control and a resume control side by side.
 *
 * ⚠️ NO `url`. `openRunFacts()` resolves one and this line deliberately
 * draws no link — the chip beside it is the door (`run-presence.blade.php:
 * 37-41`). `OpenRun` above carries none, on purpose.
 *
 * ⚠️ `icon` IS A RENDER PROP — see `RunChip.tsx`'s identical note. The
 * glyph is Blade's own `fas fa-stopwatch`.
 *
 * ⚠️ THE FACE'S ADVANCE WIDTH IS FIXED THE SAME WAY `RunChip.tsx` FIXES IT —
 * `tokens['font-mono']` plus the STRING form of `fontVariant` (not the
 * array form `FocusView.tsx`/`ActivityRow.tsx` found `@piju/ui`'s `Style`
 * type refuses). See `RunChip.tsx`'s docblock for the verification; not
 * repeated here.
 *
 * ⚠️ THE TITLE TRUNCATES WITH `numberOfLines`, NOT `white-space: nowrap`.
 * `.tasks-run-title` (app.css:12302-12309) reads
 * `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`, and
 * `whiteSpace` is in `packages/ui/style.ts`'s own `REFUSED` map ("React
 * Native wraps by default — use numberOfLines to clamp"). `numberOfLines={1}`
 * plus a native `title` tooltip (`NoteRow.tsx`/`NoteListRow.tsx`'s own
 * convention) is the React Native-idiomatic reading of the same clamp.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * `TaskTimeService::openRunFacts()` as `app/Services/HomeScreen.php:1603-
 * 1620` actually answers it — the authority over the props-contract
 * documents where they differ. See this file's own docblock.
 */
export interface OpenRun {
  taskId: number;
  /** ISO 8601 — the run's identity as well as its start. */
  startedAt: string;
  /** The server's own skew-corrected reading at the instant this was built; never the face on its own. */
  elapsedSeconds: number;
  /** May be a redaction line. Draw exactly as given. */
  title: string;
  /** The server's words ("1h20") — a first-paint fallback, not this file's to choose. */
  elapsedSaid: string;
  canStop: boolean;
  canDiscard: boolean;
  /** Past `RUNAWAY_SECONDS`. The stop confirmation's business, not this line's. */
  unattended: boolean;
  /** `TaskTimeService::proposedMinutes()`, or `null` past the runaway threshold. The stop confirmation's business. */
  proposedMinutes: number | null;
  /**
   * The clock is held. `elapsedSeconds` FREEZES at the paused reading rather
   * than continuing from `startedAt` — `TaskTimeService::runPayload()` answers
   * `accrued_seconds + (paused ? 0 : now - started_at)` — so anything deriving
   * a live face from `startedAt` must stop ticking on this, or it will draw a
   * number the server does not agree with and that grows while no work is
   * being done.
   */
  paused: boolean;
}

export interface RunPresenceLabels {
  /** `__('app.run_stop')` */
  runStop: string;
  /** `__('app.run_discard')` */
  runDiscard: string;
  /** `__('app.run_presence_label')` — the group's own accessible name. */
  runPresence: string;
  /** `t('run_pause')` — drawn while `run.paused === false`. See this file's own docblock on the toggle. */
  runPause: string;
  /** `t('run_resume')` — drawn while `run.paused === true`. */
  runResume: string;
}

export interface RunPresenceProps {
  run: OpenRun | null;
  /** A finished clock face ("4:11", "1:02:33"). Ignored while `run === null`. Never derived here. */
  face: string;
  labels: RunPresenceLabels;
  /** A Tier A component knows what an icon is on no platform. */
  icon: (glyph: string) => React.ReactNode;
  onStop: () => void;
  onDiscard: () => void;
  /** Pauses a going clock, resumes a held one — `run.paused` says which. Gated with `canStop`, same as `onStop`; see this file's own docblock. */
  onTogglePause: () => void;
  testID?: string;
}

export function RunPresence(props: RunPresenceProps): React.ReactElement | null {
  const tokens = useTokens();
  const { run } = props;
  // `.tasks-run-presence .tasks-run-press:hover` (app.css:12891) — "AND
  // HOVER STILL WINS, WHICH IT DID NOT": that comment records the SAME fix
  // this pass is making, restated here at the presence's own specificity
  // rather than by weakening `RunChip.tsx`'s own base rule.
  const [stopHovered, setStopHovered] = useState(false);
  const [discardHovered, setDiscardHovered] = useState(false);
  const [pauseHovered, setPauseHovered] = useState(false);

  // `.tasks-run-presence` (app.css:12284-12290): flex row, gap .4rem.
  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      minWidth: 0,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.accent,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 600,
      color: tokens.ink,
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-run-clock` under `.tasks-run-presence` — solid, no quiet state
    // (app.css:12314's own comment: "this line exists only when something is
    // running"). Same fixed-advance-width treatment as `RunChip.tsx`.
    clock: {
      fontFamily: tokens['font-mono'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.ink,
      paddingHorizontal: 2.4,
      fontVariant: 'tabular-nums',
      flexShrink: 0,
    },
    // `.tasks-run-presence .tasks-run-press { opacity: .8; }` (app.css:
    // 12880) — "THE PRESENCE'S CLOCK IS SOLID... this line exists only when
    // something is running", so unlike `RunChip.tsx`'s idle `.45` there is
    // no dimmer resting state here, only this and the hover below.
    press: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      backgroundColor: 'transparent',
      flexShrink: 0,
      opacity: 0.8,
    },
    // `.tasks-run-presence .tasks-run-press:hover,
    // .tasks-run-presence .tasks-run-press:focus-visible { opacity: 1; }`
    // (app.css:12891) — see this file's own note above on why it is
    // restated at this specificity rather than left to `.tasks-run-press`'s
    // own base hover.
    pressRevealed: {
      opacity: 1,
    },
    // `.tasks-run-press:hover { background: --surface-2; }` — not
    // overridden for the presence, so the plain base rule still applies.
    pressHoveredSelf: {
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ `--faint` AT REST, NOT `--ink` — `.tasks-run-press`'s own base
    // `color: --faint` (app.css:12741), which this file had drawn as
    // `ink` unconditionally (a pre-existing divergence this pass's hover
    // fix also corrects, since `.tasks-run-press:hover { color: --ink
    // }` — app.css:12757 — is the ONLY rule that ever makes it ink, and a
    // resting `ink` would have made that hover invisible).
    pressGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.faint,
    },
    pressGlyphHovered: {
      color: tokens.ink,
    },
  });

  // ⚠️ See this file's own docblock: `null` here, not an empty wrapper —
  // the parent keeps this component mounted at the same place in the tree
  // regardless, and a plain `null` is the idiomatic way for one render of it
  // to draw nothing.
  if (run === null) {
    return null;
  }

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  return (
    <View
      style={styles.root}
      role="group"
      accessibilityLabel={props.labels.runPresence}
      // ⚠️ `runPresenceReact`, NEVER THE BARE `runPresence` (which would draw
      // `data-run-presence`) — a regression, fixed 2026-09-15. `runChip.ts`'s
      // DOM guard (`document.querySelector('[data-run-presence]')`,
      // `runChip.ts:391`) live-binds to the FIRST element it finds with that
      // exact attribute and takes over its `hidden` — `presence.hidden = run
      // === null` where `run` is the MODULE's own notion of a run, which a
      // React page never feeds (every write here goes through `write.ts`, not
      // `window.TasksRunChip`), so `run` stays `null` and the line it just
      // bound to is hidden for as long as anything is running. `useRunClock`
      // (`web/app/run/runClock.ts`) dynamically imports that exact module for
      // its PURE half the moment any page has a run, so the module IS on
      // every page this component draws on, the instant it matters most. This
      // node is React's alone, so the marker has to differ, not merely the
      // value: `[data-run-presence]` matches on the attribute's PRESENCE,
      // not its content.
      //
      // ⚠️ THIS PARAGRAPH SAID "Blade's `run-presence.blade.php` is the ONLY
      // thing that may ever draw the bare name" AND THAT STOPPED BEING TRUE
      // THE SAME DAY. That partial, and `my-tasks.blade.php` which was its
      // last host, were both deleted when `/mine`'s Blade fallback was
      // retired — so NOTHING renders the bare name any more and
      // `runChip.ts`'s DOM guard can no longer pass on any page in this
      // product. That makes the module's live half unreachable, which is the
      // desired end state and NOT a reason to relax this: the guard is
      // satisfied by the first `[data-run-presence]` in the document, so the
      // day anything draws one again — a restored partial, a QA fixture, a
      // hand-written page — it would bind to THAT and start writing `hidden`
      // against a run it cannot see. The distinct marker is what makes this
      // line's ownership independent of whether such a node exists. `data-run-task`
      // stays, unchanged: it is never a binding target, only a fact a QA
      // script or the Tier B host might want to read off this line.
      dataSet={{ runPresenceReact: '', runTask: String(run.taskId) }}
      testID={props.testID}
    >
      <Text style={styles.glyph} aria-hidden>
        {props.icon('fas fa-stopwatch')}
      </Text>

      <Text style={styles.title} numberOfLines={1} title={run.title} testID={part('title')}>
        {run.title}
      </Text>

      <Text style={styles.clock} testID={part('clock')}>
        {props.face}
      </Text>

      {/* ⚠️ THE TOGGLE RIDES `canStop`, NOT A KEY OF ITS OWN — see this
          file's own docblock on why `pauseRun()`/`resumeRun()` ask exactly
          the same permission `stopRun()` does. One button: the label AND the
          glyph swap on `run.paused`, never a pause control drawn beside a
          resume control. */}
      {run.canStop && (
        <Pressable
          style={({ hovered, focused }) => [
            styles.press,
            (hovered || focused) && styles.pressRevealed,
            hovered && styles.pressHoveredSelf,
          ]}
          onPress={props.onTogglePause}
          accessibilityLabel={run.paused ? props.labels.runResume : props.labels.runPause}
          title={run.paused ? props.labels.runResume : props.labels.runPause}
          onHoverIn={() => setPauseHovered(true)}
          onHoverOut={() => setPauseHovered(false)}
          dataSet={{ runPause: '' }}
          testID={part('pause')}
        >
          <Text style={pauseHovered ? [styles.pressGlyph, styles.pressGlyphHovered] : styles.pressGlyph} aria-hidden>
            {props.icon(run.paused ? 'fas fa-play' : 'fas fa-pause')}
          </Text>
        </Pressable>
      )}

      {/* ⚠️ TWO VERBS AND NO THIRD, GATED SEPARATELY — see this file's own
          docblock. Neither button carries a block id: the presence stands
          inside no planned hour, which is what makes its stop send none
          (`run-presence.blade.php:103-106`; §16.53). */}
      {run.canStop && (
        <Pressable
          style={({ hovered, focused }) => [
            styles.press,
            (hovered || focused) && styles.pressRevealed,
            hovered && styles.pressHoveredSelf,
          ]}
          onPress={props.onStop}
          accessibilityLabel={props.labels.runStop}
          title={props.labels.runStop}
          onHoverIn={() => setStopHovered(true)}
          onHoverOut={() => setStopHovered(false)}
          dataSet={{ runStop: '' }}
          testID={part('stop')}
        >
          <Text style={stopHovered ? [styles.pressGlyph, styles.pressGlyphHovered] : styles.pressGlyph} aria-hidden>
            {props.icon('fas fa-stop')}
          </Text>
        </Pressable>
      )}

      {run.canDiscard && (
        <Pressable
          style={({ hovered, focused }) => [
            styles.press,
            (hovered || focused) && styles.pressRevealed,
            hovered && styles.pressHoveredSelf,
          ]}
          onPress={props.onDiscard}
          accessibilityLabel={props.labels.runDiscard}
          title={props.labels.runDiscard}
          onHoverIn={() => setDiscardHovered(true)}
          onHoverOut={() => setDiscardHovered(false)}
          dataSet={{ runDiscard: '' }}
          testID={part('discard')}
        >
          <Text style={discardHovered ? [styles.pressGlyph, styles.pressGlyphHovered] : styles.pressGlyph} aria-hidden>
            {props.icon('fas fa-xmark')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
