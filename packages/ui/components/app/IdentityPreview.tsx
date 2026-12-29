/**
 * The live identity tile: the board's face and its name, redrawn from
 * in-memory state on every keystroke and every swatch/glyph press. The React
 * twin of `.tasks-identity-preview` (`space-create-pop.blade.php`'s own
 * markup, shared byte-for-byte with `space-identity-pop.blade.php`'s) and of
 * `space-create.js`'s `paint()`.
 *
 * ⚠️ TIER A, AND ITS OWN FILE ON PURPOSE. `IdentityEditor.tsx` (page 4) shipped
 * with no preview tile at all and recorded the loss in its own docblock:
 * "restoring it is a product decision for the checkpoint." `/spaces`' create
 * dialog has no such option — the dialog's whole first block is a preview
 * with fields under it — so this file exists to build the tile once, kept
 * free of anything specific to *creating* a space, so `IdentityEditor` can
 * take it back later without this file changing shape.
 *
 * ⚠️ IT MIRRORS `App\Services\SpaceGlyph`'S PRECEDENCE, NOT THREE RAW COLUMNS.
 * `face` is the SAME `SpaceFace` shape `Mast.tsx` defines and `SpaceRow.face`
 * already carries on the wire (`kind: 'image' | 'emoji' | 'class'`, `class`
 * always present, `emoji`/`url` nullable) — this file does not re-derive the
 * precedence from `icon`/`emoji`/`color` fields; the CALLER does that (see
 * `SpaceCreate.tsx`, which has no server row to ask and computes the same
 * `{kind, class, emoji, url}` shape from its own local draft state before
 * handing it here). That keeps the precedence rule written in exactly the
 * two places the product already has it (the server's `SpaceGlyph::of()` and
 * this file), never a third.
 *
 * ⚠️ `DEFAULT_FACE_CLASS` IS `SpaceGlyph::DEFAULT_CLASS`, QUOTED, NOT GUESSED.
 * Both the service's own doc-comment and `space-create-pop.blade.php`'s
 * static markup (`<i class="fas fa-table-columns" id="tasks-create-preview-
 * icon">`) name the same literal string for "nothing chosen yet"; exported
 * here so a caller building a from-scratch `SpaceFace` (a create dialog,
 * which has no row to ask) does not have to re-guess it.
 */

import React from 'react';
import { Image, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { SpaceFace } from './Mast';

/** `App\Services\SpaceGlyph::DEFAULT_CLASS` — quoted, not guessed. See this file's own docblock. */
export const DEFAULT_FACE_CLASS = 'fas fa-table-columns';

const HEX = /^#[0-9a-fA-F]{6}$/;

export interface IdentityPreviewProps {
  /** What the tile's name line shows — the field's own in-progress value, not a saved one. Ignored when `nameField` is set. */
  name?: string;
  /**
   * Optional editable name control drawn where the name line normally sits
   * (create dialog). When set, `name` is not rendered as text.
   */
  nameField?: React.ReactNode;
  face: SpaceFace;
  /** The stored/staged hex, or null — falls back to the accent, exactly as `--identity-picked, var(--accent)` does. */
  color: string | null;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

/**
 * `#rrggbb` at a given alpha, as a CSS `rgba()` string — the one thing this
 * file needs from `color-mix()` that `StyleSheet.create`'s plain string
 * colours cannot express. Falls back to the accent tint when `hex` is not a
 * clean 6-digit value, matching `var(--identity-picked, var(--accent))`'s own
 * fallback (an unset custom property, not an invalid one — see this file's
 * own note on why an in-progress typed hex is treated as "not yet chosen").
 */
function tint(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function IdentityPreview(props: IdentityPreviewProps): React.ReactElement {
  const tokens = useTokens();
  const picked = props.color !== null && HEX.test(props.color) ? props.color : null;
  const tileColor = picked ?? tokens.accent;

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      paddingBlock: 11.2,
      paddingInline: 11.2,
      borderRadius: 10,
      backgroundColor: picked !== null ? tint(picked, 0.09) : tint(tokens.accent, 0.09),
    },
    tile: {
      flexShrink: 0,
      width: 33.6,
      height: 33.6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: tileColor,
      overflow: 'hidden',
    },
    image: {
      width: '100%',
      height: '100%',
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      color: tokens['on-accent'],
    },
    emoji: {
      fontFamily: tokens['font-sans'],
      fontSize: 18.4,
      lineHeight: 22,
      color: tokens['on-accent'],
    },
    name: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 14.72,
      lineHeight: 21,
      fontWeight: 700,
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.root} accessibilityLabel="" role="none" testID={props.testID ?? 'identity-preview'}>
      <View style={styles.tile} testID="identity-preview-tile">
        {props.face.kind === 'image' && props.face.url !== null ? (
          <Image source={{ uri: props.face.url }} style={styles.image} accessibilityLabel="" testID="identity-preview-image" />
        ) : props.face.kind === 'emoji' && props.face.emoji !== null ? (
          <Text style={styles.emoji} testID="identity-preview-emoji">
            {props.face.emoji}
          </Text>
        ) : (
          <Text style={styles.glyph} testID="identity-preview-icon">
            {props.icon(props.face.class)}
          </Text>
        )}
      </View>

      {props.nameField !== undefined ? (
        props.nameField
      ) : (
        <Text style={styles.name} numberOfLines={1} testID="identity-preview-name">
          {props.name ?? ''}
        </Text>
      )}
    </View>
  );
}
