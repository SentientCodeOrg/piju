/**
 * `PromptDialogHost` — the overlay: the portal, `role="dialog"`, Escape, the
 * backdrop press, the focus trap, the `inert` sweep, the field's own
 * focus-and-select on open, the empty-submit refocus, the readOnly copy, and
 * the translated defaults. `PromptDialog.test.tsx` covers what the box
 * itself does with the props this file computes for it — `ConfirmDialogHost
 * .test.tsx`'s own split, restated for this dialog.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — `ConfirmDialogHost.test.tsx`'s own
// shape, restated.
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/spaces' } }));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value }),
}));

import { PromptDialogHost } from '../PromptDialogHost';
import { answerPrompt, askPrompt, forgetPendingPrompt, type PromptDialogOptions } from '../promptStore';
import { openOverlay } from '../overlayInert';

beforeEach(() => {
  document.body.innerHTML = '';
  forgetPendingPrompt();
  pageUrl.value = '/spaces';
});

afterEach(() => {
  forgetPendingPrompt();
});

/** Opens a question inside `act`, so the store's notify is flushed before the caller looks at the DOM. */
function open(options: PromptDialogOptions = { title: 'New space', confirm: 'Create' }): Promise<unknown> {
  let promise!: Promise<unknown>;

  act(() => {
    promise = askPrompt(options);
  });

  return promise;
}

function field(): HTMLInputElement {
  return screen.getByTestId('piju-prompt-field') as HTMLInputElement;
}

