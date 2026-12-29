import React from 'react';
import { TextInput, View } from '@piju/ui';
import { useTokens } from '../../tokens';

export interface MineBoardComposerProps {
  value: string;
  placeholder: string;
  busy: boolean;
  focusToken?: number;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onClose: () => void;
  onPaste?: (event: ClipboardEvent) => void;
  /**
   * Which of the two drafts this is — `BoardHost.tsx`'s own `renderComposer`
   * (a board card) or its `sectionComposer` (a new section). Read only to
   * choose the root's own `data-*` hook, ADDED ROUND 3: `kind="task"` wears
   * `data-mine-composer`, the mark `offline-commands.js`'s `task.create`
   * entry now names — a card is exactly the write that command covers.
   * `kind="section"` wears nothing: planning a section is a different write
   * with no command of its own, and stays unmarked so it is swallowed
   * offline exactly as an unnamed control should be, rather than incorrectly
   * inheriting the card's own hold.
   */
  kind: 'task' | 'section';
  testID?: string;
}

/** Inline draft shared by a board card and its new-section column. */
export function MineBoardComposer(props: MineBoardComposerProps): React.ReactElement {
  const tokens = useTokens();
  return (
    <View
      style={{ padding: 12, borderRadius: 10, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.accent }}
      dataSet={props.kind === 'task' ? { mineComposer: '' } : undefined}
    >
      <TextInput
        key={props.focusToken}
        autoFocus
        defaultValue={props.value}
        editable={!props.busy}
        placeholder={props.placeholder}
        accessibilityLabel={props.placeholder}
        onChangeText={props.onChange}
        onSubmitEditing={() => props.value.trim() ? props.onSubmit(props.value.trim()) : props.onClose()}
        onKeyDown={(event) => { if (event.key === 'Escape' && !props.busy) props.onClose(); }}
        onBlur={() => { if (!props.value.trim() && !props.busy) props.onClose(); }}
        onPaste={props.onPaste}
        style={{ fontFamily: tokens['font-sans'], fontSize: 14, color: tokens.ink, minWidth: 0 }}
        testID={props.testID}
      />
    </View>
  );
}
