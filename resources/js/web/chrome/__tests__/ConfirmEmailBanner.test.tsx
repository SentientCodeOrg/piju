/**
 * The account banner: three tones, one shape.
 *
 * ⚠️ THE TONE IS ASSERTED AS A CLASS, WHICH IS THE POINT OF THIS FILE. The
 * banner is drawn twice — here and in `app/partials/confirm-email-banner.blade.php`
 * — and `resources/css/app.css` is where both get their look. A tone that
 * stopped reaching the class name would draw the day-seven banner in the
 * day-one colour on every React page, and nothing else would notice.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { ConfirmEmailBanner } from '../ConfirmEmailBanner';
import { forgetConfirmEmailOpen, readConfirmEmailOpen } from '../confirmEmailStore';
import type { ChromeConfirmEmailBanner } from '../types';

import { confirmEmailDialogFixture } from './fixture';

function banner(over: Partial<ChromeConfirmEmailBanner> = {}): ChromeConfirmEmailBanner {
  return {
    tone: 'asking',
    title: 'Confirm your email address',
    detail: 'We sent a link to dev@piju.test.',
    linkLabel: 'Confirm it now',
    linkHref: 'https://piju.test/verify-email',
    dialog: confirmEmailDialogFixture(),
    ...over,
  };
}

afterEach(() => forgetConfirmEmailOpen());

describe('ConfirmEmailBanner', () => {
  it('draws the title, the detail and the way out', () => {
    render(<ConfirmEmailBanner banner={banner()} />);

    expect(screen.getByText('Confirm your email address')).toBeTruthy();
    expect(screen.getByText('We sent a link to dev@piju.test.')).toBeTruthy();

    const act = screen.getByText('Confirm it now') as HTMLAnchorElement;

    expect(act.getAttribute('href')).toBe('https://piju.test/verify-email');
  });

  it('opens the dialog on a plain press, instead of leaving for the sign-in host', () => {
    render(<ConfirmEmailBanner banner={banner()} />);

    const act = screen.getByText('Confirm it now');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });

    fireEvent(act, event);

    expect(readConfirmEmailOpen()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  // ⚠️ THE ONE CLICK THE DIALOG MUST NOT TAKE. `isPlainLeftClick` is
  // `settings/capture.ts`'s own rule, shared rather than copied, and the
  // defect it exists for is the deleted vanilla modal swallowing exactly
  // this: the reader asked for a new tab and got nothing at all.
  it('leaves a modified press to the browser', () => {
    render(<ConfirmEmailBanner banner={banner()} />);

    const act = screen.getByText('Confirm it now');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });

    fireEvent(act, event);

    expect(readConfirmEmailOpen()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  // A deploy that somehow drew the strip with no dialog behind it still has to
  // leave the reader a way to confirm — the href is that way.
  it('navigates when there is no dialog to open', () => {
    render(<ConfirmEmailBanner banner={banner({ dialog: null })} />);

    const act = screen.getByText('Confirm it now');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });

    fireEvent(act, event);

    expect(readConfirmEmailOpen()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(['asking', 'counting', 'last'] as const)('carries the %s tone as its own class', (tone) => {
    const { container } = render(<ConfirmEmailBanner banner={banner({ tone })} />);

    const root = container.querySelector('#confirm-email-banner');

    expect(root?.className).toContain(`piju-confirm-${tone}`);
  });
});
