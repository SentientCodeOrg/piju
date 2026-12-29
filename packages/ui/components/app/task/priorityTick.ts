import type { Tokens } from '../../../tokens';

/** The tick's own sub-task glyph — same string as `MineCard`'s `GLYPH.subtasks` and `MineListRow`'s `GLYPH.subcount`. */
export const SUBTASK_TICK_GLYPH = 'fas fa-list-check';

/**
 * The colour an open task's completion box takes from its priority — the
 * ring in the priority's colour over its tint, as Todoist draws it. `medium`
 * is the column default and `low` sits below it, so both keep the plain ring;
 * a done tick is always forest, so the caller skips this once it is checked.
 */
export function priorityTick(tokens: Tokens, priority: string | null | undefined): { borderColor: string; backgroundColor: string } | null {
  if (priority === 'urgent') return { borderColor: tokens.brick, backgroundColor: tokens['brick-tint'] };
  if (priority === 'high') return { borderColor: tokens.gold, backgroundColor: tokens['gold-tint'] };
  return null;
}
