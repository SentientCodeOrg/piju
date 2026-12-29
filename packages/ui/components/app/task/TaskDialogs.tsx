/**
 * The task drawer's two confirm surfaces — deleting the open task, and
 * merging it with another. The fifth of page 10's five new section
 * families; see this batch's own report for how the other four were
 * scoped.
 *
 * ⚠️ TIER A. `@piju/ui`, `resources/js/ui/system/ConfirmPanel` (reused, not
 * rebuilt — see `DeleteTaskDialog`'s own note) and tokens only. No DOM, no
 * transport. "Props and callbacks only; the actual confirm/flash seams
 * belong to the container" is the brief's own line for this family, and
 * every callback below fires and waits to be told what happened next.
 *
 * ⚠️ THE FROZEN VOCABULARY HAS NOTHING TO SAY ABOUT EITHER SURFACE.
 * `<SCRATCH>/p10-vocabulary.ts` is `TaskDetail` — the `show()`/`page()`
 * payload — and neither a delete nor a merge is answered from that payload:
 * the legacy drawer (`resources/js/app/task-drawer.js:12744` onward) hits
 * `/items/{id}/merge-options?q=`, `/items/{id}/merge-preview?from=` and the
 * delete route on demand, none of which `TaskController::detailPayload()`
 * touches. So every shape below (`MergeOption`, the preview strings) is
 * this batch's own reading of that live JS flow, not a frozen contract —
 * flagged here and in the report rather than assumed settled.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED, NONE ARE COMPOSED HERE. The legacy
 * flow builds "Absorb 'X' into 'Y'", the move-count lines and the swap
 * button's own "Keep '{title}' instead" with `t()`/`trans_choice()`
 * (`task-drawer.js`'s own `mergeMoveLines()`/`paintMergePreview()`) — Tier A
 * has no translator, so `sentence`, `moves` and `swapLabel` below are taken
 * as whole, finished strings the CONTAINER already built, the same
 * discipline `TimelineRow.text`/`CustomField.display` already use elsewhere
 * on this page.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { ConfirmPanel } from '../../system/ConfirmPanel';

// ── Delete ───────────────────────────────────────────────────────────────

export interface DeleteTaskDialogProps {
  open: boolean;
  /** The dialog's own heading — "Delete this task?". */
  title: string;
  /** The consequence sentence, FINISHED (e.g. "This also deletes 3 subtasks."). */
  body?: string;
  note?: string;
  confirmLabel: string;
  cancelLabel: string;
  /**
   * ⚠️ "KEEP THEM" — `delete-dialog.js`'s own gentler answer, drawn only when
   * `deletionPreview()` says there is something to keep (`asked > 0`).
   * `undefined` (together with `onKeep`) keeps the plain two-button shape,
   * for a leaf with no sub-tasks to ask about.
   */
  keepLabel?: string;
  onKeep?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
  /**
   * ⚠️ U2'S OWN FIVE — widening this view for `DeleteDialogHost.tsx`, the
   * port of `window.TasksDeleteDialog.ask()` (`resources/js/app/
   * delete-dialog.js`) behind the OTHER five surfaces that dialog's own
   * docblock names: the board card's menu, the list row's, the calendar
   * chip's, the agenda, and the drawer's ⌫ chord. `TaskDetailView.tsx:4009`'s
   * own use of this view predates all five and passes none of them — every
   * one is optional and the branch below that renders without them is
   * untouched.
   */
  /**
   * The bulleted "what each answer costs" sentences, FINISHED, in
   * `delete-dialog.js`'s own DOM order (the keep answer's cost, then the
   * delete answer's) — drawn as page content, never a `title`/tooltip
   * (Tier A has no door for one anyway). `undefined`/`[]` draws no list.
   */
  costs?: string[];
  /**
   * "N sub-tasks are on spaces of their own, so they stay there whatever you
   * choose." — a FACT about what happens regardless of the answer, not part
   * of the question, so it is its own slot rather than folded into `note`.
   */
  keptNote?: string;
  /**
   * `delete-dialog.js`'s own "unknown is not zero" line —
   * `t('delete_failed')`, drawn under the buttons (the Blade partial's own
   * position for `#tasks-delete-hint`), only for a preview that failed.
   */
  hint?: string;
  /**
   * True once an answer has been given; disables all three buttons —
   * `delete-dialog.js`'s "the first answer is the only answer" restated as a
   * prop, the same shape `ConfirmDialog.tsx`'s own `busy` already is.
   */
  busy?: boolean;
  /**
   * ⚠️ A NODE, NOT A FONT AWESOME CLASS STRING — `ConfirmDialog.tsx`'s own
   * `icon` prop, restated: this file "knows what an icon is on no platform",
   * so the web container (`DeleteDialogHost.tsx`) is what turns
   * `task-dialogs.blade.php:173-175`'s `<i class="fas fa-trash">` into a real
   * node and hands the result down. Drawn on the confirm ("go") control only —
   * that is the one destructive control the Blade partial gives a glyph to.
   * `undefined` draws nothing extra, exactly as before this prop existed.
   */
  icon?: React.ReactNode;
}

