/**
 * Where the quick-create popover's space chip may file a task on the desktop —
 * quick add's own `loadBoards()` over the local store (the reader's My tasks
 * first, then every board they may write in), read when a popover opens.
 *
 * The id is `tenantId:spaceId` because a create names both (`task.create`
 * takes a `tenantId` and a `spaceId`). The personal board's workspace is the
 * one non-obvious mapping: `loadBoards()` answers the board without its
 * tenant, so it is looked up — the `preferred` workspace's row when several
 * workspaces hold that space id, the only row otherwise, and none (chip
 * hides that row) when it cannot be said. `PlanWithAi.tsx` reads it the same way.
 */

import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { storedPeople } from '@piju/core/store/store';
import { MAX_BYTES } from '@piju/core/wire/attachments';
import { systemRandomBytes } from '@piju/core/wire/batch';
import { localQuickAddPort } from '@piju/ui/components/app/quickAdd/localPort';
import type { QuickCreateFields, QuickCreateSpace } from '../../../../resources/js/ui/app/mine/QuickCreatePopover';
import { heldFilesOf, NO_CHOICES, quickCreateChoicesFrom, quickCreateFieldsOf, quickCreateFieldWords, useAssigneeInSpace, type QuickCreateChoices, type QuickCreateExtras, type QuickCreateExtrasChange, type QuickCreateHeldFile } from '../../../../resources/js/web/app/mine/quickCreateExtras';
import { flash } from '../chrome/FlashHost';
import { canHoldQuickCreateFiles, holdQuickCreateFiles } from '../chrome/quickAddPort';
import { t } from '../../../../resources/js/web/t';
import { desktopLocale } from '../screens/workLabels';
import type { DesktopCommand } from '../actions/commands';

export type DesktopQuickSpace = QuickCreateSpace & { spaceId: number; tenantId: number };

export const quickSpaceId = (tenantId: number, spaceId: number): string => `${tenantId}:${spaceId}`;

export async function loadQuickCreateSpaces(db: Db): Promise<DesktopQuickSpace[]> {
  const port = localQuickAddPort({ db, random: systemRandomBytes, openTask: () => {}, changed: () => {}, locale: desktopLocale, pageBoard: () => null });
  const data = await port.loadBoards();
  const personalId = data.personal.id === null ? null : Number(data.personal.id);
  const rows = personalId === null ? [] : await db.all<{ tenant_id: number }>('select tenant_id from spaces where id = ?', [personalId]);
  const tenant = rows.find((row) => Number(row.tenant_id) === Number(data.preferred)) ?? (rows.length === 1 ? rows[0] : null);
  const list: DesktopQuickSpace[] = [];

  if (personalId !== null && tenant) {
    list.push({ id: quickSpaceId(Number(tenant.tenant_id), personalId), name: String(data.personal.name), spaceId: personalId, tenantId: Number(tenant.tenant_id) });
  }

  for (const board of data.boards ?? []) {
    const spaceId = Number(board.id);
    const tenantId = Number(board.tenant_id);

    list.push({ id: quickSpaceId(tenantId, spaceId), name: String(board.name), workspace: board.workspace ? String(board.workspace) : null, spaceId, tenantId });
  }

  return list;
}

export function useQuickCreateSpaces(db: Db | undefined, enabled: boolean): DesktopQuickSpace[] {
  const [spaces, setSpaces] = useState<DesktopQuickSpace[]>([]);

  useEffect(() => {
    if (!enabled || !db) return undefined;

    let alive = true;

    loadQuickCreateSpaces(db).then((list) => { if (alive) setSpaces(list); }, () => { if (alive) setSpaces([]); });

    return () => { alive = false; };
  }, [db, enabled]);

  return spaces;
}

/** What a popover's create hands `onCreate` beyond the clock: the modal's own payload keys for the `+` menu's fields. */
export type QuickCreateFieldsPayload = { section_id?: number; assigned_to?: number; label_ids?: number[]; repeat?: { frequency: string; interval: number; weekdays?: string } };

