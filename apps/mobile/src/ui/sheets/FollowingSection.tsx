/**
 * The top of the task's "Following · who can see it" panel (`AccessSheet.tsx`
 * hosts it above the access list): the reader's own follow as one switch row,
 * then the other followers with a ✕ each and "+ Follower". Every act is a
 * callback from the drawer — this draws, it writes nothing.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar } from '@piju/ui/components/app/Avatar';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

import { Glyph, ICON } from '../icons';
import { colour, space, text, themed } from '../theme';

export interface FollowingPanel {
  /** The reader's own follow; null hides the switch (a personal-only task). */
  on: boolean | null;
  onToggle: (next: boolean) => void;
  people: { id: number; name: string; initials: string }[];
  /** Cached local photo files by person id — never the bare bearer-only URL. */
  photos: Record<number, string | null>;
  /** Undefined where the reader may not edit. */
  onRemove?: (id: number) => void;
  /** Undefined where nobody is left to add, or the reader may not edit. */
  onAdd?: () => void;
}

export function FollowingSection({ following, locale, onAdd }: { following: FollowingPanel; locale: string; onAdd?: () => void }): React.ReactElement {
  const labels = taskDetailLabels(locale);

  return (
    <View testID="task-following-panel" style={styles.section}>
      {following.on === null ? null : (
        <Pressable
          testID="task-following-switch"
          accessibilityRole="switch"
          accessibilityLabel={labels.following}
          accessibilityState={{ checked: following.on }}
          onPress={() => following.onToggle(!following.on)}
          style={styles.row}
        >
          <Glyph name="follow" size={ICON.inline} color={colour.inkSoft} weight={following.on ? 'fill' : 'regular'} />
          <Text style={[text.body, styles.grow]}>{labels.following}</Text>
          <View style={[styles.track, following.on && styles.trackOn]}>
            <View style={[styles.knob, following.on && styles.knobOn]} />
          </View>
        </Pressable>
      )}

      {following.people.length > 0 || onAdd ? (
        <View style={styles.people}>
          <Text style={[text.small, styles.heading]}>{labels.followersLabel}</Text>
          {following.people.map((one) => (
            <View key={one.id} testID={`task-following-person-${one.id}`} style={styles.row}>
              <Avatar initials={one.initials} avatar={following.photos[one.id] ?? null} size={24} />
              <Text style={[text.body, styles.grow]} numberOfLines={1}>{one.name}</Text>
              {following.onRemove ? (
                <Pressable
                  testID={`task-following-person-${one.id}-remove`}
                  accessibilityRole="button"
                  accessibilityLabel={labels.peopleRemove(one.name)}
                  onPress={() => following.onRemove!(one.id)}
                  hitSlop={8}
                  style={styles.remove}
                >
                  <Glyph name="close" size={ICON.tiny} color={colour.faint} />
                </Pressable>
              ) : null}
            </View>
          ))}
          {onAdd ? (
            <Pressable testID="task-following-add" accessibilityRole="button" onPress={onAdd} style={styles.row}>
              <Glyph name="add" size={ICON.tiny} color={colour.faint} />
              <Text style={[text.body, { color: colour.inkSoft }]}>{labels.chipFollower}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = themed(() => ({
  section: { paddingHorizontal: space.lg, paddingBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  grow: { flex: 1 },
  people: { marginTop: space.sm },
  heading: { color: colour.muted },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  track: { width: 44, height: 26, borderRadius: 13, backgroundColor: colour.line, padding: 2, justifyContent: 'center' },
  trackOn: { backgroundColor: colour.accentDeep },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: colour.surface },
  knobOn: { alignSelf: 'flex-end' },
}));
