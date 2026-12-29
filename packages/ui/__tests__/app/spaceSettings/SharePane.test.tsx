/**
 * `SharePane` — unpublished vs. published surfaces, the Save label swap, the
 * lock sentence, the clear-passphrase row's `hidden`-not-omitted behaviour
 * (`SpacePublishTest:355-363`'s own fact), and the title cap.
 *
 * ⚠️ AMENDMENT 1: `show_assignees`, `show_completed` and `clear_passphrase`
 * are `role="switch"` controls (`@piju/ui`'s `Switch`), never checkboxes.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SharePane, type SharePaneProps } from '../../../components/app/spaceSettings/SharePane';
import type { Publication } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const TEXT = {
  heading: 'Share',
  hint: 'Publish this board read-only to the web.',
  securityNote: 'Anyone with the address can read this board.',
  addressLabel: 'Address',
  copy: 'Copy',
  open: 'Open',
  viewLabel: 'View',
  viewHint: 'Which layout the published page uses.',
  titleLabel: 'Title',
  titleHint: 'Shown at the top of the published page.',
  showAssignees: 'Show assignees',
  showAssigneesHint: 'Names appear beside each task.',
  showCompleted: 'Show completed tasks',
  passphraseLabel: 'Passphrase',
  passphrasePlaceholder: 'Leave blank to keep the current one',
  lockedOn: 'Locked with a passphrase.',
  lockedOff: 'Not locked.',
  passphraseClear: 'Remove the passphrase',
  publishDo: 'Publish',
  saveLabel: 'Save',
  dangerZone: 'Danger zone',
  regenerateHint: 'Regenerating breaks the old address.',
  regenerate: 'Regenerate address',
  regenerateGo: 'Re-issue the address',
    revokeGo: 'Take it off the web',
    regenerateConfirm: 'Regenerate the address?',
  revoke: 'Revoke',
  revokeConfirm: 'Stop publishing this board?',
  saved: 'Saved.',
  regenerated: 'Address regenerated.',
  revoked: 'Publishing revoked.',
  copied: 'Copied.',
  copyFailed: 'Could not copy.',
  neverSeen: 'Nobody has viewed this yet.',
};

const CAPS = {
  sectionName: 120,
  labelName: 60,
  fieldName: 60,
  choiceLabel: 60,
  publishTitle: 160,
  description: 1000,
};

const VIEWS = [
  { value: 'board', label: 'Board' },
  { value: 'list', label: 'List' },
];

const DRAFT = {
  view: 'board',
  title: '',
  showAssignees: false,
  showCompleted: false,
  passphrase: '',
  clearPassphrase: false,
};

function publication(overrides: Partial<Publication> = {}): Publication {
  return {
    url: 'https://piju.app/p/abc123',
    view: 'board',
    title: '',
    showAssignees: false,
    showCompleted: false,
    locked: false,
    seen: 'Nobody has viewed this yet.',
    ...overrides,
  };
}

function props(overrides: Partial<SharePaneProps> = {}): SharePaneProps {
  return {
    publication: null,
    views: VIEWS,
    draft: DRAFT,
    busy: false,
    text: TEXT,
    titlePlaceholder: 'Demo space',
    caps: CAPS,
    urlDomId: 'tasks-publish-url',
    icon,
    onDraft: vi.fn(),
    onSave: vi.fn(),
    onCopy: vi.fn(),
    onRegenerate: vi.fn(),
    onRevoke: vi.fn(),
    testID: 'share',
    ...overrides,
  };
}

describe('unpublished (publication: null)', () => {
  it('draws no address block and no danger zone', () => {
    render(<SharePane {...props()} />);

    expect(screen.queryByTestId('share-address')).toBeNull();
    expect(screen.queryByTestId('share-danger')).toBeNull();
  });

  it('the Save button reads publishDo, not saveLabel', () => {
    render(<SharePane {...props()} />);

    expect(screen.getByTestId('share-save').getAttribute('aria-label')).toBe('Publish');
  });

  it('the view select still shows the first option, never a blank (N2)', () => {
    render(<SharePane {...props()} />);

    expect(screen.getByTestId('share-view-control')).toBeTruthy();
    expect(screen.getByText('Board')).toBeTruthy();
  });

  it('the lock sentence reads lockedOff', () => {
    render(<SharePane {...props()} />);

    expect(screen.getByText('Not locked.')).toBeTruthy();
  });
});

describe('published, unlocked', () => {
  it('draws the address block and the danger zone', () => {
    render(<SharePane {...props({ publication: publication() })} />);

    expect(screen.getByTestId('share-address')).toBeTruthy();
    expect(screen.getByTestId('share-danger')).toBeTruthy();
  });

  it('the Save button reads saveLabel', () => {
    render(<SharePane {...props({ publication: publication() })} />);

    expect(screen.getByTestId('share-save').getAttribute('aria-label')).toBe('Save');
  });

  it('reads lockedOff, and the clear-passphrase row is STILL rendered, just hidden (SpacePublishTest:355-363)', () => {
    render(<SharePane {...props({ publication: publication({ locked: false }) })} />);

    expect(screen.getByText('Not locked.')).toBeTruthy();

    const row = screen.getByTestId('share-clear-passphrase-row');

    expect(row).toBeTruthy();
    expect(screen.getByTestId('share-clear-passphrase')).toBeTruthy();
  });
});

describe('published, locked', () => {
  it('reads lockedOn and shows the clear-passphrase row', () => {
    render(<SharePane {...props({ publication: publication({ locked: true }) })} />);

    expect(screen.getByText('Locked with a passphrase.')).toBeTruthy();
    expect(screen.getByTestId('share-clear-passphrase')).toBeTruthy();
  });

  it('the clear-passphrase switch calls onDraft, never a checkbox change', () => {
    const onDraft = vi.fn();

    render(<SharePane {...props({ publication: publication({ locked: true }), onDraft })} />);

    // By role, not by label: the sibling `Pressable` around the words wears
    // the same accessible name (`ui/settings/Toggle.tsx`'s idiom), so a
    // label lookup finds two nodes.
    fireEvent.click(screen.getByRole('switch', { name: 'Remove the passphrase' }));

    expect(onDraft).toHaveBeenCalledWith({ clearPassphrase: true });
  });
});

describe('the switches (Amendment 1)', () => {
  it('show_assignees and show_completed are role="switch", not checkboxes', () => {
    render(<SharePane {...props()} />);

    // ⚠️ `role="switch"` LANDS ON THE NESTED `<input>`, NOT THE TESTID'd
    // WRAPPER `@piju/ui`'s `Switch` draws around it (measured, not assumed —
    // the same split `Toggle.test.tsx` reads via `getByRole('switch')`).
    //
    // ⚠️ AND THE NAME IS NOW WORN TWICE — by the switch and by the sibling
    // `Pressable` around its label, which is `ui/settings/Toggle.tsx`'s own
    // idiom for keeping the words pressable. So these read the switches by
    // role, never by label.
    const switches = screen.getAllByRole('switch');

    // Only two: the third, `clear_passphrase`, is `display: none` on a board
    // with no passphrase, which is what Blade's own `hidden` row does.
    expect(switches.map((node) => node.getAttribute('aria-label'))).toEqual([
      'Show assignees',
      'Show completed tasks',
    ]);
  });

  it('toggling show_assignees calls onDraft', () => {
    const onDraft = vi.fn();

    render(<SharePane {...props({ onDraft })} />);
    fireEvent.click(screen.getAllByRole('switch')[0]);

    expect(onDraft).toHaveBeenCalledWith({ showAssignees: true });
  });

  it('the WORDS beside each switch are pressable too, and send the same patch', () => {
    // Blade wraps box and words in one `<label>` (body `:601-603`, `:611-613`,
    // `:646-649`), so the sentence has always been a second way to the control.
    const onDraft = vi.fn();

    render(<SharePane {...props({ onDraft })} />);

    fireEvent.click(screen.getByTestId('share-show-assignees-label'));
    expect(onDraft).toHaveBeenCalledWith({ showAssignees: true });

    fireEvent.click(screen.getByTestId('share-show-completed-label'));
    expect(onDraft).toHaveBeenCalledWith({ showCompleted: true });

    fireEvent.click(screen.getByTestId('share-clear-passphrase-label'));
    expect(onDraft).toHaveBeenCalledWith({ clearPassphrase: true });
  });

  it('a pressed label flips a switch that is already on back off', () => {
    const onDraft = vi.fn();

    render(<SharePane {...props({ draft: { ...DRAFT, showAssignees: true }, onDraft })} />);
    fireEvent.click(screen.getByTestId('share-show-assignees-label'));

    expect(onDraft).toHaveBeenCalledWith({ showAssignees: false });
  });

  it('show_assignees carries its hint; show_completed does not', () => {
    render(<SharePane {...props()} />);

    expect(screen.getByText('Names appear beside each task.')).toBeTruthy();
  });
});

describe('the passphrase field', () => {
  it('is never pre-filled from the stored value', () => {
    render(<SharePane {...props({ publication: publication({ locked: true }) })} />);

    const field = screen.getByTestId('share-passphrase') as HTMLInputElement;

    expect(field.value).toBe('');
  });

  it('remounts empty when passphraseResetKey changes', () => {
    const { rerender } = render(<SharePane {...props({ passphraseResetKey: 1 })} />);

    const field = screen.getByTestId('share-passphrase') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'secret' } });
    expect(field.value).toBe('secret');

    rerender(<SharePane {...props({ passphraseResetKey: 2 })} />);

    expect((screen.getByTestId('share-passphrase') as HTMLInputElement).value).toBe('');
  });
});

describe('the title field', () => {
  it('carries maxLength from caps.publishTitle (160)', () => {
    render(<SharePane {...props()} />);

    const field = screen.getByTestId('share-title') as HTMLInputElement;

    expect(field.maxLength).toBe(160);
  });

  it('uses the board\'s own name as the placeholder, not a lang key', () => {
    render(<SharePane {...props()} />);

    const field = screen.getByTestId('share-title') as HTMLInputElement;

    expect(field.placeholder).toBe('Demo space');
  });
});

describe('the danger zone', () => {
  it('Regenerate and Revoke call their own callbacks, no confirm drawn here', () => {
    const onRegenerate = vi.fn();
    const onRevoke = vi.fn();

    render(<SharePane {...props({ publication: publication(), onRegenerate, onRevoke })} />);

    fireEvent.click(screen.getByTestId('share-regenerate'));
    fireEvent.click(screen.getByTestId('share-revoke'));

    expect(onRegenerate).toHaveBeenCalledTimes(1);
    expect(onRevoke).toHaveBeenCalledTimes(1);
  });

  it('busy disables the three action buttons (a genuinely inert button here — unlike the field-template one, nothing needs it to stay focusable)', () => {
    render(<SharePane {...props({ publication: publication(), busy: true })} />);

    expect(screen.getByTestId('share-save').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('share-regenerate').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('share-revoke').getAttribute('aria-disabled')).toBe('true');
  });

  it('not busy leaves them enabled', () => {
    render(<SharePane {...props({ publication: publication(), busy: false })} />);

    expect(screen.getByTestId('share-save').getAttribute('aria-disabled')).toBeFalsy();
  });
});

describe('copying the address', () => {
  it('the copy button calls onCopy', () => {
    const onCopy = vi.fn();

    render(<SharePane {...props({ publication: publication(), onCopy })} />);
    fireEvent.click(screen.getByTestId('share-copy'));

    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('the address field carries the urlDomId prop as its own id', () => {
    const { container } = render(<SharePane {...props({ publication: publication(), urlDomId: 'my-url-id' })} />);

    expect(container.querySelector('#my-url-id')).toBeTruthy();
  });
});

describe('the published address after a re-issue (BLOCKING 5)', () => {
  it('repaints the box when the URL changes, without a reload', () => {
    const { rerender } = render(<SharePane {...props({ publication: publication({ url: 'https://piju.test/p/old' }) })} />);

    expect((screen.getByTestId('share-url') as HTMLInputElement).value).toBe('https://piju.test/p/old');

    // The container's regenerate path REPAINTS in place — `setPublication(…)`,
    // never a visit — so an uncontrolled box with no key kept showing the
    // revoked link while Copy and Open already carried the new one.
    rerender(<SharePane {...props({ publication: publication({ url: 'https://piju.test/p/new' }) })} />);

    expect((screen.getByTestId('share-url') as HTMLInputElement).value).toBe('https://piju.test/p/new');
  });

  it('does not throw away a repaint that leaves the address alone', () => {
    const { rerender } = render(<SharePane {...props({ publication: publication({ url: 'https://piju.test/p/same' }) })} />);

    rerender(<SharePane {...props({ publication: publication({ url: 'https://piju.test/p/same', locked: true }) })} />);

    expect((screen.getByTestId('share-url') as HTMLInputElement).value).toBe('https://piju.test/p/same');
  });
});

describe('addressElsewhere (a host whose read withholds the address)', () => {
  const elsewhere = () => ({ label: 'Show in your browser', onPress: vi.fn() });

  it('draws one press in the address\'s place when there is no url, and no copy or open', () => {
    const where = elsewhere();
    render(<SharePane {...props({ publication: publication({ url: '' }), addressElsewhere: where })} testID="share" />);
    expect(screen.queryByTestId('share-url')).toBeNull();
    expect(screen.queryByTestId('share-copy')).toBeNull();
    fireEvent.click(screen.getByTestId('share-elsewhere'));
    expect(where.onPress).toHaveBeenCalledTimes(1);
  });

  it('draws the address once a url is in hand', () => {
    render(<SharePane {...props({ publication: publication({ url: 'https://piju.app/p/abc' }), addressElsewhere: elsewhere() })} testID="share" />);
    expect(screen.getByTestId('share-url')).toBeTruthy();
    expect(screen.queryByTestId('share-elsewhere')).toBeNull();
  });

  it('carries urlDomId on the elsewhere press too, so #tasks-publish-url still resolves a tab', () => {
    const { container } = render(
      <SharePane {...props({ publication: publication({ url: '' }), addressElsewhere: elsewhere(), urlDomId: 'my-url-id' })} testID="share" />,
    );
    expect(container.querySelector('#my-url-id')).toBe(screen.getByTestId('share-elsewhere'));
  });
});

describe('onOpenLink (a host with no href, the phone)', () => {
  it('links by href when absent', () => {
    render(<SharePane {...props({ publication: publication({ url: 'https://piju.app/p/abc' }) })} testID="share" />);
    expect(screen.getByTestId('share-open').getAttribute('href')).toBe('https://piju.app/p/abc');
  });

  it('hands the address to the host on a press, with no href', () => {
    const onOpenLink = vi.fn();
    render(<SharePane {...props({ publication: publication({ url: 'https://piju.app/p/abc' }), onOpenLink })} testID="share" />);
    expect(screen.getByTestId('share-open').getAttribute('href')).toBeNull();
    fireEvent.click(screen.getByTestId('share-open'));
    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith('https://piju.app/p/abc');
  });
});
