/**
 * The product's yes/no dialog — the box only, the Tier A twin of
 * `resources/views/app/partials/confirm-dialog.blade.php`'s
 * `.tasks-confirm-dialog`. See `resources/js/app/confirm-dialog.js` for the
 * behaviour every prop here restates.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * `window`, no transport. The portal, the fixed backdrop, `role="dialog"` +
 * `aria-modal`, Escape, the backdrop press, the focus trap and the `inert`
 * sweep are all `resources/js/web/chrome/ConfirmDialogHost.tsx`'s job — the
 * same split `FolderShareDialogHost.tsx` and `ConfirmEmailDialogView.tsx`
 * already state for their own dialogs, and for the same reason:
 * `position:'fixed'` is a hard refusal in `@piju/ui`'s `StyleSheet.create`,
 * and `role="dialog"`/`aria-modal` are not in `ViewProps` at all — a Tier A
 * component has no way to write either.
 *
 * ⚠️ IT DOES NOT REUSE `tasks-confirm-*`, EVEN THOUGH THE MARKUP CONTRACT
 * ASKS FOR THOSE CLASS NAMES. `TierAStaysPortableTest` (`tests/Feature/
 * TierAStaysPortableTest.php`) refuses `className=` and every raw HTML tag
 * (`div`, `button`, `p`, `ul`, `li`, `h2`, `i`…) as source text anywhere under
 * `resources/js/ui/` — a hard, already-existing gate, not a style preference.
 * `ConfirmEmailDialogView.tsx`, the direct precedent named for this file, made
 * the identical call for the identical reason: it does not reuse
 * `piju-confirm-*` either, and draws its own look from `useTokens()` instead.
 * This file does the same — the SHAPE (head/close, note, question, costs,
 * foot) matches the Blade partial line for line; the paint comes from tokens.
 *
 * ⚠️ `icon` ARRIVES AS A NODE, NOT AS THE FONT AWESOME CLASS STRING
 * `confirm-dialog.js` reads. Same reason `TrashRow.tsx`'s `restoreIcon`/
 * `purgeIcon` and `SettingsDialog.tsx`'s `icons.close` do: this file "knows
 * what an icon is on no platform" (`TrashRow.tsx`'s own words) — the web
 * container is what turns a Font Awesome name into `<i className="fas …" />`
 * and hands the result down. Point 6 of the behaviour contract ("the icon is
 * set both ways round") is still exactly this prop: present and shown,
 * absent (`null`) and hidden — the container decides which by passing a node
 * or `null`, this file only ever asks whether it got one.
 *
 * ⚠️ THE 14-POINT BEHAVIOUR CONTRACT, AND WHERE EACH POINT LIVES:
 *  1. Options shape — `ConfirmDialogHost.tsx` (reads `ConfirmDialogOptions`).
 *  2. Defaults from `PijuT`, no English fallback — `ConfirmDialogHost.tsx`
 *     (this file calls no translator at all, Tier A refusal).
 *  3. `body` joined into one paragraph, hidden when empty — THIS FILE.
 *  4. `question` its own paragraph, hidden when absent — THIS FILE.
 *  5. `costs` as separate items, text only — THIS FILE (never
 *     `dangerouslySetInnerHTML`, which does not exist in Tier A regardless).
 *  6. `icon` set both ways round — THIS FILE, see above.
 *  7. `tone: 'danger'` — THIS FILE, as `danger` picking `brick` over
 *     `forest` on the confirm control's OWN styles (see them, below) rather
 *     than `system/Button.tsx`'s `tone` prop — that component's `primary` is
 *     `tokens.accent`, which `.tasks-confirm-go` has never painted.
 *  8. First answer only, both buttons disabled after — THIS FILE draws the
 *     `busy` prop as `disabled` on both buttons; `ConfirmDialogHost.tsx` and
 *     `confirmStore.ts`'s own `answered` flag are what make a double click
 *     actually resolve once.
 *  9. ✕ / backdrop / Escape resolve `false` — `ConfirmDialogHost.tsx` for
 *     backdrop and Escape; THIS FILE's ✕ calls the same `onCancel` the foot's
 *     Cancel button does, which is `ConfirmDialogHost.tsx`'s "answer false".
 *  10. Focus on open: danger → Cancel, otherwise → Confirm —
 *      `ConfirmDialogHost.tsx` (queries this file's own `testID`-suffixed
 *      buttons; Tier A cannot hold a ref for a Tier B host to read).
 *  11. One question at a time — `confirmStore.ts`.
 *  12. Focus restored on every exit — `ConfirmDialogHost.tsx`.
 *  13. Full focus trap — `ConfirmDialogHost.tsx`.
 *  14. Layering — `ConfirmDialogHost.tsx`.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';
import { Button } from '../system/Button';

export interface ConfirmDialogProps {
  /** Stamped onto the title `Text`; the host's own box carries `aria-labelledby` pointing at it. */
  titleId: string;
  title: string;
  /** Already split into non-empty lines; this file joins them with `' '` and hides the paragraph when there are none. */
  body: string[];
  question: string | null;
  /** Already filtered to non-empty strings. */
  costs: string[];
  confirmLabel: string;
  cancelLabel: string;
  /** A ready-to-draw node (see this file's own docblock), or `null` to hide the slot entirely. */
  icon: React.ReactNode | null;
  danger: boolean;
  /** The ✕'s accessible name — "Close", already translated by the host. */
  closeLabel: string;
  /** A second way to say yes, drawn between Cancel and the agreeing button. Absent draws none. */
  otherLabel?: string;
  onOther?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** True once an answer has been given; disables both buttons (point 8). */
  busy: boolean;
  testID?: string;
}

