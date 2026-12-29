/**
 * The composer's "Ada and Ben will be notified" line.
 *
 * ⚠️ THE SERVER'S RULE, READ OFF THIS STORE. `TaskCommentService::create()`
 * tells the task's followers (`TaskNotifier::commented()` →
 * `commentAudience()`: followers less the author, readable only), then the
 * people the body names (`TaskNotifier::mentioned()`, `<@id>` outside code —
 * `TaskMentions`). The followers are `drawer()`'s own (`followerIds`, `me`).
 *
 * ⚠️ READABILITY IS APPROXIMATED BY THE WORKSPACE DIRECTORY. The server drops a
 * mention (or a follower) who cannot read the task's boards; this store holds
 * only the READER's roles (`space_roles`), never who else is on a board, so it
 * cannot. Somebody this phone cannot name is left out, as `peopleOn()` does.
 */

import type { RichEditorChromeBundle } from '@piju/ui/components/app/richEditorSpec';

/** `TaskMentions::ids()`: every `<@id>` outside fenced blocks, indented blocks and code spans. */
export function mentionedIds(body: string): number[] {
  const blank = (match: string) => ' '.repeat(match.length);
  const prose = body
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|$(?![\s\S]))/gm, blank)
    .replace(/^(?: {4}|\t)[^\n]*$/gm, blank)
    .replace(/(`+)(?:[^`]|(?!\1)`)*\1/g, blank);

  return [...prose.matchAll(/<@(\d{1,18})>/g)].map((match) => Number(match[1]));
}

/** Who a comment with this body would reach: followers, then the people named, once each, never the author. */
export function notifiedNames(followers: number[], me: number | null, body: string, people: ReadonlyArray<{ id: number; name: string }>): string[] {
  const names = new Map(people.map((person) => [Number(person.id), person.name]));
  const seen = new Set<number>();
  const out: string[] = [];

  for (const id of [...followers, ...mentionedIds(body)]) {
    const name = names.get(id);

    if (id === me || seen.has(id) || !name) continue;
    seen.add(id);
    out.push(name);
  }

  return out;
}

/** "Ada will be notified", "Ada and Ben …", "Ada, Ben and Cy …", "Ada, Ben and 2 others …"; null for nobody. */
export function notifiedLine(names: string[], words: RichEditorChromeBundle['composer']): string | null {
  if (names.length === 0) return null;
  const pattern = [words.notifiedOne, words.notifiedTwo, words.notifiedThree][names.length - 1] ?? words.notifiedMany;
  const fill: Record<string, string> = { a: names[0], b: names[1] ?? '', c: names[2] ?? '', count: String(names.length - 2) };

  // One pass, so `:count` is never read as `:c`, and a name holding `:b` is never filled again.
  return pattern.replace(/:(count|a|b|c)\b/g, (_whole, key: string) => fill[key]);
}
