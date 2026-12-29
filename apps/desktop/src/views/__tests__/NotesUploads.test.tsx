import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox } from '../../rich/__tests__/richTest';
import { Notes } from '../Notes';
import { DesktopWork } from '../../screens/DesktopWork';
import { localDb, ownEverything, TODAY } from './fixture';
import '../../../../../resources/js/lang/en.js';

/** A1: a note's box uploads into its note — main's pane by the API port, a note window through main. */
const picked = vi.hoisted(() => ({ uri: 'file:///brief.pdf', name: 'brief.pdf', type: 'application/pdf' }));
vi.mock('../../platform/attachments', async importOriginal => ({
  ...await importOriginal<typeof import('../../platform/attachments')>(),
  pickAttachmentFile: vi.fn(async () => picked),
}));

// jsdom has no execCommand; the editor inserts the link with it once the upload lands.
Object.defineProperty(document, 'execCommand', { configurable: true, value: () => true });

afterEach(cleanup);

async function draw(extra: Record<string, unknown>) {
  const db = await localDb();
  await ownEverything(db);
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 700))!;
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  render(<Notes alone online data={data} folders={folders} selectedId={700} selected={selected}
    labels={workLabels()} prose={prose as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} {...extra} />);
  const box = (await richBox('Note')).closest('[data-rich]') as HTMLElement;
  return box;
}

async function attach(box: HTMLElement) {
  await waitFor(() => expect(box.parentElement!.querySelector('[data-rich-wired="1"]')).not.toBeNull());
  fireEvent.click(box.querySelector('[data-insert-pick="attach"]')!);
}

it("main's pane uploads a picked file into the open note", async () => {
  const uploadToNote = vi.fn(async () => ({ id: 91, original_name: 'brief.pdf' }));
  const box = await draw({ uploadToNote });

  expect(box.getAttribute('data-rich-uploads')).toBe('inline');
  await attach(box);
  await waitFor(() => expect(uploadToNote).toHaveBeenCalledWith(GALA, 700, picked));

  // Image with a PDF: still uploaded, the editor links it.
  fireEvent.click(box.querySelector('[data-insert-pick="image"]')!);
  await waitFor(() => expect(uploadToNote).toHaveBeenCalledTimes(2));
});

it("a note window's pane asks main to pick and upload", async () => {
  const pickUploadToNote = vi.fn(async () => ({ id: 92, name: 'brief.pdf' }));
  const box = await draw({ pickUploadToNote });

  expect(box.getAttribute('data-rich-uploads')).toBe('inline');
  await attach(box);
  await waitFor(() => expect(pickUploadToNote).toHaveBeenCalledWith(false));
});

it('offers no upload with neither port', async () => {
  const box = await draw({});
  expect(box.hasAttribute('data-rich-uploads')).toBe(false);
});

it("main window: DesktopWork hands its pane the session's note upload", async () => {
  const db = await localDb();
  await ownEverything(db);
  const uploadToNote = vi.fn(async () => ({ id: 94, original_name: 'brief.pdf' }));
  render(<DesktopWork db={db} today={TODAY} online transport={async () => ({ status: 404, headers: {}, body: null })} attachments={{ uploadToNote } as never} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  fireEvent.click(await screen.findByRole('link', { name: /Running order/ }));
  const box = (await richBox('Note')).closest('[data-rich]') as HTMLElement;

  await attach(box);
  await waitFor(() => expect(uploadToNote).toHaveBeenCalledWith(GALA, 700, picked));
});
