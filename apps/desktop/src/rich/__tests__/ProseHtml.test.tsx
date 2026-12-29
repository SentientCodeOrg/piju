import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { ProseHtml, readProse, useDesktopProse, type DesktopProse } from '../ProseHtml';

afterEach(cleanup);

const prose = { people: [], wiki: new Map<string, number>(), links: async () => [] };

// Phase I: the read view draws this app's own image from the cache; a remote one stays its alt text.
it('draws an attachment image from the cache and a remote one as its alt text', async () => {
  const image = vi.fn().mockResolvedValue('asset://localhost/cache/attachments/5-p1-image');
  const { container } = render(<ProseHtml markdown={'![hall](/attachments/5/preview) ![far](https://example.com/a.png)'} prose={{ ...prose, image }} />);
  const img = container.querySelector('img')!;

  expect(img.getAttribute('src')).toBe('/attachments/5/preview');
  await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/cache/attachments/5-p1-image'));
  expect(image).toHaveBeenCalledWith(5);
  expect(container.querySelectorAll('img')).toHaveLength(1);
  expect(container.querySelector('.tasks-image-alt')!.textContent).toBe('far');
});

it('keeps the stand-in when nothing answers — offline, uncached, or no prose yet', async () => {
  const { container } = render(<ProseHtml markdown={'![hall](/attachments/5/preview)'} prose={null} />);
  const img = container.querySelector('img')!;

  expect(img.getAttribute('srcset')).toBeTruthy();
  expect(img.getAttribute('srcset')).not.toContain('asset:');
  expect(img.title).toBe('hall');
});

it('asks again once the board\'s prose arrives after the first paint', async () => {
  const markdown = '![hall](/attachments/5/preview)';
  const view = render(<ProseHtml markdown={markdown} prose={null} />);
  const img = view.container.querySelector('img')!;
  view.rerender(<ProseHtml markdown={markdown} prose={{ ...prose, image: async () => 'asset://localhost/5' }} />);
  await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
});

// A note's `[[Own title]]` never links itself, as `NoteWikiLinks`' `$exclude`: the next namesake, else unwritten.
it('reads the open note out of its own wiki links', async () => {
  const notes = [{ id: 3, title: 'Rota' }, { id: 9, title: 'rota' }, { id: 4, title: 'Plan' }];
  const db = { all: async (sql: string) => (sql.includes('from notes') ? notes : []) } as unknown as Db;
  const html = (prose: DesktopProse) => render(<ProseHtml markdown={'[[Rota]] [[Plan]]'} prose={prose} />).container.innerHTML;

  expect(html(await readProse(db, 1, 2))).toContain('href="/notes/3/open"');
  expect(html(await readProse(db, 1, 2, 3))).toContain('href="/notes/9/open"');
  expect(html(await readProse(db, 1, 2, 4))).toContain('tasks-wiki--unwritten" data-wiki-title="Plan"');
});

it('re-reads for another note of the same board, stays mounted, and the open note never links itself in between', async () => {
  const db = { all: async (sql: string) => (sql.includes('from notes') ? [{ id: 3, title: 'Rota' }] : []) } as unknown as Db;
  const view = renderHook(({ exclude }) => useDesktopProse(db, { tenantId: 1, spaceId: 2, exclude }, 0), { initialProps: { exclude: 5 } });
  await waitFor(() => expect(view.result.current?.wiki.get('rota')).toBe(3));

  view.rerender({ exclude: 3 });
  expect(view.result.current).not.toBeNull();
  expect(view.result.current?.wiki.has('rota')).toBe(false);
  await waitFor(() => expect(view.result.current?.wiki.has('rota')).toBe(false));
});
