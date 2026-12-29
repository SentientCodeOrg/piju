/**
 * The dialog shell: draws the pane's three states, routes a search hit to
 * `onSelect` (a tab) or `onOpenPage` (a page) and clears the draft only for
 * the tab case, and fires close/retry/open-in-page.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Text } from '@piju/ui';
import type { SearchEntry } from '@piju/core/settings/search';

import { SettingsDialog, type SettingsDialogProps } from '../../components/settings/SettingsDialog';

const CLOSE_ICON = <Text testID="close-icon">X</Text>;
const OPEN_IN_PAGE_ICON = <Text testID="open-in-page-icon">O</Text>;

const INDEX: SearchEntry[] = [
  {
    kind: 'tab',
    label: 'Quiet hours',
    hint: 'No pings after dark.',
    where: 'Notifications',
    tab: 'account-notifications',
    anchor: 'notify-quiet',
    query: 'section=quiet',
  },
  {
    kind: 'page',
    label: 'Plan',
    hint: 'Seats and limits.',
    where: 'Collaboration › Plan',
    href: '/workspace#plan',
  },
];

function baseProps(overrides: Partial<SettingsDialogProps> = {}): SettingsDialogProps {
  return {
    sections: [{ key: 'account', label: 'Account' }],
    tabs: [{ key: 'account-profile', section: 'account', label: 'Profile', title: 'Profile', dateline: null }],
    current: 'account-profile',
    index: INDEX,
    head: { title: 'Profile', dateline: null },
    state: 'ready',
    labels: {
      searchLabel: 'Search settings',
      searchPlaceholder: 'Search settings',
      noHits: 'No settings found.',
      close: 'Close',
      openInPage: 'Open in page',
      loading: 'Loading…',
      failed: 'Could not load this tab.',
      retry: 'Retry',
      back: 'Back',
    },
    onSelect: vi.fn(),
    onOpenPage: vi.fn(),
    onOpenInPage: vi.fn(),
    onClose: vi.fn(),
    onRetry: vi.fn(),
    testID: 'dialog',
    ...overrides,
  };
}

describe('the pane states', () => {
  it('renders children when ready', () => {
    render(
      <SettingsDialog {...baseProps()}>
        <Text>Profile form here</Text>
      </SettingsDialog>
    );

    expect(screen.getByText('Profile form here')).toBeTruthy();
  });

  it('shows the loading label instead of children while loading', () => {
    render(
      <SettingsDialog {...baseProps({ state: 'loading' })}>
        <Text>Profile form here</Text>
      </SettingsDialog>
    );

    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Profile form here')).toBeNull();
  });

  it('shows the failed label and a retry button, calling onRetry', () => {
    const onRetry = vi.fn();

    render(<SettingsDialog {...baseProps({ state: 'failed', onRetry })} />);

    expect(screen.getByText('Could not load this tab.')).toBeTruthy();

    fireEvent.click(screen.getByText('Retry'));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('the head', () => {
  it('draws the title and dateline', () => {
    // Two "Profile"s on screen: the rail's own tab row, and the pane head —
    // both correct, so this asserts the count rather than picking one.
    render(<SettingsDialog {...baseProps({ head: { title: 'Profile', dateline: 'Member since 2024' } })} />);

    expect(screen.getAllByText('Profile')).toHaveLength(2);
    expect(screen.getByText('Member since 2024')).toBeTruthy();
  });

  it('calls onClose from the close button', () => {
    const onClose = vi.fn();

    render(<SettingsDialog {...baseProps({ onClose })} />);
    fireEvent.click(screen.getByTestId('dialog-close'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onOpenInPage from the open-in-page link', () => {
    const onOpenInPage = vi.fn();

    render(<SettingsDialog {...baseProps({ onOpenInPage })} />);
    fireEvent.click(screen.getByText('Open in page'));

    expect(onOpenInPage).toHaveBeenCalledTimes(1);
  });

  it('draws an icon-only close control instead of the labelled button when icons.close is given', () => {
    const onClose = vi.fn();

    render(<SettingsDialog {...baseProps({ onClose, icons: { close: CLOSE_ICON } })} />);

    expect(screen.getByTestId('close-icon')).toBeTruthy();
    expect(screen.queryByText('Close')).toBeNull();

    const close = screen.getByTestId('dialog-close');
    expect(close.getAttribute('aria-label')).toBe('Close');

    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws an icon-and-label open-in-page control instead of the underlined link when icons.openInPage is given', () => {
    const onOpenInPage = vi.fn();

    render(<SettingsDialog {...baseProps({ onOpenInPage, icons: { openInPage: OPEN_IN_PAGE_ICON } })} />);

    expect(screen.getByTestId('open-in-page-icon')).toBeTruthy();

    const openInPage = screen.getByTestId('dialog-open-in-page');
    expect(openInPage.getAttribute('aria-label')).toBe('Open in page');
    expect(openInPage.getAttribute('role')).toBe('button');

    fireEvent.click(openInPage);
    expect(onOpenInPage).toHaveBeenCalledTimes(1);
  });

  it('keeps drawing the labelled button and the underlined link when icons is not given', () => {
    render(<SettingsDialog {...baseProps()} />);

    expect(screen.getByText('Close')).toBeTruthy();
    expect(screen.getByText('Open in page')).toBeTruthy();
    expect(screen.queryByTestId('dialog-open-in-page')).toBeNull();
  });
});

describe('routing a search hit', () => {
  it('routes a tab hit through onSelect with its query and anchor, then clears the draft', () => {
    const onSelect = vi.fn();

    render(<SettingsDialog {...baseProps({ onSelect })} />);

    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: 'quiet' } });
    fireEvent.click(screen.getByText('Quiet hours'));

    expect(onSelect).toHaveBeenCalledWith('account-notifications', {
      query: 'section=quiet',
      anchor: 'notify-quiet',
    });

    // The draft cleared: the rail is back to showing tabs, not hits.
    expect(screen.getByTestId('dialog-rail-tabs')).toBeTruthy();
    expect(screen.queryByText('Quiet hours')).toBeNull();
  });

  it('routes a page hit through onOpenPage with its href', () => {
    const onOpenPage = vi.fn();

    render(<SettingsDialog {...baseProps({ onOpenPage })} />);

    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: 'plan' } });
    fireEvent.click(screen.getByText('Plan'));

    expect(onOpenPage).toHaveBeenCalledWith('/workspace#plan');
  });

  it('shows the tab list again once the search box is emptied', () => {
    render(<SettingsDialog {...baseProps()} />);

    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: 'quiet' } });
    expect(screen.queryByTestId('dialog-rail-tabs')).toBeNull();

    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: '' } });
    expect(screen.getByTestId('dialog-rail-tabs')).toBeTruthy();
  });
});

describe('the no-hits label', () => {
  it('interpolates :term with what was typed', () => {
    const props = baseProps();
    props.labels = { ...props.labels, noHits: 'Nothing matches “:term”.' };
    render(<SettingsDialog {...props} />);
    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: 'zzqq' } });
    expect(screen.getByTestId('dialog-rail-no-hits').textContent).toBe('Nothing matches “zzqq”.');
  });
});

describe('the narrow layout', () => {
  it('wide (the default): shows the rail and the pane together, with no back control', () => {
    render(<SettingsDialog {...baseProps()} />);

    expect(screen.getByTestId('dialog-rail')).toBeTruthy();
    expect(screen.getByTestId('dialog-body')).toBeTruthy();
    expect(screen.queryByTestId('dialog-back')).toBeNull();
  });

  it('narrow, pane not shown: shows only the rail — search behaves as it does today', () => {
    render(<SettingsDialog {...baseProps({ narrow: true, paneShown: false })} />);

    expect(screen.getByTestId('dialog-rail')).toBeTruthy();
    expect(screen.queryByTestId('dialog-body')).toBeNull();
    expect(screen.queryByTestId('dialog-back')).toBeNull();

    fireEvent.change(screen.getByTestId('dialog-rail-search'), { target: { value: 'quiet' } });
    expect(screen.getByText('Quiet hours')).toBeTruthy();
  });

  it('narrow, pane shown: shows only the pane, with a back control before the title', () => {
    render(<SettingsDialog {...baseProps({ narrow: true, paneShown: true })} />);

    expect(screen.queryByTestId('dialog-rail')).toBeNull();
    expect(screen.getByTestId('dialog-body')).toBeTruthy();

    const back = screen.getByTestId('dialog-back');
    expect(back).toBeTruthy();
    // The back control sits before the title, not just anywhere in the pane head.
    expect(back.compareDocumentPosition(screen.getByText('Profile')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('calls onBack from the back control', () => {
    const onBack = vi.fn();

    render(<SettingsDialog {...baseProps({ narrow: true, paneShown: true, onBack })} />);
    fireEvent.click(screen.getByTestId('dialog-back'));

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('draws both icon actions in the narrow head too', () => {
    const onClose = vi.fn();
    const onOpenInPage = vi.fn();

    render(
      <SettingsDialog
        {...baseProps({
          narrow: true,
          paneShown: true,
          onClose,
          onOpenInPage,
          icons: { close: CLOSE_ICON, openInPage: OPEN_IN_PAGE_ICON },
        })}
      />
    );

    expect(screen.getByTestId('close-icon')).toBeTruthy();
    expect(screen.getByTestId('open-in-page-icon')).toBeTruthy();

    fireEvent.click(screen.getByTestId('dialog-close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('dialog-open-in-page'));
    expect(onOpenInPage).toHaveBeenCalledTimes(1);
  });
});

describe('the search box', () => {
  it('keeps focus on the same element across two keystrokes, then clears to the same element after a hit', () => {
    render(<SettingsDialog {...baseProps()} />);

    const input = screen.getByTestId('dialog-rail-search') as HTMLInputElement;
    input.focus();

    fireEvent.change(input, { target: { value: 'q' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'qu' } });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('qu');

    fireEvent.change(input, { target: { value: 'quiet' } });
    fireEvent.click(screen.getByText('Quiet hours'));

    const inputAfter = screen.getByTestId('dialog-rail-search') as HTMLInputElement;
    expect(inputAfter).toBe(input);
    expect(inputAfter.value).toBe('');
  });
});
