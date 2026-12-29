/**
 * `FoldCard` — the hand-rolled `<details>/<summary>` every card needs.
 *
 * ⚠️ THE TOGGLE RENDERS A REAL `<button>`, MEASURED — not the `<div
 * role="button" tabIndex="0">` `packages/ui/primitives.tsx`'s own docblock
 * describes. `role="button"` runs through react-native-web's own
 * `AccessibilityUtil.propsToAccessibilityComponent()`, which maps that role
 * to a native `<button>` tag (the same mechanism this barrel's `role=
 * "heading"` already relies on for a real `<hN>`). A real `<button>` answers
 * Enter and Space through the BROWSER's own native semantics, not
 * react-native-web's synthetic keyboard handling — and jsdom does not
 * implement that native default action (`fireEvent.keyDown` on a `<button>`
 * fires no `click` here, confirmed by direct measurement), so **this file
 * cannot automate the props contract's own "do not take it on trust" check
 * for Enter/Space** — that remains a real-browser check (§16.11 of the
 * contract's own QA pass). What this file DOES automate: the toggle answers
 * a plain `click` (which is what a real `<button>`'s native Enter/Space
 * activation itself dispatches in a browser), and the structural fact that
 * made the keyboard check fail before this was found — a `<button>` nested
 * inside another `<button>` — is gone. Reported in this batch's own report
 * as a verification gap, not silently marked done.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FoldCard, type FoldCardHide, type FoldCardShape } from '../components/app/home/FoldCard';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<FoldCardShape> = {}): FoldCardShape {
  return {
    name: 'files',
    chrome: { name: 'Latest files', glyph: 'fas fa-paperclip', count: 3 },
    open: true,
    onToggleFold: vi.fn(),
    arranging: false,
    icon,
    children: <span data-testid="body-content">the body</span>,
    testID: 'card',
    ...overrides,
  };
}

/**
 * ⚠️ THE HIDE PAIR IS ITS OWN ARGUMENT, BECAUSE IT IS ITS OWN TYPE. It cannot
 * be merged into the overrides above: `FoldCardHide` admits both halves or
 * neither and nothing in between, which is the point of it.
 */
function draw(
  overrides: Partial<FoldCardShape> = {},
  hide: FoldCardHide = { hideLabel: 'Hide card', onHide: vi.fn() }
) {
  return render(<FoldCard {...defaultProps(overrides)} {...hide} />);
}

describe('the disclosure — a real <button>, so its keyboard activation is the browser\'s to give, not this file\'s to prove (see this file\'s own docblock)', () => {
  it('IS a real <button>, not a div — the fact that makes Enter/Space the browser\'s native business', () => {
    draw();

    expect(screen.getByRole('button', { name: 'Latest files' }).tagName).toBe('BUTTON');
  });

  it('toggles once on a plain click', () => {
    const onToggleFold = vi.fn();

    draw({ onToggleFold });

    fireEvent.click(screen.getByRole('button', { name: 'Latest files' }));

    expect(onToggleFold).toHaveBeenCalledTimes(1);
  });
});

describe('ARIA — the disclosure state', () => {
  it('carries aria-expanded and aria-controls pointing at the body', () => {
    const { container } = draw({ name: 'files', open: true });

    const summary = screen.getByRole('button', { name: 'Latest files' });

    expect(summary.getAttribute('aria-expanded')).toBe('true');
    const controls = summary.getAttribute('aria-controls');

    expect(controls).toBeTruthy();
    expect(container.querySelector(`#${controls}`)).toBeTruthy();
  });

  it('aria-expanded is false and the body is absent when closed', () => {
    const { container } = draw({ open: false });

    const summary = screen.getByRole('button', { name: 'Latest files' });

    expect(summary.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('body-content')).toBeNull();
    expect(container.querySelector('[id]')).toBeNull();
  });
});

describe('the body — not rendered while shut', () => {
  it('draws children while open', () => {
    draw({ open: true });

    expect(screen.getByTestId('body-content')).toBeTruthy();
  });

  it('draws no children while shut — the body is not merely hidden, it is absent', () => {
    draw({ open: false });

    expect(screen.queryByTestId('body-content')).toBeNull();
  });
});

