/**
 * An inline, link-styled `Pressable` — a plain-text action inside a
 * paragraph or a table cell, where a full `Button` would be too heavy.
 *
 * ⚠️ TIER A. `role="link"` is what makes this announce and query as a link
 * rather than as a generic pressable — see `@piju/ui`'s `Pressable`
 * docblock for why `role` has to be said explicitly.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface TextLinkProps {
  label: string;
  onPress: () => void;
  muted?: boolean;
  testID?: string;
}

export function TextLink(props: TextLinkProps): React.ReactElement {
  const tokens = useTokens();
  const [hovered, setHovered] = useState(false);

  const styles = StyleSheet.create({
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      textDecorationLine: 'underline',
    },
    accent: {
      color: tokens.accent,
    },
    muted: {
      color: tokens.muted,
    },
    // ⚠️ HOVER — every plain `<a>` this component replaces (the audit table's
    // subject/newest/older links, the users/workspaces name links, …) sits
    // inside `.tasks-shell`, which only ever states `text-decoration: none`
    // for the link (`app.css:76-77`); no rule in this repository gives it a
    // colour of its own; on the page it actually darkened on hover only
    // because UIkit's OWN unthemed `a:hover{color:#0f6ecd}` showed through —
    // a vendor default, not a token this product chose. Restated instead as
    // this product's own established hover for an inline ACCENT link
    // (`a.tasks-stats-share:hover`, the auth host's `.foot a`/`.langs a`, all
    // `--accent-deep`), which is a real, deliberate rule elsewhere in this
    // same codebase rather than an invented one.
    //
    // ⚠️ AND THAT ARGUMENT IS FOR THE ACCENT CASE ONLY. `muted` (`NewView.tsx`'s
    // own "switching…" state) has no hover rule anywhere in this file's
    // evidence above — every citation is a link that reads `--accent`/
    // `--accent-deep` at rest, none of them the muted grey this variant
    // draws instead. Applying this hover to `muted` too would be inventing a
    // second rule with no Blade rule behind it, so it is gated to the accent
    // case at the call site, below.
    hovered: {
      color: tokens['accent-deep'],
    },
  });

  const muted = props.muted === true;

  return (
    <Pressable
      role="link"
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityLabel={props.label}
      testID={props.testID}
    >
      <Text style={[styles.text, muted ? styles.muted : styles.accent, !muted && hovered && styles.hovered]}>
        {props.label}
      </Text>
    </Pressable>
  );
}
