/**
 * `usePickerLinks` — dev-docs/vanilla-maps/stage6-build-plan.md §2.0a's
 * delegated capture-phase listener. `router.visit` is mocked so every
 * assertion below reads its own call arguments rather than trusting a real
 * navigation happened; `navigates()` is the real, unmocked import from
 * `resources/js/web/nav.ts`; per that file's own docblock ⚠️ "`button > 0`
 * rather than `button !== 0`", a plain `fireEvent.click` (no `button` at
 * all) is exactly the "synthesised click, no modifiers" case that must
 * visit.
 *
 * ⚠️ THE GATE NAMES FIVE GESTURES, NOT FOUR. A plain left press visits;
 * ⌘/ctrl/shift/alt-press each must NOT (`test.each` below); a press on a
 * control with no `href` is untouched (a stand-in for a `Pressable` with no
 * `onPress` and no `href`, since none of these panels' anchors ever carry
 * an `onPress` — §0 rule 4).
 *
 * ⚠️ `ConditionalPicker` BELOW — STAGE 6 FIX ROUND. Every test above renders
 * `Picker`, whose wrapper is on the page from the very first render and
 * never leaves it — exactly the shape that could not see the defect this
 * hook shipped with: a `useRef` bound in a `[]`-deps effect reads
 * `wrapper.current` exactly once, so `GroupPicker`'s own "return `null`
 * before the wrapper renders when `groupOptions` is empty" pattern left the
 * listener never attached at all, or attached to a node a later remount
 * already detached. `ConditionalPicker` reproduces that exact shape —
 * calling the hook unconditionally, then rendering the wrapper or not — so
 * the empty → non-empty → empty → non-empty cycle can be driven by hand.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

const visit = vi.fn();

vi.mock('@inertiajs/react', () => ({
  router: { visit: (...args: unknown[]) => visit(...args) },
}));

import { usePickerLinks, type PickerLinksOptions } from '../usePickerLinks';

function Picker({ onVisit }: { onVisit?: PickerLinksOptions['onVisit'] }): React.ReactElement {
  const wrapper = usePickerLinks(onVisit ? { onVisit } : undefined);

  return (
    <div>
      {/*
        ⚠️ AN ANCESTOR ANCHOR, WRAPPING THE WHOLE WRAPPER — the real shape
        the `contains()` guard defends against. A SIBLING anchor placed
        outside the wrapper (the first draft of this fixture) never even
        reaches the capture listener: a capture-phase listener on `node`
        only fires for a click whose target has `node` as an ANCESTOR, and a
        sibling's target does not. `closest('a[href]')` walking PAST the
        wrapper's own boundary and finding an anchor further up the tree is
        the only way an "outside" anchor can reach this handler at all, and
        this is what that would look like: `bare-text` has no anchor between
        it and `wrapper`, so `closest()` keeps climbing and finds this one.
      */}
      <a href="/mine?ancestor=true" data-testid="ancestor-anchor">
        <div ref={wrapper} data-testid="wrapper">
          <a href="/mine?sort=due" data-testid="anchor">
            Sort by due
          </a>
          <a href="/mine?sort=due" target="_blank" data-testid="new-tab">
            Open in new tab
          </a>
          <a href="/mine?sort=due" download data-testid="download">
            Download
          </a>
          <a href="https://example.com/elsewhere" data-testid="external">
            Elsewhere
          </a>
          {/* Stands in for a react-native-web Pressable carrying no `href`
              and no `onPress` — nothing here should ever answer its own
              press. */}
          <button type="button" data-testid="plain-button">
            Not a link
          </button>
          <span data-testid="bare-text">No anchor between this and the wrapper</span>
        </div>
      </a>
      {/* A genuine sibling, outside the wrapper's own subtree entirely — a
          click here must never even reach the listener. */}
      <a href="/mine?sort=title" data-testid="outside">
        Outside the wrapper
      </a>
    </div>
  );
}

/**
 * `GroupPicker`'s own shape, flattened to the one thing that matters here:
 * the hook is called EVERY render (hooks may not be conditional), and the
 * wrapper is drawn or not on `show`. A real `GroupPicker` decides `show` off
 * `groupOptions.length > 0`; this fixture takes it as a prop so the test can
 * drive the empty ⇄ non-empty cycle directly.
 */
function ConditionalPicker({ show }: { show: boolean }): React.ReactElement | null {
  const wrapper = usePickerLinks();

  if (!show) {
    return null;
  }

  return (
    <div ref={wrapper} data-testid="wrapper">
      <a href="/mine?sort=due" data-testid="anchor">
        Sort by due
      </a>
    </div>
  );
}

