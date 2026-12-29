import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileIdentityFields } from '../components/settings/ProfileIdentityFields';
import { profileLabels } from '../profile-labels';
import { appearanceLabels } from '../appearance-labels';
import { surfaceLabels } from '../surface-labels';

afterEach(cleanup);
describe('shared profile identity', () => {
  it.each(['en', 'it', 'es'])('labels and edits supported fields in %s', (locale) => {
    const onName = vi.fn(); const onUsername = vi.fn();
    const labels = profileLabels(locale).identity;
    render(<ProfileIdentityFields name="Ada" username="ada" labels={labels} onName={onName} onUsername={onUsername}><span>Email host</span></ProfileIdentityFields>);
    fireEvent.change(screen.getByRole('textbox', { name: labels.name }), { target: { value: 'Ada Lovelace' } });
    // ⚠️ THE HANDLE IS BEHIND ONE DELIBERATE PRESS — it is an address other
    // people type, not a label, so it does not sit open to a stray tap.
    fireEvent.click(screen.getByTestId('account-profile-username-change'));
    fireEvent.change(screen.getByRole('textbox', { name: labels.username }), { target: { value: 'ada.l' } });
    expect(onName).toHaveBeenCalledWith('Ada Lovelace');
    expect(onUsername).toHaveBeenCalledWith('ada.l');
    expect(screen.getByText('Email host')).toBeTruthy();
  });
  /**
   * ⚠️ READABLE WITHOUT ENTERING AN EDITING MODE. Somebody who came to LOOK at
   * their handle should not have to press Change to see it, so the gate is a
   * disclosure rather than a dialog.
   */
  it('shows the handle while keeping it out of reach of a stray tap', () => {
    const labels = profileLabels('en').identity;

    render(<ProfileIdentityFields name="Ada" username="ada" labels={labels} onName={vi.fn()} onUsername={vi.fn()} />);

    expect(screen.getByTestId('account-profile-username-held').textContent).toContain('ada');
    expect(screen.queryByRole('textbox', { name: labels.username })).toBeNull();
  });

  it('says so when no handle has been chosen', () => {
    const labels = profileLabels('en').identity;

    render(<ProfileIdentityFields name="Ada" username="" labels={labels} onName={vi.fn()} onUsername={vi.fn()} />);

    expect(screen.getByTestId('account-profile-username-held').textContent).toContain(labels.usernameNone);
  });

  /**
   * ⚠️ A REFUSAL OPENS IT. A handle the server rejected — already taken, or
   * holding a character the rule refuses — has to be fixable without hunting
   * for the button that reveals the field, and the sentence belongs under the
   * box it is about rather than at the foot of a long form.
   */
  it('opens itself, with the reason, when the server refused the handle', () => {
    const labels = profileLabels('en').identity;

    render(<ProfileIdentityFields name="Ada" username="ada" labels={labels}
      errors={{ username: 'That handle is already taken.' }} onName={vi.fn()} onUsername={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: labels.username })).toBeTruthy();
    expect(screen.getByText('That handle is already taken.')).toBeTruthy();
  });

  it('keeps the current draft when refreshed profile data arrives', () => {
    const props = { name: 'Ada', username: 'ada', labels: profileLabels('it').identity, onName: vi.fn(), onUsername: vi.fn() };
    const view = render(<ProfileIdentityFields {...props} />);
    const input = screen.getByRole('textbox', { name: props.labels.name }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'New draft' } });
    view.rerender(<ProfileIdentityFields {...props} name="Remote update" errors={{ name: 'Retry' }} />);
    expect(input.value).toBe('New draft');
    expect(screen.getByText('Retry')).toBeTruthy();
  });
  it('does not fall back to English and formats supported counts including zero', () => {
    expect(surfaceLabels('it').openCount(1)).toBe('1 aperta');
    expect(surfaceLabels('es').openCount(2)).toBe('2 abiertas');
    expect(profileLabels('missing').identity.name).toBe('full_name');
    expect(appearanceLabels('it', 'dark').title).not.toBe(appearanceLabels('en', 'dark').title);
    expect(appearanceLabels('es', 'light').title).not.toBe(appearanceLabels('en', 'light').title);
    for (const locale of ['en', 'it', 'es']) {
      for (const count of [0, 1, 2]) expect(surfaceLabels(locale).openCount(count)).toContain(String(count));
    }
  });
});