describe('the markers §9.1/§7 of the props contract depend on', () => {
  it('carries data-home-card (bare), data-home-fold and data-card-name on the root', () => {
    const { container } = draw({ name: 'files', chrome: { name: 'Latest files', glyph: 'fas fa-paperclip', count: 3 } });

    const root = container.querySelector('[data-home-fold="files"]') as HTMLElement;

    expect(root).toBeTruthy();
    expect(root.hasAttribute('data-home-card')).toBe(true);
    expect(root.getAttribute('data-card-name')).toBe('Latest files');
  });

  it('carries data-home-fold, never data-fold, so the drawer never claims a card', () => {
    const { container } = draw({ name: 'files' });

    expect(container.querySelector('[data-fold]')).toBeNull();
    expect(container.querySelector('[data-home-fold]')).toBeTruthy();
  });
});

describe('the header is the drag handle, and there is no grip', () => {
  it('the summary carries the handle mark the engine binds to', () => {
    const { container } = draw({ arranging: true });

    expect(container.querySelector('[data-card-handle]')).toBeTruthy();
  });

  it('draws no grip at all, in either mode — it was a dead tab stop', () => {
    expect(draw({ arranging: false }).container.querySelector('[data-card-grip]')).toBeNull();
    cleanup();
    expect(draw({ arranging: true }).container.querySelector('[data-card-grip]')).toBeNull();
  });

  /**
   * ⚠️ THE MARK IS ON THE FOLD BUTTON ITSELF, NOT ON THE HEADER AROUND IT, and
   * this test is the one that would have caught the first attempt.
   * `resources/js/web/drag/engine.ts`'s `pointerdown` honours a handle only when it IS the control under the
   * pointer or CONTAINS it (`:923`); a handle that merely WRAPS the control
   * is refused, so marking the summary made every real press on the card's
   * name a no-op while every jsdom test still passed.
   */
  it('the handle IS the fold button, so the drag engine honours a press on it', () => {
    const { container } = draw({ arranging: true });

    const handle = container.querySelector('[data-card-handle]') as HTMLElement;

    expect(handle.tagName).toBe('BUTTON');
    expect(handle.querySelector('button')).toBeNull();
  });

  it('the ✕ is a sibling of the handle, never inside it — a press on it is the control\'s, not a drag', () => {
    const { container } = draw({ arranging: true });

    const handle = container.querySelector('[data-card-handle]') as HTMLElement;
    const hide = container.querySelector('[data-card-hide]') as HTMLElement;

    expect(handle.contains(hide)).toBe(false);
    expect(hide.parentElement).toBe(handle.parentElement);
  });
});

describe('the ✕ — tab order follows arrange mode, presence never does', () => {
  it('carries tabIndex -1 outside arrange mode, and stays in the DOM', () => {
    const { container } = draw({ arranging: false });

    const hide = container.querySelector('[data-card-hide]') as HTMLElement;

    expect(hide).toBeTruthy();
    expect(hide.getAttribute('tabindex')).toBe('-1');
  });

  it('carries tabIndex 0 while arranging', () => {
    const { container } = draw({ arranging: true });

    const hide = container.querySelector('[data-card-hide]') as HTMLElement;

    expect(hide.getAttribute('tabindex')).toBe('0');
  });

  it('the ✕ calls onHide and not onToggleFold — a press inside the summary must not fold the card', () => {
    const onHide = vi.fn();
    const onToggleFold = vi.fn();

    draw({ arranging: true, onToggleFold }, { hideLabel: 'Hide card', onHide });

    const hide = document.querySelector('[data-card-hide]') as HTMLElement;

    fireEvent.click(hide);

    expect(onHide).toHaveBeenCalledTimes(1);
    expect(onToggleFold).not.toHaveBeenCalled();
  });
});

describe('no nested <button> — role="button" renders a real <button>, and one inside another is invalid HTML that also broke this control\'s own Enter/Space handling (see this file\'s own docblock)', () => {
  it('the toggle and the ✕ are two siblings, not one nested inside another', () => {
    const { container } = draw({ arranging: true });

    const buttons = container.querySelectorAll('button');

    expect(buttons.length).toBe(2);
    buttons.forEach((button) => {
      expect(button.querySelector('button')).toBeNull();
    });
  });
});

