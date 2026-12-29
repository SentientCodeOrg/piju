/**
 * The product's own "type a line" dialog — the box only. The Tier A twin of
 * `resources/views/app/partials/prompt-dialog.blade.php`'s
 * `.tasks-prompt-dialog`, and the shape `ConfirmDialog.tsx` already is for
 * its own sibling: see `resources/js/app/prompt-dialog.js` for the
 * behaviour every prop here restates, read in full before this file was
 * written.
 *
 * ⚠️ IT IS NOT `ConfirmDialog` WITH A FIELD ADDED. That one resolves a
 * boolean; this resolves the string that was typed (or, with `choices`
 * given, `{text, choice}`), or `null` when the reader backed out or
 * submitted empty. `ConfirmDialogHost.tsx`/`confirmStore.ts` are still the
 * template for the OVERLAY (portal, focus trap, Escape, inert) and for the
 * "one question at a time, first answer only" pair, which this dialog's own
 * store (`promptStore.ts`) restates for a richer answer shape.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * `window`, no clipboard. Copying a read-only field's value and moving real
 * focus are `PromptDialogHost.tsx`'s job — this file only ever reports what
 * the reader did, through `onSubmit`/`onEmpty`/`onCopy`/`onCancel`.
 *
 * ⚠️ THE FIELD'S OWN TYPED VALUE IS LOCAL STATE, NOT A PROP. `@piju/ui`'s
 * `TextInput` is deliberately uncontrolled (no `value` prop — see its own
 * docblock), so the only way this file can know what is CURRENTLY in the
 * field — to trim it, to refuse an empty submit, to hand it to `onSubmit` —
 * is to track every `onChangeText` itself, seeded from `props.value`. This
 * never goes stale across a second `ask`: `PromptDialogHost.tsx` renders
 * `null` while nothing is pending (`ConfirmDialogHost.tsx`'s own shape), so
 * a second ask is a fresh MOUNT of this component, not a prop change on the
 * same instance — which is also what makes point 6 below true for free.
 *
 * ⚠️ THE 12-POINT BEHAVIOUR CONTRACT, AND WHERE EACH POINT LIVES:
 *  1. One question at a time, refused not queued — `promptStore.ts`.
 *  2. First answer only, both buttons disabled after — THIS FILE draws
 *     `busy` as `disabled` on Cancel/Go/✕; `PromptDialogHost.tsx` and
 *     `promptStore.ts`'s own `answered` flag are what make a double click
 *     actually resolve once, exactly as `confirmStore.ts` does.
 *  3. Empty is neither an answer nor a cancel — THIS FILE's `trySubmit`
 *     calls `props.onEmpty()` instead of `onSubmit`, and does not close;
 *     `PromptDialogHost.tsx` is what turns that into an actual refocus,
 *     since a DOM `.focus()` is not this file's to call. There is no error
 *     message element, matching the reference exactly. ⚠️ AND THE REFOCUS IS
 *     ONLY HALF OF IT ON THE Enter PATH: see `onFieldKeyDown` below on the
 *     blur react-native-web schedules after every Enter, which used to undo
 *     that refocus one tick later and strand the reader on `<body>`.
 *  4. Open focused AND selected — `PromptDialogHost.tsx` (a DOM `.focus()`
 *     then `.select()`, queried by this file's own field `testID`; see that
 *     file's own docblock on why the imperative pair rather than
 *     `selectTextOnFocus`).
 *  5. Label falls back to the title — THIS FILE (`fieldLabel` below), the
 *     one fallback chain that is this dialog's own rule rather than a
 *     translation default, so it lives beside the rest of the dialog's
 *     shape rather than in the host. It is drawn AND handed to the field as
 *     its `accessibilityLabel`, which is the whole reason the fallback
 *     exists — see the `TextInput` below.
 *  6. `maxlength`/`choices` cleared by the next ask that has none — free,
 *     from the fresh-mount-per-ask shape this file's own docblock describes
 *     above: there is no leftover state to clear.
 *  7. `readonly` copies rather than reads back — THIS FILE's `trySubmit`
 *     calls `props.onCopy()` and returns before the empty check or the
 *     choices branch even run, matching `prompt-dialog.js`'s own early
 *     return; `PromptDialogHost.tsx` does the actual clipboard write and
 *     resolves with the ORIGINAL value handed to the ask, never a value
 *     read back off the DOM.
 *  8. `choices` change the answer's shape; hidden when `options` is empty —
 *     THIS FILE decides whether to draw the picker at all and which choice
 *     is current; `onSubmit(text, choice)` always carries a `choice` when
 *     `props.choices` is non-null (the current pick, defaulting to
 *     `choices.value`) and `null` otherwise — `PromptDialogHost.tsx`/
 *     `promptStore.ts` are what turn that pair into the two different
 *     resolved shapes.
 *  9. Both the Go press and the field's own Return answer, independently —
 *     THIS FILE. There is no native `<form>` in Tier A (`TierAStaysPortableTest`
 *     refuses every raw HTML tag), so unlike the vanilla's implicit-submission
 *     rule (genuinely different once the `<select>` joins the form) there is
 *     no shared browser mechanism to lean on at all: Go's `onPress` and the
 *     field's `onKeyDown` (Enter, `onFieldKeyDown` below) each call the same
 *     `trySubmit` directly, which is what keeps them in step without one.
 *  10. Icon set both ways round — THIS FILE, the same shape
 *      `ConfirmDialog.tsx`'s own point 6 is.
 *  11. ✕ / backdrop / Escape resolve `null` — `PromptDialogHost.tsx` for
 *      backdrop and Escape; THIS FILE's ✕ calls the same `onCancel` the
 *      foot's Cancel button does.
 *  12. Layering, the focus trap, focus restored on every exit — all
 *      `PromptDialogHost.tsx`.
 *
 * ⚠️ THE FIELD'S FOCUS RING IS THE PRODUCT'S GREEN, NOT `FieldInput`'s
 * `accent`. Measured: `app-drawer.css:4902`'s `.tasks-prompt-input:focus`
 * is `border-color: var(--forest)` with no shadow at all — the SAME green
 * `.tasks-prompt-go`/`.tasks-confirm-go` paint, not the product's generic
 * blue call-to-action colour, and no halo the way `focusRing.ts`'s
 * `fieldFocus()` draws one. `FieldInput`'s `ringTone` only names
 * `'accent' | 'brick'`, so this file paints its own two-state border
 * directly from `useTokens()` instead of reaching for that helper.
 *
 * ⚠️ `choices` IS RENDERED WITH `../settings/Select`, NOT A NEW COMBOBOX.
 * `SpaceCreate.tsx`'s own docblock explains why `@piju/ui` has no `<select>`
 * and why THAT file grows its own `PickSelect` rather than reusing this
 * component — no caption row wanted over a list that can hold a dozen
 * entries. This dialog's own second question is exactly the shape `Select`
 * already draws (one caption, one current value, an inline list), and
 * `TeamFiler.tsx`/`SharePane.tsx`/`GeneralView.tsx`/`PlanWithAiModal.tsx`
 * already cross-import it the same way from `resources/js/ui/app/`, so
 * reusing it here is following an established pattern rather than setting a
 * new one.
 *
 * ⚠️ THE `choices` VARIANT HAS NO LIVE CALLER TODAY. `prompt-dialog.js`'s own
 * docblock named `list-sections.js` as the one caller that passed `choices`
 * — a workspace picker under a rename when the reader is in several
 * workspaces. `list-sections.js` no longer exists in this tree; grepping for
 * it, or for any other caller passing `choices` to `window.TasksPrompt.ask`,
 * turns up nothing. This file still implements the shape in full — the 19
 * questions this port carries include the three built on it — because the
 * brief for this port asked for it deliberately, not because a caller is
 * waiting on it. Flagged here rather than found later by grep, so a later
 * round can retire it on purpose: if no caller has appeared by then, the
 * `choices` prop, the `Select` import and points 8/9's own choice-handling
 * in `trySubmit` are what to remove.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '../tokens';
import { Select } from '@piju/ui/components/settings/Select';

export interface PromptDialogChoices {
  label: string;
  value: string;
  options: Array<{ value: string; text: string }>;
}

export interface PromptDialogProps {
  /** Stamped onto the title `Text`; the host's own box carries `aria-labelledby` pointing at it. */
  titleId: string;
  title: string;
  /** Already split into non-empty lines — `ConfirmDialog.tsx`'s own `body` contract, restated. */
  body: string[];
  /** The field's own name. Empty means "not given" — see point 5 above. */
  label: string;
  /** What the field starts with. */
  value: string;
  placeholder: string;
  /** A value handed over rather than asked for — see point 7 above. */
  readOnly: boolean;
  /** `null` means no cap. */
  maxLength: number | null;
  /** `null` means this ask has no second question — see point 8 above. */
  choices: PromptDialogChoices | null;
  /**
   * Handed straight to the `choices` `Select`'s own `onListOpen`, so an open
   * list takes Escape back off the dialog around it — `Select.tsx`'s own
   * `onListOpen` docblock is the whole account, and `BlockRepeatDialog.tsx`'s
   * `onFrequencyListOpen` is the same prop under the name its one list wears.
   *
   * ⚠️ THE SAME DEFECT AS BLOCK REPEAT'S, FOUND BY FIXING THAT ONE. Before
   * this, Escape inside the open Section list reached past it to
   * `PromptDialogHost.tsx`'s `window`-capture listener and dismissed the whole
   * ask — throwing away what the reader had typed, on a keystroke that in a
   * native `<select>` shuts the list and nothing else. It is reachable only
   * through the `choices` variant, which has no live caller today (see this
   * file's own docblock, point 8) — fixed rather than filed because that
   * variant is kept deliberately, so it is kept working.
   *
   * ⚠️ A STABLE IDENTITY, NEVER AN INLINE LAMBDA — it is an effect dependency
   * inside `Select`, so a new one per render is a release and a fresh
   * registration per render. The host passes `openOverlay` itself.
   */
  onChoiceListOpen?: (close: () => void) => () => void;
  confirmLabel: string;
  cancelLabel: string;
  /** A ready-to-draw node, or `null` to hide the slot — `ConfirmDialog.tsx`'s own `icon` contract. */
  icon: React.ReactNode | null;
  /** The ✕'s accessible name — "Close", already translated by the host. */
  closeLabel: string;
  /** The trimmed text, and the chosen value when `choices` is given (`null` otherwise) — see point 8 above. */
  onSubmit: (value: string, choice: string | null) => void;
  /** A non-empty submit was refused — see point 3 above. */
  onEmpty: () => void;
  /** A `readOnly` ask was submitted — see point 7 above. */
  onCopy: () => void;
  onCancel: () => void;
  /** True once an answer has been given; disables every control. */
  busy: boolean;
  testID?: string;
}

