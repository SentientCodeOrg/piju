/**
 * "Deep work, weekdays 9–11" — the repeat editor for one time block, box
 * only. The Tier A twin of `resources/views/app/partials/block-repeat.blade.php`'s
 * `.tasks-prompt-dialog`, and of `resources/js/app/block-repeat.js`'s own
 * `open()`/`paint()`. `ConfirmDialog.tsx` and `PromptDialog.tsx` are this
 * file's own template for the shape (head/close, note, fields, foot, the
 * 14-and-12-point behaviour-contract-by-reference style); read `block-repeat.js`
 * in full before this file was written, and read it again if a prop here is
 * unclear — every prop restates behaviour that file already states the
 * reason for.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * `window`, no `document`, no transport, no translator. The portal, the
 * fixed backdrop, `role="dialog"` + `aria-modal`, Escape, the backdrop
 * press, the focus trap, the `inert` sweep, the `t()` calls that resolve
 * `title`/`body`/`error`/`goLabel`/`cancelLabel`/`closeLabel`, and the
 * `document.documentElement.lang` read behind `weekdayNames` are ALL
 * `resources/js/web/chrome/BlockRepeatDialogHost.tsx`'s job.
 *
 * ⚠️ CONTROLLED, AND HOLDS ALMOST NOTHING — `SchedulePicker.tsx`'s own
 * shape: the draft, the refusal and the transport all live in the Tier B
 * store (`blockRepeatStore.ts`) behind the host. This file owns nothing that
 * survives a re-render with a different `draft`.
 *
 * ⚠️ THE FREQUENCY FIELD IS `../settings/Select`, NOT A NEW COMBOBOX —
 * `PromptDialog.tsx`'s own choice for its `choices` field, and
 * `SpaceCreate.tsx`'s docblock explains why `@piju/ui` has no `<select>` at
 * all. The four options are `props.frequencies` (the server's own
 * `RecurrenceRule::FREQUENCIES`, a Tier B runtime value this Tier A file
 * cannot hold itself — see `blockRepeatSpec.ts`'s own docblock) named
 * through `props.labels`.
 *
 * ⚠️ AND THAT SUBSTITUTION COSTS ONE KEYSTROKE, WHICH `onFrequencyListOpen`
 * IS HERE TO PAY BACK. A native `<select>` swallows Escape while its popover
 * is down — the key shuts the list, and the window around it never hears it.
 * `Select`'s inline `role="listbox"` is not a popover and cannot swallow
 * anything by itself: the host binds Escape ahead of every element handler
 * there is, so Escape inside an open frequency list cancelled the whole
 * editor and threw away the interval and the weekday set with it. The list
 * has to take its own turn on the platform's overlay ordering, which is Tier
 * B, so the host hands the registrar down through this prop and this file
 * passes it to `Select` — see `Select.tsx`'s own `onListOpen` docblock. The
 * other things a `<select>` does with a keyboard (arrows, type-ahead) are
 * `Select`'s to grow when something needs them; Escape is the one whose
 * absence destroys work.
 *
 * ⚠️ THE WEEKDAY ROW IS CONDITIONALLY RENDERED, NEVER MERELY STYLED HIDDEN —
 * `block-repeat.js:379-389`'s own reason still applies ("they are a question
 * that does not exist" on any non-weekly frequency), and not rendering the
 * row at all is the React idiom for the vanilla's `[hidden]` (removed from
 * the accessibility tree either way); there is no UIkit stylesheet here to
 * avoid fighting with `display`, the reason the vanilla insists on the
 * attribute over a style of its own.
 *
 * ⚠️ THE SEVEN DISCS' NAMES ARRIVE COMPUTED, NOT AS A LABEL —
 * `blockRepeatStore.ts`'s own `weekdayName()` docblock: `props.weekdayNames`
 * is seven `Intl`-derived short names, Monday first, ISO order, indexed
 * `[0]`=Monday..`[6]`=Sunday. This file slices each to two characters for
 * the disc's own visible glyph and uses the fuller `Intl` "short" form
 * (e.g. "Mon") as the disc's accessible name —
 * `resources/js/ui/app/schedule/ScheduleRepeat.tsx`'s own split for the
 * identical row, restated.
 *
 * ⚠️ THE INTERVAL AND END-DATE FIELDS COMMIT ON BLUR OR RETURN, NOT PER
 * KEYSTROKE — `ScheduleRepeat.tsx`'s own `ClampedField`, restated: the host
 * clamps what it is given and writes the clamped number back, which would
 * remount a per-keystroke-controlled field mid-word and throw the caret to
 * the end of it. Pressing Return in either field commits it AND submits the
 * whole dialog, `block-repeat.blade.php`'s own note ("Return inside the
 * interval field submits the form it is in") restated for a shape with no
 * native `<form>` to carry it for free.
 *
 * ⚠️ AND THE REMOUNT KEY CARRIES `paint`, NOT THE DRAFT VALUE ALONE, BECAUSE
 * A CLAMP BACK TO THE VALUE ALREADY IN THE DRAFT MOVES NOTHING. Select the
 * "1" in Every, delete it, then click the Repeat list: blur commits `""`, the
 * host clamps it to 1, the draft's `interval` is 1 and was 1, so a
 * `key={draft.interval}` never changes and the box stays EMPTY — while Save
 * posts 1. Typing `0` reads back 0 and stores 1; typing `1000` reads back
 * 1000 and stores 365. `block-repeat.js`'s own `paint()` (its lines 392-399)
 * had no such hole: it wrote `interval.value` back from the draft on every
 * frequency change and every weekday press, and its contract — the number the
 * reader sees is the number that is stored — is what `paint` restores here,
 * on those two acts AND on the commit itself, which is where the mismatch is
 * actually made.
 *
 * ⚠️ IT IS NOT BUMPED ON THE RETURN PATH, DELIBERATELY. `block-repeat.js`'s
 * `onSubmit` read the field and did NOT repaint, and a remount there would
 * pull focus out of the box the reader is still standing in on the one case
 * that leaves it there: Return pressed twice against the SAME refusal, where
 * the host's own `errorKey` effect has nothing new to move focus for.
 *
 * ⚠️ THE "UNTIL" FIELD IS A SLOT, `ScheduleRepeat.tsx`'s own `endsOnPicker`,
 * AND THAT IS WHERE THE "NEVER" HINT LIVES. An empty date is how "never" is
 * said, which a date control has no way of showing — the partial said exactly
 * that above the line this file replaced, and answered it with a tooltip.
 * A `placeholder` cannot: no browser paints one on a date input, and it is
 * not the accessible name either, so the word `BlockRepeatChrome::labels()`
 * resolves reached no reader at all. `@piju/ui`'s `TextInput` takes no
 * `title`, deliberately — so the tooltip, like the date control it hangs on,
 * is Tier B's to hand over, and `SchedulePickerHost.tsx` and
 * `TaskSchedule.ts` both already fill this same slot the same way. The
 * fallback below keeps `placeholder`, which is correct for it: it is a plain
 * text field, and a plain text field paints one.
 *
 * ⚠️ THE GO BUTTON'S ICON IS NEVER ABSENT, UNLIKE `ConfirmDialog`/
 * `PromptDialog`'s OPTIONAL ONE. Every save wears the same ↻ the chip and
 * the menu row that opened this window already wear
 * (`web/menu/row.ts`'s own `fa-rotate`) — `props.icon` is still typed
 * `ReactNode | null` for the same reason those two files' own `icon` props
 * are (this file "knows what an icon is on no platform"), but the host
 * always hands over a node, never `null`.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { Select, type SelectOption } from '../settings/Select';

import type { BlockRepeatDraft, BlockRepeatFrequency, BlockRepeatLabels } from './blockRepeatSpec';

function frequencyLabel(labels: BlockRepeatLabels, frequency: BlockRepeatFrequency): string {
  switch (frequency) {
    case 'daily':
      return labels.repeatDaily;
    case 'weekly':
      return labels.repeatWeekly;
    case 'monthly':
      return labels.repeatMonthly;
    case 'yearly':
      return labels.repeatYearly;
  }
}

/**
 * An uncontrolled text field committed on blur or Return — see this file's
 * own top docblock on why. Remounted by its caller via a `key` carrying BOTH
 * the value and the paint count, so a host-clamped value replaces whatever
 * the reader was mid-typing even when the clamp lands back on the value the
 * draft already held.
 */
