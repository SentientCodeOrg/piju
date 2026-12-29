/**
 * `TaskRichBox` — fix batch V1's own suite for the React wrapper.
 * `mountTaskRichBox()` itself is `taskRichEditor.test.ts`'s job; what this
 * file proves is the wrapper's own reason for existing: the mount effect
 * runs once per `island.boxId` and never re-runs merely because
 * `TaskSurface.tsx` re-rendered with a fresh `onCommit`/`onInput` closure —
 * which would otherwise tear the editor down and rebuild it, losing the
 * reader's focus and caret, on every unrelated keystroke elsewhere on the
 * page (see this component's own top docblock).
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { buildRichEditor } from '../../../rich/chrome';
import { richLabels } from '../../../../ui/app/__tests__/richLabels';
import type { TaskRichBoxIsland } from '../taskRichEditor';

const { mountTaskRichBox } = vi.hoisted(() => ({
  mountTaskRichBox: vi.fn((_host: HTMLElement, _island: TaskRichBoxIsland): (() => void) => vi.fn()),
}));

vi.mock('../taskRichEditor', () => ({ mountTaskRichBox }));

import { TaskRichBox } from '../TaskRichBox';

function island(overrides: Partial<TaskRichBoxIsland> = {}): TaskRichBoxIsland {
  return {
    chrome: { box: 'box-1', value: 'value-1', placeholder: 'Write it', label: 'Description' },
    labels: richLabels(),
    seededHtml: '<p>Seed</p>',
    markdown: 'Seed',
    boxId: 'box-1',
    valueId: 'value-1',
    editable: true,
    ...overrides,
  };
}

describe('TaskRichBox', () => {
  it('mounts once, handing the host node and the island through', () => {
    mountTaskRichBox.mockClear();

    render(<TaskRichBox island={island()} testID="my-box" />);

    expect(mountTaskRichBox).toHaveBeenCalledTimes(1);

    const [host, passed] = mountTaskRichBox.mock.calls[0] as [HTMLElement, TaskRichBoxIsland];

    expect(host.getAttribute('data-testid')).toBe('my-box');
    expect(passed.boxId).toBe('box-1');
    // ⚠️ THE CHROME'S PROPS AND ITS WORDS, BOTH — this component rebuilds the
    // island field by field, so either one left out of that list arrives as
    // `undefined` and the box is drawn with no box.
    expect(passed.chrome).toEqual({
      box: 'box-1',
      value: 'value-1',
      placeholder: 'Write it',
      label: 'Description',
    });
    expect(passed.labels.bold).toBe('Bold');
  });

  /**
   * ⚠️ THE REGRESSION THIS FILE EXISTS FOR, AND IT SHIPPED ONCE. The island
   * handed down is rebuilt field by field rather than spread, so a callback
   * left out of that list arrives as `undefined` — and
   * `taskRichEditor.ts`'s guard for it is silent, which made the toolbar's
   * Sub-task button and `⌘⇧↵` dispatch `tasks:rich-subtask` at a box with no
   * listener on it. `taskRichEditor.test.ts` could not catch it: it calls
   * `mountTaskRichBox()` itself, with a complete island, skipping the one
   * layer that drops the field. Every callback the island carries needs a
   * case here for that reason.
   */
  it('forwards onSubtask, through the ref, to whatever mountTaskRichBox was handed', () => {
    mountTaskRichBox.mockClear();

    const onSubtaskOne = vi.fn();
    const { rerender } = render(<TaskRichBox island={island({ onSubtask: onSubtaskOne })} testID="my-box" />);

    const passed = mountTaskRichBox.mock.calls[0][1] as TaskRichBoxIsland;

    expect(passed.onSubtask).toBeDefined();

    passed.onSubtask?.('Book the venue');

    expect(onSubtaskOne).toHaveBeenCalledWith('Book the venue');

    // And the ref, not the mount-time closure — the same contract `onCommit`
    // is held to below.
    const onSubtaskTwo = vi.fn();

    rerender(<TaskRichBox island={island({ onSubtask: onSubtaskTwo })} testID="my-box" />);

    passed.onSubtask?.('Ring the caterer');

    expect(onSubtaskTwo).toHaveBeenCalledWith('Ring the caterer');
    expect(onSubtaskOne).toHaveBeenCalledTimes(1);
  });

  it('forwards onKept through the ref, and it still answers after the box unmounted (P6 review D-B)', () => {
    mountTaskRichBox.mockClear();

    const onKeptOne = vi.fn();
    const onKeptTwo = vi.fn();
    const { rerender, unmount } = render(<TaskRichBox island={island({ taskId: 9, onKept: onKeptOne })} testID="my-box" />);
    const passed = mountTaskRichBox.mock.calls[0][1] as TaskRichBoxIsland;

    rerender(<TaskRichBox island={island({ taskId: 9, onKept: onKeptTwo })} testID="my-box" />);
    unmount();
    passed.onKept?.('Typed', 'Stored', false);

    expect(onKeptTwo).toHaveBeenCalledWith('Typed', 'Stored', false);
    expect(onKeptOne).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE SAME REGRESSION `onSubtask` ABOVE GUARDS AGAINST, FOR FILE
   * UPLOADS — `uploadsUrl`/`onUploadError` left out of the field-by-field
   * rebuild would arrive at `taskRichEditor.ts` as `undefined`, and its own
   * guard for that (`if (island.uploadsUrl !== undefined)`) is silent: the
   * paperclip and the `/` menu's Image entry would draw (`chrome.uploads` is
   * a SEPARATE, server-computed flag — see `TaskRichBoxIsland.uploadsUrl`'s
   * own docblock) and pressing either would do nothing at all.
   */
  it('forwards uploadsUrl and onUploadError, the latter through the ref', () => {
    mountTaskRichBox.mockClear();

    const onUploadErrorOne = vi.fn();
    const { rerender } = render(
      <TaskRichBox
        island={island({ uploadsUrl: '/items/9/attachments', onUploadError: onUploadErrorOne })}
        testID="my-box"
      />
    );

    const passed = mountTaskRichBox.mock.calls[0][1] as TaskRichBoxIsland;

    expect(passed.uploadsUrl).toBe('/items/9/attachments');
    passed.onUploadError?.('Attachments of type .exe are not allowed.');
    expect(onUploadErrorOne).toHaveBeenCalledWith('Attachments of type .exe are not allowed.');

    // And the ref, not the mount-time closure — the same contract `onCommit`
    // and `onSubtask` are held to.
    const onUploadErrorTwo = vi.fn();

    rerender(
      <TaskRichBox
        island={island({ uploadsUrl: '/items/9/attachments', onUploadError: onUploadErrorTwo })}
        testID="my-box"
      />
    );

    passed.onUploadError?.('Attachment exceeds the 25 MB limit.');

    expect(onUploadErrorTwo).toHaveBeenCalledWith('Attachment exceeds the 25 MB limit.');
    expect(onUploadErrorOne).toHaveBeenCalledTimes(1);
  });

  it('does not remount on a re-render that keeps the same boxId, even with fresh callbacks', () => {
    mountTaskRichBox.mockClear();

    const onCommitOne = vi.fn();
    const { rerender } = render(<TaskRichBox island={island({ onCommit: onCommitOne })} testID="my-box" />);

    expect(mountTaskRichBox).toHaveBeenCalledTimes(1);

    // A fresh island object, a fresh `onCommit` closure, same `boxId` — the
    // exact shape `TaskSurface.tsx` builds on every one of its own renders.
    const onCommitTwo = vi.fn();

    rerender(<TaskRichBox island={island({ onCommit: onCommitTwo, markdown: 'Something else now' })} testID="my-box" />);

    expect(mountTaskRichBox).toHaveBeenCalledTimes(1);
  });

  it('calls the LATEST onCommit even though the mount effect only ran once', () => {
    mountTaskRichBox.mockClear();

    const onCommitOne = vi.fn();
    const { rerender } = render(<TaskRichBox island={island({ onCommit: onCommitOne })} testID="my-box" />);

    const onCommitTwo = vi.fn();

    rerender(<TaskRichBox island={island({ onCommit: onCommitTwo })} testID="my-box" />);

    // The island `mountTaskRichBox` was actually called with wraps the ref,
    // so calling ITS `onCommit` now must reach the SECOND render's callback,
    // never the first render's stale one.
    const passedIsland = mountTaskRichBox.mock.calls[0][1] as TaskRichBoxIsland;

    passedIsland.onCommit?.('typed after the rerender');

    expect(onCommitOne).not.toHaveBeenCalled();
    expect(onCommitTwo).toHaveBeenCalledWith('typed after the rerender');
  });

  it('remounts when boxId genuinely changes — a different task', () => {
    mountTaskRichBox.mockClear();

    const teardownOne = vi.fn();

    mountTaskRichBox.mockReturnValueOnce(teardownOne);

    const { rerender } = render(<TaskRichBox island={island({ boxId: 'task-1-description-box' })} testID="my-box" />);

    rerender(<TaskRichBox island={island({ boxId: 'task-2-description-box' })} testID="my-box" />);

    expect(teardownOne).toHaveBeenCalledTimes(1);
    expect(mountTaskRichBox).toHaveBeenCalledTimes(2);
  });

  it('tears down on unmount', () => {
    mountTaskRichBox.mockClear();

    const teardown = vi.fn();

    mountTaskRichBox.mockReturnValueOnce(teardown);

    const { unmount } = render(<TaskRichBox island={island()} testID="my-box" />);

    unmount();

    expect(teardown).toHaveBeenCalledTimes(1);
  });
});