export type QuickCreateClock = {
  time?: string;
  minutes?: number | null;
  description?: string | null;
  priority?: string | null;
  space?: { spaceId: number; tenantId: number } | null;
  fields?: QuickCreateFieldsPayload | null;
  /** The popover's held files, filed once the created task has a server id — `quickCreateAdmitted()`. */
  files?: QuickCreateHeldFile[];
};

/**
 * What a host's `quietCommand` needs to file a create's files: once admission has minted the task's client token, the
 * files wait under it in quick add's own hold (`holdQuickCreateFiles`) and go when a sync adopts the server's id.
 * `undefined` for a create with none, so every other create is admitted exactly as before. A refusal to hold is
 * the modal's own line, `quick_add_files_none` — the task itself was added.
 */
export function quickCreateAdmitted(tenantId: number, clock?: QuickCreateClock): { onAdmitted(minted: number | null, clientToken: string | null): void } | undefined {
  const files = (clock?.files ?? []).flatMap((held) => (held.file ? [held.file] : []));

  if (files.length === 0) return undefined;

  return {
    onAdmitted: (_minted, clientToken) => {
      void holdQuickCreateFiles(tenantId, clientToken, files).then((held) => { if (!held) flash(t('quick_add_files_none'), 'danger'); });
    },
  };
}

/** Just those keys off a create's body (`undefined` when it carries none), so a create with no `+` fields hands `onCreate` exactly what it always did. */
export function pickQuickFields(body: Record<string, unknown>): QuickCreateFieldsPayload | undefined {
  const { section_id, assigned_to, label_ids, repeat } = body as QuickCreateFieldsPayload;
  const picked: QuickCreateFieldsPayload = { section_id, assigned_to, label_ids, repeat };
  const named = (Object.keys(picked) as (keyof QuickCreateFieldsPayload)[]).filter((key) => picked[key] !== undefined);

  return named.length === 0 ? undefined : Object.fromEntries(named.map((key) => [key, picked[key]]));
}

/** The `task.create` fields those keys name (`NewTask`'s own: a section, an assignee, labels, a repeat rule). */
export function quickTaskFields(fields?: QuickCreateFieldsPayload | null) {
  return { sectionId: fields?.section_id ?? null, assigned_to: fields?.assigned_to ?? null, label_ids: fields?.label_ids ?? null, repeat: fields?.repeat ?? null };
}

/**
 * Where a popover create lands: the chip's pick, else the chip's own default (its first row — My tasks, or the
 * first writable board for a reader with none), else the reader's own board. The hosts send the chip's default
 * whenever its list has loaded; this is the same answer for a create sent before it had.
 */
export async function quickCreateBoard(db: Db, clock?: QuickCreateClock): Promise<{ tenantId: number; spaceId: number } | null> {
  if (clock?.space) return clock.space;

  const first = (await loadQuickCreateSpaces(db).catch(() => []))[0];

  if (first) return { tenantId: first.tenantId, spaceId: first.spaceId };

  const mine = await db.get<{ tenant_id: number; id: number }>('select tenant_id, id from spaces where id = (select min(id) from spaces where is_personal_mine = 1)');

  return mine ? { tenantId: Number(mine.tenant_id), spaceId: Number(mine.id) } : null;
}

/** A popover's create as the desktop's `task.create` — no section unless one was chosen, parsed on the server. */
export function quickCreateTaskCommand(board: { tenantId: number; spaceId: number }, title: string, day: string, clock?: QuickCreateClock): Extract<DesktopCommand, { type: 'task.create' }> {
  return {
    type: 'task.create',
    tenantId: board.tenantId,
    task: { title, spaceId: board.spaceId, ...quickTaskFields(clock?.fields), parsed: true, due_date: day, due_time: clock?.time ?? null, duration_minutes: clock?.minutes ?? null, description: clock?.description ?? null, priority: clock?.priority ?? null },
  };
}

