/**
 * What the quick-create popover's `+` menu adds to a task — the draft's four
 * fields (section, labels, assignee, repeat) and the files held for after the
 * create — and the body they ride in. Shared by the web hooks and the desktop's.
 *
 * ⚠️ THE MODAL'S WIRE, NOT A SECOND ONE. `payloadFor()` (`packages/ui/…/quickAddCalc.ts`)
 * names the keys and `TaskRequest` / `task.create` validate them: `section_id`,
 * `label_ids`, `assigned_to`, and `repeat` as `{frequency, interval, weekdays?}` with the
 * days as a CSV string. The modal keeps them as marks in a sentence; the popover
 * keeps them as fields, and this file is the one place they become that body.
 */

import { useEffect } from 'react';

import type { Json } from '../../write';
import type { QuickCreateFields, QuickCreateFieldsPatch, QuickCreateFieldWords } from '../../../ui/app/mine/QuickCreatePopover';

/** A file held until the task exists. `file` is the browser's own — absent on a host that cannot attach. */
export interface QuickCreateHeldFile {
  key: string;
  name: string;
  file?: File;
}

export interface QuickCreateExtras {
  sectionId: string | null;
  labelIds: string[];
  assigneeId: string | null;
  /** One of `QUICK_REPEAT_KINDS`, or `null`. */
  repeat: string | null;
  files: QuickCreateHeldFile[];
}

export const NO_EXTRAS: QuickCreateExtras = { sectionId: null, labelIds: [], assigneeId: null, repeat: null, files: [] };

/** A draft's way to change its extras: a patch, or a function of what they are now (files add to the list). */
export type QuickCreateExtrasChange = (patch: Partial<QuickCreateExtras> | ((was: QuickCreateExtras) => Partial<QuickCreateExtras>)) => void;

export function mergeExtras(was: QuickCreateExtras, change: Parameters<QuickCreateExtrasChange>[0]): QuickCreateExtras {
  return { ...was, ...(typeof change === 'function' ? change(was) : change) };
}

/**
 * A new space takes away what belonged to the old one: its sections and labels are
 * other rows. The assignee is a person, so it stays until the new space's people are
 * known — {@link useAssigneeInSpace} then drops it if they are not one of them, as the
 * modal's own `revalidate()` does. The repeat rule and the held files are the task's
 * and stay.
 */
export function extrasForSpace(was: QuickCreateExtras): QuickCreateExtras {
  return { ...was, sectionId: null, labelIds: [] };
}

let heldKeys = 0;

/** Picked files as held files, one key each — the web's picker and the desktop's are the same `<input>`. */
export function heldFilesOf(files: readonly File[]): QuickCreateHeldFile[] {
  return files.map((file) => ({ key: `f${(heldKeys += 1)}`, name: file.name, file }));
}

/**
 * The assignee must be a person of the space the task will land in: once that space's people
 * have loaded (`known`), an assignee who is not among them is cleared. Never while they load.
 */
