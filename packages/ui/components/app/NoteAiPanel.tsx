/**
 * AI on a note (D6 of dev-docs/2026-10-02-notes-bigger-items.md): the
 * proposal panel drawn above the pane, History's place. Tier A — props and
 * callbacks; the host asks the server and owns Insert / Replace / Copy, each
 * an act the reader presses. Nothing here writes.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';
import { Button } from '../system/Button';
import type { NotePaneAi } from './NotePane';

export type NoteAiKind = 'summary' | 'rewrite';

export interface NoteAiAnswer {
  text: string;
  /** The body the answer was made from: what Insert / Replace send as `base`. */
  base: string;
}

export interface NoteAiPort {
  /** Rejects with an Error whose message is the server's sentence. */
  ask: (noteId: number, kind: NoteAiKind, mode?: string) => Promise<NoteAiAnswer>;
}

export interface NoteAiState {
  noteId: number;
  kind: NoteAiKind;
  mode?: string;
  answer: NoteAiAnswer | null;
  error: string | null;
}

/** One proposal at a time per host; a later answer for a closed or replaced ask is dropped. */
export function useNoteAi(port: NoteAiPort) {
  const [state, setState] = React.useState<NoteAiState | null>(null);
  const [busy, setBusy] = React.useState(false);
  const live = React.useRef(0);

  const close = React.useCallback(() => {
    live.current++;
    setState(null);
    setBusy(false);
  }, []);

  const start = React.useCallback((noteId: number, kind: NoteAiKind, mode?: string) => {
    const turn = ++live.current;
    setBusy(false);
    setState({ noteId, kind, mode, answer: null, error: null });
    port.ask(noteId, kind, mode).then(
      answer => { if (live.current === turn) setState(now => (now === null ? now : { ...now, answer })); },
      (error: unknown) => {
        if (live.current === turn) setState(now => (now === null ? now : { ...now, error: error instanceof Error ? error.message : String(error) }));
      },
    );
  }, [port]);

  /** Runs one of the host's acts; closes on success. */
  const act = React.useCallback((run: (state: NoteAiState & { answer: NoteAiAnswer }) => Promise<boolean>) => {
    if (state === null || state.answer === null) return;
    setBusy(true);
    run(state as NoteAiState & { answer: NoteAiAnswer }).then(ok => (ok ? close() : setBusy(false)), () => setBusy(false));
  }, [state, close]);

  return { state, busy, start, close, act };
}

export interface NoteAiPanelProps {
  title: string;
  state: NoteAiState;
  busy: boolean;
  /** Shown while the answer is on its way. */
  working: string;
  /** The buttons under an answer, in order — the host leaves out what the reader may not do. */
  actions: Array<{ label: string; onPress: () => void; tone?: 'ghost' }>;
  closeLabel: string;
  onClose: () => void;
  testID?: string;
}

export function NoteAiPanel(props: NoteAiPanelProps): React.ReactElement {
  const tokens = useTokens();
  const id = props.testID ?? 'note-ai';
  const text = { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens.ink };
  const styles = StyleSheet.create({
    root: { minWidth: 0, gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: tokens.line },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { ...text, fontSize: 17, lineHeight: 24, fontWeight: 700 },
    // RNW's Text is already pre-wrap, and native keeps newlines: no whiteSpace (style.ts refuses it).
    answer: text,
    muted: { ...text, fontSize: 13, lineHeight: 19.5, color: tokens.muted },
    bad: { ...text, fontSize: 13, lineHeight: 19.5, color: tokens['brick-ink'] },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  });
  const { answer, error } = props.state;

  return (
    <View style={styles.root} testID={id}>
      <View style={styles.head}>
        <Text style={styles.title}>{props.title}</Text>
        <Button label={props.closeLabel} tone="ghost" onPress={props.onClose} testID={`${id}-close`} />
      </View>

      {answer === null && error === null && <Text style={styles.muted} testID={`${id}-working`}>{props.working}</Text>}
      {error !== null && <Text style={styles.bad} testID={`${id}-error`}>{error}</Text>}
      {answer !== null && (
        <>
          <Text style={styles.answer} testID={`${id}-text`}>{answer.text}</Text>
          <View style={styles.actions}>
            {props.actions.map((one, index) => (
              <Button key={one.label} label={one.label} tone={one.tone} disabled={props.busy} onPress={one.onPress} testID={`${id}-action-${index}`} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

/** `RephraseModes::all()`, in its order; the label key is `rephrase_<mode>`. */
export const REPHRASE_MODES = ['improve', 'shorten', 'grammar', 'warmer', 'urgent', 'formal', 'simpler'] as const;

/**
 * The pane's ✨ menu for one note, or undefined when nothing may be offered:
 * Summarise with the notes switch (any reader), Rewrite with it and edit
 * rights, Make tasks only with BOTH switches — it sends the body too.
 */
export function noteAiMenu(
  on: { notes: boolean; tasks: boolean } | undefined,
  canWrite: boolean,
  words: (key: string) => string,
  acts: { summarise: () => void; rewrite: (mode: string) => void; makeTasks: () => void },
): NotePaneAi | undefined {
  if (on === undefined || !on.notes) return undefined;

  return {
    label: words('note_ai_menu'),
    summarise: { label: words('note_ai_summarise'), onPress: acts.summarise },
    rewrite: canWrite ? { label: words('note_ai_rewrite'), modes: REPHRASE_MODES.map(key => ({ key, label: words(`rephrase_${key}`) })), onPick: acts.rewrite } : undefined,
    makeTasks: on.tasks ? { label: words('note_ai_make_tasks'), onPress: acts.makeTasks } : undefined,
  };
}
