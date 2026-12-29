import { taskDetailStrings } from '@piju/ui/generated/task-detail';

export const taskAttachmentStrings = {
  heading: 'Attachments',
  empty: 'Nothing attached yet.',
  loading: 'Reading attachments…',
  open: 'Open',
  delete: 'Delete',
  uploading: 'Uploading attachment…',
} as const;

export const taskCommentStrings = {
  saveFailed: 'That comment was not saved. Try again.',
} as const;

/** `js.personal_note` and its hint, as the generated bundle carries them; a miss reads as the key, `taskDetailLabels`' own rule. */
export function personalNoteWords(locale: string): { label: string; hint: string } {
  const t = (key: string): string => taskDetailStrings[locale]?.[key] ?? key;
  return { label: t('personal_note'), hint: t('personal_note_hint') };
}
