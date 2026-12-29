import { describe, expect, it } from 'vitest';

import { quickCreateSpacesFrom } from '../useQuickCreateSpaces';

describe('quickCreateSpacesFrom — quick add\'s board answer, read defensively', () => {
  it('puts My tasks first, then every writable board with its workspace', () => {
    expect(
      quickCreateSpacesFrom({
        personal: { id: 4, name: 'My tasks' },
        boards: [{ id: 9, name: 'Marketing', workspace: 'Acme', tenant_id: 2 }, { id: 11, name: 'Ops', workspace: null }],
      })
    ).toEqual([
      { id: '4', name: 'My tasks' },
      { id: '9', name: 'Marketing', workspace: 'Acme' },
      { id: '11', name: 'Ops', workspace: null },
    ]);
  });

  it('names a My tasks that does not exist yet `personal`, which posts to /personal/items', () => {
    expect(quickCreateSpacesFrom({ personal: { id: null, name: 'My tasks' }, boards: [] })).toEqual([{ id: 'personal', name: 'My tasks' }]);
  });

  it('answers nothing for a malformed answer', () => {
    expect(quickCreateSpacesFrom(null)).toEqual([]);
    expect(quickCreateSpacesFrom({ success: true, task_id: 1 })).toEqual([]);
    expect(quickCreateSpacesFrom({ boards: [null, { id: 'x' }] })).toEqual([]);
  });
});