describe('while nothing is pending', () => {
  it('renders nothing', () => {
    render(<PromptDialogHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts a labelled dialog into document.body once a question is open', () => {
    render(<PromptDialogHost />);
    open({ title: 'New space' });

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe('New space');
  });

  it('carries the shared overlay marker every sweep spares', () => {
    render(<PromptDialogHost />);
    open();

    expect(document.querySelector('[data-piju-overlay]')).not.toBeNull();
  });

  it('paints below ConfirmDialogHost’s own 1250, above this product’s 1200 ceiling', () => {
    render(<PromptDialogHost />);
    open();

    const backdrop = screen.getByTestId('piju-prompt-backdrop');

    expect(Number(backdrop.style.zIndex)).toBe(1240);
  });
});

describe('defaults with no PijuT loaded', () => {
  it('renders prompt_go, confirm_cancel and close as their own keys', () => {
    render(<PromptDialogHost />);
    open({});

    expect(screen.getByText('prompt_go')).toBeTruthy();
    expect(screen.getByText('confirm_cancel')).toBeTruthy();
    expect(screen.getByLabelText('close')).toBeTruthy();
  });

  it('prefers an explicit confirm/cancel over the default key', () => {
    render(<PromptDialogHost />);
    open({ title: 'Rename this space', confirm: 'Rename', cancel: 'Never mind' });

    expect(screen.getByText('Rename')).toBeTruthy();
    expect(screen.getByText('Never mind')).toBeTruthy();
  });
});

describe('closing without answering resolves null', () => {
  it('Escape', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  /**
   * The wiring of `overlayInert.ts`'s own open-overlay stack, proved through
   * this host rather than through the module: with an overlay opened ABOVE
   * this one, Escape is not this host's to answer, and what it draws stays on
   * screen until that overlay gives the top of the stack back. Two real
   * dialogs are driven against each other in `overlayEscapeStack.test.tsx`;
   * this is the per-host half, and it is what fails the day this file's own
   * host stops consulting the stack and answers every Escape it sees again.
   */
  it('leaves Escape to an overlay opened above it, and answers again once that one closes', async () => {
    render(<PromptDialogHost />);
    const promise = open();
    const releaseAbove = openOverlay(() => {});

    try {
      act(() => {
        fireEvent.keyDown(document, { key: 'Escape' });
      });

      // ⚠️ THE `finally` IS NOT DECORATION. The stack is module state: a
      // failure on the line above would otherwise leave a dead entry on top
      // of it for every test after this one in this file, and the real
      // failure would arrive buried in a wall of unrelated 5000ms timeouts.
      expect(screen.getByTestId('piju-prompt-dialog')).toBeTruthy();
    } finally {
      releaseAbove();
    }

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  // The same capture-path ordering `ConfirmDialogHost.test.tsx` proves for
  // its own dialog — `window` beats `document` on the capture path
  // regardless of registration order.
  it('answers Escape before a document-capture listener elsewhere can stop it', async () => {
    const deepNode = document.createElement('div');
    document.body.appendChild(deepNode);

    const otherHostHandler = vi.fn((event: KeyboardEvent) => {
      event.stopPropagation();
    });

    document.addEventListener('keydown', otherHostHandler, true);

    render(<PromptDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.keyDown(deepNode, { key: 'Escape', bubbles: true, cancelable: true });
    });

    document.removeEventListener('keydown', otherHostHandler, true);
    document.body.removeChild(deepNode);

    expect(otherHostHandler).not.toHaveBeenCalled();
    expect(await promise).toBeNull();
  });

  it('a backdrop click', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    const backdrop = screen.getByTestId('piju-prompt-backdrop');

    act(() => {
      fireEvent.mouseDown(backdrop);
    });

    expect(await promise).toBeNull();
  });

  it('a press inside the dialog never closes it', () => {
    render(<PromptDialogHost />);
    open();

    const dialog = screen.getByRole('dialog');

    fireEvent.mouseDown(dialog);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('the ✕', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-close'));
    });

    expect(await promise).toBeNull();
  });
});

describe('the first answer is the only answer', () => {
  // ⚠️ BOTH CLICKS INSIDE ONE `act` — `DeleteDialogHost.test.tsx`'s own
  // "a second click, landing before the re-render, cannot change the
  // answer" and `ConfirmDialogHost.test.tsx`'s own "a second answerConfirm
  // call" use the identical shape, for the identical reason: React 18
  // flushes the discrete click's own sync lane (and this host's own
  // `pending === null` unmount) before `fireEvent.click` returns, so two
  // `fireEvent.click` calls made back to back outside `act` never actually
  // race — the second one lands on an already-detached node and reaches no
  // handler at all, which would make this pass even with
  // `promptStore.ts`'s `pending === null || pending.answered` guard
  // deleted. Batching both inside one `act` is what keeps the node live for
  // the second click, so this actually exercises the guard.
  it('a double click on Go resolves once, without throwing', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    fireEvent.change(field(), { target: { value: 'Fundraising' } });

    const go = screen.getByTestId('piju-prompt-go');

    expect(() => {
      act(() => {
        fireEvent.click(go);
        fireEvent.click(go);
      });
    }).not.toThrow();

    expect(await promise).toBe('Fundraising');
  });

  it('a second answerPrompt call after the first neither throws nor changes the outcome', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    expect(() => {
      act(() => {
        answerPrompt('Fundraising');
        answerPrompt('Something else');
      });
    }).not.toThrow();

    expect(await promise).toBe('Fundraising');
  });
});

describe('one question at a time', () => {
  it('a second ask while one is open resolves null immediately, and does not touch the first', async () => {
    render(<PromptDialogHost />);
    const first = open({ title: 'First question' });
    const second = open({ title: 'Second question' });

    expect(await second).toBeNull();
    expect(screen.getByTestId('piju-prompt-title').textContent).toBe('First question');

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await first).toBe('Fundraising');
  });
});