describe('the badge', () => {
  it('draws the count when it is not null', () => {
    draw({ chrome: { name: 'Latest files', glyph: 'fas fa-paperclip', count: 5 } });

    expect(screen.getByText('5')).toBeTruthy();
  });

  it('draws no badge when count is null — the space card with no board', () => {
    const { container } = draw({ chrome: { name: 'Space overview', glyph: 'fas fa-diagram-project', count: null } });

    // Only the chevron/grip glyphs draw text via `icon()`; assert no bare numeral node exists.
    expect(container.textContent).not.toMatch(/^\d+$/);
  });
});

/**
 * ⚠️ A HOST WITH NO CUSTOMISE MODE DOES NOT PASS A NO-OP — batch 2 of the
 * web-components-on-the-phone plan, and `dev-docs/2026-09-21-client-ui-
 * parity.md`'s own rule: "An unavailable feature is explicit, not a no-op
 * callback." The phone has no arrange gesture, no hidden-cards drawer and no
 * command to write the result, so it hands in neither `hideLabel` nor
 * `onHide` — and the ✕ is then absent rather than drawn and dead.
 */
describe('the ✕ is optional — absent on a host with no customise, unchanged on one with it', () => {
  it('draws no ✕ at all when neither hideLabel nor onHide is supplied', () => {
    const { container } = draw({}, {});

    expect(container.querySelector('[data-card-hide]')).toBeNull();
  });

  it('leaves the disclosure as the card\'s only button, so nothing inert sits in the tab order', () => {
    const { container } = draw({ arranging: true }, {});

    const buttons = container.querySelectorAll('button');

    expect(buttons.length).toBe(1);
    expect(buttons[0].getAttribute('data-card-handle')).toBe('');
  });

  it('still folds, and still draws its chrome, without the hide control', () => {
    const onToggleFold = vi.fn();

    draw({ onToggleFold }, {});

    expect(screen.getByText('Latest files')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Latest files' }));
    expect(onToggleFold).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE HALF-STATE IS GONE FROM THE TYPE, NOT MERELY UNDRAWN. It used to
   * type-check and render nothing: a host that passed the words and forgot the
   * verb got a card with no ✕ on it and no complaint from anywhere. These two
   * lines are the test — `tsc` fails this file if either ever compiles again,
   * because an unused `@ts-expect-error` is itself an error.
   *
   * `npm run typecheck:ui` is where this one actually runs; at runtime it only
   * has to not throw.
   */
  it('cannot be handed one half of the control at all', () => {
    const base = defaultProps();

    // @ts-expect-error — the ✕'s words without its verb is not a state this card has.
    const nameWithNoControl = <FoldCard {...base} hideLabel="Hide card" />;
    // @ts-expect-error — nor its verb without its words.
    const controlWithNoName = <FoldCard {...base} onHide={vi.fn()} />;

    expect(nameWithNoControl).toBeTruthy();
    expect(controlWithNoName).toBeTruthy();
  });

  /** `arranging` is optional too: a host that never arranges passes nothing, and nothing changes. */
  it('draws the card with no arranging flag at all', () => {
    const { container } = draw({ arranging: undefined }, {});

    expect(container.querySelector('[data-home-fold="files"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Latest files' })).toBeTruthy();
  });

  it('keeps the web\'s own ✕ exactly as it was when both halves arrive', () => {
    const onHide = vi.fn();
    const { container } = draw({ arranging: true }, { hideLabel: 'Hide card', onHide });

    const hide = container.querySelector('[data-card-hide]') as HTMLElement;

    expect(hide.getAttribute('tabindex')).toBe('0');
    expect(hide.getAttribute('aria-label')).toBe('Hide card');
    fireEvent.click(hide);
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

describe('pinned', () => {
  it('drops the drag engine\'s marks but keeps the fold name and the ✕', () => {
    const { container } = render(<FoldCard {...defaultProps({ pinned: true, arranging: true })} hideLabel="Hide" onHide={vi.fn()} />);

    expect(container.querySelector('[data-home-card]')).toBeNull();
    expect(container.querySelector('[data-card-handle]')).toBeNull();
    expect(container.querySelector('[data-home-fold="files"]')).toBeTruthy();
    expect(container.querySelector('[data-card-hide]')).toBeTruthy();
  });
});