/**
 * `rows` — the 640px row-count override (`TaskRichBox.tsx`'s own docblock).
 * These stub `mountTaskRichBox` to actually build the chrome, the one thing
 * the shared mock above never does, because this effect looks up the box by
 * `document.getElementById(island.boxId)` — the same element the real
 * `mountTaskRichBox` puts into the host with `buildRichEditor()` — and has
 * nothing to act on otherwise.
 */
describe('rows — the 640px row-count override', () => {
  function mountRealMarkup(): void {
    mountTaskRichBox.mockImplementationOnce((host: HTMLElement, isl: TaskRichBoxIsland) => {
      host.replaceChildren(buildRichEditor(isl.chrome, isl.labels));

      return vi.fn();
    });
  }

  it('sets --rich-rows on the box\'s own root when rows is given', () => {
    mountTaskRichBox.mockClear();
    mountRealMarkup();

    render(<TaskRichBox island={island({ boxId: 'box-1' })} rows={3} testID="my-box" />);

    expect((document.getElementById('box-1') as HTMLElement).style.getPropertyValue('--rich-rows')).toBe('3');
  });

  it('touches nothing when rows is undefined — a caller with no opinion (the comment-edit box) keeps whatever the server baked in', () => {
    mountTaskRichBox.mockClear();
    mountTaskRichBox.mockImplementationOnce((host: HTMLElement, isl: TaskRichBoxIsland) => {
      // `chrome.rows`'s own inline style, which the SERVER still decides —
      // see `taskRichEditor.ts`'s real `mountTaskRichBox`.
      host.replaceChildren(buildRichEditor({ ...isl.chrome, rows: 3 }, isl.labels));

      return vi.fn();
    });

    render(<TaskRichBox island={island({ boxId: 'box-1' })} testID="my-box" />);

    expect((document.getElementById('box-1') as HTMLElement).style.getPropertyValue('--rich-rows')).toBe('3');
  });

  it('updates --rich-rows live when rows changes, with no remount', () => {
    mountTaskRichBox.mockClear();
    mountRealMarkup();

    const { rerender } = render(<TaskRichBox island={island({ boxId: 'box-1' })} rows={5} testID="my-box" />);

    expect((document.getElementById('box-1') as HTMLElement).style.getPropertyValue('--rich-rows')).toBe('5');

    rerender(<TaskRichBox island={island({ boxId: 'box-1' })} rows={3} testID="my-box" />);

    expect((document.getElementById('box-1') as HTMLElement).style.getPropertyValue('--rich-rows')).toBe('3');
    // ⚠️ THE WHOLE POINT — a `narrow` flip while the reader is mid-sentence
    // must never tear the box down. See `TaskRichBox.tsx`'s own docblock.
    expect(mountTaskRichBox).toHaveBeenCalledTimes(1);
  });

  it('does nothing, and does not throw, when the box is not in the document', () => {
    mountTaskRichBox.mockClear();
    // The DEFAULT mock — no markup applied, so `island.boxId` resolves nothing.

    expect(() => render(<TaskRichBox island={island({ boxId: 'no-such-box' })} rows={3} testID="my-box" />)).not.toThrow();
  });
});