describe('initial focus', () => {
  it('lands on the field, focused and selected', () => {
    render(<PromptDialogHost />);
    open({ title: 'Rename this team', value: 'Admin', confirm: 'Save' });

    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe('Admin'.length);
  });

  it('lands on the field even for a readOnly ask', () => {
    render(<PromptDialogHost />);
    open({ title: 'Copy this link', value: 'https://piju.test/p/8fbe21', readonly: true, confirm: 'Copy' });

    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe('https://piju.test/p/8fbe21'.length);
  });

  it('a second consecutive question is not born disabled, and focuses its own new value', async () => {
    render(<PromptDialogHost />);

    const first = open({ title: 'First question' });

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await first).toBe('Fundraising');

    open({ title: 'Second question', value: 'Ops' });

    const go = screen.getByTestId('piju-prompt-go');
    const cancel = screen.getByTestId('piju-prompt-cancel');

    // ⚠️ `aria-disabled`, NOT ONLY `disabled` — an adversarial review flagged
    // this pair as reading a fake signal, claiming `@piju/ui`'s `Pressable`
    // renders a `div` here and that `disabled` is never written for one. That
    // claim does not hold for THIS control: `Pressable`'s own docblock
    // (`packages/ui/primitives.tsx:749-767`) documents the exact opposite
    // mistake being made once already — its default `role="button"` (which
    // Cancel/Go both get, one explicitly, one by default) maps to a REAL
    // `<button>` through react-native-web's `roleComponents` table, and a
    // mutation probe confirms it: rendering with `busy` hard-coded `true`
    // produces `<button aria-disabled="true" disabled="">`, and the ORIGINAL
    // `hasAttribute('disabled')` assertion already failed against it. Kept as
    // `aria-disabled` anyway because react-native-web's own `createDOMProps`
    // sets THAT attribute for every element type whenever `disabled===true`
    // (`disabled` only for the native-tag subset), so this stays correct even
    // if `Pressable`'s role, and therefore its element, ever changes.
    expect(go.hasAttribute('aria-disabled')).toBe(false);
    expect(cancel.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('Ops');
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe('Ops'.length);
  });
});

/**
 * ⚠️ DRIVEN THROUGH THE HOST, NOT THE BOX, BECAUSE THE DEFECT ONLY EXISTED IN
 * THE PAIR. `PromptDialog.test.tsx` pressed Enter with a value in the field,
 * and this file's own "an empty submit" below pressed the BUTTON with an empty
 * one; neither crossed the two, and the blur react-native-web schedules after
 * every Enter on a single-line field only shows where an EMPTY Enter meets the
 * host's refocus. Live it read as: ⌘A ⌫ Return on "Add section", the dialog
 * correctly stays open, and focus silently leaves for `<body>` — with the whole
 * page outside the backdrop `inert`, so there is no ring anywhere to say so and
 * the next keystroke goes nowhere.
 */
describe('Return, and the blur react-native-web schedules after it', () => {
  /** The macrotask queue, where `setTimeout(…, 0)` lives. A synchronous assertion passes over this defect. */
  async function settle(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  }

  it('an empty Return leaves the caret in the field once the timer queue has drained', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    field().focus();
    fireEvent.change(field(), { target: { value: '   ' } });

    act(() => {
      fireEvent.keyDown(field(), { key: 'Enter' });
    });

    await settle();

    expect(document.activeElement).toBe(field());
    expect(screen.getByTestId('piju-prompt-dialog')).toBeTruthy();

    // And the question is still answerable from where the reader is standing.
    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.keyDown(field(), { key: 'Enter' });
    });

    expect(await promise).toBe('Fundraising');
  });

  it('an answered Return hands focus back to the opener, never to the body', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    render(<PromptDialogHost />);
    const promise = open();

    fireEvent.change(field(), { target: { value: 'Fundraising' } });

    act(() => {
      fireEvent.keyDown(field(), { key: 'Enter' });
    });

    expect(await promise).toBe('Fundraising');

    await settle();

    expect(document.activeElement).toBe(opener);
  });

  // ⚠️ THE VANILLA TESTED NO MODIFIER: `prompt-dialog.js`'s own `onKeydown` is
  // `if (event.key === 'Enter') { onSubmit(event); }`. `onSubmitEditing`
  // requires `!e.shiftKey`, and the field is single-line, so Shift+Return
  // inserted nothing either — the dialog simply did not respond.
  it('Return with Shift held answers the question through the host', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    fireEvent.change(field(), { target: { value: 'Fundraising' } });

    act(() => {
      fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    });

    expect(await promise).toBe('Fundraising');
  });
});

/**
 * ⚠️ THE COMPUTED ACCESSIBLE NAME, WHICH IS NOT "THE LABEL TEXT IS ON SCREEN".
 * Blade drew `<label for="tasks-prompt-input">` and `prompt-dialog.js:254`
 * filled it, falling back to the title so the field could never be nameless:
 * "A field with no name is a field a screen reader announces as 'edit text'".
 * The port kept the visible text and lost the association it existed for.
 */
