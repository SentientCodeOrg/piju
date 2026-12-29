/**
 * One comment's reactions, gathered per emoji — the port of
 * `TaskController::reactionsOn()`.
 *
 * ⚠️ PRESENTATION, NOT A RULE. The wire sends raw `{user_id, emoji}` rows; the
 * names come from this device's own `people`, joined here, because a name
 * copied onto a row is stale by the next rename.
 *
 * ⚠️ FIRST-REACTED ORDER, NOT COMMONEST, and the server's reason: a row of
 * chips that reshuffles as counts change is one nobody can press twice in the
 * same place.
 */

import type { ReactionRow } from '../wire/types';

/** How many reactors a chip names before "and N more" — `REACTION_NAMES`. */
export const REACTION_NAMES = 8;

export interface ReactionChip {
  emoji: string;
  /** The true total, drawn on the chip. */
  count: number;
  /** Whether the reader is one of them — decided before, and apart from, the name. */
  mine: boolean;
  /** The first few names, for the chip's title. */
  who: string[];
  /** Named reactors past {@link REACTION_NAMES}. A nameless row counts in neither. */
  more: number;
}

/**
 * @param rows Null for a server that never sent reactions: no chips, and no control.
 * @param me The reader's own id, or null when no directory has been reconciled.
 * @param names Who each id is, from `people`.
 */
export function gatherReactions(
  rows: ReactionRow[] | null,
  me: number | null,
  names: ReadonlyMap<number, string>
): ReactionChip[] | null {
  if (rows === null) {
    return null;
  }

  const grouped = new Map<string, ReactionChip>();

  for (const row of rows) {
    const chip = grouped.get(row.emoji) ?? { emoji: row.emoji, count: 0, mine: false, who: [], more: 0 };

    grouped.set(row.emoji, chip);
    chip.count += 1;

    if (me !== null && Number(row.user_id) === me) {
      chip.mine = true;
    }

    const name = names.get(Number(row.user_id)) ?? '';

    if (name === '') {
      continue;
    }

    if (chip.who.length < REACTION_NAMES) {
      chip.who.push(name);
    } else {
      chip.more += 1;
    }
  }

  return [...grouped.values()];
}
