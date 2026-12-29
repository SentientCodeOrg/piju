// @vitest-environment jsdom
/**
 * The desktop popover's `+` menu: people of the chosen space only, an assignee kept across a space change only when
 * that space knows them, and the Attachment entry with the files handed to quick add's hold once the task exists.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { GALA, JO, MARTA, ME, STUDIO, world } from '@piju/core/view/__tests__/world';

const { hold, canHold, flash } = vi.hoisted(() => ({ hold: vi.fn(), canHold: vi.fn(), flash: vi.fn() }));
vi.mock('../../chrome/quickAddPort', () => ({ holdQuickCreateFiles: hold, canHoldQuickCreateFiles: canHold }));
vi.mock('../../chrome/FlashHost', () => ({ flash }));

import { NO_EXTRAS, mergeExtras, type QuickCreateExtras } from '../../../../../resources/js/web/app/mine/quickCreateExtras';
import { loadQuickCreateChoices, quickCreateAdmitted, useDesktopQuickCreateFields, type DesktopQuickSpace } from '../quickCreateSpaces';

const spaces: DesktopQuickSpace[] = [
  { id: `${GALA}:10`, name: 'Gala board', spaceId: 10, tenantId: GALA },
  { id: `${STUDIO}:20`, name: 'Studio', spaceId: 20, tenantId: STUDIO },
];

let db: Db;
beforeEach(async () => { db = await world(); hold.mockReset(); canHold.mockReset().mockReturnValue(true); flash.mockReset(); });
afterEach(async () => { cleanup(); await db.close(); });

/** A draft's extras and chip held in state, as a host's hook holds them. */
function setUp(start: Partial<QuickCreateExtras> = {}, over: { spaces?: readonly DesktopQuickSpace[] | null; pageBoard?: { tenantId: number; spaceId: number } } = {}) {
  const view = renderHook(() => {
    const [extras, setExtras] = useState<QuickCreateExtras>({ ...NO_EXTRAS, ...start });
    const [picked, setPicked] = useState<string | null>(spaces[0].id);
    const fields = useDesktopQuickCreateFields(db, {
      open: true, picked, spaces: over.spaces === undefined ? spaces : over.spaces, pageBoard: over.pageBoard, extras,
      onChange: (change) => setExtras((was) => mergeExtras(was, change)),
    });

    return { fields, extras, setPicked };
  });

  return {
    fields: () => view.result.current.fields,
    extras: () => view.result.current.extras,
    pick: (id: string) => act(() => view.result.current.setPicked(id)),
  };
}

it('lists only who can see the chosen space, and reloads when the space changes', async () => {
  await db.run(`update people set spaces = '[10]' where tenant_id = ? and id = ?`, [GALA, ME]);
  await db.run(`update people set spaces = '[13]' where tenant_id = ? and id = ?`, [GALA, MARTA]);

  expect((await loadQuickCreateChoices(db, GALA, 10)).people.map((one) => one.id)).toEqual([ME]);
  expect((await loadQuickCreateChoices(db, STUDIO, 20)).people.map((one) => one.id).sort()).toEqual([ME, JO].sort());

  const one = setUp();

  await waitFor(() => expect(one.fields()?.choices?.people.map((person) => Number(person.id))).toEqual([ME]));
  one.pick(spaces[1].id);
  // No stale list from the space before.
  expect(one.fields()?.choices?.people).toEqual([]);
  await waitFor(() => expect(one.fields()?.choices?.people.map((person) => Number(person.id)).sort()).toEqual([ME, JO].sort()));
});

it('keeps an assignee the new space knows, clears one it does not', async () => {
  // Gala's directory is Owner + Marta, Studio's is Owner + Jo.
  const kept = setUp({ assigneeId: String(ME) });
  await waitFor(() => expect(kept.fields()?.choices?.known).toBe(true));
  kept.pick(spaces[1].id);
  await waitFor(() => expect(kept.fields()?.choices?.people.map((person) => Number(person.id))).toContain(JO));
  expect(kept.extras().assigneeId).toBe(String(ME));

  const cleared = setUp({ assigneeId: String(MARTA) });
  await waitFor(() => expect(cleared.fields()?.choices?.known).toBe(true));
  expect(cleared.extras().assigneeId).toBe(String(MARTA));
  cleared.pick(spaces[1].id);
  await waitFor(() => expect(cleared.extras().assigneeId).toBeNull());
});