function CommitField(props: {
  label: string;
  placeholder?: string;
  value: string;
  /**
   * `block-repeat.blade.php:94-95`'s own `<input type="number" min="1"
   * max="365">` — see `@piju/ui`'s own `TextInputProps.type` docblock for why
   * this is a real DOM `type` rather than an `inputMode` hint
   * (`inputMode="numeric"` alone gives no spinner and no stepping, which is
   * the whole defect this prop exists to close).
   *
   * ⚠️ `'date'` IS NOT ONE OF THE VALUES, AND THAT IS THE POINT. The partial's
   * OTHER field was `<input type="date">` and a date control is now the host's
   * to supply through `endsOnPicker` — see this file's own top docblock. What
   * is left here for "Until" is the portable fallback, which is a plain text
   * field taking `Y-m-d`, and a plain text field is where `placeholder` works.
   */
  kind?: 'number';
  disabled?: boolean;
  onCommit: (text: string) => void;
  onCommitSubmit: (text: string) => void;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const draft = React.useRef(props.value);

  return (
    // ⚠️ `FieldInput`, NOT A BARE `TextInput` — its own docblock is the
    // argument: a bordered rectangular field draws the product's accent ring
    // (`.tasks-schedule-input:focus` in `app-drawer.css`, which is the rule
    // the partial's two fields followed), and a `TextInput` left alone draws
    // the browser's blue rectangle — or, once this file said `outlineStyle:
    // 'none'` and stopped there, no focus indicator at all. The reference
    // shot `repeat--error-ends-in-the-past` shows that ring on the Until
    // field the refusal sent the caret back to.
    <FieldInput
      style={styles(tokens).input}
      accessibilityLabel={props.label}
      placeholder={props.placeholder}
      placeholderTextColor={tokens.faint}
      defaultValue={props.value}
      editable={props.disabled !== true}
      type={props.kind}
      // ⚠️ `RecurrenceRule::MAX_INTERVAL`, SAID A THIRD TIME — see
      // `blockRepeatStore.ts`'s own `MAX_INTERVAL` docblock on why this file
      // cannot import that constant instead: `blockRepeatSpec.ts`'s own top
      // docblock says a Tier A file may hold only the SHAPE of a Tier B
      // value, never the value itself, and `MAX_INTERVAL` is a value. This is
      // the DOM's own copy of the same clamp — decoration for the spinner,
      // not a fourth source of truth, since `draftFrom`'s own clamp is what
      // actually decides what gets posted.
      min={props.kind === 'number' ? 1 : undefined}
      max={props.kind === 'number' ? 365 : undefined}
      autoComplete="off"
      spellCheck={false}
      onChangeText={(next) => {
        draft.current = next;
      }}
      onSubmitEditing={() => props.onCommitSubmit(draft.current)}
      onBlur={() => {
        if (draft.current !== props.value) props.onCommit(draft.current);
      }}
      testID={props.testID}
    />
  );
}

function styles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    input: {
      width: '100%',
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
    },
  });
}

