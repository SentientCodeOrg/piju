/**
 * ▶ / clock / ⏹ / ✕ — the running-timer cluster on one Today-card block row.
 * Ports `resources/views/app/partials/run-chip.blade.php` (+
 * `resources/js/web/runChip.ts`'s pure half) as the user chose to build a
 * React implementation now rather than inject Blade markup
 * (`home-props-contract-rev2.md` §3.7.3, decided 2026-09-07).
 *
 * ⚠️ TIER A. No `fetch`, no `setInterval`, no `window`, no `document`. This
 * file draws two states and fires three callbacks (a fourth, optional, for
 * pause/resume — see this file's own docblock further down); every fact it
 * draws — the face, which state it is in, whether it may even be pressed —
 * arrives finished.
 *
 * ⚠️ THE CALLER'S GATE, NOT THIS FILE'S. `TodayPlanRow.blockTaskTime` (the
 * COMMENTER-level answer `startRun()` asks for, never `blockTaskDo`, the
 * editor-level tick `web/menu/row.ts` reads instead) decides whether this
 * component is rendered *at all* — `blockId !== null && blockTask !== null
 * && blockTaskTime`, `home-card-today_plan.blade.php:389`'s own three-part
 * gate. Gating on `blockTaskDo` would hand a space viewer (comment rights,
 * no edit) four buttons whose every press is a 403; both fields cross the
 * wire (`app/Services/HomeScreen.php:1551-1552`) and this file reads neither
 * — the caller (batch 8c's `today_plan.tsx` / batch 8h's `RunChipSlot`)
 * decides whether to mount `<RunChip>` at all, and this file trusts that.
 *
 * ⚠️ TWO STATES, NOT FOUR CONTROLS TO TOGGLE. Blade draws all four buttons
 * and reveals three with `[hidden]` (`runChip.ts:699-721`'s `paint()`:
 * `mine = run !== null && part.taskId === run.taskId`; `show(start, !mine)`,
 * `show(clock/stop/discard, mine)`). The React reading of "drawn and
 * revealed" is "not rendered at all" — `state === 'idle'` draws only ▶;
 * `state === 'running'` draws the clock plus ⏹ and ✕, and ▶ is gone — plus a
 * fourth, OPTIONAL pause/resume toggle when a caller wires it (see this
 * file's own docblock on why that one is optional, unlike the other three).
 * The caller derives `state` by comparing this row's `taskId` against
 * whichever task the page's one `OpenRun` names — never per-chip state,
 * `runChip.ts`'s own rule (`"a run drawn per chip would be the same fact
 * written a dozen times, free to disagree with itself"`).
 *
 * ⚠️ `face` ARRIVES FINISHED AND IS NEVER ACCUMULATED. `runChip.ts:20-33`:
 * the elapsed reading is `startedAt` plus the skew between the server's clock
 * and the browser's, re-derived every tick — a `setInterval` that added one
 * second to a previous reading would read short after a throttled background
 * tab and not at all after the machine slept. That arithmetic — and the one
 * `setInterval` for the whole page — belongs to the Tier B host (`RunHost` /
 * `RunChipSlot`, batch 8h); this file only ever prints the string it is
 * given.
 *
 * ⚠️ THE FACE'S ADVANCE WIDTH IS FIXED, TWO WAYS, NOT ONE.
 * `.tasks-run-clock` (app.css:12218) carries `font-variant-numeric:
 * tabular-nums` so the seconds do not shift the two buttons beside them a
 * pixel left and right every tick — but `@piju/ui`'s `Style` type
 * (`packages/ui/style.ts`: `Record<string, string | number | ShadowOffset |
 * undefined>`) has no array member, so the React Native ARRAY form
 * (`fontVariant: ['tabular-nums']`) fails `npx tsc` before the runtime
 * denylist is ever read — the wall `FocusView.tsx:81-89` and
 * `ActivityRow.tsx:85-93` both hit and both accept ("the digits may shift
 * width by a hair"). Neither tried the *string* form. Verified here instead
 * of assumed: `REFUSED`/`REFUSED_VALUES` (`packages/ui/style.ts`) name
 * neither `fontVariant` nor any of its values, a bare string type-checks
 * against `Style` like any other property, and react-native-web's own
 * preprocessor (`StyleSheet/preprocess.js:183-190`) only `.join(' ')`s an
 * ARRAY — a string reaches `nextStyle.fontVariant` untouched and becomes the
 * CSS `font-variant` shorthand, which the spec (and every evergreen browser)
 * accepts `tabular-nums` on exactly as it does on the longhand
 * `font-variant-numeric`. Checked directly: `node -e "require('react-native-
 * web/dist/cjs/exports/StyleSheet/preprocess.js').default({fontVariant:
 * 'tabular-nums'})"` answers `{fontVariant: 'tabular-nums'}` unchanged. So
 * `clock` below carries the string form. Belt and braces: the face also
 * draws in `tokens['font-mono']`, whose digits are already equal-width, so a
 * digit *count* change (":9" to ":10" crossing a ten, "59:59" to "1:00:00"
 * crossing an hour — `faceOf()`'s own non-padded leading unit, matching
 * Blade's identical one-time jump) is the only remaining width change, same
 * as production today.
 *
 * ⚠️ `icon` IS A RENDER PROP, NOT A GLYPH NODE — `TaskRow.tsx`'s and
 * `FileRow.tsx`'s convention (`icon: (glyph: string) => React.ReactNode`),
 * because a Tier A component knows what an icon is on no platform. The three
 * literal glyphs are Blade's own: `fas fa-play`, `fas fa-stop`,
 * `fas fa-xmark`.
 *
 * ⚠️ `title` IS CARRIED, NEVER DRAWN. `run-chip.blade.php`'s own comment:
 * `data-run-title-said` is the task's name "already the server's", kept on
 * the chip so a run STARTED from here can be labelled without composing a
 * title — `openRunFacts()`'s answer to a fresh start carries no words of its
 * own. This file never prints it (the row beside this cluster already draws
 * the task's name); it rides only as `dataSet.runTitleSaid`, Blade's own
 * attribute name, for whatever the Tier B host or a browser QA script wants
 * to read off it. Never composed, never altered — §16.52/53's "draw what you
 * are given" rule.
 *
 * ⚠️ HOVER RESTORED — THE NOTE ABOVE THIS ONE NO LONGER HOLDS. `Pressable`'s
 * `style` prop now takes a `{hovered, pressed, focused}` function
 * (`packages/ui/primitives.tsx`'s own docblock on `PressableProps.style`),
 * which is what the opacity choreography this file used to give up on —
 * `.45` idle, `1` on `:hover`/`:focus-within`, `.8` once `.is-running`
 * (`.tasks-run-press`, app.css:12730-12780) — is restated with below.
 *
 * ⚠️ THE REVEAL IS THE ROW'S, NOT ONLY THE BUTTON'S OWN. `.tasks-today-
 * row:hover .tasks-run-press` / `.tasks-agenda-block:hover .tasks-run-press`
 * / `.tasks-run-chip:focus-within .tasks-run-press` (app.css:12770-12772) —
 * "ONE SELECTOR PER SHAPE, `.tasks-rowmenu`'s own rule" — all reveal this
 * cluster from an ANCESTOR most of the way up the tree, which a Tier A
 * component cannot discover on its own (no cascade). `revealed` is that
 * ancestor's answer, threaded down as a prop; `TodayRow.tsx` passes its own
 * row-hover state. Left `undefined`, a caller that has not wired it (every
 * caller but that one, today) gets exactly the old, honest fallback — only
 * this cluster's OWN hover/focus reveals it, never an ancestor's.
 *
 * ⚠️ REVEAL (OPACITY) AND OWN-HOVER (BACKGROUND + COLOUR) ARE TWO DIFFERENT
 * SIGNALS, because the CSS keeps them that way: the ancestor-hover rule above
 * sets opacity ALONE, and only `.tasks-run-press:hover` itself
 * (app.css:12755) adds `background: --surface-2; color: --ink;` on
 * top. Hovering the row without landing on a button reveals it (dim to
 * solid) without tinting it.
 *
 * ⚠️ THE PAUSE/RESUME TOGGLE IS OPTIONAL, AND THAT IS A CALLER GAP, NOT A
 * DESIGN CHOICE OF THIS FILE'S OWN. `paused`/`onTogglePause`/`labels.
 * runPause`/`labels.runResume` are all optional — added 2026-09-15 — because
 * this component has more than one caller and only some of them have been
 * wired for the new verb in this pass (`AgendaHost.tsx`, batch-owned here;
 * `ClockHost.tsx`'s own block clusters were mid-edit by another batch at the
 * same time and are out of this file's reach). A caller that supplies
 * neither draws exactly what it always drew — no third control, no crash —
 * matching `revealed`'s own established idiom above. Wire both together: a
 * `paused` with no `onTogglePause` (or the reverse) draws nothing extra
 * either way, since the toggle's whole presence is gated on the callback.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * Whether the running-timer cluster belongs on a Today-card block row at
 * all — `home-card-today_plan.blade.php:389`'s own three-part gate,
 * restated in React terms. `TodayPlanRow.blockTaskTime`'s own docblock
 * (`home-props-contract-rev2.md` §3.1; `app/Services/HomeScreen.php:1506-
 * 1517`): `blockId !== null && blockTask !== null && blockTaskTime`.
 *
 * ⚠️ `blockTaskTime`, NEVER `blockTaskDo`. `blockTaskTime` is the
 * COMMENTER-level answer `startRun()` actually asks for; `blockTaskDo` is
 * the editor-level tick `web/menu/row.ts` reads instead, to decide whether
 * "Mark complete" is offered on a block row — a different question, and
 * gating this cluster on it would hand a space viewer (comment rights, no
 * edit) four buttons whose every press is a 403. Both fields cross the wire
 * (`app/Services/HomeScreen.php:1551-1552`); this function reads only one
 * of them, on purpose — `blockTaskDo` is not even in its input type.
 *
 * This component takes no `blockTaskTime` prop of its own — the caller
 * decides whether to mount `<RunChip>` at all, and trusts that decision
 * completely (see `RunChip.tsx`'s own docblock). This function is exported
 * so the row that makes that decision (`today_plan.tsx`, batch 8c) has one
 * canonical place to read the gate from, rather than re-deriving the
 * three-part expression a second time and risking the two copies drifting.
 *
 * Pure.
 */