/**
 * ⚠️ TWO SHAPES, PICKED BY WHETHER THERE IS SOMETHING TO KEEP.
 *
 * With no `keepLabel`/`onKeep`, this is `ConfirmPanel`, reused rather than
 * rebuilt — `LogView.tsx`'s own docblock states the rule: "THE PURGE PANEL
 * IS `ConfirmPanel`, NOT A SECOND INLINE BUILD." A task with no sub-tasks
 * under it is the same plain "yes, do it" shape `LogView`'s own purge is.
 *
 * With both, `ConfirmPanel` has no door for a THIRD action — it is a fixed
 * confirm/cancel pair — so this is hand-rolled instead, the same way
 * `MergeDialog` below already is rather than teaching a shared Tier A
 * primitive a shape only this one dialog needs. `delete-dialog.js`'s own
 * modal is the reference: "Keep it/them" (promote), "Delete it/them too"
 * (delete the subtree), and the way out.
 *
 * ⚠️ U2 — THE HAND-ROLLED BRANCH IS NOW ALSO WHAT DRAWS WITHOUT A CHOICE.
 * `costs`/`keptNote`/`hint`/`busy`/`icon` (below) are for `DeleteDialogHost.tsx`'s
 * own leaf shape — a task with nothing to ask about (`asked === 0`) but a
 * kept sibling still to state, or a failed preview's hint — which
 * `ConfirmPanel` cannot draw either, so the branch is chosen on whichever of
 * `keepLabel`/`onKeep` OR any of these five is present, not `keepLabel`
 * alone. `TaskDetailView.tsx:4009`'s own call passes none of the five, so
 * its two existing shapes (delegate to `ConfirmPanel`, or the three-button
 * hand roll) render exactly as they did before this widening.
 */