describe('the field’s own name', () => {
  it('is the ask’s label', () => {
    render(<PromptDialogHost />);
    open({ title: 'Move this task', label: 'Section' });

    expect(screen.getByRole('textbox', { name: 'Section' })).toBe(field());
  });

  it('falls back to the title when the ask gives no label', () => {
    render(<PromptDialogHost />);
    open({ title: 'Rename this team' });

    expect(screen.getByRole('textbox', { name: 'Rename this team' })).toBe(field());
  });

  // The other half of `for=`: a press on the name puts the caret in the box.
  // Tier A has no `<label>` and no real focus to move, so this host does it.
  it('is clickable, and puts the caret in the field the way a label does', () => {
    render(<PromptDialogHost />);
    open({ title: 'Rename this team', label: 'New name' });

    screen.getByTestId('piju-prompt-cancel').focus();
    expect(document.activeElement).not.toBe(field());

    fireEvent.click(screen.getByTestId('piju-prompt-label'));

    expect(document.activeElement).toBe(field());
  });
});

describe('an empty submit', () => {
  it('does not answer, and refocuses the field rather than closing', async () => {
    render(<PromptDialogHost />);
    const promise = open();

    field().focus();
    fireEvent.change(field(), { target: { value: '   ' } });
    (document.activeElement as HTMLElement | null)?.blur();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(document.activeElement).toBe(field());
    // See the "aria-disabled, not only disabled" note above — same reason.
    expect(screen.getByTestId('piju-prompt-go').hasAttribute('aria-disabled')).toBe(false);

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await promise).toBe('Fundraising');
  });
});

describe('a readOnly ask', () => {
  it('copies rather than reading the field back, resolving with the value it was given', async () => {
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    render(<PromptDialogHost />);
    const promise = open({ title: 'Copy this link', value: 'https://piju.test/p/8fbe21', readonly: true, confirm: 'Copy' });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await promise).toBe('https://piju.test/p/8fbe21');
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
});

describe('choices', () => {
  const WORKSPACES = {
    label: 'Workspace',
    value: '2',
    options: [
      { value: '1', text: 'Alpha Org' },
      { value: '2', text: 'Beta Org' },
    ],
  };

  it('resolves {text, choice} through the host', async () => {
    render(<PromptDialogHost />);
    const promise = open({ title: 'Move this task', confirm: 'Move', choices: WORKSPACES });

    fireEvent.change(field(), { target: { value: 'Draft the brief' } });

    fireEvent.click(screen.getByTestId('piju-prompt-choice-control'));
    fireEvent.click(screen.getByTestId('piju-prompt-choice-option-1'));

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await promise).toEqual({ text: 'Draft the brief', choice: '1' });
  });

  /**
   * ⚠️ THE SAME DEFECT BLOCK REPEAT HAD, IN THE DIALOG THAT SHARES ITS
   * `Select`. Both draw `ui/settings/Select` inside a host that binds Escape
   * on `window` in CAPTURE, where no element handler can get in front of it —
   * so before `onChoiceListOpen`, Escape inside the open list reached straight
   * past the list and dismissed the whole ask, taking the typed text with it.
   * A native `<select>` swallows that key: it shuts the list and nothing else
   * hears it.
   *
   * The last two assertions are the half a "the dialog is still on screen"
   * check would not prove — that the draft is not merely displayed but still
   * reaches the answer.
   */
  it('Escape inside the open picker shuts the list alone, leaving the ask standing and what was typed intact', async () => {
    render(<PromptDialogHost />);
    const promise = open({ title: 'Move this task', confirm: 'Move', choices: WORKSPACES });

    fireEvent.change(field(), { target: { value: 'Draft the brief' } });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-choice-control'));
    });
    expect(screen.getByTestId('piju-prompt-choice-list')).toBeTruthy();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(screen.queryByTestId('piju-prompt-choice-list')).toBeNull();
    expect(screen.getByTestId('piju-prompt')).toBeTruthy();
    expect(field().value).toBe('Draft the brief');

    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await promise).toEqual({ text: 'Draft the brief', choice: '2' });
  });

  it('without choices the next ask draws no picker at all, even after a choices ask', async () => {
    render(<PromptDialogHost />);

    open({ title: 'Move this task', choices: WORKSPACES });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-cancel'));
    });

    open({ title: 'New space' });

    expect(screen.queryByText('Workspace')).toBeNull();
  });
});

