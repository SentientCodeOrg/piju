import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world } from '@piju/core/view/__tests__/world';
import { PlanWithAi } from '../PlanWithAi';
import '../../../../../resources/js/lang/en.js';

let db: Db;
afterEach(async () => { cleanup(); await db?.close(); });

it('queues one create for each kept proposal and none for an unticked one', async () => {
  db = await world();
  const extract = vi.fn(async (_tenantId: number, spaceId: number) => ({ ok: true, body: {
    success: true, space_id: spaceId, sections: [], labels: [],
    tasks: ['First', 'Second', 'Third', 'Skip'].map(title => ({ title })),
  } }));
  render(<PlanWithAi db={db} online extract={extract} onClose={vi.fn()} onChanged={vi.fn()} />);
  const notes = await screen.findByTestId('plan-with-ai-notes');
  await waitFor(() => expect(screen.getByTestId('plan-with-ai-board-select').textContent).not.toBe(''));
  fireEvent.change(notes, { target: { value: 'Meeting notes' } });
  fireEvent.click(screen.getByTestId('plan-with-ai-go'));
  await screen.findByTestId('plan-with-ai-task-3');
  fireEvent.click(screen.getByTestId('plan-with-ai-task-keep-3'));
  fireEvent.click(screen.getByTestId('plan-with-ai-accept'));
  await waitFor(async () => expect(await db.all("select args from queue where type = 'task.create'")).toHaveLength(3));
  const titles = (await db.all<{ args: string }>("select args from queue where type = 'task.create' order by seq"))
    .map(row => JSON.parse(row.args).title);
  expect(titles).toEqual(['First', 'Second', 'Third']);
});

it('keeps compose open and sends no extract request offline', async () => {
  db = await world();
  const extract = vi.fn();
  render(<PlanWithAi db={db} online={false} extract={extract} onClose={vi.fn()} onChanged={vi.fn()} />);
  fireEvent.change(await screen.findByTestId('plan-with-ai-notes'), { target: { value: 'Meeting notes' } });
  expect(screen.getByTestId('plan-with-ai-go')).toHaveProperty('disabled', true);
  expect(screen.getByText('Needs a connection')).toBeTruthy();
  expect(extract).not.toHaveBeenCalled();
});

it('opens seeded with a note\'s text and asks about the note\'s board (D6 "Make tasks")', async () => {
  db = await world();
  const extract = vi.fn(async (_tenantId: number, spaceId: number, _material: string) => ({ ok: true, body: { success: true, space_id: spaceId, sections: [], labels: [], tasks: [{ title: 'Book the hall' }] } }));
  render(<PlanWithAi db={db} online extract={extract} seed={{ text: 'Book the hall.', spaceId: 12 }} onClose={vi.fn()} onChanged={vi.fn()} />);
  expect(((await screen.findByTestId('plan-with-ai-notes')) as HTMLTextAreaElement).value).toBe('Book the hall.');
  await waitFor(() => expect(screen.getByTestId('plan-with-ai-board-select').textContent).not.toBe(''));
  fireEvent.click(screen.getByTestId('plan-with-ai-go'));
  await waitFor(() => expect(extract).toHaveBeenCalled());
  expect(extract.mock.calls[0][1]).toBe(12);
  expect(extract.mock.calls[0][2]).toBe('Book the hall.');
});