export function runChipGate(row: { blockId: number | null; blockTask: number | null; blockTaskTime: boolean }): boolean {
  return row.blockId !== null && row.blockTask !== null && row.blockTaskTime;
}

export interface RunChipLabels {
  /** `__('app.run_start')` */
  runStart: string;
  /** `__('app.run_stop')` */
  runStop: string;
  /** `__('app.run_discard')` */
  runDiscard: string;
  /** `t('run_pause')` — drawn while `paused` is `false`. Optional: see this file's own docblock on why the toggle itself is optional. */
  runPause?: string;
  /** `t('run_resume')` — drawn while `paused` is `true`. */
  runResume?: string;
}

export interface RunChipProps {
  taskId: number;
  blockId: number;
  /** The task's name, already the server's. Never drawn here — see this file's own docblock. */
  title: string;
  /** A finished clock face ("4:11", "1:02:33") or ignored while `state === 'idle'`. Never derived here. */
  face: string;
  state: 'idle' | 'running';
  /** Whether the ONE open run — while `state === 'running'`, the run this cluster names — is held. Ignored at `state === 'idle'`. Optional alongside `onTogglePause`; see this file's own docblock. */
  paused?: boolean;
  labels: RunChipLabels;
  /** A Tier A component knows what an icon is on no platform. */
  icon: (glyph: string) => React.ReactNode;
  onStart: () => void;
  onStop: () => void;
  onDiscard: () => void;
  /** Pauses/resumes the running clock — drawn only when a caller supplies it; see this file's own docblock. */
  onTogglePause?: () => void;
  /**
   * An ancestor (the Today row, an agenda block) is hovered or has
   * focus-within — see this file's own docblock on `.tasks-today-
   * row:hover .tasks-run-press` and its two siblings. `undefined`/`false`
   * is the honest default: only this cluster's own hover/focus reveals it.
   */
  revealed?: boolean;
  testID?: string;
}