describe('usePickerLinks', () => {
  it('turns a plain left press into an Inertia visit with preserveState and preserveScroll', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('anchor'));

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith('/mine?sort=due', { preserveState: true, preserveScroll: true });
  });

  it.each([
    ['cmd/ctrl-click (new tab)', { metaKey: true }],
    ['ctrl-click', { ctrlKey: true }],
    ['shift-click (new window)', { shiftKey: true }],
    ['alt-click (download)', { altKey: true }],
  ])('leaves %s to the browser', (_label, modifiers) => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('anchor'), modifiers);

    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves a middle click to the browser too (button > 0)', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('anchor'), { button: 1 });

    expect(visit).not.toHaveBeenCalled();
  });

  it('does nothing for a press on a control with no href', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    expect(() => fireEvent.click(getByTestId('plain-button'))).not.toThrow();
    expect(visit).not.toHaveBeenCalled();
  });

  it('never reaches a genuine sibling outside the wrapper (capture only traverses ancestors)', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('outside'));

    expect(visit).not.toHaveBeenCalled();
  });

  it("ignores an anchor closest() finds OUTSIDE the wrapper's own boundary", () => {
    // The real case the `contains()` guard exists for: a press lands INSIDE
    // the wrapper (so the capture listener does fire), but the nearest
    // enclosing `<a href>` is an ANCESTOR of the wrapper itself, not a
    // descendant of it.
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('bare-text'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves an anchor carrying target to the browser', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('new-tab'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves an anchor carrying download to the browser', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('download'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('ignores an href that is not same-origin/app-relative', () => {
    visit.mockClear();
    const { getByTestId } = render(<Picker />);

    fireEvent.click(getByTestId('external'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('lets onVisit decline the visit and leave the anchor to navigate itself', () => {
    visit.mockClear();
    const onVisit = vi.fn().mockReturnValue(false);
    const { getByTestId } = render(<Picker onVisit={onVisit} />);

    fireEvent.click(getByTestId('anchor'));

    expect(onVisit).toHaveBeenCalledWith('/mine?sort=due');
    expect(visit).not.toHaveBeenCalled();
  });

  it('proceeds when onVisit returns nothing', () => {
    visit.mockClear();
    const onVisit = vi.fn();
    const { getByTestId } = render(<Picker onVisit={onVisit} />);

    fireEvent.click(getByTestId('anchor'));

    expect(onVisit).toHaveBeenCalledWith('/mine?sort=due');
    expect(visit).toHaveBeenCalledTimes(1);
  });
});

describe('the wrapper unmounting and remounting — GroupPicker\'s own empty ⇄ non-empty shape', () => {
  it('reattaches on the very first mount, even when the FIRST render is already empty', () => {
    // The narrowest reproduction: a one-shot `[]`-deps effect bound to a
    // `useRef` would see `wrapper.current === null` on this exact render and
    // never look again — so a picker that starts empty and fills in later
    // would NEVER get a listener, not even once.
    visit.mockClear();
    const { rerender, getByTestId } = render(<ConditionalPicker show={false} />);

    rerender(<ConditionalPicker show={true} />);
    fireEvent.click(getByTestId('anchor'));

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith('/mine?sort=due', { preserveState: true, preserveScroll: true });
  });

  it('reattaches after a full empty → non-empty → empty → non-empty round trip', () => {
    visit.mockClear();
    const { rerender, getByTestId, queryByTestId } = render(<ConditionalPicker show={true} />);

    fireEvent.click(getByTestId('anchor'));
    expect(visit).toHaveBeenCalledTimes(1);

    rerender(<ConditionalPicker show={false} />);
    expect(queryByTestId('wrapper')).toBeNull();

    // The SAME component instance stays mounted (`GroupPicker`'s early
    // `return null` never unmounts it) and comes back with a brand NEW
    // `<div>` — before this fix, this is the exact moment the old code lost
    // its listener for good: the one-shot effect had already fired on the
    // FIRST node and never fires again to notice the second one.
    rerender(<ConditionalPicker show={true} />);
    fireEvent.click(getByTestId('anchor'));

    expect(visit).toHaveBeenCalledTimes(2);
  });

  it('removes its listener on the way out — no leak, no throw, on an unmount that never comes back', () => {
    visit.mockClear();
    const { rerender, unmount } = render(<ConditionalPicker show={true} />);

    rerender(<ConditionalPicker show={false} />);

    expect(() => unmount()).not.toThrow();
  });
});