/**
 * One space's sections, labels and people from the local store — quick add's own `loadVocabulary()`, with the people
 * narrowed to those who can see THIS space (`storedPeople(…, spaceId)`, the web picker's `assignableAdmins()` rule):
 * the vocabulary alone answers with the whole workspace's directory.
 */
export async function loadQuickCreateChoices(db: Db, tenantId: number, spaceId: number): Promise<QuickCreateChoices> {
  const port = localQuickAddPort({ db, random: systemRandomBytes, openTask: () => {}, changed: () => {}, locale: desktopLocale, pageBoard: () => null });
  const vocabulary = await port.loadVocabulary(spaceId);
  // The tenant comes with the board: local spaces are keyed (tenant_id, id) and several workspaces can hold one id.
  const people = await storedPeople(db, tenantId, spaceId);

  return quickCreateChoicesFrom({ ...vocabulary, users: people.map((one) => ({ id: one.id, name: one.name })) });
}

/**
 * The `+` menu on the desktop: sections, labels and people of the space the chip names (the page's own where the
 * chip is absent), read from the local store. The Attachment entry is drawn wherever quick add's own hold is mounted
 * (`canHoldQuickCreateFiles`), and is never disabled offline: the hold waits for a server id, as the modal's does.
 */
export function useDesktopQuickCreateFields(db: Db | undefined, input: {
  open: boolean;
  picked: string | null;
  spaces: readonly DesktopQuickSpace[] | null;
  /** The page's own board where there is no chip. */
  pageBoard?: { tenantId: number; spaceId: number } | null;
  extras: QuickCreateExtras | undefined;
  onChange: QuickCreateExtrasChange;
}): QuickCreateFields | undefined {
  const chosen = input.spaces?.find((one) => one.id === input.picked) ?? input.spaces?.[0] ?? null;
  const board = chosen ?? input.pageBoard ?? null;
  const spaceId = board?.spaceId ?? null;
  const tenantId = board?.tenantId ?? null;
  const key = spaceId === null ? null : quickSpaceId(tenantId as number, spaceId);
  const [answer, setAnswer] = useState<{ space: string; choices: QuickCreateChoices } | null>(null);

  useEffect(() => {
    if (!input.open || !db || key === null || spaceId === null || tenantId === null) return undefined;

    let alive = true;

    // A failed read is NOT "known and empty": that would clear a valid assignee. It stays unknown (Add waits on it).
    loadQuickCreateChoices(db, tenantId, spaceId).then(
      (choices) => { if (alive) setAnswer({ space: key, choices }); },
      () => { if (alive) setAnswer({ space: key, choices: NO_CHOICES }); },
    );

    return () => { alive = false; };
  }, [db, input.open, key]);

  const choices = key === null ? null : answer !== null && answer.space === key ? answer.choices : NO_CHOICES;

  useAssigneeInSpace(choices, input.extras, input.onChange);

  if (!input.open || input.extras === undefined) return undefined;

  const canAttach = canHoldQuickCreateFiles();
  const fields = quickCreateFieldsOf({
    words: quickCreateFieldWords(t),
    choices,
    extras: input.extras,
    onChange: input.onChange,
    // The host (`QuickCreateAnchor`) owns the real `<input type="file">` and swaps this for its `click()`; with
    // no `onAddFiles` it draws none, so nothing can upload (signed out) means no entry at all.
    onOpenFilePicker: canAttach ? () => undefined : undefined,
  });

  // Over the server's ceiling is refused at the pick, by name, rather than held and lost after the task exists.
  const takeFiles = (files: File[]): void => {
    for (const big of files.filter((file) => file.size > MAX_BYTES)) flash(`${big.name}: ${t('desktop_file_too_large')}`, 'danger');
    input.onChange((was) => ({ files: [...was.files, ...heldFilesOf(files.filter((file) => file.size <= MAX_BYTES))] }));
  };

  return canAttach ? { ...fields, onAddFiles: takeFiles } as QuickCreateFields : fields;
}
