/**
 * `sectionDuplicate.ts` — the dialog's answers, in the words
 * `POST /sections/{section}/duplicate` actually reads.
 *
 * ⚠️ THESE TESTS ASSERT THE POSTED BODY, NOT THAT A REQUEST HAPPENED. Every
 * failure this module can have is a body the endpoint reads differently from
 * what the reader asked for — `target_space_id: 0` reaching
 * `findSpaceOr404(0)`, a `new_space_name` riding beside a picked board (the
 * endpoint PREFERS the name), `shift_to: ''` failing `date_format:Y-m-d`.
 * "A request was made" would pass with every one of them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { duplicateSection, mineDuplicateWhere, mineSectionDuplicateBody } from '../sectionDuplicate';
import type { MineSectionDuplicateAnswers } from '@piju/ui/components/app/mine/MineSectionDuplicate';

function answers(over: Partial<MineSectionDuplicateAnswers> = {}): MineSectionDuplicateAnswers {
  return {
    name: 'Duplicate of Preparation',
    target: '13',
    newSpaceName: '',
    copyTasks: true,
    details: {
      description: true,
      subtasks: true,
      labels: true,
      fields: true,
      assignee: false,
      followers: false,
      attachments: true,
      dependencies: true,
    },
    shiftTo: '',
    ...over,
  };
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/** The JSON body of the one request made. */
function sent(fetching: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const init = fetching.mock.calls[0]?.[1] as RequestInit;

  return JSON.parse(String(init.body)) as Record<string, unknown>;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="tok">';
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('where the copy goes', () => {
  it('sends the picked board and NO new-space name beside it — the endpoint prefers the name', () => {
    expect(mineDuplicateWhere('21', 'left over from a cancelled attempt')).toEqual({
      target_space_id: 21,
      new_space_name: null,
    });
  });

  it('sends the typed name and NO target — "new" is not an id and must never become one', () => {
    expect(mineDuplicateWhere('new', 'Onboarding')).toEqual({
      target_space_id: null,
      new_space_name: 'Onboarding',
    });
  });

  it('answers null, never 0, for a value that is no id at all — 0 reaches findSpaceOr404(0) as a 404 the reader cannot act on', () => {
    expect(mineDuplicateWhere('', '').target_space_id).toBeNull();
    expect(mineDuplicateWhere('0', '').target_space_id).toBeNull();
    expect(mineDuplicateWhere('-4', '').target_space_id).toBeNull();
  });
});

describe('the body', () => {
  it('is exactly the six names DuplicateSectionRequest validates, and nothing it ignores', () => {
    expect(Object.keys(mineSectionDuplicateBody(answers())).sort()).toEqual([
      'copy_tasks',
      'details',
      'name',
      'new_space_name',
      'shift_to',
      'target_space_id',
    ]);
  });

  it('carries all eight details at the Blade’s own non-uniform defaults', () => {
    expect(mineSectionDuplicateBody(answers()).details).toEqual({
      description: true,
      subtasks: true,
      labels: true,
      fields: true,
      assignee: false,
      followers: false,
      attachments: true,
      dependencies: true,
    });
  });

  it('sends shift_to as null rather than an empty string — "keep the dates" is the ABSENCE of an answer, and "" fails date_format:Y-m-d', () => {
    expect(mineSectionDuplicateBody(answers({ shiftTo: '' })).shift_to).toBeNull();
    expect(mineSectionDuplicateBody(answers({ shiftTo: '2026-10-01' })).shift_to).toBe('2026-10-01');
  });
});

describe('posting it', () => {
  it('posts the whole body to this section’s own duplicate endpoint', async () => {
    const fetching = answering(200, { success: true, section_id: 77, space_id: 13 });

    await duplicateSection(9, 13, answers({ shiftTo: '2026-10-01' }));

    expect(fetching.mock.calls[0]?.[0]).toBe('/sections/9/duplicate');
    expect(sent(fetching)).toEqual({
      name: 'Duplicate of Preparation',
      target_space_id: 13,
      new_space_name: null,
      copy_tasks: true,
      details: {
        description: true,
        subtasks: true,
        labels: true,
        fields: true,
        assignee: false,
        followers: false,
        attachments: true,
        dependencies: true,
      },
      shift_to: '2026-10-01',
    });
  });

  it('posts a new board as a NAME with no target beside it', async () => {
    const fetching = answering(200, { success: true, section_id: 77, space_id: 44 });

    await duplicateSection(9, 13, answers({ target: 'new', newSpaceName: 'Onboarding' }));

    const body = sent(fetching);

    expect(body.new_space_name).toBe('Onboarding');
    expect(body.target_space_id).toBeNull();
  });

  it('reports that the copy landed on the board being read — the one case the list must redraw for', async () => {
    answering(200, { success: true, section_id: 77, space_id: 13 });

    const outcome = await duplicateSection(9, 13, answers());

    expect(outcome).toEqual({ ok: true, sectionId: 77, spaceId: 13, landedHere: true, madeNewSpace: false });
  });

  it('reports a copy written to ANOTHER board as not landing here — reloading to show that nothing changed would throw away the reader’s place', async () => {
    answering(200, { success: true, section_id: 77, space_id: 21 });

    const outcome = await duplicateSection(9, 13, answers({ target: '21' }));

    expect(outcome).toMatchObject({ ok: true, spaceId: 21, landedHere: false, madeNewSpace: false });
  });

  it('reports a board that did not exist a moment ago, so the reader can be taken to it', async () => {
    answering(200, { success: true, section_id: 77, space_id: 44 });

    const outcome = await duplicateSection(9, 13, answers({ target: 'new', newSpaceName: 'Onboarding' }));

    expect(outcome).toMatchObject({ ok: true, spaceId: 44, madeNewSpace: true });
  });

  it('never claims a new board when the answer lost the id — a path built from NaN matches no route and would 404 after a copy that worked', async () => {
    answering(200, { success: true, section_id: 77 });

    const outcome = await duplicateSection(9, 13, answers({ target: 'new', newSpaceName: 'Onboarding' }));

    expect(outcome).toMatchObject({ ok: true, spaceId: 0, madeNewSpace: false });
  });

  it('hands back the endpoint’s own sentence when it refuses', async () => {
    answering(403, { success: false, error: 'You may not write to that board.' });

    expect(await duplicateSection(9, 13, answers())).toEqual({ ok: false, error: 'You may not write to that board.' });
  });

  it('falls back to this feature’s own words, never the generic save_failed', async () => {
    answering(500, { success: false });

    expect(await duplicateSection(9, 13, answers())).toEqual({ ok: false, error: 'duplicate_failed' });
  });
});
