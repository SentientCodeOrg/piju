/**
 * The uncontrolled name boxes' draft, kept from `onChangeText` rather than read
 * back off the node — a native `TextInput` ref has no `.value`, so reading it
 * lost every rename on the phone. An emptied name is put back by remounting
 * the box (`key={resetKey(id)}`), `ChoiceEditor`'s own `resetKey` idiom, since
 * `defaultValue` seeds a box only once.
 */

import { useRef, useState } from 'react';

export function useNameDrafts(): {
  track: (id: number) => (text: string) => void;
  commit: (id: number, was: string, onChanged: (said: string) => void) => void;
  resetKey: (id: number) => number;
} {
  const drafts = useRef(new Map<number, string>());
  const [resets, setResets] = useState<Record<number, number>>({});

  return {
    track: (id) => (text) => {
      drafts.current.set(id, text);
    },
    commit: (id, was, onChanged) => {
      const draft = drafts.current.get(id);

      drafts.current.delete(id);

      if (draft === undefined) return;

      const said = draft.trim();

      if (said === '') {
        if (draft !== was) setResets((r) => ({ ...r, [id]: (r[id] ?? 0) + 1 }));

        return;
      }

      if (said !== was) onChanged(said);
    },
    resetKey: (id) => resets[id] ?? 0,
  };
}
