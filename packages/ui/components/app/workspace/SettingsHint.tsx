/**
 * A paragraph of help under a heading or a field — `.tasks-settings-hint`,
 * drawn dozens of times across the seven workspace screens (every
 * `<p class="tasks-settings-hint">` in `general.blade.php`, `people.blade.php`,
 * `new.blade.php`, `payments.blade.php`, `partials/waiver.blade.php`, and the
 * three `settings/partials/*-body.blade.php` files).
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `useTokens()` only.
 *
 * ⚠️ ITS OWN FILE, NOT `ui/system/Hint.tsx`'s `Hint` — see
 * `SettingsHeading.tsx`'s own note on why the workspace vocabulary is
 * self-contained rather than reaching into `ui/system/`. This one also
 * carries the `.tasks-shell--page .tasks-settings-hint` max-width, which
 * `/system`'s `Hint` has no reason to know about.
 *
 * ⚠️ `--tight` IS NOT HERE. `grep -rn "tasks-settings-hint--tight"
 * resources/views/` finds it only on `space-access.blade.php` and
 * `space-settings-body.blade.php` — neither of them one of these seven
 * screens — so the modifier is left out rather than built for nothing to
 * call, per the batch's own "build only what is named" rule.
 *
 * ⚠️ `children` MAY BE A STRING OR A NODE — both are legal inside `@piju/ui`'s
 * `Text`, so a caller needing a link inside the sentence
 * (`new.blade.php:283`'s "choose a different default" hint,
 * `waiver.blade.php:114`'s "go apply" hint) passes a nested `Text onPress`
 * as a child rather than this component trying to parse a string for one.
 */

import React from 'react';
import { StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface SettingsHintProps {
  children: React.ReactNode;
  testID?: string;
}

export function SettingsHint(props: SettingsHintProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    hint: {
      fontFamily: tokens['font-sans'],
      // `.tasks-settings-hint { font-size: .8rem; margin: .15rem 0 .1rem; max-width: 62ch; }`.
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.muted,
      marginTop: 2.4,
      marginBottom: 1.6,
      maxWidth: '62ch',
    },
  });

  return (
    <Text style={styles.hint} testID={props.testID}>
      {props.children}
    </Text>
  );
}
