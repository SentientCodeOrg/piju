import { describe, expect, it } from 'vitest';
import type { Card } from '@piju/core/view/cards';

import { groupSearchCards, groupSearchItems, type SearchItem } from '../searchPresentation';

function card(id: number, tenantId: number, spaceId: number, spaceName: string, workspaceName: string): Card {
  return {
    id, tenantId, spaceId, spaceName, workspaceName, title: `Task ${id}`,
    type: 'task', priority: 'none', dueDate: null, dueTime: null,
    durationMinutes: null, completedAt: null, parentTaskId: null,
    pending: false, local: false, done: false, late: false, when: null,
    labels: [], assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0,
  };
}

describe('groupSearchCards', () => {
  it('groups by workspace and board without disturbing result order', () => {
    const first = card(1, 10, 7, 'Roadmap', 'North');
    const second = card(2, 20, 7, 'Roadmap', 'South');
    const third = card(3, 10, 7, 'Roadmap', 'North');
    const groups = groupSearchCards([first, second, third], true, 'Search');

    expect(groups.map((group) => [group.key, group.context, group.count])).toEqual([
      ['10:7', 'North', 2],
      ['20:7', 'South', 1],
    ]);
    expect(groups[0]?.items).toEqual([first, third]);
  });

  it('hides redundant workspace context in a single-workspace account', () => {
    expect(groupSearchCards([card(1, 10, 7, 'Roadmap', 'North')], false, 'Search')[0]?.context).toBeNull();
  });
});


it('groups notes and files by their actual workspace/board even when ids collide', () => {
  const north = card(1, 10, 7, 'Roadmap', 'North');
  const south = card(1, 20, 7, 'Roadmap', 'South');
  const items: SearchItem[] = [
    { kind: 'notes', note: { tenantId: 10, id: 3, title: 'Note', spaceId: 7, spaceName: 'Roadmap', workspaceName: 'North', preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null } },
    { kind: 'files', file: { id: 3, name: 'south.pdf', mimeType: null, sizeBytes: 1, size: '1 B', createdAt: null, card: south } },
    { kind: 'files', file: { id: 3, name: 'north.pdf', mimeType: null, sizeBytes: 1, size: '1 B', createdAt: null, card: north } },
  ];
  const groups = groupSearchItems(items, true, 'Search');
  expect(groups.map((group) => [group.key, group.context, group.count])).toEqual([['10:7', 'North', 2], ['20:7', 'South', 1]]);
  expect(groups[0]?.items).toEqual([items[0], items[2]]);
  expect(groupSearchItems(items, false, 'Search').every((group) => group.context === null)).toBe(true);
});
