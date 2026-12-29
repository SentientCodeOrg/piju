/**
 * `mountRichBox()` — the mounting layer moved here from
 * `resources/js/web/app/task/taskRichEditor.ts` (phase 2 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`, design D2). What
 * this file proves is the transport-agnostic half: the chrome is injected
 * synchronously, `fill()` is called with the permission gate, `onCommit`/
 * `onInput` reach the right native events, each mount keeps its own
 * debounce state, teardown unwires before it clears the chrome, and the
 * four ports (`people`, `links`, `upload`, `pick`) are called and gated
 * exactly as the URLs they replaced were.
 *
 * ⚠️ `window.TasksRichEditor` IS SET DIRECTLY, NOT THROUGH `web/seams.ts`'s
 * `richEditor()` — `host.ts` cannot import `seams.ts` (its own top
 * docblock), so it reads the global itself, and this file mirrors that.
 *
 * ⚠️ `vi.doMock` PER TEST, NOT `vi.mock` AT THE TOP, matching
 * `web/__tests__/richEditor.test.ts` — `host.ts` memoises its own load of
 * `./editor` in a module-level `let`, so a fresh module per test is the
 * only way to prove the retry-after-failure behaviour and the per-mount
 * debounce counters do not bleed into each other.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { richLabels } from '../../../ui/app/__tests__/richLabels';
import type { LinkGroup, Person, RichBoxIsland, RichBoxPorts, StoredUpload } from '../host';

interface FakeRichEditor {
  fill: ReturnType<typeof vi.fn>;
  wire: ReturnType<typeof vi.fn>;
  unwire: ReturnType<typeof vi.fn>;
  knowPeople: ReturnType<typeof vi.fn>;
  showLinks: ReturnType<typeof vi.fn>;
}

function fakeEditor(): FakeRichEditor {
  return {
    fill: vi.fn(),
    wire: vi.fn(),
    unwire: vi.fn(),
    knowPeople: vi.fn(),
    showLinks: vi.fn(),
  };
}

function island(overrides: Partial<RichBoxIsland> = {}): RichBoxIsland {
  return {
    chrome: {
      box: 'box-1',
      value: 'value-1',
      placeholder: 'Write it',
      label: 'Description',
      mentions: true,
      taskLinks: true,
    },
    labels: richLabels(),
    seededHtml: '<p>Seed</p>',
    markdown: 'Seed',
    boxId: 'box-1',
    valueId: 'value-1',
    editable: true,
    ...overrides,
  };
}

/**
 * A host, plus the hidden field BESIDE it — production's own shape. See
 * `taskRichEditor.test.ts`'s identical helper, before this file existed.
 */
function newHost(valueId = 'value-1'): HTMLDivElement {
  const host = document.createElement('div');

  document.body.appendChild(host);

  const field = document.createElement('textarea');

  field.id = valueId;
  field.hidden = true;
  document.body.appendChild(field);

  return host;
}

interface FakePickFilesWith {
  pickFilesWith: ReturnType<typeof vi.fn>;
}

/**
 * A fresh `host.ts`, over an `./editor` chunk that counts its own loads and
 * fails on demand — `richEditor.test.ts`'s own `freshLoader()`, restated.
 *
 * @param failEditorFor How many attempts at `./editor` should throw before
 *        it starts succeeding. `0` never fails.
 */
async function freshHost(failEditorFor = 0): Promise<{
  mountRichBox: (host: HTMLElement, island: RichBoxIsland, ports?: RichBoxPorts) => () => void;
  attempts: { editor: number };
  pickFilesWith: ReturnType<typeof vi.fn>;
}> {
  const attempts = { editor: 0 };
  const pickFilesWith = vi.fn();

  vi.resetModules();

  vi.doMock('../editor', (): FakePickFilesWith => {
    attempts.editor += 1;

    if (attempts.editor <= failEditorFor) {
      throw new Error('Failed to fetch dynamically imported module');
    }

    return { pickFilesWith };
  });

  const { mountRichBox } = await import('../host');

  return { mountRichBox, attempts, pickFilesWith };
}

