/**
 * A section title with a trailing hairline — `.tasks-team-heading`, the
 * heading every one of the seven workspace screens draws between blocks
 * (`general.blade.php:65,184,300,377,401,500,526`, `people.blade.php:52,175,
 * 243`, `new.blade.php:72,118,138,224`, `payments.blade.php:37`,
 * `partials/waiver.blade.php:28`, `settings/partials/{ai,reminders,
 * teams}-body.blade.php`).
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `useTokens()` only.
 *
 * ⚠️ ITS OWN FILE, NOT `ui/system/Hint.tsx`'s `Heading` — which draws this
 * exact rule (`CardTitle.tsx`'s own docblock says so) but for `/system`'s
 * tables. Batches 14h–14j import only from this directory, per the plan's
 * own split; keeping the workspace vocabulary self-contained here is what
 * makes that true without a cross-domain import.
 *
 * ⚠️ `icon` IS A NODE, NOT A NAME. Tier A does not know Font Awesome — the
 * web container passes the same `<i className="fas fa-…" />` the Blade
 * heading carried; native passes nothing. See `ui/system/Notice.tsx`'s
 * identical split.
 *
 * ⚠️ `anchor` RESTORES THE `id` (work surfaces page 14 fix batch — the
 * settings-dialog search hit that used to land on `/workspace` and scroll to
 * a section, before `8cb4aeb` deleted the vanilla modal that assembled
 * `hit.page + '#' + hit.anchor` and this file's own docblock, in the same
 * commit, recorded "no id" as the decision). It is handed straight to
 * `@piju/ui`'s `Text` as `id` — that package's own name for the prop, not
 * `nativeID`; `packages/ui/primitives.tsx`'s `Text`/`View` are narrow
 * wrappers that destructure a fixed prop list rather than a bare re-export of
 * react-native-web, and `id` (not `nativeID`) is the one on that list,
 * already relied on elsewhere in this tier (`ui/settings/FocusView.tsx`'s
 * `<Ring id="focus-run">`, `ui/app/spaceSettings/*.tsx`, `ui/app/home/
 * TabStrip.tsx`). react-native-web forwards it to the element it renders for
 * `role="heading"` + `aria-level={2}` below, which is a real `<h2>` — the
 * same tag the Blade heading it replaces carried the id on. This is `@piju/
 * ui`'s own DOM-id primitive, not `document`, so `TierAStaysPortableTest`
 * has nothing to say about it.
 *
 * ⚠️ NOT THE SAME DECISION `ProfileView.tsx`'S `highlight` MADE, AND NOT
 * REVISITED HERE. That file is the account tabs' settings dialog (a
 * different page, out of this batch's scope) and tones a block instead of
 * scrolling to one — left exactly as it is.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface SettingsHeadingProps {
  label: string;
  /** A Font Awesome node from the web container. Native passes nothing. */
  icon?: React.ReactNode;
  /**
   * The Blade heading's own `id` (`general.blade.php:65,184,300,377,401,500,
   * 526` and its siblings across the other six screens) — becomes a real DOM
   * `id` on the `<h2>` this heading renders. Optional: a heading nobody has
   * named an anchor for yet renders none, exactly as before.
   */
  anchor?: string;
  testID?: string;
}

export function SettingsHeading(props: SettingsHeadingProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      // `.tasks-team-heading { margin: 1.9rem 0 .8rem; }`.
      marginTop: 30.4,
      marginBottom: 12.8,
    },
    label: {
      fontFamily: tokens['font-sans'],
      // `.tasks-team-heading { font-size: .7rem; font-weight: 800; letter-spacing: .1em; }`.
      fontSize: 11.2,
      lineHeight: 16,
      fontWeight: 800,
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    rule: {
      flexGrow: 1,
      flexShrink: 1,
      height: 1,
      backgroundColor: tokens.line,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.icon}
      <Text style={styles.label} role="heading" aria-level={2} id={props.anchor}>
        {props.label}
      </Text>
      <View style={styles.rule} />
    </View>
  );
}
