/**
 * `JoinView` — the signed-in half of `/join/{token}`. Exercised with props
 * and callbacks only, the way `web/screens/App/Join.tsx` actually drives it:
 * all five states `InvitationController::joinAppProps()` resolves, in
 * Blade's own order, plus the two sub-branches inside them.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { JoinView, type JoinState, type JoinViewProps } from '../../components/app/JoinView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(state: JoinState, over: Partial<JoinViewProps> = {}): JoinViewProps {
  return {
    state,
    error: null,
    icon,
    onAccept: vi.fn(),
    onGoHome: vi.fn(),
    onSeeWorkspaces: vi.fn(),
    ...over,
  };
}

function draw(state: JoinState, over: Partial<JoinViewProps> = {}) {
  return render(<JoinView {...defaultProps(state, over)} />);
}

describe('the unknown state', () => {
  it('draws the link-slash glyph, the message, the hint, and a "see workspaces" button', () => {
    draw({
      kind: 'unknown',
      message: 'That invitation does not exist.',
      hint: 'Check the link you were sent, or ask for a new one.',
      seeWorkspacesLabel: 'Your workspaces',
    });

    expect(screen.getByTestId('icon:fas fa-link-slash')).toBeTruthy();
    expect(screen.getByTestId('join-message').textContent).toBe('That invitation does not exist.');
    expect(screen.getByTestId('join-hint').textContent).toBe('Check the link you were sent, or ask for a new one.');
    expect(screen.getByTestId('join-action').textContent).toContain('Your workspaces');
  });

  it('fires onSeeWorkspaces, and only that callback, when its button is pressed', () => {
    const onSeeWorkspaces = vi.fn();
    const onGoHome = vi.fn();
    const onAccept = vi.fn();

    draw(
      { kind: 'unknown', message: 'm', hint: 'h', seeWorkspacesLabel: 'Your workspaces' },
      { onSeeWorkspaces, onGoHome, onAccept },
    );

    fireEvent.click(screen.getByTestId('join-action'));

    expect(onSeeWorkspaces).toHaveBeenCalledTimes(1);
    expect(onGoHome).not.toHaveBeenCalled();
    expect(onAccept).not.toHaveBeenCalled();
  });
});

describe('the otherAccount state', () => {
  it('draws a dead end with a "see workspaces" button and offers no accept', () => {
    const onSeeWorkspaces = vi.fn();
    const onAccept = vi.fn();

    draw(
      {
        kind: 'otherAccount',
        message: 'This invitation is for a different account.',
        hint: 'You are signed in as me@example.test.',
        seeWorkspacesLabel: 'Your workspaces',
      },
      { onSeeWorkspaces, onAccept },
    );

    expect(screen.getByTestId('join-message').textContent).toBe('This invitation is for a different account.');
    expect(screen.getByTestId('join-hint').textContent).toBe('You are signed in as me@example.test.');

    fireEvent.click(screen.getByTestId('join-action'));

    expect(onSeeWorkspaces).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });
});

describe('the used state — accepted wins over alreadyIn, and splits on it for the hint', () => {
  it('alreadyIn: draws the check glyph, "you did this", and a go-home button', () => {
    draw({
      kind: 'used',
      alreadyIn: true,
      message: 'That invitation has already been used.',
      hint: 'You are already in Invited Org.',
      goHomeLabel: 'Go to your tasks',
    });

    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(screen.getByTestId('join-message').textContent).toBe('That invitation has already been used.');
    expect(screen.getByTestId('join-hint').textContent).toBe('You are already in Invited Org.');
    expect(screen.getByTestId('join-action').textContent).toContain('Go to your tasks');
  });

  it('alreadyIn: fires onGoHome when pressed', () => {
    const onGoHome = vi.fn();

    draw(
      { kind: 'used', alreadyIn: true, message: 'm', hint: 'h', goHomeLabel: 'Go to your tasks' },
      { onGoHome },
    );

    fireEvent.click(screen.getByTestId('join-action'));

    expect(onGoHome).toHaveBeenCalledTimes(1);
  });

  it('NOT alreadyIn: draws "somebody else" and no button at all', () => {
    draw({
      kind: 'used',
      alreadyIn: false,
      message: 'That invitation has already been used.',
      hint: 'Somebody has already joined with this link. If that was not you, ask for one of your own.',
    });

    expect(screen.getByTestId('join-hint').textContent).toBe(
      'Somebody has already joined with this link. If that was not you, ask for one of your own.',
    );
    expect(screen.queryByTestId('join-action')).toBeNull();
  });
});

describe('the expired state', () => {
  it('draws the hourglass glyph, the message and the hint, and no button', () => {
    draw({
      kind: 'expired',
      message: 'That invitation has expired. Ask for a new one.',
      hint: 'Links last 14 days. Ask an admin of Invited Org for a new one.',
    });

    expect(screen.getByTestId('icon:fas fa-hourglass-end')).toBeTruthy();
    expect(screen.getByTestId('join-hint').textContent).toBe('Links last 14 days. Ask an admin of Invited Org for a new one.');
    expect(screen.queryByTestId('join-action')).toBeNull();
  });
});

describe('the alreadyIn state — not used, not expired, but already a member', () => {
  it('draws the building glyph, the message and the hint, and a go-home button', () => {
    draw({
      kind: 'alreadyIn',
      message: 'You are already in Invited Org.',
      hint: 'Nothing to accept — everything in it is already on your screens.',
      goHomeLabel: 'Go to your tasks',
    });

    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    expect(screen.getByTestId('join-message').textContent).toBe('You are already in Invited Org.');
    expect(screen.getByTestId('join-action').textContent).toContain('Go to your tasks');
  });

  it('fires onGoHome, not onSeeWorkspaces, when pressed', () => {
    const onGoHome = vi.fn();
    const onSeeWorkspaces = vi.fn();

    draw(
      { kind: 'alreadyIn', message: 'm', hint: 'h', goHomeLabel: 'Go to your tasks' },
      { onGoHome, onSeeWorkspaces },
    );

    fireEvent.click(screen.getByTestId('join-action'));

    expect(onGoHome).toHaveBeenCalledTimes(1);
    expect(onSeeWorkspaces).not.toHaveBeenCalled();
  });
});

describe('the offer', () => {
  function offer(over: Partial<Extract<JoinState, { kind: 'offer' }>> = {}): JoinState {
    return {
      kind: 'offer',
      tenantName: 'Invited Org',
      body: 'Accepting adds Invited Org to the account you are signed into, as Member. Your other workspaces stay as they are.',
      roleNote: 'As a member you get the boards your teams reach. Settings and billing stay with its admins.',
      accountNote: 'It joins the account you are signed into, new@example.test.',
      keepsNote: 'Your other workspaces stay exactly as they are, and this one does not become your default.',
      acceptLabel: 'Join Invited Org',
      declineNote: 'Not for you? Close this page — nothing happens until you accept.',
      ...over,
    };
  }

  it('draws the heading, the body note, all three terms, and the accept button — every glyph in place', () => {
    draw(offer());

    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    const heading = screen.getByText('Invited Org');
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.getAttribute('aria-level')).toBe('2');

    expect(screen.getByTestId('icon:fas fa-circle-info')).toBeTruthy();
    expect(
      screen.getByText(
        'Accepting adds Invited Org to the account you are signed into, as Member. Your other workspaces stay as they are.',
      ),
    ).toBeTruthy();

    const terms = screen.getByTestId('join-terms');
    expect(screen.getByTestId('icon:fas fa-user-shield')).toBeTruthy();
    expect(terms.textContent).toContain('As a member you get the boards your teams reach.');
    expect(screen.getByTestId('icon:fas fa-at')).toBeTruthy();
    expect(terms.textContent).toContain('It joins the account you are signed into, new@example.test.');
    expect(screen.getByTestId('icon:fas fa-shuffle')).toBeTruthy();
    expect(terms.textContent).toContain('Your other workspaces stay exactly as they are');

    expect(screen.getByTestId('join-accept').textContent).toContain('Join Invited Org');
  });

  it('fires onAccept, and only that callback, when the accept button is pressed', () => {
    const onAccept = vi.fn();
    const onGoHome = vi.fn();
    const onSeeWorkspaces = vi.fn();

    draw(offer(), { onAccept, onGoHome, onSeeWorkspaces });

    fireEvent.click(screen.getByTestId('join-accept'));

    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onGoHome).not.toHaveBeenCalled();
    expect(onSeeWorkspaces).not.toHaveBeenCalled();
  });

  it('draws the account-note sentence exactly as given — bound or not, this view does not know which', () => {
    draw(offer({ accountNote: 'This invitation was made for someone@example.test, and only that address can take it.' }));

    expect(screen.getByTestId('join-terms').textContent).toContain(
      'This invitation was made for someone@example.test, and only that address can take it.',
    );
  });

  it('⚠️ NO DECLINE BUTTON — only the decline NOTE is drawn, with no control beside it', () => {
    draw(offer());

    expect(screen.getByTestId('join-decline-note').textContent).toBe(
      'Not for you? Close this page — nothing happens until you accept.',
    );
    // Nothing on the page reads "Decline" — the note says to close the tab,
    // never to press anything — and the only testID this view ever gives a
    // control is `join-accept` (dead-end states use `join-action` instead).
    expect(screen.queryByText(/decline/i)).toBeNull();
    expect(screen.queryByTestId('join-action')).toBeNull();
  });
});

describe('the top-of-page error', () => {
  it('is not drawn when there is none', () => {
    draw({ kind: 'expired', message: 'm', hint: 'h' }, { error: null });

    expect(screen.queryByTestId('join-error')).toBeNull();
  });

  it('prints the finished sentence when there is one', () => {
    draw({ kind: 'expired', message: 'm', hint: 'h' }, { error: 'That invitation has already been used.' });

    expect(screen.getByTestId('join-error').textContent).toBe('That invitation has already been used.');
  });
});
