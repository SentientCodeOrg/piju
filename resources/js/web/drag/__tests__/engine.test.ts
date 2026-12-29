/**
 * `enable()`'s one listener that runs before a pixel has moved.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-drag.test.mjs`, ASSERTION FOR ASSERTION — see
 * `helpers.test.ts`'s own docblock for why that file could not stay where it
 * was. The container is still hand-made rather than a jsdom element: what is
 * being pinned is that `enable()` binds EXACTLY ONE `dragstart` refusal, which
 * is a fact about the registration and not about any tree, and a real element
 * cannot be asked how many listeners it carries.
 *
 * ⚠️ AN <a> IS A NATIVE DRAG SOURCE AND THE BROWSER IS FASTER THAN WE ARE.
 * Chrome calls a press a native drag after about three pixels of travel;
 * THRESHOLD here is six. So on a link-shaped item `dragstart` always fired
 * first, the pointer stream was cancelled, and beginDrag() — which is where
 * `draggable="false"` used to be set — never ran at all. The notes list is the
 * one screen in the product whose row is a link, and it was the one screen
 * where nothing could be reordered.
 */

import { expect, it } from 'vitest';

import { enable, type DragOptions } from '../engine';

/**
 * A container, and only as much of one as `enable()` asks for at registration:
 * somewhere to hang listeners, a `contains` the press handler consults, and the
 * zone query nothing reaches without a pointer.
 */
function fakeContainer(): { listeners: Record<string, Array<(event: Event) => void>>; element: Element } {
  const listeners: Record<string, Array<(event: Event) => void>> = {};

  return {
    listeners,
    element: {
      contains: () => true,
      addEventListener: (name: string, fn: (event: Event) => void) => {
        listeners[name] = listeners[name] || [];
        listeners[name].push(fn);
      },
      removeEventListener: () => {},
      querySelectorAll: () => [],
    } as unknown as Element,
  };
}

function dragStartOn(matchesItem: (selector: string) => boolean): {
  event: Event;
  wasPrevented: () => boolean;
} {
  let prevented = false;

  return {
    event: {
      target: { closest: (selector: string) => (matchesItem(selector) ? { selector } : null) },
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as Event,
    wasPrevented: () => prevented,
  };
}

it('a native drag starting inside a draggable item is refused', () => {
  const container = fakeContainer();

  enable({
    container: container.element,
    itemSelector: '.tasks-notes-row.is-draggable',
    zoneSelector: '[data-notes-zone]',
    handleSelector: '.tasks-notes-row.is-draggable',
    preview: () => '',
    onDrop: () => {},
  } satisfies DragOptions);

  const handlers = container.listeners.dragstart || [];
  expect(handlers.length, 'enable() binds exactly one dragstart refusal').toBe(1);

  const inside = dragStartOn((selector) => selector === '.tasks-notes-row.is-draggable');
  handlers[0](inside.event);
  expect(inside.wasPrevented()).toBe(true);
});

it('a native drag that misses every item is left alone', () => {
  const container = fakeContainer();

  enable({
    container: container.element,
    itemSelector: '.tasks-notes-row.is-draggable',
    zoneSelector: '[data-notes-zone]',
    onDrop: () => {},
  } satisfies DragOptions);

  // Selecting a word in the composer beside the list and dragging it is the
  // browser's business, not this engine's.
  const outside = dragStartOn(() => false);
  (container.listeners.dragstart || [])[0](outside.event);
  expect(outside.wasPrevented()).toBe(false);
});