it('on a space page (no chip) the page\'s own space decides', async () => {
  const page = setUp({ assigneeId: String(JO) }, { spaces: null, pageBoard: { tenantId: GALA, spaceId: 10 } });

  await waitFor(() => expect(page.fields()?.choices?.known).toBe(true));
  await waitFor(() => expect(page.extras().assigneeId).toBeNull());
});

it('draws the Attachment entry and takes files only where quick add can hold them', async () => {
  const file = new File(['x'], 'brief.pdf');
  const on = setUp();

  expect(on.fields()?.onOpenFilePicker).toBeTypeOf('function');
  act(() => (on.fields() as unknown as { onAddFiles(files: File[]): void }).onAddFiles([file]));
  expect(on.extras().files).toEqual([{ key: expect.any(String), name: 'brief.pdf', file }]);
  expect(on.fields()?.files).toEqual([{ key: on.extras().files[0].key, name: 'brief.pdf' }]);
  expect(on.fields()?.attachDisabled).toBeUndefined();
  act(() => on.fields()?.onRemoveFile?.(on.extras().files[0].key));
  expect(on.extras().files).toEqual([]);

  canHold.mockReturnValue(false);
  const off = setUp();

  expect(off.fields()?.onOpenFilePicker).toBeUndefined();
  expect((off.fields() as unknown as { onAddFiles?: unknown }).onAddFiles).toBeUndefined();
});

it('holds the files under the create\'s token once admitted; refuses in the modal\'s words when they cannot be held', async () => {
  const file = new File(['x'], 'brief.pdf');
  const opts = quickCreateAdmitted(2, { files: [{ key: 'f1', name: 'brief.pdf', file }, { key: 'f2', name: 'lost.pdf' }] });

  expect(quickCreateAdmitted(2, {})).toBeUndefined();
  expect(quickCreateAdmitted(2, { files: [] })).toBeUndefined();

  hold.mockResolvedValueOnce(true);
  opts!.onAdmitted(-5, 'tok-1');
  await waitFor(() => expect(hold).toHaveBeenCalledWith(2, 'tok-1', [file]));
  expect(flash).not.toHaveBeenCalled();

  hold.mockResolvedValueOnce(false);
  opts!.onAdmitted(-6, 'tok-2');
  await waitFor(() => expect(flash).toHaveBeenCalledWith(expect.stringMatching(/quick_add_files_none|no file could go/), 'danger'));
});

it('takes the people of the board\'s OWN workspace when two workspaces share a space id', async () => {
  // A second workspace with its own space 10 (personal boards do collide): Studio's directory is Owner + Jo.
  await db.run(`insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, 10, 'Studio personal', 'private', 0)`, [STUDIO]);

  const studio = (await loadQuickCreateChoices(db, STUDIO, 10)).people.map((one) => Number(one.id));
  const gala = (await loadQuickCreateChoices(db, GALA, 10)).people.map((one) => Number(one.id));

  expect(studio).toContain(JO);
  expect(studio).not.toContain(MARTA);
  expect(gala).toContain(MARTA);
  expect(gala).not.toContain(JO);

  // And the hook asks for the chosen board's workspace, not "whichever workspace has that id first".
  const page = setUp({}, { spaces: null, pageBoard: { tenantId: STUDIO, spaceId: 10 } });

  await waitFor(() => expect(page.fields()?.choices?.known).toBe(true));
  expect(page.fields()?.choices?.people.map((one) => Number(one.id))).toContain(JO);
  expect(page.fields()?.choices?.people.map((one) => Number(one.id))).not.toContain(MARTA);
});

it('a failed local read is unknown, not "known and empty": a valid assignee survives it', async () => {
  const spy = vi.spyOn(db, 'get').mockRejectedValue(new Error('locked'));
  const failing = vi.spyOn(db, 'all').mockRejectedValue(new Error('locked'));
  const one = setUp({ assigneeId: String(MARTA) });

  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(one.fields()?.choices?.known).toBe(false);
  expect(one.extras().assigneeId).toBe(String(MARTA));
  spy.mockRestore();
  failing.mockRestore();
});

it('refuses a file over the ceiling at the pick, by name, and holds the rest', async () => {
  const big = new File(['x'], 'huge.mov');

  Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 });

  const small = new File(['x'], 'ok.pdf');
  const one = setUp();

  act(() => (one.fields() as unknown as { onAddFiles(files: File[]): void }).onAddFiles([big, small]));
  expect(one.extras().files.map((held) => held.name)).toEqual(['ok.pdf']);
  expect(flash).toHaveBeenCalledWith(expect.stringContaining('huge.mov'), 'danger');
});
