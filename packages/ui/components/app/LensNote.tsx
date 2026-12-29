/**
 * "You are looking at one workspace" — `app.partials.workspace-lens`
 * (`.tasks-org-lens-note`) as a component. Not a control: the workspace
 * picker lives in the rail now (`app.partials.rail-workspace`), and this is
 * the STATEMENT that stops a narrowed record reading as an unexplained short
 * list, with the one press — the clear link — that undoes what it names.
 *
 * ⚠️ USED BY THE CONTAINER, NOT BY `ActivityView`. `lensNote` is a closure
 * prop on the wire (`ActivityProps`) built once per page, but it is drawn as
 * a sibling of `ActivityView` rather than a branch inside it — see
 * `ActivityView.tsx`'s own docblock for why the masthead pieces (`chips`,
 * `filters`, `tabs`, `lensNote`) are typed there and drawn elsewhere. Any
 * later screen sharing this partial (the sub-plan names `/mine`, `/plan` and
 * others through page 13) imports this same file rather than growing its own
 * copy — the discipline `resources/js/ui/app/index.ts`'s own docblock already
 * asks of every leaf here.
 *
 * ⚠️ THE LEADING GLYPHS ARE NODES, NOT GLYPH STRINGS, because Tier A cannot
 * turn a Font Awesome class into a rendered icon itself — the container's
 * `icon(glyph)` does that, exactly as `StatsView`'s own `props.icon` calls do.
 * Two are taken (`icon`, `clearIcon`) rather than one shared node because
 * Blade draws two different glyphs (`fa-building`, `fa-xmark`) in two
 * different places, one of them inside the pressable link and tinted by it.
 *
 * ⚠️ THE WHOLE CLEAR LINK IS ONE `Pressable`, GLYPH INCLUDED, because
 * `.tasks-org-lens-clear` is a single `<a>` wrapping both the glyph and the
 * label in Blade — `ui/system/TextLink` has no slot for a leading node, so
 * building this directly (the same `Pressable role="link"` plus `Text` shape
 * `TextLink` itself uses) keeps the icon inside the link's own hit target
 * instead of beside it.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface LensNoteProps {
  text: string;
  clearLabel: string;
  icon: React.ReactNode;
  clearIcon: React.ReactNode;
  onClear: () => void;
  testID?: string;
}

export function LensNote(props: LensNoteProps): React.ReactElement {
  const tokens = useTokens();
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the clear link's own label
  // needs an underline the `Pressable`'s style callback cannot put on a
  // nested `Text` — see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered`
  // for the same fix.
  const [clearHovered, setClearHovered] = useState(false);

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 7,
      paddingTop: 12,
      marginBottom: 18,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      color: tokens.faint,
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
    },
    clear: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    clearGlyph: {
      fontFamily: tokens['font-sans'],
      color: tokens.accent,
    },
    clearText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 600,
      color: tokens.accent,
    },
    // `.tasks-org-lens-clear:hover { color: var(--accent); text-decoration: underline; }`
    // (`app.css:24375`) — the colour is already this chip's resting `accent`;
    // only the underline is new.
    clearTextHovered: {
      textDecorationLine: 'underline',
    },
  });

  return (
    <View style={styles.row} testID={props.testID ?? 'lens-note'}>
      <Text style={styles.glyph}>{props.icon}</Text>
      <Text style={styles.text}>{props.text}</Text>

      <Pressable
        role="link"
        onPress={props.onClear}
        accessibilityLabel={props.clearLabel}
        onHoverIn={() => setClearHovered(true)}
        onHoverOut={() => setClearHovered(false)}
        testID="lens-note-clear"
      >
        <View style={styles.clear}>
          <Text style={styles.clearGlyph}>{props.clearIcon}</Text>
          <Text style={clearHovered ? [styles.clearText, styles.clearTextHovered] : styles.clearText}>
            {props.clearLabel}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