export function DeleteTaskDialog(props: DeleteTaskDialogProps): React.ReactElement | null {
  const tokens = useTokens();
  // ⚠️ ONLY FOR THE "KEEP" CONTROL'S OWN TEXT, NOT ITS BACKGROUND — see the
  // `keepButton*` styles' own note below. `Pressable`'s `style` callback
  // (`state.hovered`) already reaches the Pressable's OWN style; it cannot
  // reach a nested `Text`, which is exactly the case `onHoverIn`/`onHoverOut`
  // exist for (`packages/ui/primitives.tsx`'s own docblock on that pair).
  const [keepHovered, setKeepHovered] = React.useState(false);

  const styles = StyleSheet.create({
    panel: {
      gap: 12,
      padding: 16,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ ROUND 4a — MEASURED OFF `task-dialogs.blade.php`'s OWN STYLESHEET,
    // NOT GUESSED FROM THE SHAPE. `resources/css/app-drawer.css:4587-4629` is
    // the whole contract for the four text blocks below, at a 16px root:
    //
    //   .tasks-delete-title     1rem   / 700 / --ink   (line-height inherits 1.5)
    //   .tasks-delete-note      .76rem / --faint / 1.4   ← `body`
    //   .tasks-delete-kept      .76rem / --faint / 1.4   ← `keptNote`
    //   .tasks-delete-hint      .76rem / --faint / 1.4   ← `hint`
    //   .tasks-delete-question  .85rem / 700 / --ink / 1.4   ← `note`
    //   .tasks-delete-cost      .74rem / --faint / 1.4   ← `costText`
    //
    // The port had landed the title a pixel small and the three faint lines
    // at `--ink`/13px, and `note` — which is the QUESTION, the loudest line
    // in the dialog by the stylesheet's own comment — as 12px unweighted
    // `--muted`, the quietest. Compared against `shots/delete--*.png` at
    // deviceScaleFactor 2, all eight states.
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      // `.tasks-delete-title` sets no line-height, so the `<h2>` takes the
      // body's own 1.5 — pinned here, or the font decides it (see this
      // product's own "Blade port line-height" scar).
      lineHeight: 24,
      fontWeight: 700,
      color: tokens.ink,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      color: tokens.faint,
      lineHeight: 17.024,
    },
    // ⚠️ THE QUESTION, AND IT IS THE LOUDEST LINE IN THE DIALOG — the
    // stylesheet's own words for `.tasks-delete-question`: "the reader opened
    // this to delete one task and is being told there is a second decision in
    // it". It is the sentence the two buttons answer, so it is 700 at `--ink`
    // and a step LARGER than the prose above it, never a muted footnote.
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      fontWeight: 700,
      color: tokens.ink,
      lineHeight: 19.04,
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
    // ── U2's own five (see the props' own docblocks) ──
    keptNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.faint,
    },
    // `.tasks-delete-cost`'s own `margin: 0 0 .25rem` between rows.
    costs: {
      gap: 4,
    },
    costRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10.4,
    },
    // `.tasks-delete-cost::before` — 4×4, round, at `top: .5em` of an 11.84px
    // line, and `padding-left: .9rem` from the row's edge to the text (4 of
    // which the bullet itself occupies, so the gap above carries 10.4).
    costBullet: {
      width: 4,
      height: 4,
      marginTop: 5.92,
      borderRadius: 2,
      backgroundColor: tokens.faint,
    },
    costText: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      color: tokens.faint,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.faint,
    },
    // ── The "Keep them" control — finding 1 of U2's adversarial review ──
    //
    // ⚠️ NOT `Button`'s `tone="ghost"` — that is the SAME tone `Cancel` beside
    // it already uses, so an outlined "Keep them" read as a second Cancel.
    // `system/Button.tsx` offers exactly three tones (`primary`/`danger`/
    // `ghost`, checked before writing this) and none is "outlined in the
    // product's own green"; `ConfirmDialog.tsx` sets the precedent for a
    // colour `Button` has no tone for — its own `confirmForest`/`confirmBrick`
    // docblock states the same refusal to add a tone that "would exist
    // nowhere else in the product either". `resources/css/app-drawer.css:
    // 4668-4673` is this control's own contract: transparent fill, `--forest`
    // border and text at rest, `--forest` fill with `--on-accent` text on
    // hover — "an outlined 'Keep them' beside a filled 'Delete them too'
    // would read as the cancel of the pair — which is the one thing it is
    // not," the CSS comment's own words.
    keepButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      // Same box as `Button`'s own `sm` size, so the three buttons in the
      // row stay the same height and shape.
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.forest,
      backgroundColor: 'transparent',
      // ⚠️ THE FOCUS RING GOES OUTSIDE THIS BORDER, NOT OVER IT — round 4a.
      // `resources/css/piju-ui.css`'s `[data-piju-pressable]:focus-visible`
      // draws the product's ring at `outline-offset: -2px`, INSIDE the
      // control's own 1px border, because it names all 422 React pressables
      // at once and an outward ring is clipped wherever one sits flush in a
      // rounded `overflow: hidden` row. That default costs this one control
      // the only thing that tells the reader what it is: `--forest` is
      // painted over by a 2px `--accent` ring, and this is the button that
      // takes focus THE INSTANT THE DIALOG OPENS, so the moment the reader
      // first looks is the moment the green is gone. The Blade keeps it —
      // `.tasks-delete-keep` has no `:focus-visible` rule of its own, so the
      // browser's ring lands outside the box and the green border survives
      // under it (measured, `shots/delete--many-subtasks.png`), and the
      // stylesheet's own comment is why that matters: "an outlined 'Keep
      // them' beside a filled 'Delete them too' would read as the cancel of
      // the pair — which is the one thing it is not."
      //
      // `piju-ui.css` names this exact escape hatch rather than an
      // exception: "A control that genuinely wants the outward ring says so
      // in its own portable style — an inline `outlineOffset` beats this
      // file without a fight." The ring itself stays the product's; only
      // where it is drawn changes. The row it sits in has 16px of panel
      // padding either side, so nothing clips 2px.
      outlineOffset: 2,
    },
    keepButtonHovered: {
      backgroundColor: tokens.forest,
    },
    keepButtonDisabled: {
      opacity: 0.5,
    },
    keepButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens.forest,
    },
    // See `keepHovered`'s own docblock, above: the Pressable's `style`
    // callback cannot reach this nested `Text`, so hover is tracked locally
    // instead, purely to flip this one colour.
    keepButtonTextHovered: {
      color: tokens['on-accent'],
    },
  });

  if (!props.open) return null;

  const testID = props.testID ?? 'task-delete-dialog';

  const hasKeep = props.keepLabel !== undefined && props.onKeep !== undefined;
  const hasExtra =
    props.costs !== undefined ||
    props.keptNote !== undefined ||
    props.hint !== undefined ||
    props.busy !== undefined ||
    props.icon !== undefined;

  if (!hasKeep && !hasExtra) {
    return (
      <ConfirmPanel
        open={props.open}
        title={props.title}
        body={props.body}
        note={props.note}
        confirmLabel={props.confirmLabel}
        cancelLabel={props.cancelLabel}
        danger
        onConfirm={() => props.onConfirm()}
        onCancel={props.onCancel}
        testID={testID}
      />
    );
  }

  return (
    <View style={styles.panel} testID={testID}>
      <Text style={styles.title}>{props.title}</Text>

      {props.body !== undefined && <Text style={styles.body}>{props.body}</Text>}
      {props.keptNote !== undefined && (
        <Text style={styles.keptNote} testID={`${testID}-kept`}>
          {props.keptNote}
        </Text>
      )}
      {props.note !== undefined && <Text style={styles.note}>{props.note}</Text>}

      {props.costs !== undefined && props.costs.length > 0 && (
        <View style={styles.costs} testID={`${testID}-costs`}>
          {props.costs.map((line, index) => (
            <View style={styles.costRow} key={index}>
              <View style={styles.costBullet} />
              <Text style={styles.costText}>{line}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.actions}>
        <Button
          label={props.cancelLabel}
          tone="ghost"
          disabled={props.busy}
          onPress={props.onCancel}
          testID={`${testID}-cancel`}
        />
        {props.keepLabel !== undefined && props.onKeep !== undefined && (
          <Pressable
            onPress={props.onKeep}
            onHoverIn={() => setKeepHovered(true)}
            onHoverOut={() => setKeepHovered(false)}
            disabled={props.busy}
            accessibilityLabel={props.keepLabel}
            style={(state) => [
              styles.keepButton,
              state.hovered && styles.keepButtonHovered,
              props.busy === true && styles.keepButtonDisabled,
            ]}
            testID={`${testID}-keep`}
          >
            <Text style={[styles.keepButtonText, keepHovered && styles.keepButtonTextHovered]}>
              {props.keepLabel}
            </Text>
          </Pressable>
        )}
        <Button
          label={props.confirmLabel}
          tone="danger"
          icon={props.icon}
          disabled={props.busy}
          onPress={props.onConfirm}
          testID={`${testID}-go`}
        />
      </View>

      {props.hint !== undefined && (
        <Text style={styles.hint} testID={`${testID}-hint`}>
          {props.hint}
        </Text>
      )}
    </View>
  );
}

// ── Merge ────────────────────────────────────────────────────────────────

/** One candidate this task could absorb or be absorbed by. */
export interface MergeOption {
  id: number;
  title: string;
  done: boolean;
  /** The board it's on — carried because near-identical titles are the point of a duplicate; see this file's own docblock precedent in `task-drawer.js`. */
  space: string;
}

export type MergePhase = 'pick' | 'confirm';

export interface MergeDialogProps {
  open: boolean;
  /** Which half of the dialog is showing. */
  phase: MergePhase;
  /** The dialog's own heading. */
  title: string;
  cancelLabel: string;

  // — pick phase —
  searchPlaceholder: string;
  onQueryChange: (query: string) => void;
  /** A finished status line — loading / no match / a refusal's own sentence. `null` draws nothing (nothing typed yet). */
  state: string | null;
  options: MergeOption[];
  onPick: (option: MergeOption) => void;

  // — confirm phase —
  /** FINISHED, e.g. "Absorb 'X' into 'Y'." `null` while the preview is still loading. */
  sentence: string | null;
  /** FINISHED lines, zeros already dropped — mirrors `task-drawer.js`'s own `mergeMoveLines()`. */
  moves: string[];
  /**
   * ⚠️ FIX ROUND — RESTORED. `lang/en/app.php:4818`'s own comment: shown
   * EVERY time, not only when there is a thread to lose — restoring the
   * absorbed task later gives back its title, its dates and its history and
   * none of the conversation, because the conversation is now on the
   * survivor, and that is the one fact about a merge a reader cannot work
   * out from the numbers above it. Drawn unconditionally in the confirm
   * phase, between `moves` and `swapLabel` — `task-dialogs.blade.php:109`'s
   * own `<p class="tasks-merge-note">`, between the moves list and the swap
   * button. FINISHED by the container (`t('merge_bin_note')`), the same
   * discipline `sentence`/`moves`/`swapLabel` already keep; never nullable
   * and never a second channel — Tier A has no translator to build it from
   * a key.
   */
  binNote: string;
  /** FINISHED, e.g. "Keep 'X' instead" — always names the ABSORBED task, whichever direction is chosen. `null` until the preview has answered. */
  swapLabel: string | null;
  onSwap: () => void;
  /** Back to the pick phase. */
  onBack: () => void;
  backLabel: string;
  goLabel: string;
  /** True while the preview is loading or the merge write is in flight — disables Go, same shape `StepList.busySteps` guards a press with. */
  busy: boolean;
  onConfirm: () => void;

  onCancel: () => void;
  testID?: string;
}

export function MergeDialog(props: MergeDialogProps): React.ReactElement | null {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    panel: {
      gap: 12,
      padding: 16,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 22.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    state: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    options: {
      gap: 4,
      maxHeight: 240,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 7.2,
      paddingHorizontal: 8.8,
      borderRadius: 8,
    },
    optionOn: {
      backgroundColor: tokens.surface,
    },
    optionTitle: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    optionDone: {
      color: tokens.faint,
    },
    optionSpace: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
    },
    sentence: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
    },
    moves: {
      gap: 4,
    },
    moveLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens['ink-soft'],
    },
    // `.tasks-merge-note` (app-drawer.css:3780-3785) — "the one line that is
    // a warning rather than a tally", the same faint/small treatment as the
    // delete dialog's `body`/`keptNote`/`hint` above it in this file.
    binNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.024,
      color: tokens.faint,
    },
    swap: {
      alignSelf: 'flex-start',
    },
    swapText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens['accent-deep'],
      fontWeight: 600,
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
  });

  if (!props.open) return null;

  const testID = props.testID ?? 'task-merge-dialog';

  return (
    <View style={styles.panel} testID={testID}>
      <Text style={styles.title}>{props.title}</Text>

      {props.phase === 'pick' && (
        <>
          <TextInput
            placeholder={props.searchPlaceholder}
            placeholderTextColor={tokens.faint}
            onChangeText={props.onQueryChange}
            testID={`${testID}-search`}
          />

          {props.state !== null && (
            <Text style={styles.state} testID={`${testID}-state`}>
              {props.state}
            </Text>
          )}

          <View style={styles.options} testID={`${testID}-options`}>
            {props.options.map((option) => (
              <Pressable
                key={option.id}
                role="button"
                onPress={() => props.onPick(option)}
                style={({ hovered, focused }) => (hovered || focused ? [styles.option, styles.optionOn] : styles.option)}
                testID={`${testID}-option-${option.id}`}
              >
                <Text style={[styles.optionTitle, option.done && styles.optionDone]} numberOfLines={1} title={option.title}>
                  {option.title}
                </Text>
                <Text style={styles.optionSpace}>{option.space}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.actions}>
            <Button label={props.cancelLabel} tone="ghost" onPress={props.onCancel} testID={`${testID}-cancel`} />
          </View>
        </>
      )}

      {props.phase === 'confirm' && (
        <>
          <Text style={styles.sentence} testID={`${testID}-sentence`}>
            {props.sentence ?? ''}
          </Text>

          {props.moves.length > 0 && (
            <View style={styles.moves} testID={`${testID}-moves`}>
              {props.moves.map((line, index) => (
                <Text style={styles.moveLine} key={index}>
                  {line}
                </Text>
              ))}
            </View>
          )}

          {/* ⚠️ UNCONDITIONAL — see `MergeDialogProps.binNote`'s own
              docblock. Not gated on `props.moves.length` or anything else:
              `lang/en/app.php:4818` is explicit that it is shown every
              time. */}
          <Text style={styles.binNote} testID={`${testID}-bin-note`}>
            {props.binNote}
          </Text>

          {props.swapLabel !== null && (
            <Pressable role="button" onPress={props.onSwap} style={styles.swap} testID={`${testID}-swap`}>
              <Text style={styles.swapText}>{props.swapLabel}</Text>
            </Pressable>
          )}

          <View style={styles.actions}>
            <Button label={props.backLabel} tone="ghost" onPress={props.onBack} testID={`${testID}-back`} />
            <Button
              label={props.goLabel}
              tone="primary"
              disabled={props.busy}
              onPress={props.onConfirm}
              testID={`${testID}-go`}
            />
          </View>
        </>
      )}
    </View>
  );
}
