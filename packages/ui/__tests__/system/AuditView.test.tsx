/**
 * `AuditView`, exercised the way the container actually drives it: props and
 * callbacks in, no transport, no translator, no verbs at all.
 *
 * ⚠️ ONE OF THESE WAS RUN RED ON PURPOSE: "does not draw a subject as a link
 * when there is no href" failed against a version of the subject cell that
 * rendered `TextLink` whenever a label existed, `href` or not — a link is a
 * promise the page can answer, and a board or account that no longer exists
 * has none. It went green once the `href !== null` branch in
 * `AuditView.tsx`'s subject cell was restored.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AuditView, type AuditEntry, type AuditViewProps } from '../../components/system/AuditView';

const ENTRY: AuditEntry = {
  id: 1,
  at: '05/09/2026 10:00:00',
  actor: 'root@audit.test',
  actionLabel: 'Suspended an account',
  subject: {
    label: 'leaver@audit.test',
    href: '/system/users/813',
    id: '#813',
    typeLabel: 'Account',
  },
  details: [],
};

function defaultProps(): AuditViewProps {
  return {
    entries: [ENTRY],
    topUrl: null,
    olderUrl: null,
    labels: {
      intro: 'Every act a superadmin has taken in this section, newest first.',
      filter: 'Act',
      filterAll: 'Everything',
      colWhen: 'When',
      colWho: 'Who',
      colAct: 'Act',
      colSubject: 'Subject',
      colDetails: 'Details',
      console: 'From the console',
      newest: 'Back to the newest',
      older: 'Show earlier entries',
      none: 'Nothing recorded.',
    },
    onOpen: vi.fn(),
    onNewest: vi.fn(),
    onOlder: vi.fn(),
  };
}

function draw(over: Partial<AuditViewProps> = {}) {
  return render(<AuditView {...defaultProps()} {...over} />);
}

describe('the empty state', () => {
  it('draws the none message when there is nothing recorded', () => {
    draw({ entries: [] });

    expect(screen.getByText('Nothing recorded.')).toBeTruthy();
  });
});

describe('who did it', () => {
  it('names the actor when there is one', () => {
    draw();

    expect(screen.getByText('root@audit.test')).toBeTruthy();
  });

  it('draws the console chip rather than a blank cell when there is no actor', () => {
    draw({ entries: [{ ...ENTRY, actor: null }] });

    expect(screen.getByText('From the console')).toBeTruthy();
    expect(screen.queryByText('root@audit.test')).toBeNull();
  });
});

describe('the subject cell', () => {
  it('draws a link that reaches onOpen with the href, when there is one', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    fireEvent.click(screen.getByText('leaver@audit.test'));

    expect(onOpen).toHaveBeenCalledWith('/system/users/813');
  });

  /**
   * ⚠️ A LINK IS A PROMISE THE PAGE CAN ANSWER. Half these rows name a board
   * that has been binned or an account that has been erased.
   */
  it('does not draw a subject as a link when there is no href', () => {
    const onOpen = vi.fn();

    draw({
      onOpen,
      entries: [{ ...ENTRY, subject: { label: 'Ghost board', href: null, id: '#44', typeLabel: 'Board' } }],
    });

    fireEvent.click(screen.getByText('Ghost board'));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('draws the #id fragment and the type chip alongside the label', () => {
    draw();

    expect(screen.getByText('#813')).toBeTruthy();
    expect(screen.getByText('Account')).toBeTruthy();
  });

  it('draws the type chip even with no label or id at all', () => {
    draw({ entries: [{ ...ENTRY, subject: { label: null, href: null, id: null, typeLabel: 'Product' } }] });

    expect(screen.getByText('Product')).toBeTruthy();
  });
});

describe('details', () => {
  it('draws one chip per detail, key and value together, untranslated', () => {
    draw({
      entries: [
        {
          ...ENTRY,
          details: [
            { key: 'workspace_id', value: '9' },
            { key: 'bytes', value: '1024' },
          ],
        },
      ],
    });

    expect(screen.getByText('workspace_id: 9')).toBeTruthy();
    expect(screen.getByText('bytes: 1024')).toBeTruthy();
  });
});

describe('walking the log', () => {
  it('offers no walk links when neither is available', () => {
    draw();

    expect(screen.queryByText('Back to the newest')).toBeNull();
    expect(screen.queryByText('Show earlier entries')).toBeNull();
  });

  it('reaches onNewest when there is a newer page', () => {
    const onNewest = vi.fn();

    draw({ topUrl: '/system/audit', onNewest });
    fireEvent.click(screen.getByText('Back to the newest'));

    expect(onNewest).toHaveBeenCalledTimes(1);
  });

  it('reaches onOlder when there is an older page', () => {
    const onOlder = vi.fn();

    draw({ olderUrl: '/system/audit?before=100', onOlder });
    fireEvent.click(screen.getByText('Show earlier entries'));

    expect(onOlder).toHaveBeenCalledTimes(1);
  });
});
