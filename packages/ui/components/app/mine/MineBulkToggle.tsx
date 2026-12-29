/**
 * The list's "enter selection mode" switch — the Tier A twin of
 * `bulk-toggle.blade.php`'s single `<button class="tasks-picker-btn
 * tasks-bulk-toggle tasks-view-tool">`. Stage 6, batch 5
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, "Batch 5").
 *
 * ⚠️ NOT A COORDINATOR MEMBER. §1.1's table of the eight `MinePickerId`s
 * (saved views, filters, sort, group, search, the phone view dropdown — since removed — the
 * board's card details, the calendar's window) does not name this control —
 * it opens no panel of its own; pressing it flips a page-wide MODE
 * (`useMineSelection.ts`'s `selecting`) and a separate bar appears at the
 * foot of the page. `useMinePickerGroup()` has nothing to do with it.
 *
 * ⚠️ NO `data-picker-toggle` ON THIS NODE — a deliberate omission, not an
 * afterthought. `app.css`'s clip rule for the five ordinary pickers is
 * written as four selectors NAMING `tasks-saved-btn`/`tasks-filters-btn`/
 * `tasks-sort-btn`/`tasks-group-btn` rather than as
 * `[data-picker-toggle]:not([data-picker-toggle="tasks-view-btn"])` (an id since removed),
 * *because* this control is portalled into `[data-mine-view-tool-slot]`
 * beside the board's card-details and the calendar's window, and a generic
 * `[data-picker-toggle]` form would have outweighed the slot's own un-clip
 * pair and clipped this word at every width, silently. Emitting the
 * attribute anyway would not be caught by any test — the four-name form
 * still would not match a fifth value — but it is one more thing to keep
 * out of sync with that CSS comment for zero benefit, so this file carries
 * neither the attribute nor an opinion about which id it would even hold.
 *
 * ⚠️ TWO MARKERS ON THE SAME LABEL NODE, BOTH LOAD-BEARING FOR DIFFERENT
 * READERS. `data-bulk-toggle-label` is `bulk-toggle.blade.php`'s own
 * `data-bulk-toggle-label` span, kept for parity even though its two
 * class-keyed CSS consumers (`app.css:9464`, `:9503`) cannot match a Tier A
 * node that carries no class at all. `data-picker-label` is what actually
 * drives this control's look once portalled: the slot's existing twins
 * (`app.css:8995-9002` un-clipping, `:9008-9016` at 1200px) select ANY
 * descendant of `[data-mine-view-tool-slot]` carrying it, which is exactly
 * "clipped narrow, worded wide" — a view tool's own behaviour, with no new
 * rule to write.
 *
 * ⚠️ THE LABEL SWAPS TO "Cancel" WHILE THE MODE IS ON, THE ICON DOES NOT —
 * `bulk-toggle.blade.php:30-32`'s own words: "bulk-actions.js rewrites it to
 * 'Cancel', while writing to the button's own textContent would take the
 * icon with it." Two props (`label`/`cancelLabel`) rather than one plus a
 * boolean because both are already-resolved, already-translated strings —
 * this file calls no translator, same as every other Tier A component here.
 *
 * ⚠️ THE LIT LOOK IS `aria-pressed`, NOT A CLASS — `bulk-actions.js`'s own
 * comment: "the lit state hangs off aria-pressed... a second class saying
 * the same thing is a second thing to keep in step." Its resolved colours
 * (`app.css:12558-12572`, `.tasks-bulk-toggle[aria-pressed="true"]`): the
 * icon AND the label both go `--accent` (the rule sets `color` on the
 * button itself, which the label's own `<span>` has no override to block),
 * background `--accent-tint`, no visible border in the toolbar
 * (`:12570` zeroes it there). Base state, `.tasks-picker-btn`
 * (`app.css:9527-9543`) narrowed to this row: icon `--faint`, label `--ink`,
 * no border/background at all — `MineBoardDetails.tsx`'s own `styles.trigger`
 * is the established "no chrome in this row" precedent this file's base
 * style matches; the icon/label tint split on `isOn` is this file's own
 * reading of the resolved rule, not copied from that file (its own trigger
 * only tints the glyph, never the word, for its `is-on`).
 *
 * ⚠️ `role` IS LEFT TO THE DEFAULT. No `href` is ever passed, so
 * `Pressable` renders `role="button"` (`packages/ui/primitives.tsx`'s own
 * default), matching Blade's real `<button type="button">` — the same
 * choice `MineBoardDetails.tsx`'s own trigger makes.
 */

import React from 'react';
import { Pressable, StyleSheet, Text } from '../../../index';

import { useTokens } from '../../../tokens';

