import type { NoteSearchHit, FileSearchHit } from '@piju/core/view/searchContent';
import type { Card } from '@piju/core/view/cards';
import type { SearchPresentationGroup } from '@piju/ui/components/app/search/SearchPresentation';

/** Preserve search order while collecting local task results under their board. */
export function groupSearchCards(
  cards: Card[],
  manyWorkspaces: boolean,
  unnamedBoard: string,
): SearchPresentationGroup<Card>[] {
  const groups: SearchPresentationGroup<Card>[] = [];

  for (const card of cards) {
    const key = `${card.tenantId}:${card.spaceId}`;
    const existing = groups.find((group) => group.key === key);

    if (existing !== undefined) {
      existing.items.push(card);
      existing.count = existing.items.length;
      continue;
    }

    groups.push({
      key,
      label: card.spaceName ?? unnamedBoard,
      context: manyWorkspaces ? card.workspaceName : null,
      count: 1,
      framed: false,
      items: [card],
    });
  }

  return groups;
}

export type SearchKind = 'tasks' | 'notes' | 'files';
export type SearchItem =
  | { kind: 'tasks'; card: Card }
  | { kind: 'notes'; note: NoteSearchHit }
  | { kind: 'files'; file: FileSearchHit };

/** Each content kind retains its real board/workspace context and local order. */
export function groupSearchItems(items: SearchItem[], manyWorkspaces: boolean, unnamedBoard: string): SearchPresentationGroup<SearchItem>[] {
  const groups = new Map<string, SearchPresentationGroup<SearchItem>>();
  for (const item of items) {
    const context = item.kind === 'tasks' ? item.card : item.kind === 'notes' ? item.note : item.file.card;
    const key = `${context.tenantId}:${context.spaceId}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { key, label: context.spaceName ?? unnamedBoard, context: manyWorkspaces ? context.workspaceName : null, count: 0, framed: false, items: [] };
      groups.set(key, group);
    }
    group.items.push(item);
    group.count = group.items.length;
  }
  return [...groups.values()];
}
