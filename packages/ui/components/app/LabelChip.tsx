/**
 * One label, wherever labels appear — the Tier A twin of
 * `resources/views/app/partials/label-chip.blade.php`'s `.tasks-label`.
 *
 * ⚠️ THE COLOUR ARRIVES ALREADY VALIDATED, AND THIS FILE DOES NOT RE-CHECK IT.
 * `label-chip.blade.php:14` re-runs `/^#[0-9a-fA-F]{6}$/` in the template
 * because rows predate `LabelRequest`'s regex; that check now lives in
 * `SearchScreen` (server-side), and a colour that fails it arrives here as
 * `null` — the same rule page 5 settled for `SpaceRow.color`
 * (`SpaceCard.tsx`: `const identityInk = space.color ?? tokens.accent;`).
 * A browser that re-validated a colour it was just handed pre-checked would be
 * a second copy of the same rule.
 *
 * ⚠️ FLAT COLOUR, NOT `color-mix()`. Blade's `--label-color-ink` computes
 * `color-mix(in srgb, var(--label-color) 62%, var(--ink))` so the chip's text
 * and border read a shade closer to ink than the raw label colour.
 * `@piju/ui`'s style guard has no CSS-function escape hatch (`packages/ui/
 * style.ts`'s `REFUSED` map has no route to a computed colour), and every
 * other Tier A component that took a validated hex on this port — `SpaceCard`
 * and `Mast`'s `identityInk` — used the flat value rather than reach for one.
 * Recorded here rather than silently treated as exact.
 *
 * ⚠️ TWO FALLBACKS, NOT ONE, MATCHING THE CSS EXACTLY. `.tasks-label`'s own
 * rule reads `color: var(--label-color-ink, var(--muted))` and `border: 1px
 * solid var(--label-color-ink, var(--line))` — the same custom property, but
 * two different fallbacks depending which declaration is asking. A label with
 * no usable colour therefore draws `muted` text on a `line` border, not the
 * same token twice.
 *
 * **Not in it**, and why: no `space_id`, no `count` (this chip names a label,
 * not a filter's tally); no removal ✕ — the drawer's own labels strip can
 * delete a label and is a different component for exactly that reason; no
 * `href` — `onPress` is enough for a chip that, at most, narrows a filter in
 * place. The tooltip is `label.name`, read straight off the shape rather than
 * taken as a separate prop, exactly as `label-chip.blade.php:22`'s own
 * `title="{{ $label->name }}"` does.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export interface LabelChipShape {
  id: number;
  name: string;
  /** Already validated (`/^#[0-9a-fA-F]{6}$/`) by the server, or `null`. Never re-checked here. */
  color: string | null;
}

export interface LabelChipProps {
  label: LabelChipShape;
  /** ⚠️ OPTIONAL. Search's chips are inert; the board's filter by that label. */
  onPress?: () => void;
  testID?: string;
}

export function LabelChip(props: LabelChipProps): React.ReactElement {
  const tokens = useTokens();
  const { label } = props;

  // `.tasks-label`'s own two fallbacks: text falls back to `muted`, the
  // border to `line` — see this file's own docblock.
  const textColor = label.color ?? tokens.muted;
  const borderColor = label.color ?? tokens.line;

  const styles = StyleSheet.create({
    // `.tasks-label` (app.css:8310): `padding: .1rem .42rem`, `border-radius:
    // 999px`, `background: var(--surface-2)`.
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: '100%',
      paddingVertical: 1.6,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      borderWidth: 1,
      borderColor,
      backgroundColor: tokens['surface-2'],
    },
    // `font-size: .68rem`, `font-weight: 700`, `letter-spacing: .01em` — the
    // body's own 1.5 line-height (`.tasks-label` sets none of its own),
    // 10.88 * 1.5 = 16.32.
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      letterSpacing: 0.1088,
      color: textColor,
      overflowWrap: 'anywhere',
    },
  });

  const content = (
    <Text style={styles.text} title={label.name}>
      {label.name}
    </Text>
  );

  if (props.onPress !== undefined) {
    return (
      <Pressable style={styles.chip} onPress={props.onPress} title={label.name} testID={props.testID}>
        {content}
      </Pressable>
    );
  }

  return (
    <View style={styles.chip} testID={props.testID}>
      {content}
    </View>
  );
}