export interface MineBulkToggleProps {
  /** `__('app.bulk_select')` — the word, `aria-label` and `title` while the mode is OFF. */
  label: string;
  /** `__('app.bulk_cancel')` — the word, `aria-label` and `title` while the mode is ON. */
  cancelLabel: string;
  /** `useMineSelection.ts`'s own `selecting` — whether the picking mode is on. Drives `aria-pressed` and the label swap. */
  isOn: boolean;
  /** Flips the mode — the caller's `enterSelecting`/`exitSelecting`, chosen by `isOn`. */
  onToggle: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = 'fas fa-square-check';

export function MineBulkToggle(props: MineBulkToggleProps): React.ReactElement {
  const tokens = useTokens();
  const label = props.isOn ? props.cancelLabel : props.label;

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    // `.tasks-toolbar .tasks-picker-btn` narrowed to this row — no border,
    // no background, until `is-on`/`aria-pressed` lights it. Resolved
    // values match `MineBoardDetails.tsx`'s own `styles.trigger`, on
    // purpose: every trigger in this row reads as one family.
    //
    // ⚠️ FE FIX ROUND — measured against the running Blade page: height,
    // padding, gap and radius here were the STANDALONE `.tasks-picker-btn`
    // shape (`app.css:9562-9577`), not the toolbar-narrowed one
    // (`.tasks-toolbar .tasks-picker-btn`, `app.css:9449-9454`) this row
    // actually draws with — 32px/0 7.2px/5.6px/9px, not 31.5px(auto)/6px
    // 10px/6px/8px. A real (invisible) border is also part of that base
    // rule: `border: 1px solid var(--line)`, narrowed to `border-color:
    // transparent` in the toolbar, which is a 1px-wide, fully-transparent
    // border — not the absence of one (`borderWidth: 0` reads back as an
    // opaque `currentColor` border, measured black, until both the width
    // AND the color are stated).
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      height: 32,
      paddingHorizontal: 7.2,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      // `.tasks-picker-btn` states font-family/size/weight/color on the
      // BUTTON itself (not a nested span), so Blade's label inherits them
      // for free; this node never carried them and fell to the UA default
      // button font (Arial 13.3333px/400, measured black) — see
      // `rnw-text-default-font`.
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-bulk-toggle[aria-pressed="true"]` (`app.css:12558-12566`),
    // narrowed by `.tasks-toolbar .tasks-bulk-toggle[aria-pressed="true"]`
    // (`:12570`) zeroing the border in this row — background only. The rule
    // also sets `color` on the button itself (this file's own top docblock:
    // "the rule sets color on the button itself, which the label's own span
    // has no override to block") — stated here for the same reason.
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
      color: tokens.accent,
    },
    // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459) — placed
    // after `triggerOn` in the style array below so it wins on specificity
    // exactly as Blade's own more-qualified selector does (`MineBoardDetails
    // .tsx`'s own `triggerHover` is the identical call for the identical
    // rule); `color` is untouched by that rule, so `triggerOn`'s accent text
    // survives a hover unlike its background.
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
    },
    // `.tasks-bulk-toggle[aria-pressed="true"] i` (`app.css:12572`).
    glyphOn: {
      color: tokens.accent,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
      lineHeight: 18,
    },
    // The pressed rule sets `color` on the button itself; the label span
    // carries no override of its own in Blade, so it inherits the tint too.
    labelOn: {
      color: tokens.accent,
    },
  });

  return (
    <Pressable
      onPress={props.onToggle}
      accessibilityLabel={label}
      aria-pressed={props.isOn}
      style={(state) => [styles.trigger, props.isOn && styles.triggerOn, state.hovered && styles.triggerHover]}
      // ⚠️ `bulkToggle` — ADDED ROUND 3. This button enters/exits bulk-select
      // mode (a local boolean, `useMineSelection.ts`'s `setSelecting()`) and
      // writes nothing — offline-commands.js's READING names it on that
      // basis. The existing `bulkToggleLabel`/`pickerLabel` marks below sit
      // on the inner label Text alone, which a press elsewhere on this
      // button (the icon, the padding) would not reach through `closest()`;
      // this one is on the pressable root so the whole control answers.
      dataSet={{ bulkToggle: '', tip: label }}
      testID={props.testID}
    >
      <Text style={[styles.glyph, props.isOn ? styles.glyphOn : undefined]} aria-hidden>
        {props.icon(GLYPH)}
      </Text>
      {/* Both markers, on the same node — see this file's own top docblock
          on why neither can be dropped. */}
      <Text style={[styles.label, props.isOn ? styles.labelOn : undefined]} dataSet={{ bulkToggleLabel: '', pickerLabel: '' }} testID={part('label')}>
        {label}
      </Text>
    </Pressable>
  );
}
