/**
 * One editor box per page, mounted through the real `mountEditorBox` on the
 * engine `?engine=rich|prose` names (plan §7 P0). Never two engines in one
 * document: `proseEditor/mount.ts` throws under the old roster (§4.2).
 *
 * `run.mjs` drives it through the globals below; the ports are stubs with
 * fixed answers so both engines see the same world.
 */
import '../../resources/css/tokens.css';
import '../../resources/css/shared/rich.css';
import '../../resources/css/app-drawer.css';

import { toHtml, type HtmlContext } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { setLinkTitleRequest } from '../../resources/js/web/linkTitle';
import { mountEditorBox } from '../../resources/js/web/editorBox';

type Kind = 'description' | 'comment' | 'commentEdit' | 'note';

const engine = new URLSearchParams(location.search).get('engine') === 'prose' ? 'prose' : 'rich';
const meta = document.createElement('meta');

meta.name = 'piju-editor';
meta.content = engine + ' off';
document.head.appendChild(meta);

const PEOPLE = [
  { id: 18, name: 'Nika Anglani', username: 'nika' },
  { id: 21, name: 'Bea Rossi', username: 'bea' },
];
const NOTES: Record<string, number> = { rota: 3, 'cash-up plan': 12 };
const ctx: HtmlContext = {
  mention: (id) => PEOPLE.find((one) => one.id === id)?.name ?? null,
  unknown: 'someone',
  wiki: (title) => NOTES[title.trim().toLowerCase()] ?? null,
  hrefs: 'server',
};

// L3: the pasted-link title, stubbed under the module both engines read (`linkTitle`'s request seam):
// stubbing `window.TasksLinkTitle` instead is overwritten when linkTitle.ts loads.
setLinkTitleRequest((url) => Promise.resolve({ url, title: 'Title of ' + new URL(url).host, host: new URL(url).host }));

// P1–P4: the server's `/markdown/preview`, stood in by the core renderer, on whichever engine this page runs.
const renderer = (markdown: string): string => toHtml(markdown, ctx);
const rendering = engine === 'prose'
  ? import('../../resources/js/web/proseEditor/mount').then((mod) => mod.renderPastesWith(renderer))
  : import('../../resources/js/web/rich/editor').then((mod) => mod.renderPastesWith(renderer));

const field = document.getElementById('field') as HTMLTextAreaElement;
const host = document.getElementById('host') as HTMLElement;
const counts = { input: 0, change: 0, subtasks: [] as string[], uploads: 0 };
let unmount: (() => void) | null = null;

field.addEventListener('change', () => counts.change++);

const harness = {
  engine,
  /** Mount `markdown` in a box of `kind`; resolves once the engine has wired it. */
  async mount(markdown: string, kind: Kind = 'description', editable = true, spec: Record<string, unknown> = {}): Promise<void> {
    const words = richEditorChrome.en;

    await rendering;
    unmount = mountEditorBox(host, {
      chrome: { ...words.specs[kind], ...spec, box: 'box', value: 'field' },
      labels: words.labels,
      seededHtml: toHtml(markdown, ctx),
      markdown,
      boxId: 'box',
      valueId: 'field',
      editable,
    }, {
      people: async () => PEOPLE,
      links: async (query) => [{ key: 'tasks', label: 'Tasks', items: [{ title: 'Book the venue ' + query, url: '/items/7', done: false }] }],
      upload: async (file) => (counts.uploads++, { id: 9, name: file.name, url: '/attachments/9/' + file.name }),
      subtask: (title) => counts.subtasks.push(title),
      names: async (ids) => Object.fromEntries(PEOPLE.filter((one) => ids.includes(one.id)).map((one) => [one.id, one.name])),
    });

    for (let i = 0; i < 100 && !host.querySelector('[data-rich-input][data-rich-wired="1"]'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    host.querySelector('[data-rich]')!.addEventListener('input', () => counts.input++);
  },
  /** The roster's `fill`, with `toHtml()`'s rendering as the host would pass it. */
  fill(markdown: string, editable = true): void {
    (window as unknown as { TasksRichEditor: { fill(id: string, html: string, md: string, e: boolean): void } })
      .TasksRichEditor.fill('box', toHtml(markdown, ctx), markdown, editable);
  },
  unmount(): void {
    unmount?.();
    unmount = null;
  },
  state(): { field: string; input: number; change: number; subtasks: string[]; uploads: number } {
    return { field: field.value, ...counts, subtasks: [...counts.subtasks] };
  },
};

(window as unknown as { harness: typeof harness }).harness = harness;