export function PromptDialog(props: PromptDialogProps): React.ReactElement {
  const tokens = useTokens();
  const [fieldValue, setFieldValue] = useState(props.value);
  const [focused, setFocused] = useState(false);
  const [choiceValue, setChoiceValue] = useState(props.choices?.value ?? '');

  const styles = StyleSheet.create({
    dialog: {
      gap: 12,
      padding: 20,
      backgroundColor: tokens.surface,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
    title: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 24,
      fontWeight: 700,
      color: tokens.ink,
    },
    close: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    closeHovered: {
      backgroundColor: tokens['surface-2'],
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 20,
      color: tokens.muted,
    },
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.faint,
    },
    // `.tasks-prompt-label`'s own `margin-bottom: .3rem` — measured, not the
    // 6 a sibling dialog happens to use. See `label` directly below.
    field: { gap: 4.8 },
    // ⚠️ MEASURED OFF THE RENDERED BLADE, NOT READ OFF THE CLASS NAME.
    // `.tasks-prompt-label` (`app-drawer.css:4878`) is `font-size: .74rem;
    // font-weight: 600`, it inherits `line-height: 1.5` from uikit's own
    // `html` rule, and `uk-text-muted` paints it `var(--muted)` with an
    // `!important` that beats `uk-form-label`'s `var(--ink-soft)`. The root
    // is `font-size: 16px` (same rule), so: 11.84px, line box 17.76px,
    // `--muted`. Confirmed against the round-4a screenshots rather than
    // computed only — the Blade label's ink measures 94 CSS px wide against
    // React's 103 at 13px (94/103 × 13 = 11.86) and its darkest pixel is
    // rgb(100,116,139), which is `--muted` (`tokens.css:18`) exactly.
    //
    // What it replaced — 13px, `tokens.ink` — was a NAME-SAKE of the field
    // label a sibling dialog draws, not this one: bigger, and near-black
    // where Blade is grey. `EventDetailDialog.tsx`'s own label is the method
    // to copy and NOT the values: that one is uppercase with letter-spacing,
    // this one is sentence case with none.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    // ⚠️ `borderColor`/`outlineStyle` ONLY — see this file's own docblock on
    // why there is no shadow here, unlike `fieldFocus()`'s generic ring.
    input: {
      paddingBlock: 8,
      paddingInline: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      outlineStyle: 'none',
    },
    inputFocused: {
      borderColor: tokens.forest,
    },
    // `.tasks-prompt-input:read-only { background: var(--surface-2); }`.
    inputReadOnly: {
      backgroundColor: tokens['surface-2'],
    },
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: 8,
    },
    cancelBtn: {
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    cancelBtnHovered: {
      borderColor: tokens.faint,
    },
    cancelBtnDisabled: {
      opacity: 0.55,
    },
    cancelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
    // The product's green — nothing this dialog does bins anything, the same
    // reasoning `app-drawer.css:4923`'s own comment gives and `ConfirmDialog
    // .tsx`'s `confirmForest` restates for its own Go button.
    goBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      backgroundColor: tokens.forest,
      borderColor: tokens.forest,
    },
    goBtnHovered: {
      backgroundColor: tokens['forest-ink'],
      borderColor: tokens['forest-ink'],
    },
    goBtnDisabled: {
      opacity: 0.55,
    },
    goIcon: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    goText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 18,
      color: tokens['on-accent'],
    },
  });

  const id = (suffix: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${suffix}`);

  // Point 5.
  const fieldLabel = props.label !== '' ? props.label : props.title;

  const bodyText = props.body.join(' ');

  const showChoices = props.choices !== null && props.choices.options.length > 0;

  function trySubmit(): void {
    // Point 7 — an early return, before the empty check or the choices
    // branch, matching `prompt-dialog.js`'s own `if (settings.readonly) {
    // copy(field); choose(field.value); return; }`.
    if (props.readOnly) {
      props.onCopy();

      return;
    }

    const trimmed = fieldValue.trim();

    // Point 3 — neither an answer nor a cancel.
    if (trimmed === '') {
      props.onEmpty();

      return;
    }

    if (props.choices !== null) {
      props.onSubmit(trimmed, choiceValue !== '' ? choiceValue : props.choices.value);

      return;
    }

    props.onSubmit(trimmed, null);
  }

  /**
   * Return, said out loud rather than left to react-native-web — the direct
   * restatement of `prompt-dialog.js`'s own `onKeydown`, which is `if
   * (event.key === 'Enter') { onSubmit(event); }` and tests NO modifier.
   *
   * ⚠️ THIS REPLACED `onSubmitEditing`, WHICH WAS WRONG IN TWO WAYS AT ONCE.
   * react-native-web's `TextInput` reaches `onSubmitEditing` from its own
   * `handleKeyDown` (`exports/TextInput/index.js:270-293`), and that branch
   *   — refuses Shift+Enter (`e.key === 'Enter' && !e.shiftKey`), so a reader
   *     who shift-selected part of a pre-filled value and kept Shift held
   *     over Return got no submit, no character and no message; and
   *   — ALWAYS schedules `setTimeout(() => hostNode.blur(), 0)` afterwards
   *     (`shouldBlurOnSubmit` is `!multiline`, and this field is single-line;
   *     `@piju/ui` exposes no `blurOnSubmit` to turn it off). On an empty
   *     submit the dialog correctly stayed open and the host correctly
   *     refocused the field — synchronously — and then that timer blurred it
   *     again, leaving focus on `<body>` with everything outside the backdrop
   *     `inert`: no ring anywhere on the page, and typing went nowhere.
   *
   * ⚠️ `preventDefault()` IS THE FIX FOR THE SECOND, AND IT IS NOT A
   * DECORATION. `handleKeyDown` calls this handler FIRST and then guards its
   * whole Enter branch on `!e.isDefaultPrevented()`, so preventing the
   * default here is what stops the blur being scheduled at all — and it is
   * also why `onSubmitEditing` is no longer passed: react-native-web could
   * never reach it again.
   *
   * ⚠️ AND THE COMPOSITION GUARD IS KEPT, which is the ONE thing that branch
   * had and the vanilla did not. `isEventComposing` (same file, `:75`) is
   * `nativeEvent.isComposing || nativeEvent.keyCode === 229`: the Return that
   * commits an IME composition is not a Return that answers the question, and
   * dropping the check while moving off `onSubmitEditing` would have been a
   * regression this change introduced rather than a Blade difference it
   * inherited.
   */
  function onFieldKeyDown(event: React.KeyboardEvent): void {
    if (event.key !== 'Enter') return;

    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;

    event.preventDefault();

    trySubmit();
  }

  return (
    <View style={styles.dialog} testID={props.testID}>
      <View style={styles.head}>
        <Text id={props.titleId} role="heading" aria-level={2} style={styles.title} testID={id('title')}>
          {props.title}
        </Text>

        {/* Point 11: the ✕ answers exactly like Cancel — "null", not "abandoned". */}
        {/* `role="button"` said out loud, as the foot's two controls already
            say it. `Pressable`'s default role IS `'button'` and does render a
            real `<button>` (that file's own docblock, measured), so this
            changes no element and no announcement — it stops the ✕ being the
            one control in this dialog whose semantics have to be looked up. */}
        <Pressable
          role="button"
          onPress={props.onCancel}
          disabled={props.busy}
          accessibilityLabel={props.closeLabel}
          style={(state) => [styles.close, state.hovered && styles.closeHovered]}
          testID={id('close')}
        >
          <Text aria-hidden style={styles.closeGlyph}>
            ✕
          </Text>
        </Pressable>
      </View>

      {bodyText !== '' && (
        <Text style={styles.note} testID={id('body')}>
          {bodyText}
        </Text>
      )}

      <View style={styles.field}>
        <Text style={styles.label} testID={id('label')}>
          {fieldLabel}
        </Text>

        <TextInput
          // ⚠️ THE FIELD'S OWN ACCESSIBLE NAME, AND IT IS THE `<label for>`
          // THE BLADE HAD. `prompt-dialog.blade.php` drew `<label
          // for="tasks-prompt-input">` and `prompt-dialog.js:254` filled it,
          // falling back to the title precisely so the field could never be
          // nameless — "A field with no name is a field a screen reader
          // announces as 'edit text'", in its own words. The first port kept
          // the visible `Text` and lost the association it existed for: there
          // is no `<label>` in React Native and `TextInputProps` carries no
          // `aria-labelledby`, so the portable way to say the same thing is
          // this prop, which react-native-web writes out as `aria-label`
          // (`createDOMProps/index.js:421`). The string is the SAME one the
          // `Text` above draws, so the accessible name and the visible name
          // still cannot drift apart. Clicking that visible name focuses this
          // field, the other half of `for=` — `PromptDialogHost.tsx` does it,
          // since real focus is not Tier A's to move.
          accessibilityLabel={fieldLabel}
          defaultValue={props.value}
          placeholder={props.placeholder}
          editable={!props.readOnly}
          maxLength={props.maxLength ?? undefined}
          autoComplete="off"
          spellCheck={false}
          onChangeText={setFieldValue}
          onKeyDown={onFieldKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, focused && !props.readOnly && styles.inputFocused, props.readOnly && styles.inputReadOnly]}
          testID={id('field')}
        />
      </View>

      {showChoices && props.choices !== null && (
        <Select
          label={props.choices.label}
          value={choiceValue}
          options={props.choices.options.map((option) => ({ value: option.value, label: option.text }))}
          onChange={setChoiceValue}
          disabled={props.busy}
          // ⚠️ `props.onChoiceListOpen`, NOT A LAMBDA — see its own docblock.
          onListOpen={props.onChoiceListOpen}
          testID={id('choice')}
        />
      )}

      <View style={styles.foot}>
        <Pressable
          role="button"
          onPress={props.onCancel}
          disabled={props.busy}
          style={({ hovered }) => [styles.cancelBtn, hovered && styles.cancelBtnHovered, props.busy && styles.cancelBtnDisabled]}
          testID={id('cancel')}
        >
          <Text style={styles.cancelText}>{props.cancelLabel}</Text>
        </Pressable>

        <Pressable
          role="button"
          onPress={trySubmit}
          disabled={props.busy}
          accessibilityLabel={props.confirmLabel}
          style={({ hovered }) => [styles.goBtn, hovered && styles.goBtnHovered, props.busy && styles.goBtnDisabled]}
          testID={id('go')}
        >
          {/* Point 10: never a node left over from the question before this one. */}
          {props.icon !== null && <View style={styles.goIcon}>{props.icon}</View>}
          <Text style={styles.goText}>{props.confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