export interface BlockRepeatDialogProps {
  titleId: string;
  /** `t('time_block_recur_edit_title')`/`t('time_block_recur_new_title')`, resolved by the host. */
  title: string;
  /** `t('time_block_recur_edit_body')`/`t('time_block_recur_new_body')`, resolved by the host. */
  body: string;
  /** `App\Services\BlockRepeatChrome::labels()`'s nine words. */
  labels: BlockRepeatLabels;
  /** `RecurrenceRule::FREQUENCIES` — `blockRepeatStore.ts`'s `FREQUENCIES`, passed down (see this file's own docblock). */
  frequencies: readonly BlockRepeatFrequency[];
  draft: BlockRepeatDraft;
  /**
   * Seven `Intl`-derived short names, Monday first, ISO order — see this
   * file's own docblock on why this arrives computed rather than as a label.
   */
  weekdayNames: readonly string[];
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10.
   * Reorders the seven discs for DISPLAY only; `weekdayNames` stays indexed
   * `[iso - 1]` and `onToggleWeekday` still takes the ISO number. Defaults to
   * Monday, which reproduces every existing caller's output unchanged.
   */
  firstDay?: number;
  /** The current refusal, already resolved to a sentence by the host, or `null`. */
  error: string | null;
  goLabel: string;
  cancelLabel: string;
  /** The ✕'s accessible name — "Close", already translated by the host. */
  closeLabel: string;
  /** A ready-to-draw node — never `null` in practice, see this file's own docblock. */
  icon: React.ReactNode | null;
  /**
   * A real date control the host may put in the "Until" slot — and the one
   * thing that can carry the "never" hint, since it is a hover tooltip and
   * `@piju/ui` has no date primitive to hang one on. See this file's own
   * docblock. Absent, a plain field below takes `Y-m-d`, which is what the
   * endpoint validates either way.
   */
  endsOnPicker?: React.ReactNode;
  /**
   * Handed straight to `Select`'s own `onListOpen` so an open frequency list
   * answers a dismiss gesture before the window around it does — see this
   * file's own docblock, and `Select.tsx`'s, on why the identity must be
   * stable. Absent, the list behaves as it always has.
   */
  onFrequencyListOpen?: (close: () => void) => () => void;
  onFrequencyChange: (frequency: string) => void;
  onIntervalCommit: (text: string) => void;
  onToggleWeekday: (iso: number) => void;
  onEndsCommit: (text: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  /** True once an answer has been given; disables every control. */
  busy: boolean;
  /** Native hosts: the screen's head carries the title and ✕, so the dialog draws neither nor Cancel. */
  bare?: boolean;
  testID?: string;
}

export function BlockRepeatDialog(props: BlockRepeatDialogProps): React.ReactElement {
  const tokens = useTokens();
  const { draft, labels } = props;

  const box = StyleSheet.create({
    dialog: {
      gap: 16,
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
      backgroundColor: tokens.faint,
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    // `.tasks-prompt-note` (`app-drawer.css:4868`): `font-size: .76rem`
    // (12.16px against UIkit's own `html { font-size: 16px }`),
    // `line-height: 1.4` (17.02px), `color: var(--faint)` — the whole point
    // of the sentence is that it is the small print under the title, and it
    // had been drawn a size up and near-black.
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 17.02,
      color: tokens.faint,
    },
    fields: { gap: 12 },
    field: { gap: 6 },
    // ⚠️ `.tasks-schedule-field > label` / `> .tasks-drawer-label`
    // (`app-drawer.css:3782-3791`) — the rule the partial's four captions
    // actually matched, NOT the `.tasks-drawer-label` of `app.css:5186` it
    // overrides and not `EventDetailDialog.tsx`'s `.tasks-event-label`, which
    // is a different size and a different weight. Measured: `font-size:
    // .64rem` = 10.24px, `font-weight: 700`, `letter-spacing: .04em` = 0.41px
    // (this property is PIXELS here, not ems), `text-transform: uppercase`,
    // `color: var(--faint)`. The rule sets no line height, so it inherits the
    // page's — UIkit's own `html { line-height: 1.5 }` — which is 15.36px.
    // Drawn sentence-case, a size up and near-black, these read as four
    // headings rather than as four field names.
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 15.36,
      fontWeight: 700,
      letterSpacing: 0.41,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    days: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
    disc: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 16,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: tokens['surface-2'],
    },
    discOn: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    discText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 15,
      fontWeight: 700,
      color: tokens.muted,
    },
    discTextOn: { color: tokens['on-accent'] },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['brick-ink'],
    },
    foot: {
      flexDirection: 'row',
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
    cancelBtnHovered: { borderColor: tokens.faint },
    cancelBtnDisabled: { opacity: 0.55 },
    cancelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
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
    goBtnHovered: { backgroundColor: tokens['forest-ink'], borderColor: tokens['forest-ink'] },
    goBtnDisabled: { opacity: 0.55 },
    goIcon: { alignItems: 'center', justifyContent: 'center' },
    goText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 18,
      color: tokens['on-accent'],
    },
  });

  const id = (suffix: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${suffix}`);

  const chosenWeekdays = draft.weekdays === '' ? [] : draft.weekdays.split(',').map(Number);
  const first = props.firstDay ?? 1;
  // Seven ISO weekdays, starting from the reader's own first day — display
  // order only; `weekdayNames[iso - 1]` and `onToggleWeekday(iso)` below
  // still read and write the ISO number.
  const weekOrder = Array.from({ length: 7 }, (_, i) => ((first - 1 + i) % 7) + 1);

  const frequencyOptions: SelectOption[] = props.frequencies.map((frequency) => ({
    value: frequency,
    label: frequencyLabel(labels, frequency),
  }));

  /**
   * `block-repeat.js`'s own `paint()`, counted — see this file's own top
   * docblock. It is the second half of the two uncontrolled fields' remount
   * key, so a commit the host clamps STRAIGHT BACK to the value already in
   * the draft still rewrites the box from the draft.
   */
  const [paint, setPaint] = React.useState(0);
  const repaint = (): void => setPaint((count) => count + 1);

  return (
    <View style={box.dialog} testID={props.testID}>
      {!props.bare && (
        <View style={box.head}>
          <Text id={props.titleId} role="heading" aria-level={2} style={box.title} testID={id('title')}>
            {props.title}
          </Text>

          <Pressable
            onPress={props.onCancel}
            disabled={props.busy}
            accessibilityLabel={props.closeLabel}
            style={(state) => [box.close, state.hovered && box.closeHovered]}
            testID={id('close')}
          >
            <Text aria-hidden style={box.closeGlyph}>
              ✕
            </Text>
          </Pressable>
        </View>
      )}

      {props.body !== '' && (
        <Text style={box.note} testID={id('body')}>
          {props.body}
        </Text>
      )}

      <View style={box.fields}>
        <View style={box.field}>
          {/* ⚠️ THE CAPTION IS THIS FILE'S, AND `Select` IS TOLD TO KEEP ITS
              OWN OFF THE CANVAS. The partial drew all four field names with
              one rule (`.tasks-schedule-field > label`) and this one is not
              an exception to it; `Select` is shared by eleven callers who
              ship with its own caption's size and colour, so restyling it
              there to suit this dialog would repaint every settings tab.
              `hideLabel` is the escape hatch that already exists for exactly
              this — see its own docblock — and it keeps the field named for a
              screen reader either way. */}
          <Text style={box.caption} testID={id('label-repeat')}>
            {labels.repeat}
          </Text>
          <Select
            label={labels.repeat}
            hideLabel
            value={draft.frequency}
            options={frequencyOptions}
            onChange={(next) => {
              repaint();
              props.onFrequencyChange(next);
            }}
            onListOpen={props.onFrequencyListOpen}
            disabled={props.busy}
            testID={id('frequency')}
          />
        </View>

        <View style={box.field}>
          <Text style={box.caption} testID={id('label-every')}>
            {labels.repeatEvery}
          </Text>
          <CommitField
            key={`${paint}:${draft.interval}`}
            label={labels.repeatEvery}
            value={String(draft.interval)}
            kind="number"
            disabled={props.busy}
            onCommit={(text) => {
              repaint();
              props.onIntervalCommit(text);
            }}
            onCommitSubmit={(text) => {
              props.onIntervalCommit(text);
              props.onSubmit();
            }}
            testID={id('interval')}
          />
        </View>

        {/* ⚠️ CONDITIONALLY RENDERED, NEVER MERELY STYLED HIDDEN — see this
            file's own top docblock. */}
        {draft.frequency === 'weekly' && (
          <View style={box.field}>
            <Text style={box.caption} id={id('days-label')} testID={id('label-days')}>
              {labels.repeatOnDays}
            </Text>

            <View role="group" aria-labelledby={id('days-label')} style={box.days} testID={id('days')}>
              {weekOrder.map((iso) => {
                const on = chosenWeekdays.indexOf(iso) !== -1;
                const name = props.weekdayNames[iso - 1] ?? String(iso);

                return (
                  <Pressable
                    key={iso}
                    role="button"
                    accessibilityLabel={name}
                    aria-pressed={on}
                    disabled={props.busy}
                    onPress={() => {
                      repaint();
                      props.onToggleWeekday(iso);
                    }}
                    style={[box.disc, on && box.discOn]}
                    testID={id(`day-${iso}`)}
                  >
                    <Text style={[box.discText, on && box.discTextOn]}>{name.slice(0, 2)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        <View style={box.field}>
          <Text style={box.caption} testID={id('label-ends')}>
            {labels.repeatEndsOn}
          </Text>

          {/* ⚠️ THE SLOT FIRST, AND THE "NEVER" HINT WITH IT — see this
              file's own top docblock. `placeholder` below is right for the
              fallback and wrong for a date control, which is the one this
              window draws on the web. */}
          {props.endsOnPicker ?? (
            <CommitField
              key={`${paint}:${draft.ends_on}`}
              label={labels.repeatEndsOn}
              placeholder={labels.repeatEndsNever}
              value={draft.ends_on}
              disabled={props.busy}
              onCommit={(text) => {
                repaint();
                props.onEndsCommit(text);
              }}
              onCommitSubmit={(text) => {
                props.onEndsCommit(text);
                props.onSubmit();
              }}
              testID={id('ends')}
            />
          )}
        </View>
      </View>

      {props.error !== null && (
        <Text style={box.error} testID={id('error')}>
          {props.error}
        </Text>
      )}

      <View style={box.foot}>
        {!props.bare && (
          <Pressable
            role="button"
            onPress={props.onCancel}
            disabled={props.busy}
            style={(state) => [box.cancelBtn, state.hovered && box.cancelBtnHovered, props.busy && box.cancelBtnDisabled]}
            testID={id('cancel')}
          >
            <Text style={box.cancelText}>{props.cancelLabel}</Text>
          </Pressable>
        )}

        <Pressable
          role="button"
          onPress={props.onSubmit}
          disabled={props.busy}
          accessibilityLabel={props.goLabel}
          style={(state) => [box.goBtn, state.hovered && box.goBtnHovered, props.busy && box.goBtnDisabled]}
          testID={id('go')}
        >
          {props.icon !== null && <View style={box.goIcon}>{props.icon}</View>}
          <Text style={box.goText}>{props.goLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
