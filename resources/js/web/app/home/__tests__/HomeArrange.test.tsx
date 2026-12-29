/**
 * The pane, and the one capture-phase click listener four of this page's
 * gestures need. (The two drag engines and the quick-link pills it once armed
 * are gone with the card arrangement and the links bar.)
 *
 * ⚠️ CAPTURE, BECAUSE `PressResponder.onClick` STOPS PROPAGATION FOR EVERY
 * `Pressable` — page 6 measured capture 1 / bubble 0. Every assertion here
 * dispatches from inside the control the way a real press does, so a listener
 * bound in the wrong phase fails them rather than passing by luck.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HomeArrange } from '../HomeArrange';

function draw(plainPress: React.MutableRefObject<boolean>) {
  return render(
    <HomeArrange plainPress={plainPress}>
      <div data-event-row data-task-id="7">
        <a href="/items/7/open" data-event-open="" data-testid="event">
          <span data-testid="event-word">Somebody mentioned you</span>
        </a>
      </div>

      <div data-file-row data-file-id="3" data-file-kind="image">
        <a href="/files/3" data-file-preview="" data-testid="file" />
      </div>

      <div data-file-row data-file-id="4">
        <a href="/files/4" data-testid="plain-file" />
      </div>

      <div data-note-row="9">
        <a href="/notes/9/open" data-postit-note="9" data-testid="note" />
      </div>
    </HomeArrange>
  );
}

let plain: React.MutableRefObject<boolean>;

beforeEach(() => {
  plain = { current: true };
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the pane', () => {
  it('is the page one scroll container, with its horizontal padding handed to the view', () => {
    // ⚠️ In Blade `.tasks-pane.tasks-pane--stack.tasks-home` was ONE element,
    // so the gutter was 20px. `HomeView` draws its own 20px; left alone the two
    // would add up and every column step would land 40px late.
    const { getByTestId } = draw(plain);
    const pane = getByTestId('home-surface');

    expect(pane.className).toContain('tasks-pane');
    expect(pane.className).toContain('tasks-pane--stack');
    expect(pane.style.paddingLeft).toBe('0px');
    expect(pane.style.paddingRight).toBe('0px');
  });

  it('does NOT wear tasks-home, so view-refresh.js finds no root to swap', () => {
    const { getByTestId } = draw(plain);

    expect(getByTestId('home-surface').className).not.toContain('tasks-home');
  });
});

describe('a mention row', () => {
  it('peeks in place on a plain press', () => {
    // `task-drawer.js:14540`'s `peekedEventRow()` — under Inertia that document
    // listener never heard the press (round 5 deleted it outright), so this is
    // the half that suppresses the anchor and the container opens the panel
    // from `onOpenEvent`.
    const { getByTestId } = draw(plain);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    getByTestId('event-word').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(plain.current).toBe(true);
  });

  it.each([
    ['⌘-click', { metaKey: true }],
    ['ctrl-click', { ctrlKey: true }],
    ['shift-click', { shiftKey: true }],
    ['alt-click', { altKey: true }],
    ['a middle button', { button: 1 }],
  ])('leaves %s to the browser, because the href is a real page', (_what, modifiers) => {
    const { getByTestId } = draw(plain);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers });

    getByTestId('event-word').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    // And the row callback is told, so it does not open a panel over a tab the
    // reader has just sent somewhere else.
    expect(plain.current).toBe(false);
  });
});

describe('a file row', () => {
  it('opens the lightbox where there is something to see', () => {
    const { getByTestId } = draw(plain);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    getByTestId('file').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a plain attachment to its own download', () => {
    const { getByTestId } = draw(plain);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    getByTestId('plain-file').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});

describe('a note row', () => {
  it('is left alone — the post-it bridge does not exist and the href answers', () => {
    // `note-postit.js` is neither loaded on an Inertia page nor bridged by
    // `web/seams.ts`; suppressing the anchor here would leave the press doing
    // nothing at all. Reported.
    const { getByTestId } = draw(plain);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    getByTestId('note').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});
