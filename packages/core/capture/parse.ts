/**
 * The four columns a typed sentence fills, and the priority words.
 *
 * ⚠️ NO SENTENCE READER HERE ANY MORE. `readSentence` was a second, English-only
 * grammar beside quick add's own; every client now reads a sentence through
 * `packages/ui/components/app/quickAdd/parse.ts` (the desktop's unparsed-title
 * fallback in `apps/desktop/src/actions/commands.ts` included).
 */

/** `Task::PRIORITIES`, weakest first. */
export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export interface CaptureValues {
  title: string;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  priority: string | null;
}