describe('the focus trap', () => {
  it('cycles Tab and Shift+Tab within the dialog', () => {
    render(<PromptDialogHost />);
    open();

    const close = screen.getByTestId('piju-prompt-close');
    const go = screen.getByTestId('piju-prompt-go');

    go.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(go);
  });
});

describe('the body scroll lock and the opener', () => {
  it('locks scroll while open and restores it, and the opener’s focus, on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    render(<PromptDialogHost />);
    const promise = open();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await promise;

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });
});

describe('the inert sweep', () => {
  // ⚠️ THE SPARED SIBLING IS `[data-piju-confirm]`, NOT `[uk-modal]`, SINCE
  // ROUND 5 (2026-09-18). The rule is unchanged — a dialog raised from a
  // control on THIS host is a direct child of `<body>` too, and inerting it
  // would make the question unanswerable while the only way out closed the
  // host that asked it — but `isOverlayExempt()`'s `[uk-modal]` clause went
  // with its last subject, `#tasks-merge-modal`, when the vanilla task
  // drawer's Blade partial was deleted. Nothing in the product carries the
  // bare attribute now; a fixture that still wore it would be testing an
  // exemption no live node can claim.
  it('marks siblings inert while open, sparing a dialog raised from inside it', () => {
    const page = document.createElement('div');
    page.id = 'app-root';
    document.body.appendChild(page);

    const raised = document.createElement('div');
    raised.setAttribute('data-piju-confirm', '');
    document.body.appendChild(raised);

    render(<PromptDialogHost />);
    open();

    expect(page.hasAttribute('inert')).toBe(true);
    expect(raised.hasAttribute('inert')).toBe(false);
  });
});

describe('a pending question does not survive an Inertia navigation', () => {
  it('resolves null and clears the store when the address changes underneath it', async () => {
    const { rerender } = render(<PromptDialogHost />);
    const promise = open({ title: 'New space' });

    expect(screen.getByTestId('piju-prompt-title').textContent).toBe('New space');

    pageUrl.value = '/mine';
    act(() => {
      rerender(<PromptDialogHost />);
    });

    expect(await promise).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not fire on a same-URL re-render', async () => {
    const { rerender } = render(<PromptDialogHost />);
    const promise = open({ title: 'New space' });

    act(() => {
      rerender(<PromptDialogHost />);
    });

    expect(screen.getByTestId('piju-prompt-title').textContent).toBe('New space');

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-prompt-go'));
    });

    expect(await promise).toBe('Fundraising');
  });
});

describe('the window.TasksPrompt shim', () => {
  // ⚠️ "PUBLISHED AT MODULE SCOPE, NOT FROM AN EFFECT" IS NOT PROVEN HERE —
  // moved out on purpose. This file's own suite runs several dozen
  // `render(<PromptDialogHost />)` calls before this describe block ever
  // runs, so by the time either test here could look, a `useEffect` install
  // would ALSO have long since run and left `window.TasksPrompt` in place —
  // there is nothing left in THIS file, after all those renders, that can
  // tell "assigned at import time" apart from "assigned by the first
  // mount's effect". `promptStore.test.ts`'s own "is published at module
  // scope, as askPrompt itself" is where that question is actually settled:
  // that file renders no component at all, so the shim being present there
  // can only be the top-level assignment. This describe block keeps only
  // the question that needs a mounted host to answer.
  it('answers a vanilla caller’s ask, with the same option shape, once a host is mounted', async () => {
    render(<PromptDialogHost />);

    const shim = (window as unknown as { TasksPrompt?: { ask: (options: unknown) => Promise<unknown> } }).TasksPrompt;

    let answered: Promise<unknown> | undefined;

    act(() => {
      answered = shim?.ask({ title: 'From a vanilla caller', confirm: 'Go', cancel: 'Stop' });
    });

    expect(screen.getByTestId('piju-prompt-title').textContent).toBe('From a vanilla caller');

    fireEvent.change(field(), { target: { value: 'Fundraising' } });
    act(() => {
      fireEvent.click(screen.getByText('Go'));
    });

    expect(await answered).toBe('Fundraising');
  });
});
