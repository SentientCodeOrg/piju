/**
 * `sectionCommand`: every web section path onto its queued command, and the
 * new `section.done` drawn locally the moment it is queued.
 */
import { describe, expect, it } from 'vitest';
import type { SyncPage } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import { applyPull } from '../../store/store';
import { freshDb } from '../../store/node';
import { entries } from '../../store/queue';
import { sectionCommand } from '../sectionPaths';
import { duplicateSection, setSectionColour, setSectionDescription, setSectionDone, setSectionLimit } from '../write';

describe('sectionCommand', () => {
  it('maps the board paths — create and reorder, slug or not', () => {
    expect(sectionCommand('/spaces/13/sections', { name: 'Backlog', is_done_section: true }))
      .toEqual([{ type: 'section.create', args: { space_id: 13, name: 'Backlog', is_done_section: true } }]);
    expect(sectionCommand('/spaces/13-launch/sections/reorder', { section_ids: [3, 1] }))
      .toEqual([{ type: 'section.reorder', args: { space_id: 13, section_ids: [3, 1] } }]);
  });

  it('maps the row paths', () => {
    expect(sectionCommand('/sections/5/colour', { color: '#3b82f6' })).toEqual([{ type: 'section.colour', args: { section_id: 5, color: '#3b82f6' } }]);
    expect(sectionCommand('/sections/5/colour', { color: null })).toEqual([{ type: 'section.colour', args: { section_id: 5, color: null } }]);
    expect(sectionCommand('/sections/5/description', { description: 'Next' })).toEqual([{ type: 'section.description', args: { section_id: 5, description: 'Next' } }]);
    expect(sectionCommand('/sections/5/limit', { limit: 4 })).toEqual([{ type: 'section.limit', args: { section_id: 5, limit: 4 } }]);
    expect(sectionCommand('/sections/5/delete', {})).toEqual([{ type: 'section.delete', args: { section_id: 5 } }]);
    expect(sectionCommand('/sections/5/duplicate', { name: 'Copy', copy_tasks: true }))
      .toEqual([{ type: 'section.duplicate', args: { name: 'Copy', copy_tasks: true, section_id: 5 } }]);
    // An unsent section's `-seq`: the queue's dependsOn holds the edit behind its create.
    expect(sectionCommand('/sections/-7/colour', { color: null })).toEqual([{ type: 'section.colour', args: { section_id: -7, color: null } }]);
  });

  it('reads /update as a rename and/or a done flip', () => {
    const body = { name: 'Doing', is_done_section: true };

    expect(sectionCommand('/sections/5/update', body)).toEqual([
      { type: 'section.rename', args: { section_id: 5, name: 'Doing' } },
      { type: 'section.done', args: { section_id: 5, is_done_section: true } },
    ]);
    expect(sectionCommand('/sections/5/update', body, { name: 'Doing', isDone: false }))
      .toEqual([{ type: 'section.done', args: { section_id: 5, is_done_section: true } }]);
    expect(sectionCommand('/sections/5/update', body, { name: 'To do', isDone: true }))
      .toEqual([{ type: 'section.rename', args: { section_id: 5, name: 'Doing' } }]);
    expect(sectionCommand('/sections/5/update', body, { name: 'Doing', isDone: true })).toEqual([]);
  });

  it('throws on a path it does not know', () => {
    expect(() => sectionCommand('/labels/5/update', {})).toThrow();
    expect(() => sectionCommand('/spaces/13/labels', {})).toThrow();
    expect(() => sectionCommand('/sections/5/pin', {})).toThrow();
  });
});

describe('the section write helpers', () => {
  const first = recorded.syncFirst.body as SyncPage;
  const SPACE = first.spaces[0].id;

  async function board() {
    const db = await freshDb();

    await applyPull(db, 1, {
      ...first,
      sections: [{ id: 1, space_id: SPACE, name: 'To do', rank: 'i', is_done_section: false, updated_at: null }],
    });

    return db;
  }

  it('queues each verb and predicts section.done at once', async () => {
    const db = await board();

    await setSectionDone(db, 1, 1, true);
    expect(await db.get('select is_done_section from sections where id = 1')).toEqual({ is_done_section: 1 });

    await setSectionDone(db, 1, 1, false);
    expect(await db.get('select is_done_section from sections where id = 1')).toEqual({ is_done_section: 0 });

    await setSectionLimit(db, 1, 1, 4);
    await setSectionColour(db, 1, 1, '#3b82f6');
    await setSectionDescription(db, 1, 1, 'Next');
    await duplicateSection(db, 1, 1, { name: 'Copy' });

    expect((await entries(db)).map((entry) => [entry.type, entry.args])).toEqual([
      ['section.done', { section_id: 1, is_done_section: true }],
      ['section.done', { section_id: 1, is_done_section: false }],
      ['section.limit', { section_id: 1, limit: 4 }],
      ['section.colour', { section_id: 1, color: '#3b82f6' }],
      ['section.description', { section_id: 1, description: 'Next' }],
      ['section.duplicate', { name: 'Copy', section_id: 1, client_token: expect.any(String) }],
    ]);
  });
});