/**
 * ⚠️ FIXER ROUND — DEFECT 1. `onPopout`'s own effect looks the box up by
 * `document.getElementById(island.boxId)` exactly the way `rows`'s effect
 * just above does, and for the same reason — see `TaskRichBox.tsx`'s own
 * docblock on it. `mountRealMarkup()` is redeclared here rather than
 * hoisted out of the `rows` describe above: it is three lines, and this
 * file already accepts the duplication for `rows` itself (`rerender` etc.)
 * in exchange for each block reading standalone.
 */
describe('onPopout — DEFECT 1\'s own overflow signal', () => {
  function mountRealMarkup(): void {
    mountTaskRichBox.mockImplementationOnce((host: HTMLElement, isl: TaskRichBoxIsland) => {
      host.replaceChildren(buildRichEditor(isl.chrome, isl.labels));

      return vi.fn();
    });
  }

  it('forwards the event\'s own open value, true and then false', () => {
    mountTaskRichBox.mockClear();
    mountRealMarkup();

    const onPopout = vi.fn();

    render(<TaskRichBox island={island({ boxId: 'box-1' })} onPopout={onPopout} testID="my-box" />);

    const box = document.getElementById('box-1') as HTMLElement;

    box.dispatchEvent(new CustomEvent('tasks:rich-popout', { detail: { open: true } }));
    // Red-making edit: drop the `onPopoutRef.current?.(...)` call from the
    // listener `TaskRichBox.tsx` attaches.
    expect(onPopout).toHaveBeenLastCalledWith(true);

    box.dispatchEvent(new CustomEvent('tasks:rich-popout', { detail: { open: false } }));
    expect(onPopout).toHaveBeenLastCalledWith(false);
  });

  // The same regression `onSubtask`/`onUploadError` above guard against:
  // a callback read at mount time rather than through a ref would keep
  // answering to a stale closure after `TaskSurface.tsx` re-renders with a
  // fresh one, which happens on every keystroke elsewhere on the page.
  it('calls the LATEST onPopout even though the listener effect only ran once', () => {
    mountTaskRichBox.mockClear();
    mountRealMarkup();

    const onPopoutOne = vi.fn();
    const { rerender } = render(
      <TaskRichBox island={island({ boxId: 'box-1' })} onPopout={onPopoutOne} testID="my-box" />
    );

    const onPopoutTwo = vi.fn();

    rerender(<TaskRichBox island={island({ boxId: 'box-1' })} onPopout={onPopoutTwo} testID="my-box" />);

    const box = document.getElementById('box-1') as HTMLElement;

    box.dispatchEvent(new CustomEvent('tasks:rich-popout', { detail: { open: true } }));

    expect(onPopoutOne).not.toHaveBeenCalled();
    expect(onPopoutTwo).toHaveBeenCalledWith(true);
  });

  it('removes its listener on unmount', () => {
    mountTaskRichBox.mockClear();
    mountRealMarkup();

    const onPopout = vi.fn();
    const { unmount } = render(
      <TaskRichBox island={island({ boxId: 'box-1' })} onPopout={onPopout} testID="my-box" />
    );

    const box = document.getElementById('box-1') as HTMLElement;

    unmount();
    box.dispatchEvent(new CustomEvent('tasks:rich-popout', { detail: { open: true } }));

    // Red-making edit: drop the `() => box.removeEventListener(...)` cleanup
    // from the effect.
    expect(onPopout).not.toHaveBeenCalled();
  });

  it('does nothing, and does not throw, when the box is not in the document', () => {
    mountTaskRichBox.mockClear();
    // The DEFAULT mock — no markup applied, so `island.boxId` resolves nothing.

    expect(() =>
      render(<TaskRichBox island={island({ boxId: 'no-such-box' })} onPopout={vi.fn()} testID="my-box" />)
    ).not.toThrow();
  });
});

