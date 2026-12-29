/**
 * M4's draft pair for a host whose box may join a live room (`NoteSheet`, `DescriptionEditorScreen`), P4 of
 * `dev-docs/2026-10-06-phone-live-editing-plan.md`. While bound the room stores the body; the host keeps only
 * what Node may lack: the last local `input`, over `base` — the last `stored` heard when that `input` came. A
 * later `stored` never moves it (the desktop's `onDraft(markdown, baseline.current)`). `acked` clears it.
 *
 * `sent` stays the relay's (M12): its receipt, not the host, says whether a dead page's draft is news.
 */
import { useRef, useState } from 'react';
import { SETTLE_WAIT } from './relay';

export interface RoomDraft { markdown: string; base: string }

export function useRoomDraft() {
  const [bound, setBound] = useState(false);
  const [draft, setDraft] = useState<RoomDraft | null>(null);
  /**
   * For callbacks that outlive a render (the receipt's `undelivered` comes after the unmount). `leaving`: the
   * host's own `leave()` is in flight, so the `room{bound:false}` it causes is not a room Node ended.
   */
  const now = useRef({ bound: false, leaving: false, draft: null as RoomDraft | null, waiting: [] as Array<() => void> });
  const hold = (next: RoomDraft | null): void => {
    now.current.draft = next;
    setDraft(next);
    if (next === null) now.current.waiting.splice(0).forEach((done) => done());
  };
  const bind = (on: boolean): void => {
    now.current.bound = on;
    setBound(on);
  };

  return {
    bound,
    draft,
    now,
    /** A local edit while bound. */
    typed: (markdown: string, base: string) => hold({ markdown, base }),
    acked: () => hold(null),
    /**
     * `room`: left, the draft is no longer the room's (the host acts on `keep`). ⚠️ NOT DURING OUR OWN `leave`: its
     * `room{bound:false}` comes before `left`, and a `left` that never comes leaves the draft to the receipt (M12).
     * The host takes it once a `left` answers.
     */
    room: (on: boolean) => {
      bind(on);
      if (!on && !now.current.leaving) hold(null);
    },
    /**
     * A page that came back is not bound until its own `room`; the draft stays for its first ticket (M11). Answers
     * it: the host's next classic save is based on the draft's own base, never on a later `stored`.
     */
    reseeded: (): RoomDraft | null => {
      bind(false);

      return now.current.draft;
    },
    /** The draft, once: the caller queues it as a based save (M11's keep, M12's undelivered). */
    take: (): RoomDraft | null => {
      const was = now.current.draft;

      hold(null);

      return was;
    },
    /** Node has every edit, or {@link SETTLE_WAIT} passed: M4's verbs that read the server copy go on. */
    settled: (): Promise<void> => (now.current.draft === null ? Promise.resolve() : new Promise((done) => {
      now.current.waiting.push(done);
      setTimeout(done, SETTLE_WAIT);
    })),
  };
}