export function ConfirmDialog(props: ConfirmDialogProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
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
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    question: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      fontWeight: 600,
      color: tokens.ink,
    },
    costs: {
      gap: 6,
    },
    costRow: {
      flexDirection: 'row',
      gap: 8,
    },
    costBullet: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
    },
    costText: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: 8,
    },
    confirmIcon: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    // ⚠️ POINT 7'S OWN COLOUR, NOT `system/Button.tsx`'s `primary` TONE.
    // Measured: the vanilla `.tasks-confirm-go` computed to `rgb(52, 199,
    // 147)` (`--forest`); the first port of this button, drawn through
    // `Button`'s `tone="primary"`, rendered `rgb(139, 155, 255)` — that tone
    // is `tokens.accent`, the product's generic call-to-action blue, which
    // `.tasks-confirm-go` has never been. `resources/css/app-drawer.css:
    // 4795-4816` is explicit that this dialog's own green is not a reuse of
    // any other button's colour ("THE DEFAULT IS THE PRODUCT'S GREEN, NOT
    // BRICK" — its own words), so it is painted here, directly from
    // `useTokens()`, rather than through a fourth `Button` tone that would
    // exist nowhere else in the product either. `danger` already matched
    // (`Button`'s own `danger` tone is `tokens.brick`); it is restated here
    // too so both tones are painted by the same mechanism side by side.
    confirmGo: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    // Background AND border share one token, exactly as the CSS contract
    // states — a border drawn in the SAME colour as the background it sits
    // on reads identically to no border at all, which is what a transparent
    // one (`system/Button.tsx`'s own choice) already painted; stated here as
    // its own colour anyway, to match the contract this dialog is measured
    // against rather than to change what it looks like.
    confirmForest: {
      backgroundColor: tokens.forest,
      borderColor: tokens.forest,
    },
    confirmBrick: {
      backgroundColor: tokens.brick,
      borderColor: tokens.brick,
    },
    // `:hover { filter: brightness(.92) }` — `filter` is refused in Tier A
    // (`MineTimelineBar.tsx`'s own note: "`filter` has no native equivalent
    // at all"). `*-ink`, the one-shade-in token each colour already defines,
    // stands in for it — the same swap `system/Button.tsx`'s own
    // `dangerHovered` already makes for the identical CSS rule.
    confirmForestHovered: {
      backgroundColor: tokens['forest-ink'],
      borderColor: tokens['forest-ink'],
    },
    confirmBrickHovered: {
      backgroundColor: tokens['brick-ink'],
      borderColor: tokens['brick-ink'],
    },
    // `.tasks-confirm-go:disabled { opacity: .55 }` — the CSS contract's own
    // number, distinct from `system/Button.tsx`'s generic `.5`.
    confirmGoDisabled: {
      opacity: 0.55,
    },
    confirmGoText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens['on-accent'],
    },
  });

  const id = (suffix: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${suffix}`);

  // ⚠️ THE JOIN, POINT 3 — `confirm-dialog.js:169`'s own `small.join(' ')`.
  // `props.body` arrives already filtered to non-empty lines (`lines()`, in
  // the host), so an empty array here means "nothing was given", not "a
  // blank line was given" — the paragraph is left out entirely rather than
  // drawn empty.
  const bodyText = props.body.join(' ');

  return (
    <View style={styles.dialog} testID={props.testID}>
      <View style={styles.head}>
        <Text
          id={props.titleId}
          role="heading"
          aria-level={2}
          style={styles.title}
          testID={id('title')}
        >
          {props.title}
        </Text>

        {/* Point 9: the ✕ answers exactly like Cancel — "no", not "abandoned". */}
        <Pressable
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

      {/* Point 3: one paragraph, hidden when there is nothing to say. */}
      {bodyText !== '' && (
        <Text style={styles.note} testID={id('body')}>
          {bodyText}
        </Text>
      )}

      {/* Point 4: its own paragraph, hidden when absent. */}
      {props.question !== null && (
        <Text style={styles.question} testID={id('question')}>
          {props.question}
        </Text>
      )}

      {/* Point 5: one item per cost, always as plain text. */}
      {props.costs.length > 0 && (
        <View style={styles.costs} role="list" testID={id('costs')}>
          {props.costs.map((cost, index) => (
            <View key={index} role="listitem" style={styles.costRow}>
              <Text aria-hidden style={styles.costBullet}>
                •
              </Text>
              <Text style={styles.costText}>{cost}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.foot}>
        <Button
          label={props.cancelLabel}
          tone="ghost"
          onPress={props.onCancel}
          disabled={props.busy}
          testID={id('cancel')}
        />

        {props.otherLabel !== undefined && (
          <Button
            label={props.otherLabel}
            tone="ghost"
            onPress={() => props.onOther?.()}
            disabled={props.busy}
            testID={id('other')}
          />
        )}

        {/*
         * Point 7: `danger` picks brick over forest — not `system/Button.tsx`,
         * see the styles above for why this dialog paints its own confirm
         * button rather than going through that component's `tone` prop.
         */}
        <Pressable
          onPress={props.onConfirm}
          disabled={props.busy}
          accessibilityLabel={props.confirmLabel}
          style={(state) => [
            styles.confirmGo,
            props.danger ? styles.confirmBrick : styles.confirmForest,
            state.hovered && (props.danger ? styles.confirmBrickHovered : styles.confirmForestHovered),
            props.busy && styles.confirmGoDisabled,
          ]}
          testID={id('confirm')}
        >
          {/* Point 6: never a node left over from the question before this one. */}
          {props.icon !== null && <View style={styles.confirmIcon}>{props.icon}</View>}
          <Text style={styles.confirmGoText}>{props.confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