beforeEach(() => {
  document.body.innerHTML = '';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock('../editor');
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

describe('mountRichBox', () => {
  it('injects the chrome synchronously, before ./editor even resolves', async () => {
    const { mountRichBox } = await freshHost();
    const host = newHost();

    mountRichBox(host, island());

    expect(host.querySelector('#box-1')).not.toBeNull();
  });

  it('wires and fills the box once the module loads, with the editable flag it was given', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();

    const host = newHost();

    mountRichBox(host, island({ editable: false, seededHtml: '<p>Hi</p>', markdown: 'Hi' }));

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    await vi.waitFor(() => expect(editor.wire).toHaveBeenCalledWith(document.getElementById('box-1')));

    expect(editor.fill).toHaveBeenCalledWith('box-1', '<p>Hi</p>', 'Hi', false);
  });

  it('keeps looking when the editor is not on window yet, and wires once it is', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();
    const host = newHost();

    mountRichBox(host, island());

    await vi.advanceTimersByTimeAsync(0);

    expect(editor.wire).not.toHaveBeenCalled();

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    await vi.advanceTimersByTimeAsync(60);

    expect(editor.wire).toHaveBeenCalledWith(document.getElementById('box-1'));
    expect(editor.fill).toHaveBeenCalled();
  });

  it('gives up after its last look and says so, rather than failing in silence', async () => {
    const { mountRichBox } = await freshHost();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mountRichBox(newHost(), island());

    await vi.advanceTimersByTimeAsync(1000);

    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0][0])).toContain('never wired this box');
  });

  it('stops looking the moment the box is torn down', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();

    const off = mountRichBox(newHost(), island());

    off();

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    await vi.advanceTimersByTimeAsync(1000);

    expect(editor.wire).not.toHaveBeenCalled();
  });

  it('wires the box that carries the picker attributes, never the host above it', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    const host = newHost();

    mountRichBox(host, island());

    await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

    const wired = editor.wire.mock.calls[0][0] as HTMLElement;

    expect(wired.id).toBe('box-1');
    expect(wired.hasAttribute('data-rich-mentions')).toBe(true);
    expect(wired).not.toBe(host);
  });

  it('never throws when the module has not published window.TasksRichEditor yet', async () => {
    const { mountRichBox } = await freshHost();
    const host = newHost();

    expect(() => mountRichBox(host, island())).not.toThrow();
  });

  describe('people port', () => {
    it('calls people() and hands the answer to knowPeople, only when the port is given', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const people = vi.fn(async (): Promise<Person[]> => [{ id: 1, name: 'Marco' }]);
      const host = newHost();

      mountRichBox(host, island(), { people });

      await vi.waitFor(() => expect(editor.knowPeople).toHaveBeenCalledWith([{ id: 1, name: 'Marco' }]));
      expect(people).toHaveBeenCalledTimes(1);
    });

    it('never calls knowPeople when no people port is given', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      mountRichBox(newHost(), island());

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      expect(editor.knowPeople).not.toHaveBeenCalled();
    });
  });

  describe('links port', () => {
    it('answers a tasks:rich-task-query after the debounce, and closes with an empty answer on a null query', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const links = vi.fn(async (): Promise<LinkGroup[]> => [{ key: 'tasks', label: 'Tasks', items: [] }]);
      const host = newHost();

      mountRichBox(host, island(), { links });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = host.querySelector('#box-1') as Element;

      box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'boo', length: 3 } }));

      // Nothing yet — the 180ms debounce, a throttle it is not.
      expect(links).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(180);

      expect(links).toHaveBeenCalledWith('boo');
      await vi.waitFor(() =>
        expect(editor.showLinks).toHaveBeenCalledWith(box, [{ key: 'tasks', label: 'Tasks', items: [] }], 3)
      );

      // A null query — the caret has left a link — closes the menu with no
      // lookup at all.
      box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: null } }));
      await vi.advanceTimersByTimeAsync(180);

      expect(links).toHaveBeenCalledTimes(1);
    });

    it('shows an empty answer when the port rejects', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const links = vi.fn(() => Promise.reject(new Error('offline')));
      const host = newHost();

      mountRichBox(host, island(), { links });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = host.querySelector('#box-1') as Element;

      box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'boo', length: 3 } }));
      await vi.advanceTimersByTimeAsync(180);

      await vi.waitFor(() => expect(editor.showLinks).toHaveBeenCalledWith(box, [], 3));
    });

    /**
     * Finding 6 of the phase-2 review: the old `read()` never threw
     * synchronously. A port that does (a bridge call that throws rather
     * than rejecting) used to escape the `.then/.catch` chain entirely,
     * since the call happened inside the `setTimeout` callback, before any
     * `.catch` was attached.
     */
    it('shows an empty answer when the port throws synchronously, not just when it rejects', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const links = vi.fn((): Promise<LinkGroup[]> => {
        throw new Error('bridge error');
      });
      const host = newHost();

      mountRichBox(host, island(), { links });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = host.querySelector('#box-1') as Element;

      box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'boo', length: 3 } }));
      await vi.advanceTimersByTimeAsync(180);

      await vi.waitFor(() => expect(editor.showLinks).toHaveBeenCalledWith(box, [], 3));
    });

    it('never wires tasks:rich-task-query when no links port is given', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const host = newHost();

      mountRichBox(host, island());

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = host.querySelector('#box-1') as Element;

      expect(() =>
        box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'boo', length: 3 } }))
      ).not.toThrow();
    });

    /**
     * ⚠️ THE DEFECT `task-drawer.js`'s OWN `answerTaskQuery(boxId)` NAMES.
     * Two independent `mountRichBox()` calls must never share a debounce
     * counter, or the second box's lookup being cancelled makes the first
     * box's already-in-flight answer read as stale.
     */
    it('keeps each mount\'s own debounce counter', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const descriptionAnswer: LinkGroup[] = [{ key: 'd', label: 'Description answer', items: [] }];
      const commentAnswer: LinkGroup[] = [{ key: 'c', label: 'Comment answer', items: [] }];

      const descriptionLinks = vi.fn(async () => descriptionAnswer);
      const commentLinks = vi.fn(async () => commentAnswer);

      const descriptionHost = newHost();
      const commentHost = newHost('value-2');

      mountRichBox(descriptionHost, island(), { links: descriptionLinks });
      mountRichBox(
        commentHost,
        island({
          chrome: {
            box: 'box-2',
            value: 'value-2',
            placeholder: 'Write a comment',
            label: 'Comments',
            mentions: true,
            taskLinks: true,
          },
          boxId: 'box-2',
          valueId: 'value-2',
        }),
        { links: commentLinks }
      );

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalledTimes(2));

      const descriptionBox = document.getElementById('box-1') as Element;
      const commentBox = document.getElementById('box-2') as Element;

      descriptionBox.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'boo', length: 3 } }));
      commentBox.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'coo', length: 3 } }));

      await vi.advanceTimersByTimeAsync(180);

      await vi.waitFor(() => expect(editor.showLinks).toHaveBeenCalledWith(descriptionBox, descriptionAnswer, 3));
      expect(editor.showLinks).toHaveBeenCalledWith(commentBox, commentAnswer, 3);
    });
  });

  describe('subtask port', () => {
    it('forwards tasks:rich-subtask to the port with the selection it carried', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const subtask = vi.fn();
      const host = newHost();

      mountRichBox(host, island(), { subtask });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;

      box.dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: 'Book the venue' } }));
      expect(subtask).toHaveBeenCalledWith('Book the venue');

      box.dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: '' } }));
      expect(subtask).toHaveBeenLastCalledWith('');
    });

    it('never wires tasks:rich-subtask when no subtask port is given', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const host = newHost();

      mountRichBox(host, island());

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;

      expect(() =>
        box.dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: 'Book the venue' } }))
      ).not.toThrow();
    });
  });

  describe('upload port', () => {
    function dispatchUpload(
      box: Element,
      overrides: Partial<{ file: File; image: boolean; done: ReturnType<typeof vi.fn>; failed: ReturnType<typeof vi.fn> }> = {}
    ): { file: File; done: ReturnType<typeof vi.fn>; failed: ReturnType<typeof vi.fn> } {
      const file = overrides.file ?? new File(['%PDF-1.4'], 'plan.pdf', { type: 'application/pdf' });
      const done = overrides.done ?? vi.fn();
      const failed = overrides.failed ?? vi.fn();

      box.dispatchEvent(
        new CustomEvent('tasks:rich-upload', {
          detail: { file, image: overrides.image ?? false, done, failed },
        })
      );

      return { file, done, failed };
    }

    it('calls the port with the file and image flag, and answers done() with what it resolves', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const stored: StoredUpload = { id: 42, name: 'plan.pdf', url: '/attachments/42/preview' };
      const upload = vi.fn(async () => stored);
      const host = newHost();

      mountRichBox(host, island(), { upload });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;
      const { file, done, failed } = dispatchUpload(box, { image: true });

      expect(upload).toHaveBeenCalledWith(file, true);
      await vi.waitFor(() => expect(done).toHaveBeenCalledWith(stored));
      expect(failed).not.toHaveBeenCalled();
    });

    it('calls failed() when the port resolves null', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const upload = vi.fn(async () => null);
      const host = newHost();

      mountRichBox(host, island(), { upload });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;
      const { done, failed } = dispatchUpload(box);

      await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
      expect(done).not.toHaveBeenCalled();
    });

    /**
     * Finding 6 of the phase-2 review: the port's promise had no `.catch`,
     * so a rejecting native port (a bridge error, a thrown promise) left
     * `failed()` unanswered — the chip spins `is-working` forever and the
     * image placeholder never resolves. The web's own adapter never
     * rejects, so this was latent.
     */
    it('calls failed() when the port rejects, not just when it resolves null', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const upload = vi.fn(() => Promise.reject(new Error('bridge error')));
      const host = newHost();

      mountRichBox(host, island(), { upload });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;
      const { done, failed } = dispatchUpload(box);

      await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
      expect(done).not.toHaveBeenCalled();
    });

    it('answers failed() with no call to the port when the box has no file to send', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const upload = vi.fn(async () => null);
      const host = newHost();

      mountRichBox(host, island(), { upload });

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;
      const failed = vi.fn();

      box.dispatchEvent(new CustomEvent('tasks:rich-upload', { detail: { failed } }));

      expect(failed).toHaveBeenCalledTimes(1);
      expect(upload).not.toHaveBeenCalled();
    });

    it('never wires tasks:rich-upload when no upload port is given', async () => {
      const { mountRichBox } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const host = newHost();

      mountRichBox(host, island());

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      const box = document.getElementById('box-1') as Element;
      const { done, failed } = dispatchUpload(box);

      expect(done).not.toHaveBeenCalled();
      expect(failed).not.toHaveBeenCalled();
    });
  });

  describe('pick port', () => {
    it('hands pickFilesWith a function wrapping the port, once wired', async () => {
      const { mountRichBox, pickFilesWith } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const pick = vi.fn(async () => [new File([], 'x.png')]);
      const host = newHost();

      mountRichBox(host, island(), { pick });

      await vi.waitFor(() => expect(pickFilesWith).toHaveBeenCalledTimes(1));

      const box = document.getElementById('box-1');
      const wrapped = pickFilesWith.mock.calls[0][1] as (imagesOnly: boolean) => Promise<File[]>;

      expect(pickFilesWith).toHaveBeenCalledWith(box, expect.any(Function));

      await wrapped(true);
      expect(pick).toHaveBeenCalledWith(true);
    });

    it('never calls pickFilesWith when no pick port is given', async () => {
      const { mountRichBox, pickFilesWith } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      mountRichBox(newHost(), island());

      await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

      expect(pickFilesWith).not.toHaveBeenCalled();
    });

    it('clears pickFilesWith on teardown when a pick port was given', async () => {
      const { mountRichBox, pickFilesWith } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const pick = vi.fn(async () => []);
      const off = mountRichBox(newHost(), island(), { pick });

      await vi.waitFor(() => expect(pickFilesWith).toHaveBeenCalledTimes(1));

      const box = document.getElementById('box-1');

      off();

      expect(pickFilesWith).toHaveBeenLastCalledWith(box, null);
    });

    /**
     * Finding 5 of the phase-2 review: `pickFilesWith` used to be one
     * module-global, set and cleared on every mount/teardown. The desktop
     * mounts the description and the composer at once; tearing down either
     * one nulled the OTHER's picker out from under it. Two boxes, two
     * pickers, each keyed by its own element — closing one must leave the
     * other's picker intact.
     */
    it('never lets one box\'s teardown clear another box\'s picker', async () => {
      const { mountRichBox, pickFilesWith } = await freshHost();
      const editor = fakeEditor();

      (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

      const pickA = vi.fn(async () => []);
      const pickB = vi.fn(async () => []);

      const offA = mountRichBox(newHost('value-a'), island({ boxId: 'box-a', valueId: 'value-a', chrome: { ...island().chrome, box: 'box-a', value: 'value-a' } }), { pick: pickA });
      const offB = mountRichBox(newHost('value-b'), island({ boxId: 'box-b', valueId: 'value-b', chrome: { ...island().chrome, box: 'box-b', value: 'value-b' } }), { pick: pickB });

      await vi.waitFor(() => expect(pickFilesWith).toHaveBeenCalledTimes(2));

      const boxA = document.getElementById('box-a');
      const boxB = document.getElementById('box-b');

      offA();

      // Box A's own picker is cleared…
      expect(pickFilesWith).toHaveBeenCalledWith(boxA, null);
      // …but box B was never told to clear anything.
      expect(pickFilesWith).not.toHaveBeenCalledWith(boxB, null);

      offB();

      expect(pickFilesWith).toHaveBeenLastCalledWith(boxB, null);
    });
  });

  it('runs onInput on the box\'s native input, and onCommit on the field\'s native change', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    const onInput = vi.fn();
    const onCommit = vi.fn();
    const host = newHost();

    mountRichBox(host, island({ onInput, onCommit }));

    await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

    const box = document.getElementById('box-1') as Element;
    const field = document.getElementById('value-1') as HTMLTextAreaElement;

    field.value = 'typed so far';
    box.dispatchEvent(new Event('input', { bubbles: true }));

    expect(onInput).toHaveBeenCalledWith('typed so far');
    expect(onCommit).not.toHaveBeenCalled();

    field.value = 'committed';
    field.dispatchEvent(new Event('change'));

    expect(onCommit).toHaveBeenCalledWith('committed');
  });

  it('unwires before clearing the markup, and leaves its own listeners attached until then', async () => {
    const { mountRichBox } = await freshHost();
    const editor = fakeEditor();

    (window as unknown as { TasksRichEditor: FakeRichEditor }).TasksRichEditor = editor;

    const onCommit = vi.fn();
    const host = newHost();

    const teardown = mountRichBox(host, island({ onCommit }));

    await vi.waitFor(() => expect(editor.wire).toHaveBeenCalled());

    const order: string[] = [];

    editor.unwire.mockImplementation(() => {
      order.push('unwire');
      expect(host.innerHTML).not.toBe('');
    });

    const field = document.getElementById('value-1') as HTMLTextAreaElement;

    teardown();

    expect(order).toEqual(['unwire']);
    expect(host.innerHTML).toBe('');

    field.value = 'last word on the way out';
    field.dispatchEvent(new Event('change'));

    expect(onCommit).toHaveBeenCalledWith('last word on the way out');
  });
});
