/**
 * The invitation strip: one row per invitation, dismiss that hides and
 * remembers on this device, Join and Decline post to the URLs the server gave.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.fn();
const visit = vi.fn();
const reload = vi.fn();

vi.mock('../../write', () => ({ saved: (...args: unknown[]) => saved(...args) }));
vi.mock('@inertiajs/react', () => ({ router: { visit: (...a: unknown[]) => visit(...a), reload: (...a: unknown[]) => reload(...a) } }));
vi.mock('../../seams', () => ({ flash: vi.fn() }));

import { InvitationBanner } from '../InvitationBanner';
import type { ChromeInvitations } from '../types';

const invitations: ChromeInvitations = {
  items: [
    { id: 7, line: 'Acme invited you to join as a member.', acceptUrl: '/invitations/7/accept', declineUrl: '/invitations/7/decline' },
    { id: 9, line: 'Beta invited you to join as an admin.', acceptUrl: '/invitations/9/accept', declineUrl: '/invitations/9/decline' },
  ],
  labels: { join: 'Join', decline: 'Decline', dismiss: 'Dismiss' },
};

describe('InvitationBanner', () => {
  beforeEach(() => {
    localStorage.clear();
    saved.mockReset();
    visit.mockReset();
    reload.mockReset();
  });

  afterEach(() => localStorage.clear());

  it('draws one row per invitation', () => {
    render(<InvitationBanner invitations={invitations} />);

    expect(screen.getByText('Acme invited you to join as a member.')).toBeTruthy();
    expect(screen.getByText('Beta invited you to join as an admin.')).toBeTruthy();
    expect(screen.getAllByText('Join')).toHaveLength(2);
  });

  it('hides a dismissed invitation and remembers it on this device', () => {
    const { unmount } = render(<InvitationBanner invitations={invitations} />);

    fireEvent.click(screen.getAllByLabelText('Dismiss')[0]);

    expect(screen.queryByText('Acme invited you to join as a member.')).toBeNull();
    expect(screen.getByText('Beta invited you to join as an admin.')).toBeTruthy();

    unmount();
    render(<InvitationBanner invitations={invitations} />);

    expect(screen.queryByText('Acme invited you to join as a member.')).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });

  it('posts Join to the accept url and follows the reload answer', async () => {
    saved.mockResolvedValue({ kind: 'ok', message: null, body: { reload: '/' } });
    render(<InvitationBanner invitations={invitations} />);

    fireEvent.click(screen.getAllByText('Join')[0]);

    await waitFor(() => expect(visit).toHaveBeenCalledWith('/'));
    expect(saved).toHaveBeenCalledWith('/invitations/7/accept', {});
  });

  it('posts Decline to the decline url and refreshes the chrome', async () => {
    saved.mockResolvedValue({ kind: 'ok', message: null, body: {} });
    render(<InvitationBanner invitations={invitations} />);

    fireEvent.click(screen.getAllByText('Decline')[1]);

    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(saved).toHaveBeenCalledWith('/invitations/9/decline', {});
    expect(visit).not.toHaveBeenCalled();
  });

  it('refreshes the chrome when the server refuses, so a stale row goes', async () => {
    saved.mockResolvedValue({ kind: 'refused', error: 'Gone.' });
    render(<InvitationBanner invitations={invitations} />);

    fireEvent.click(screen.getAllByText('Join')[0]);

    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(visit).not.toHaveBeenCalled();
  });
});