export function RunChip(props: RunChipProps): React.ReactElement {
  const tokens = useTokens();
  const running = props.state === 'running';
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // `.tasks-run-press:hover { background: --surface-2; color:
  // --ink; }` — each button's OWN hover, on top of `revealed`/`focused`
  // below (which only ever move opacity). Three buttons, three flags: only
  // one of the three is ever mounted at a time (idle draws ▶ alone; running
  // draws ⏹ and ✕, never ▶), but each keeps its own name for clarity.
  const [startHovered, setStartHovered] = useState(false);
  const [stopHovered, setStopHovered] = useState(false);
  const [discardHovered, setDiscardHovered] = useState(false);
  const [pauseHovered, setPauseHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-run-chip` (app.css:12157): inline-flex, gap .1rem.
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.6,
    },
    // `.tasks-run-press` (app.css:12730) — `.45` idle, revealed to `1` by
    // `revealed`/hover/focus below (see this file's own docblock).
    press: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      backgroundColor: 'transparent',
      opacity: 0.45,
    },
    // `.tasks-run-chip.is-running .tasks-run-press` (app.css:12779) —
    // outranks the reveal below by specificity in Blade too: a running
    // cluster never dims back to `.45`, hovered or not.
    pressRunning: {
      opacity: 0.8,
    },
    pressRevealed: {
      opacity: 1,
    },
    pressHoveredSelf: {
      backgroundColor: tokens['surface-2'],
    },
    startGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    stopGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.ink,
    },
    // `.tasks-run-press--quiet`, but `.is-running` outranks it by specificity
    // (app.css:12213-12216) — while a run is going, discard reads exactly as
    // loud as stop, deliberately (that file's own comment). No dimming here.
    discardGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    // `.tasks-run-press:hover { color: --ink; }` — ⏹'s glyph already rests
    // at `tokens.ink` (below), so this is a no-op there; ▶ and ✕ both rest
    // muted and visibly answer it. Kept on all three regardless, matching
    // one Blade rule with one React style rather than a per-button carve-out.
    glyphHoveredSelf: {
      color: tokens.ink,
    },
    // `.tasks-run-clock` (app.css:12218-12225): see this file's own docblock
    // on the fixed advance width.
    clock: {
      fontFamily: tokens['font-mono'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.ink,
      paddingHorizontal: 2.4,
      fontVariant: 'tabular-nums',
    },
  });

  return (
    <View
      style={styles.root}
      dataSet={{
        // ⚠️ `runTask`/`runBlock`, NEVER `taskId`/`blockId` — Blade's own
        // rule (`run-chip.blade.php:24-30`): twenty files in this product
        // bind the bare spellings. `runChip.ts` never binds on an Inertia
        // Home at all (its DOM guard is `[data-run-presence]`, which this
        // page's Blade markup no longer draws), so there is no live listener
        // these could collide with — kept anyway, as the same names Blade
        // drew, for a QA script or the Tier B host to read.
        runChip: '',
        runTask: String(props.taskId),
        runBlock: String(props.blockId),
        runTitleSaid: props.title,
        runState: props.state,
      }}
      testID={props.testID}
    >
      {!running && (
        <Pressable
          style={({ hovered, focused }) => [
            styles.press,
            (props.revealed === true || hovered || focused) && styles.pressRevealed,
            hovered && styles.pressHoveredSelf,
          ]}
          onPress={props.onStart}
          accessibilityLabel={props.labels.runStart}
          title={props.labels.runStart}
          onHoverIn={() => setStartHovered(true)}
          onHoverOut={() => setStartHovered(false)}
          dataSet={{ runStart: '' }}
          testID={part('start')}
        >
          <Text style={startHovered ? [styles.startGlyph, styles.glyphHoveredSelf] : styles.startGlyph} aria-hidden>
            {props.icon('fas fa-play')}
          </Text>
        </Pressable>
      )}

      {running && (
        <>
          <Text style={styles.clock} testID={part('clock')}>
            {props.face}
          </Text>

          {/* ⚠️ OPTIONAL, DRAWN ONLY WHEN A CALLER WIRES IT — see this
              file's own docblock. One control: the glyph and label swap on
              `props.paused` rather than a pause button sitting beside a
              resume button. */}
          {props.onTogglePause !== undefined && (
            <Pressable
              style={({ hovered }) => [styles.press, styles.pressRunning, hovered && styles.pressHoveredSelf]}
              onPress={props.onTogglePause}
              accessibilityLabel={(props.paused === true ? props.labels.runResume : props.labels.runPause) ?? ''}
              title={(props.paused === true ? props.labels.runResume : props.labels.runPause) ?? ''}
              onHoverIn={() => setPauseHovered(true)}
              onHoverOut={() => setPauseHovered(false)}
              dataSet={{ runPause: '' }}
              testID={part('pause')}
            >
              <Text style={pauseHovered ? [styles.stopGlyph, styles.glyphHoveredSelf] : styles.stopGlyph} aria-hidden>
                {props.icon(props.paused === true ? 'fas fa-play' : 'fas fa-pause')}
              </Text>
            </Pressable>
          )}

          <Pressable
            style={({ hovered }) => [styles.press, styles.pressRunning, hovered && styles.pressHoveredSelf]}
            onPress={props.onStop}
            accessibilityLabel={props.labels.runStop}
            title={props.labels.runStop}
            onHoverIn={() => setStopHovered(true)}
            onHoverOut={() => setStopHovered(false)}
            dataSet={{ runStop: '' }}
            testID={part('stop')}
          >
            <Text style={stopHovered ? [styles.stopGlyph, styles.glyphHoveredSelf] : styles.stopGlyph} aria-hidden>
              {props.icon('fas fa-stop')}
            </Text>
          </Pressable>

          <Pressable
            style={({ hovered }) => [styles.press, styles.pressRunning, hovered && styles.pressHoveredSelf]}
            onPress={props.onDiscard}
            accessibilityLabel={props.labels.runDiscard}
            title={props.labels.runDiscard}
            onHoverIn={() => setDiscardHovered(true)}
            onHoverOut={() => setDiscardHovered(false)}
            dataSet={{ runDiscard: '' }}
            testID={part('discard')}
          >
            <Text style={discardHovered ? [styles.discardGlyph, styles.glyphHoveredSelf] : styles.discardGlyph} aria-hidden>
              {props.icon('fas fa-xmark')}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