/**
 * ⚠️ THE DEFECT THIS FILE MISSED THE FIRST TIME, AND THE ONLY REASON IT WAS
 * FOUND IS THAT SOMEBODY OPENED A BROWSER.
 *
 * `web/rich/editor.ts` stores nothing itself. It MIRRORS the contenteditable into
 * a plain field named by `data-rich-value`, and `taskRichEditor.ts` looks that
 * element up by id behind `if (field !== null)` — a silent guard. The first
 * version of `TaskRichBox` rendered only the host `<div>`, so the field never
 * existed: the box painted, the toolbar appeared, Bold wrapped the selection
 * in `<b>` on screen, and `GET /items/506` still returned the description
 * unchanged. `tsc` was clean and 122 tests passed over a save path that could
 * not save.
 *
 * These two assert the DOM the mount function actually needs, not the call it
 * is given.
 */
describe('the field web/rich/editor.ts mirrors into', () => {
  it('renders an element with the island\'s own valueId', () => {
    render(<TaskRichBox island={island({ valueId: 'task-9-description-body' })} />);

    // Red-making edit: delete the <textarea> from TaskRichBox's return.
    expect(document.getElementById('task-9-description-body')).not.toBeNull();
  });

  it('seeds it with the markdown, so a save before the first keystroke stores the note', () => {
    render(<TaskRichBox island={island({ valueId: 'task-9-description-body', markdown: '# Already written' })} />);

    const field = document.getElementById('task-9-description-body') as HTMLTextAreaElement | null;

    // Red-making edit: drop `defaultValue` from that <textarea>. The box would
    // still mount and still look right; only a save landing before the reader
    // typed would silently store an empty description — `NoteEditorWire`'s own
    // recorded bug.
    expect(field?.value).toBe('# Already written');
  });
});

/** P6: the description's live room. `taskId` rides through the field-by-field list; `prose:room` reaches `island.onRoom`. */
describe('the live room — collab plan P6', () => {
  it('forwards taskId to the mount and the box\'s prose:room events to the latest onRoom', () => {
    mountTaskRichBox.mockClear();
    mountTaskRichBox.mockImplementationOnce((host: HTMLElement, isl: TaskRichBoxIsland) => {
      host.replaceChildren(buildRichEditor(isl.chrome, isl.labels));

      return vi.fn();
    });

    const one = vi.fn();
    const { rerender } = render(<TaskRichBox island={island({ boxId: 'box-1', taskId: 5, onRoom: one })} testID="my-box" />);

    expect((mountTaskRichBox.mock.calls[0]![1] as TaskRichBoxIsland).taskId).toBe(5);

    const two = vi.fn();

    rerender(<TaskRichBox island={island({ boxId: 'box-1', taskId: 5, onRoom: two })} testID="my-box" />);

    const detail = { bound: false, stored: 'x', keep: true };

    document.getElementById('box-1')!.dispatchEvent(new CustomEvent('prose:room', { detail }));

    expect(one).not.toHaveBeenCalled();
    expect(two).toHaveBeenCalledWith(detail);
  });
});
