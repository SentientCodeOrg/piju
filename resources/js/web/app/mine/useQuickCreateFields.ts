/**
 * The quick-create popover's `+` menu on the web: what the chosen space offers
 * (the modal's own `GET /{space}/quick-add`, read when the `+` is first opened) and
 * the held files, assembled into the popover's `fields` prop.
 *
 * ⚠️ WHICH SPACE. The one the space chip names, else the host's default (the
 * chip list's first row), else the page's own space. `personal` is My tasks
 * before it exists — no vocabulary, as in the modal, and the answer is an empty
 * known list rather than a request that would make it.
 *
 * ⚠️ OFFLINE the Attachment entry is drawn and dead: a file needs the task's id
 * and a queued create has none. The modal has no offline path at all; this is
 * the same refusal, said before the press instead of after.
 */

import { useEffect, useState } from 'react';

import { flash } from '../../seams';
import { t } from '../../t';
import { read, upload } from '../../write';
import type { QuickCreateFields, QuickCreateSpace } from '../../../ui/app/mine/QuickCreatePopover';
import {
  NO_CHOICES,
  quickCreateChoicesFrom,
  quickCreateFieldsOf,
  quickCreateFieldWords,
  type QuickCreateChoices,
  type QuickCreateExtras,
  type QuickCreateHeldFile,
  type QuickCreateExtrasChange,
  heldFilesOf,
  useAssigneeInSpace,
} from './quickCreateExtras';

/** A space with no vocabulary to read (My tasks before it exists) — one object, so a memoised grid does not redraw for it. */
const KNOWN_EMPTY: QuickCreateChoices = { ...NO_CHOICES, known: true };

export type WebQuickCreateFields = QuickCreateFields & { onAddFiles: (files: File[]) => void };

/** `open` here means somebody opened the `+` — most popovers never do, and a request each would be waste. */
export function useQuickCreateChoices(open: boolean, spaceId: string | null, attempt = 0): QuickCreateChoices | null {
  const [answer, setAnswer] = useState<{ space: string; choices: QuickCreateChoices } | null>(null);
  const numeric = spaceId !== null && /^\d+$/.test(spaceId) ? spaceId : null;

  useEffect(() => {
    if (!open || numeric === null) return undefined;

    let alive = true;

    void read(`/${numeric}/quick-add`)
      // A refusal or a dead network is NOT "known and empty" (that clears a valid assignee): an error body carries no lists, so it stays unknown, and the next `+` press asks again.
      .then((result) => (result.kind === 'queued' ? NO_CHOICES : quickCreateChoicesFrom(result.body)))
      .then((choices) => {
        if (alive) setAnswer({ space: numeric, choices });
      });

    return () => {
      alive = false;
    };
  }, [open, numeric, attempt]);

  if (spaceId === null) return null;
  if (numeric === null) return KNOWN_EMPTY;

  return answer !== null && answer.space === numeric ? answer.choices : NO_CHOICES;
}

export function useQuickCreateFields(input: {
  open: boolean;
  /** The chip's pick, `null` for the host's default. */
  picked: string | null;
  /** The chip's list, or `null` where the page fixes the space. */
  spaces: readonly QuickCreateSpace[] | null;
  pageSpaceId: number | null;
  extras: QuickCreateExtras | undefined;
  onChange: QuickCreateExtrasChange;
}): WebQuickCreateFields | undefined {
  const space = input.picked ?? input.spaces?.[0]?.id ?? (input.pageSpaceId === null ? null : String(input.pageSpaceId));
  const [wanted, setWanted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const choices = useQuickCreateChoices(input.open && wanted, space, attempt);
  useAssigneeInSpace(choices, input.extras, input.onChange);
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);

  // Read again the next time a popover opens, never held across one.
  useEffect(() => {
    if (!input.open) setWanted(false);
  }, [input.open]);

  useEffect(() => {
    const on = (): void => setOnline(true);
    const off = (): void => setOnline(false);

    window.addEventListener('online', on);
    window.addEventListener('offline', off);

    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (!input.open || input.extras === undefined) return undefined;

  return {
    ...quickCreateFieldsOf({
      words: quickCreateFieldWords(t),
      choices,
      extras: input.extras,
      onChange: input.onChange,
      // The host (`QuickCreateAnchor`) owns the real `<input type="file">` and swaps this for its `click()`.
      onOpenFilePicker: () => undefined,
      onOpenMenu: () => {
        setWanted(true);
        if (choices === null || !choices.known) setAttempt((was) => was + 1);
      },
      attachDisabled: !online,
    }),
    onAddFiles: (files) => input.onChange((was) => ({ files: [...was.files, ...heldFilesOf(files)] })),
  };
}

/**
 * Post the held files to the task that now exists — the modal's `attachTo()`: one at a time
 * (each is a whole multipart body against a 25 MB limit), a refusal naming its file, and the task
 * never reported unsaved for it. A create with no id (queued offline) has nowhere to put them.
 */
export function attachHeldFiles(taskId: number | null, files: readonly QuickCreateHeldFile[]): void {
  const sendable = files.filter((held) => held.file !== undefined);

  if (sendable.length === 0) return;

  if (taskId === null) {
    flash(t('quick_add_files_none'), 'danger');

    return;
  }

  void sendable.reduce<Promise<void>>(
    (chain, held) =>
      chain.then(async () => {
        const form = new FormData();

        form.append('file', held.file as File);

        const result = await upload(`/items/${taskId}/attachments`, form);

        if (result.kind === 'refused') flash(`${held.name}: ${result.error !== null && result.error !== '' ? result.error : t('save_failed')}`, 'danger');
      }),
    Promise.resolve()
  );
}