export function useAssigneeInSpace(choices: QuickCreateChoices | null, extras: QuickCreateExtras | undefined, onChange: QuickCreateExtrasChange): void {
  const assignee = extras?.assigneeId ?? null;
  const stranger = assignee !== null && choices !== null && choices.known && !choices.people.some((one) => String(one.id) === assignee);

  useEffect(() => {
    if (stranger) onChange({ assigneeId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stranger, assignee]);
}

/** `repeatKind`'s rule in `TaskRequest`'s shape — `weekdays` is Monday to Friday of a weekly rule. */
export function repeatRule(kind: string): { frequency: string; interval: number; weekdays?: string } {
  return kind === 'weekdays' ? { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' } : { frequency: kind, interval: 1 };
}

/** The keys the modal's `payloadFor()` would have written, absent when empty. */
export function extrasPayload(extras: QuickCreateExtras | undefined): Json {
  const payload: Json = {};

  if (extras === undefined) return payload;

  if (extras.sectionId !== null) payload.section_id = Number(extras.sectionId);
  if (extras.labelIds.length > 0) payload.label_ids = extras.labelIds.map(Number);
  if (extras.assigneeId !== null) payload.assigned_to = Number(extras.assigneeId);
  if (extras.repeat !== null) payload.repeat = repeatRule(extras.repeat);

  return payload;
}

/**
 * What one attempt says, as the key its idempotency token is held under — never the title alone. A refused
 * attempt retried unchanged is the same create (same token); one with ANY field changed is another, or the
 * server answers the old token with the old row (or refuses the new body on `uniq_tasks_client_token`).
 */
export function quickCreateAttemptKey(title: string, ...parts: unknown[]): string {
  return JSON.stringify([title, ...parts.map((part) => (part !== null && typeof part === 'object' && 'files' in part ? { ...part, files: undefined } : part))]);
}

/** The popover's patch, as a change to the draft's extras. */
export const patchOf = (patch: QuickCreateFieldsPatch): Partial<QuickCreateExtras> => patch as Partial<QuickCreateExtras>;

/** The modal's own words for the menu (`QuickAddChrome`'s `labels`), from the `js` group. */
export function quickCreateFieldWords(t: (key: string) => string): QuickCreateFieldWords {
  return {
    more: t('quick_add_more_options'),
    attachment: t('quick_add_attachment'),
    section: t('section'),
    repeat: t('repeat'),
    addLabel: t('add_label_short'),
    assignee: t('assignee'),
    noSections: t('quick_add_no_sections'),
    noLabels: t('quick_add_no_labels'),
    sectionDone: t('quick_add_section_done'),
    removeFile: t('quick_add_remove'),
    repeatDaily: t('repeat_daily'),
    repeatWeekly: t('repeat_weekly'),
    repeatMonthly: t('repeat_monthly'),
    repeatYearly: t('repeat_yearly'),
    repeatWeekdays: t('repeat_weekdays'),
    repeatNone: t('repeat_none'),
  };
}

/** What a space offers, as the modal's `GET /{space}/quick-add` answers it (`users` is the wire's word for people). */
export interface QuickCreateChoices {
  sections: { id: number | string; name: string; is_done?: boolean }[];
  labels: { id: number | string; name: string; color?: string | null }[];
  people: { id: number | string; name: string; username?: string }[];
  known: boolean;
}

export const NO_CHOICES: QuickCreateChoices = { sections: [], labels: [], people: [], known: false };

/** Read defensively, like `quickCreateSpacesFrom`: anything else is an empty list. */
export function quickCreateChoicesFrom(answer: unknown): QuickCreateChoices {
  const body = (answer !== null && typeof answer === 'object' ? answer : {}) as Record<string, unknown>;
  const rows = (key: string): Record<string, unknown>[] =>
    (Array.isArray(body[key]) ? (body[key] as unknown[]) : []).filter((one): one is Record<string, unknown> => one !== null && typeof one === 'object' && (typeof (one as Record<string, unknown>).id === 'number' || typeof (one as Record<string, unknown>).id === 'string'));

  return {
    sections: rows('sections').map((one) => ({ id: one.id as number | string, name: String(one.name ?? ''), is_done: one.is_done === true })),
    labels: rows('labels').map((one) => ({ id: one.id as number | string, name: String(one.name ?? ''), color: typeof one.color === 'string' ? one.color : null })),
    people: rows('users').map((one) => ({ id: one.id as number | string, name: String(one.name ?? ''), username: typeof one.username === 'string' ? one.username : undefined })),
    // An error body (403, 500) carries none of the lists: that is a failed read, not an empty space.
    known: ['sections', 'labels', 'users'].some((key) => Array.isArray(body[key])),
  };
}

/** The popover's `fields` prop from a draft's extras — one place, so the web and the desktop cannot draw the menu differently. */
export function quickCreateFieldsOf(input: {
  words: QuickCreateFieldWords;
  /** `null`: no space can be named, so no Section, Label or Assignee. */
  choices: QuickCreateChoices | null;
  extras: QuickCreateExtras;
  onChange: QuickCreateExtrasChange;
  onOpenFilePicker?: () => void;
  onOpenMenu?: () => void;
  attachDisabled?: boolean;
}): QuickCreateFields {
  const { extras, onChange } = input;

  return {
    words: input.words,
    choices: input.choices,
    sectionId: extras.sectionId,
    labelIds: extras.labelIds,
    assigneeId: extras.assigneeId,
    repeat: extras.repeat,
    files: extras.files.map(({ key, name }) => ({ key, name })),
    attachDisabled: input.attachDisabled,
    onChange: (patch) => onChange(patchOf(patch)),
    onRemoveFile: (key) => onChange((was) => ({ files: was.files.filter((one) => one.key !== key) })),
    onOpenFilePicker: input.onOpenFilePicker,
    onOpenMenu: input.onOpenMenu,
  };
}
