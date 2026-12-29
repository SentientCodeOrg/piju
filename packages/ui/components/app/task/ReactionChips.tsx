/**
 * The chip tray under a comment — one pill per emoji already reacted with.
 * Split out of `CommentThread.tsx`'s own chip tray (same reasons as that
 * file's own `ReactionPicker.tsx` split: independently testable without a
 * whole comment row around it, and reusable by a caller that wants only the
 * pills — the mobile task drawer draws no quick row and no hover controls,
 * only this).
 *
 * ⚠️ TIER A. `@piju/ui` only — no DOM, no `expo-*`, every colour a token.
 *
 * ⚠️ `title` ARRIVES PRE-COMPOSED, NEVER RAW `who`/`more`. Tier A has no
 * `t()`/`trans_choice()` route (`CommentThread.tsx`'s own docblock), so
 * whoever builds a `ReactionChipItem[]` composes the sentence first —
 * `resources/js/web/app/task/TaskSurface.tsx`'s `reactionTitle()` on the web,
 * the phone's `TaskComments.tsx` the same way, from `comment_reacted_by`/
 * `comment_reacted_and_more`. `null` means no reactor's name resolved; this
 * file falls back to a bare "emoji count" accessible name, same as the
 * pre-split tray did.
 *
 * ⚠️ A PLAIN `View`, NOT A DISABLED `Pressable`, WHEN `canReact` IS FALSE —
 * `CommentThread.tsx`'s own note: a disabled `Pressable` drops out of the tab
 * order, where a reader who cannot react should still hear who did.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';
import { useTokens } from '@piju/ui/tokens';

export interface ReactionChipItem {
  emoji: string;
  /** The true total, drawn on the chip. */
  count: number;
  /** Whether the reader is one of them. */
  mine: boolean;
  /** Pre-composed accessible name, or null when nobody's name resolved. */
  title: string | null;
}

export interface ReactionChipsProps {
  reactions: ReactionChipItem[];
  /** False (or the viewer may not react at all): every pill is a plain, non-interactive view. */
  canReact: boolean;
  onToggle: (emoji: string, mine: boolean) => void;
  testID?: string;
}

export function ReactionChips(props: ReactionChipsProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    reaction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 2.4,
      paddingHorizontal: 7.2,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    reactionMine: {
      borderColor: tokens['accent-deep'],
      backgroundColor: tokens['accent-tint'],
    },
    reactionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens['ink-soft'],
    },
  });

  return (
    <>
      {props.reactions.map((reaction) => {
        const accessibleLabel = reaction.title ?? `${reaction.emoji} ${reaction.count}`;
        const pillTestID = props.testID !== undefined ? `${props.testID}-reaction-${reaction.emoji}` : undefined;
        const pillText = (
          <Text style={styles.reactionText}>
            {reaction.emoji} {reaction.count}
          </Text>
        );

        if (!props.canReact) {
          return (
            <View
              key={reaction.emoji}
              accessibilityLabel={accessibleLabel}
              style={[styles.reaction, reaction.mine && styles.reactionMine]}
              testID={pillTestID}
            >
              {pillText}
            </View>
          );
        }

        return (
          <Pressable
            key={reaction.emoji}
            role="button"
            accessibilityState={{ selected: reaction.mine }}
            accessibilityLabel={accessibleLabel}
            title={reaction.title ?? undefined}
            onPress={() => props.onToggle(reaction.emoji, reaction.mine)}
            style={[styles.reaction, reaction.mine && styles.reactionMine]}
            testID={pillTestID}
          >
            {pillText}
          </Pressable>
        );
      })}
    </>
  );
}
