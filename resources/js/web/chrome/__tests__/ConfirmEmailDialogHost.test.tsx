/**
 * The overlay around the confirm-email dialog, and the two writes behind its
 * buttons.
 *
 * ⚠️ THE ANSWER'S OWN `dialog` BLOB IS WHAT THIS FILE IS REALLY ABOUT. The
 * surface does not refetch itself, so a resend or a change reaches it only
 * through the envelope the write answers with — and the fact it moves (which
 * mailbox the link went to) is the one fact the dialog draws.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmEmailDialogHost } from '../ConfirmEmailDialogHost';
import { forgetConfirmEmailOpen, openConfirmEmail, readConfirmEmailOpen } from '../confirmEmailStore';

import { confirmEmailDialogFixture } from './fixture';

function answer(body: Record<string, unknown>, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  forgetConfirmEmailOpen();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(dialog = confirmEmailDialogFixture()): ReturnType<typeof render> {
  const view = render(<ConfirmEmailDialogHost dialog={dialog} host="inertia" />);

  act(() => openConfirmEmail());

  return view;
}

describe('ConfirmEmailDialogHost', () => {
  it('draws nothing until the store says it is open', () => {
    render(<ConfirmEmailDialogHost dialog={confirmEmailDialogFixture()} host="inertia" />);

    expect(document.querySelector('.piju-confirm-backdrop')).toBeNull();
  });

  it('draws a labelled modal over the page once it is', () => {
    open();

    const box = document.querySelector('.piju-confirm-overlay') as HTMLElement;

    expect(box).not.toBeNull();
    expect(box.getAttribute('role')).toBe('dialog');
    expect(box.getAttribute('aria-modal')).toBe('true');
    expect(box.getAttribute('aria-label')).toBe('Confirm your email address');
  });

  it('closes on ESC', () => {
    open();

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(readConfirmEmailOpen()).toBe(false);
  });

  /**
   * ⚠️ THE BOX, NOT ITS FIRST FOCUSABLE CHILD. In DOM order that child is the
   * CLOSE button — the actions row is drawn above the change block — so the
   * dialog opened with focus on its own dismiss control and Enter shut the
   * thing the reader had just opened.
   */
  it('lands focus on the dialog itself, not on its close button', () => {
    open();

    const box = document.querySelector('.piju-confirm-overlay') as HTMLElement;

    expect(box.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(box);
  });

  /**
   * ⚠️ ESC IS THE EXIT READERS USE MOST, and it went straight to the store
   * rather than through `close`, skipping the reload a settled surface needs —
   * leaving the server-rendered strip still asking a confirmed account.
   */
  it('reloads on ESC once the surface has settled', async () => {
    const reload = vi.fn();

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload, assign: vi.fn() },
    });

    fetchMock.mockResolvedValue(answer({ ok: true, message: 'Already confirmed.', dialog: null }));

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() => expect(screen.getByText('Already confirmed.')).toBeTruthy());

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(reload).toHaveBeenCalled();
  });

  /**
   * ⚠️ NOTHING RESET THESE, and the component stays mounted — so the second
   * open replayed the first one's answer before any request had been made.
   */
  it('forgets the last answer when it closes', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true, message: 'Sent. Give it a minute.', dialog: confirmEmailDialogFixture() }));

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() => expect(screen.getByText('Sent. Give it a minute.')).toBeTruthy());

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    act(() => openConfirmEmail());

    expect(screen.queryByText('Sent. Give it a minute.')).toBeNull();
  });

  /**
   * ⚠️ THE TEARDOWN EFFECTS ARE KEYED ON `isOpen`, so a `dialog` that goes
   * null while the store still says open used to leave the body scroll-locked
   * and every element outside the portal `inert` — nothing on the page
   * clickable, and only a reload to recover.
   */
  it('never leaves the page locked behind a dialog it is not drawing', () => {
    const sibling = document.createElement('div');
    document.body.appendChild(sibling);

    // The banner is drawn (`chrome.confirmEmail !== null`) but carries no
    // dialog — the state the nullable prop, `ConfirmEmailBanner`'s own
    // `banner.dialog === null` branch and its test all exist for. The render
    // bails, while the effects keyed on `isOpen` do not.
    render(<ConfirmEmailDialogHost dialog={null} host="inertia" />);

    act(() => openConfirmEmail());

    expect(document.querySelector('.piju-confirm-backdrop')).toBeNull();
    expect(readConfirmEmailOpen()).toBe(false);
    expect(sibling.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).not.toBe('hidden');

    sibling.remove();
  });

  /**
   * ⚠️ A REFUSAL MOVES WHAT THIS SURFACE DRAWS TOO — the way-back branch
   * cancels a pending change and can still be refused by the limiter
   * afterwards, and the dialog was left naming a link that no longer existed.
   */
  it('takes the refreshed dialog off a refusal as well as off a save', async () => {
    fetchMock.mockResolvedValue(
      answer(
        {
          ok: false,
          message: 'Too many attempts.',
          errors: { email: ['Too many attempts.'] },
          status: 'danger',
          dialog: confirmEmailDialogFixture({ body: 'We sent a link to dev@piju.test.', email: 'dev@piju.test' }),
        },
        422
      )
    );

    const view = open(confirmEmailDialogFixture({ body: 'Waiting for confirmation at gone@piju.test.', email: 'gone@piju.test' }));

    fireEvent.click(screen.getByText('Send it there'));

    await waitFor(() => expect(screen.getByText('We sent a link to dev@piju.test.')).toBeTruthy());

    expect(screen.queryByText('Waiting for confirmation at gone@piju.test.')).toBeNull();
    expect((view.container.ownerDocument.querySelector('input') as HTMLInputElement).value).toBe('dev@piju.test');
  });

  /** Everything else on the document, so a virtual cursor cannot wander behind it. */
  it('inerts the rest of the body while open', () => {
    const sibling = document.createElement('div');
    document.body.appendChild(sibling);

    open();

    expect(sibling.hasAttribute('inert')).toBe(true);

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(sibling.hasAttribute('inert')).toBe(false);

    sibling.remove();
  });

  it('resends through the action the server named, and says what came back', async () => {
    fetchMock.mockResolvedValue(
      answer({ ok: true, message: 'Sent. Give it a minute.', dialog: confirmEmailDialogFixture() })
    );

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() => expect(screen.getByText('Sent. Give it a minute.')).toBeTruthy());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/account/confirm-email/resend');
    expect((init.headers as Record<string, string>)['X-Tasks-Panel']).toBe('1');
  });

  it('sends the typed address, and redraws itself around the answer', async () => {
    fetchMock.mockResolvedValue(
      answer({
        ok: true,
        message: 'Check new@piju.test for a link.',
        dialog: confirmEmailDialogFixture({
          email: 'new@piju.test',
          body: 'Waiting for confirmation at new@piju.test.',
        }),
      })
    );

    const view = open();

    const field = view.container.ownerDocument.querySelector('input') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'new@piju.test' } });
    fireEvent.click(screen.getByText('Send it there'));

    await waitFor(() => expect(screen.getByText('Waiting for confirmation at new@piju.test.')).toBeTruthy());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/account/confirm-email/address');
    expect(JSON.parse(String(init.body))).toEqual({ email: 'new@piju.test' });

    const redrawn = view.container.ownerDocument.querySelector('input') as HTMLInputElement;

    expect(redrawn.value).toBe('new@piju.test');
  });

  /**
   * ⚠️ ONCE, UNDER THE FIELD — NOT ALSO OVER THE BUTTONS. `saved()`'s refusal
   * ladder falls back to the first message in `errors`, so for a one-field
   * 422 the envelope's `error` IS the field's own sentence; reporting both
   * drew it twice.
   */
  it('puts a 422 on the field it belongs to, and nowhere else', async () => {
    fetchMock.mockResolvedValue(
      answer({ message: 'The given data was invalid.', errors: { email: ['That address is not valid.'] } }, 422)
    );

    open();

    fireEvent.click(screen.getByText('Send it there'));

    await waitFor(() => expect(screen.getAllByText('That address is not valid.')).toHaveLength(1));

    expect(document.querySelector('[data-testid="confirm-email-field-error"]')?.textContent).toBe(
      'That address is not valid.'
    );
    expect(document.querySelector('[data-testid="confirm-email-message"]')).toBeNull();
  });

  /**
   * ⚠️ BOTH WRITES REFUSE UNDER THE KEY `email` — the throttles included,
   * because that is the key the sign-in host's own resend has always used. So
   * a refused RESEND must NOT land on the address box: the reader never
   * touched it, and the button they did press would say nothing at all.
   */
  it('keeps a refused resend beside the button that asked, not on the address field', async () => {
    fetchMock.mockResolvedValue(
      answer(
        { ok: false, message: 'Too many attempts. Try again in 3571 seconds.', errors: { email: ['Too many attempts. Try again in 3571 seconds.'] }, status: 'danger' },
        422
      )
    );

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() =>
      expect(document.querySelector('[data-testid="confirm-email-message"]')?.textContent).toBe(
        'Too many attempts. Try again in 3571 seconds.'
      )
    );

    expect(document.querySelector('[data-testid="confirm-email-field-error"]')).toBeNull();
  });

  /** The server never spoke, so the one sentence it could not send is a prop. */
  it('falls back to the server-built failure sentence when fetch rejects', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() => expect(screen.getByText('That did not reach us.')).toBeTruthy());
  });

  /**
   * The account proved itself in another tab while this was open: there is
   * nothing left to offer, and the banner underneath is server-rendered and
   * still asking — so the way out reloads.
   */
  it('settles when the answer carries no dialog at all', async () => {
    fetchMock.mockResolvedValue(
      answer({ ok: true, message: 'That address is already confirmed.', dialog: null })
    );

    open();

    fireEvent.click(screen.getByText('Send another link'));

    await waitFor(() => expect(screen.getByText('That address is already confirmed.')).toBeTruthy());

    expect(screen.queryByText('Send another link')).toBeNull();
    expect(screen.queryByText('Send it there')).toBeNull();
  });
});
