/**
 * "From template" beside New note (D3 of dev-docs/2026-10-02-notes-bigger-items.md):
 * a button, and under it the workspace's templates — pick one to start a note
 * from it; rename or delete where the reader may manage it. Tier A — props and
 * callbacks only; the host lists (web: online, desktop: the synced table) and
 * creates through its ordinary note create.
 *
 * ⚠️ THE LIST OPENS IN FLOW, NOT AS A POPUP: the list column scrolls, and a
 * scroll box clips an absolute menu. `NotesView` gives the control a row of
 * its own; the list stretches across it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';
import { Button } from '../system/Button';

export interface NoteTemplateItem {
  /** The host's own id for it (desktop: `tenant:id`). */
  key: string;
  name: string;
  canManage: boolean;
}

export interface NoteTemplatesProps {
  /** Null while the host is still reading them. */
  templates: NoteTemplateItem[] | null;
  labels: { open: string; empty: string; rename: string; delete: string; manage?: string };
  icon: (glyph: string) => React.ReactNode;
  /** The list was opened — a host that reads online asks now. */
  onOpen?: () => void;
  onUse: (key: string) => void;
  onRename: (key: string) => void;
  onDelete: (key: string) => void;
  /** "Manage templates…" at the foot of the list; absent, no such item. */
  onManage?: () => void;
  testID?: string;
}

export function NoteTemplates(props: NoteTemplatesProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = React.useState(false);
  const id = props.testID ?? 'note-templates';
  const text = { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens.ink };
  const styles = StyleSheet.create({
    list: { alignSelf: 'stretch', minWidth: 0, gap: 2, paddingTop: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8 },
    use: { flex: 1, minWidth: 0, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 },
    hovered: { backgroundColor: tokens['accent-tint'] },
    name: text,
    tool: { paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8 },
    glyph: { ...text, fontSize: 13, color: tokens['ink-soft'] },
    link: { ...text, color: tokens.accent },
    empty: { ...text, fontSize: 13, color: tokens.muted, paddingHorizontal: 10 },
  });

  const toggle = (): void => {
    if (!open) props.onOpen?.();
    setOpen(!open);
  };
  const use = (key: string): void => {
    setOpen(false);
    props.onUse(key);
  };

  return (
    <>
      <Button
        label={props.labels.open}
        tone="ghost"
        size="sm"
        icon={props.icon('fas fa-copy')}
        onPress={toggle}
        testID={`${id}-open`}
      />
      {open && (
        <View style={styles.list} role="list" testID={`${id}-list`}>
          {props.templates !== null && props.templates.length === 0 && (
            <Text style={styles.empty} testID={`${id}-empty`}>{props.labels.empty}</Text>
          )}
          {props.templates?.map(one => (
            <View key={one.key} style={styles.row} role="listitem">
              <Pressable role="button" onPress={() => use(one.key)} style={({ hovered }) => [styles.use, hovered && styles.hovered]} testID={`${id}-use-${one.key}`}>
                <Text style={styles.name} numberOfLines={1}>{one.name}</Text>
              </Pressable>
              {one.canManage && (
                <>
                  <Pressable role="button" accessibilityLabel={props.labels.rename} dataSet={{ tip: props.labels.rename }} onPress={() => props.onRename(one.key)}
                    style={({ hovered }) => [styles.tool, hovered && styles.hovered]} testID={`${id}-rename-${one.key}`}>
                    <Text style={styles.glyph}>{props.icon('fas fa-pen')}</Text>
                  </Pressable>
                  <Pressable role="button" accessibilityLabel={props.labels.delete} dataSet={{ tip: props.labels.delete }} onPress={() => props.onDelete(one.key)}
                    style={({ hovered }) => [styles.tool, hovered && styles.hovered]} testID={`${id}-delete-${one.key}`}>
                    <Text style={styles.glyph}>{props.icon('fas fa-trash')}</Text>
                  </Pressable>
                </>
              )}
            </View>
          ))}
          {props.onManage !== undefined && (
            <Pressable role="button" onPress={props.onManage} style={({ hovered }) => [styles.use, hovered && styles.hovered]} testID={`${id}-manage`}>
              <Text style={styles.link}>{props.labels.manage}</Text>
            </Pressable>
          )}
        </View>
      )}
    </>
  );
}
