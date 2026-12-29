/**
 * A note's History (D2 of dev-docs/2026-10-02-notes-bigger-items.md): the
 * list of earlier versions, the selected one drawn by the host's own read
 * renderer (`readBody`), and Restore. Tier A — props and callbacks only; the
 * host fetches (online-only, never synced) and restores.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';
import { Button } from '../system/Button';

export interface NoteHistoryVersion {
  id: number;
  written_by_name: string | null;
  written_at: string;
  preview: string;
}

export interface NoteHistoryProps {
  /** Null while the list loads. */
  versions: NoteHistoryVersion[] | null;
  selectedId: number | null;
  /** The selected version's body, already rendered by the host; null while it loads. */
  selected: React.ReactNode | null;
  canRestore: boolean;
  busy: boolean;
  labels: { title: string; empty: string; restore: string; close: string };
  onSelect: (id: number) => void;
  onRestore: (id: number) => void;
  onClose: () => void;
  testID?: string;
}

export interface NoteHistoryPort<Shown> {
  list: (noteId: number) => Promise<NoteHistoryVersion[]>;
  /** One version, in whatever the host's read renderer takes (web: HTML, desktop: Markdown). */
  show: (noteId: number, versionId: number) => Promise<Shown>;
  /** True when the note now holds that version; the host reloads its editor. */
  restore: (noteId: number, versionId: number) => Promise<boolean>;
}

/**
 * The History panel's state for one host: which note is open, the list, the
 * selected version and the restore in flight. Transport stays in `port`.
 */
export function useNoteHistory<Shown>(port: NoteHistoryPort<Shown>) {
  const [noteId, setNoteId] = React.useState<number | null>(null);
  const [versions, setVersions] = React.useState<NoteHistoryVersion[] | null>(null);
  const [selected, setSelected] = React.useState<{ id: number; shown: Shown | null } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const live = React.useRef(0);

  const close = React.useCallback(() => {
    live.current++;
    setNoteId(null);
    setVersions(null);
    setSelected(null);
    setBusy(false);
  }, []);

  const open = React.useCallback((id: number) => {
    const turn = ++live.current;
    setNoteId(id);
    setVersions(null);
    setSelected(null);
    port.list(id).then(rows => { if (live.current === turn) setVersions(rows); }, () => { if (live.current === turn) setVersions([]); });
  }, [port]);

  const select = React.useCallback((versionId: number) => {
    if (noteId === null) return;
    const turn = live.current;
    setSelected({ id: versionId, shown: null });
    port.show(noteId, versionId).then(shown => {
      if (live.current === turn) setSelected(now => (now?.id === versionId ? { id: versionId, shown } : now));
    }, () => undefined);
  }, [port, noteId]);

  const restore = React.useCallback((versionId: number) => {
    if (noteId === null) return;
    setBusy(true);
    port.restore(noteId, versionId).then(ok => (ok ? close() : setBusy(false)), () => setBusy(false));
  }, [port, noteId, close]);

  return { noteId, versions, selected, busy, open, close, select, restore };
}

export function NoteHistory(props: NoteHistoryProps): React.ReactElement {
  const tokens = useTokens();
  const id = props.testID ?? 'note-history';
  const text = { fontFamily: tokens['font-sans'], lineHeight: 20, color: tokens.ink };
  const styles = StyleSheet.create({
    root: { minWidth: 0, gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: tokens.line },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { ...text, fontSize: 17, lineHeight: 24, fontWeight: 700 },
    row: { gap: 2, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
    rowOn: { backgroundColor: tokens['accent-tint'] },
    when: { ...text, fontSize: 13, fontWeight: 600 },
    preview: { ...text, fontSize: 13, color: tokens['ink-soft'] },
    empty: { ...text, fontSize: 13, color: tokens.muted },
    body: { borderTopWidth: 1, borderTopColor: tokens.line, paddingTop: 12, gap: 12 },
  });

  return (
    <View style={styles.root} testID={id}>
      <View style={styles.head}>
        <Text style={styles.title}>{props.labels.title}</Text>
        <Button label={props.labels.close} tone="ghost" onPress={props.onClose} testID={`${id}-close`} />
      </View>

      {props.versions !== null && props.versions.length === 0 && (
        <Text style={styles.empty} testID={`${id}-empty`}>{props.labels.empty}</Text>
      )}

      {props.versions?.map(version => (
        <Pressable
          key={version.id}
          role="button"
          accessibilityState={{ selected: version.id === props.selectedId }}
          onPress={() => props.onSelect(version.id)}
          style={[styles.row, version.id === props.selectedId && styles.rowOn]}
          testID={`${id}-row-${version.id}`}
        >
          <Text style={styles.when}>
            {version.written_at}{version.written_by_name ? ` · ${version.written_by_name}` : ''}
          </Text>
          <Text style={styles.preview} numberOfLines={2}>{version.preview}</Text>
        </Pressable>
      ))}

      {props.selectedId !== null && (
        <View style={styles.body} testID={`${id}-selected`}>
          {props.canRestore && (
            <Button
              label={props.labels.restore}
              disabled={props.busy || props.selected === null}
              onPress={() => props.selectedId !== null && props.onRestore(props.selectedId)}
              testID={`${id}-restore`}
            />
          )}
          {props.selected}
        </View>
      )}
    </View>
  );
}
