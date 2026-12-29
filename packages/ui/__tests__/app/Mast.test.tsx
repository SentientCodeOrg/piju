/**
 * `MastHeading`/`MastChips`/`MastActions` — the masthead's face and name, its
 * chips row and its actions, exercised the way `MastHost.tsx` (4d) actually
 * drives them: props and callbacks in, no transport, no popover children
 * (those are placed by the container — see `Mast.tsx`'s own docblock).
 *
 * ⚠️ THREE SEPARATE COMPONENTS, DRAWN TOGETHER FOR THIS FILE'S OWN
 * CONVENIENCE. `Mast.tsx` used to export one `Mast` wrapping all three rows
 * in a `View` with `gap: 8` — a column that overflowed the 52px app bar once
 * `Files.tsx` handed it whole to `AppBarPage`'s `heading` prop alone (see
 * `Mast.tsx`'s own docblock for the measurements). `MastHost.tsx` now renders
 * the three as siblings and hands each to a different `AppBarPage` prop; this
 * file's `draw()` renders all three in one `Fragment` purely so every
 * existing testID stays reachable through one `screen`, the same shape the
 * old single component drew.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MastActions, MastChips, MastHeading, type MastLabels, type MastViewProps } from '../../components/app/Mast';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const LABELS: MastLabels = {
  iconAndColour: 'Icon and colour',
  spaceName: 'Name',
  spaceDescription: 'Description',
  descriptionPlaceholder: 'What is this board for?',
  colour: 'Colour',
  colourCustom: 'Custom',
  icon: 'Icon',
  faceIcon: 'Icon',
  faceEmoji: 'Emoji',
  facePicture: 'Picture',
  emojiOwn: 'Your own emoji',
  emojiNone: 'No emoji',
  search: 'Search',
  searchNone: 'Nothing matches that.',
  pictureChoose: 'Choose a picture',
  pictureRemove: 'Remove picture',
  save: 'Save',
  access: 'Access',
  whoCanSee: 'Who can see this',
  members: 'Members',
  teams: 'Teams',
  copyLink: 'Copy link',
  publishManage: 'Publish & manage',
  settings: 'Settings',
  spaces: 'Spaces',
  pin: 'Pin to the rail',
  unpin: 'Unpin from the rail',
  saveFailed: 'Something went wrong. Try again.',
};

function defaultProps(overrides: Partial<MastViewProps> = {}): MastViewProps {
  return {
    name: 'Marketing site',
    description: '',
    face: { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null },
    color: '#667eea',
    personal: false,
    canManage: true,
    // ⚠️ `null` IS THE DEFAULT BECAUSE IT IS THE COMMONEST ACCOUNT — a reader
    // in exactly one workspace gets no chip at all (`Workspaces::several()`).
    // The two tests below pass a real one.
    workspace: null,
    // ⚠️ A REAL BIN BY DEFAULT, because a board always has one:
    // `space-header-menus.blade.php:98-108` draws it UNGATED ("listing needs
    // only VIEW rights … hiding the door from a reader who may walk through
    // it would be this file disagreeing with that page about who the bin is
    // for"). A fixture without it would make "absent" the normal state and
    // hide a regression that removed it.
    bin: { href: '/spaces/13-marketing-site?view=trash', label: 'Trash', glyph: 'fas fa-trash-can' },
    audience: {
      word: 'Private',
      label: 'Private — chosen people only',
      glyph: 'fas fa-lock',
      count: 2,
      countLabel: '2 people can see this',
      faces: [{ initials: 'AR', avatar: null, team: false }],
    },
    personalNote: null,
    pin: { on: false, label: 'Pin to the rail' },
    settingsHref: '/spaces/13-marketing-site/settings',
    quickAdd: {
      add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task · Q' },
      aiAssist: { glyph: 'fas fa-wand-magic-sparkles', label: 'Extract with AI', tooltip: 'Extract tasks with AI' },
    },
    countChip: '18 files',
    totalChip: '4.2 MB total',
    labels: LABELS,
    icon,
    onOpenIdentity: vi.fn(),
    onOpenAccess: vi.fn(),
    onRename: vi.fn(),
    onPin: vi.fn(),
    onNavigate: vi.fn(),
    onQuickAdd: vi.fn(),
    onAiAssist: vi.fn(),
    ...overrides,
  };
}

/** Renders all three pieces together — see this file's own docblock. */
function draw(overrides: Partial<MastViewProps> = {}) {
  const props = defaultProps(overrides);

  return render(
    <>
      <MastHeading {...props} />
      <MastChips {...props} />
      <MastActions {...props} />
    </>
  );
}

describe('the face and name', () => {
  it('draws the glyph tile and opens the identity editor when pressed', () => {
    const onOpenIdentity = vi.fn();

    draw({ onOpenIdentity });

    fireEvent.click(screen.getByTestId('mast-identity-icon'));

    expect(onOpenIdentity).toHaveBeenCalledTimes(1);
  });

  it('draws the name as plain text, with no identity icon, for a personal board', () => {
    draw({ personal: true, canManage: true, audience: null, personalNote: { word: 'Personal', title: 'Personal — only you', body: 'Body.', points: [] }, pin: null });

    expect(screen.queryByTestId('mast-identity-icon')).toBeNull();
    expect(screen.getByTestId('mast-name').textContent).toBe('Marketing site');
  });

  it('draws the name as plain text for a viewer who cannot manage the board', () => {
    draw({ canManage: false });

    expect(screen.getByTestId('mast-name').textContent).toBe('Marketing site');
  });
});

describe('the inline name field — restored from Blade, not a button that opens the full editor', () => {
  it('is an always-editable field for a manager on a non-personal board', () => {
    draw();

    const field = screen.getByTestId('mast-name') as HTMLInputElement;

    expect(field.tagName).toBe('INPUT');
    expect(field.value).toBe('Marketing site');
  });

  it('commits a changed, non-empty name on blur', () => {
    const onRename = vi.fn();

    draw({ onRename });

    const field = screen.getByTestId('mast-name');

    fireEvent.change(field, { target: { value: 'Marketing site v2' } });
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledWith('Marketing site v2');
  });

  it('also commits on Enter (onSubmitEditing), exactly once even though Enter typically blurs the field too', () => {
    const onRename = vi.fn();

    draw({ onRename });

    const field = screen.getByTestId('mast-name');

    fireEvent.change(field, { target: { value: 'Marketing site v2' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('Marketing site v2');
  });

  it('reverts an emptied field rather than reporting an empty name', () => {
    const onRename = vi.fn();

    draw({ onRename });

    const field = screen.getByTestId('mast-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.blur(field);

    expect(onRename).not.toHaveBeenCalled();
    // ⚠️ RE-QUERIED, NOT THE `field` ABOVE. The revert remounts the field —
    // `TextInput` is uncontrolled, so a fresh `defaultValue` is the only way
    // to put text back into it (see `MastNameField`'s own comment) — and the
    // node captured before the blur is detached by then. Asserting on the
    // stale handle would be asserting about an element no reader can see.
    expect((screen.getByTestId('mast-name') as HTMLInputElement).value).toBe('Marketing site');
  });

  it('reports nothing when the value on blur is unchanged from the current name', () => {
    const onRename = vi.fn();

    draw({ onRename });

    fireEvent.blur(screen.getByTestId('mast-name'));

    expect(onRename).not.toHaveBeenCalled();
  });
});

/**
 * F2 — `space.blade.php:61-75`. Never ported when Files and Notes crossed,
 * because the chip lives in the board page's own `<x-slot:chips>` and not in
 * any of the five partials `Mast.tsx` replaced.
 */
describe('the workspace chip', () => {
  it('draws the workspace name, its glyph and its tooltip when the server sends one', () => {
    draw({ workspace: { name: 'Acme', label: 'Workspace', glyph: 'fas fa-building' } });

    const chip = screen.getByTestId('mast-workspace');

    expect(chip.textContent).toBe('Acme');
    expect(chip.querySelector('[data-testid="icon:fas fa-building"]')).not.toBeNull();
    // Blade puts `title="{{ __('app.workspace') }}"` on the whole `<span>`;
    // `@piju/ui`'s `View` carries no `title`, so both children wear it — see
    // `Mast.tsx`'s own note at the call site.
    expect(chip.querySelectorAll('[title="Workspace"]').length).toBe(2);
  });

  it('draws nothing at all — chip AND separator — for the commonest account, where the server sends null', () => {
    draw({ workspace: null });

    expect(screen.queryByTestId('mast-workspace')).toBeNull();
  });

  /**
   * ⚠️ THE ORDER IS THE ASSERTION, NOT MERELY THE PRESENCE. Blade puts the
   * workspace FIRST and gives it the dot AFTER it, where every other fact in
   * the row takes the dot before. Drawn anywhere else the row reads
   * "Private · Acme · 18 files" instead of "Acme · Private · 18 files", and
   * drawn without its own separator it reads "AcmePrivate".
   */
  it('leads the row, ahead of the audience, and takes the separator after it', () => {
    draw({ workspace: { name: 'Acme', label: 'Workspace', glyph: 'fas fa-building' } });

    const row = screen.getByTestId('mast-chips');
    const chip = screen.getByTestId('mast-workspace');
    const audience = screen.getByTestId('mast-audience');

    expect(chip.compareDocumentPosition(audience) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The node immediately after the chip is its own separator dot, not the
    // audience button.
    expect(row.children[0]).toBe(chip);
    expect(row.children[1]).not.toBe(audience);
    expect(row.children[2]).toBe(audience);
  });
});

describe('the audience chip vs the personal note', () => {
  it('draws the audience button and opens the roster on press, when not personal', () => {
    const onOpenAccess = vi.fn();

    draw({ onOpenAccess });

    fireEvent.click(screen.getByTestId('mast-audience'));

    expect(onOpenAccess).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mast-personal-note')).toBeNull();
  });

  it('draws the personal note trigger and no audience button on a personal board', () => {
    draw({
      personal: true,
      audience: null,
      pin: null,
      settingsHref: null,
      personalNote: {
        word: 'Personal',
        title: 'Personal — only you',
        body: 'Every task on it is yours alone.',
        points: [{ glyph: 'fas fa-table-columns', text: 'A task on it is visible only to you.' }],
      },
    });

    expect(screen.queryByTestId('mast-audience')).toBeNull();
    expect(screen.getByTestId('mast-personal-note')).toBeTruthy();
    expect(screen.queryByTestId('mast-personal-note-pop')).toBeNull();

    fireEvent.click(screen.getByTestId('mast-personal-note'));

    expect(screen.getByTestId('personal-note-title').textContent).toBe('Personal — only you');

    fireEvent.click(screen.getByTestId('mast-personal-note'));

    expect(screen.queryByTestId('personal-note-title')).toBeNull();
  });

  /**
   * ⚠️ BORDER, NOT JUST BACKGROUND. `.tasks-space-people:hover` (app.css:
   * 17788) moves `border-color` to `--line` alongside the background; a
   * resting pill with no border declared at all cannot show that move (a
   * border added only on hover adds 1px and shifts the pill), so the rest
   * state carries a transparent 1px border for the hover to recolour.
   */
  it('moves the audience pill border on hover, not only its background', () => {
    draw();

    const audience = screen.getByTestId('mast-audience');
    const restingBorder = getComputedStyle(audience).borderColor;

    fireEvent.pointerEnter(audience);
    expect(getComputedStyle(audience).borderColor).not.toBe(restingBorder);

    fireEvent.pointerLeave(audience);
    expect(getComputedStyle(audience).borderColor).toBe(restingBorder);
  });

  it('moves the personal-note pill border on hover the same way', () => {
    draw({
      personal: true,
      audience: null,
      pin: null,
      settingsHref: null,
      personalNote: { word: 'Personal', title: 'Personal — only you', body: 'Body.', points: [] },
    });

    const personalNote = screen.getByTestId('mast-personal-note');
    const restingBorder = getComputedStyle(personalNote).borderColor;

    fireEvent.pointerEnter(personalNote);
    expect(getComputedStyle(personalNote).borderColor).not.toBe(restingBorder);

    fireEvent.pointerLeave(personalNote);
    expect(getComputedStyle(personalNote).borderColor).toBe(restingBorder);
  });
});

/**
 * ⚠️ THE WINDOW HAS TO BE WIDENED FOR THE NARROWING CHIPS TO DRAW AT ALL.
 * `app-chrome.css` hides the board's note at 1400px and the total-size chip
 * (`.app-bar-aside`) at 1180px, and `MastChips` ports both rules, so at
 * jsdom's own 1024 both are correctly absent — a test that did not say so
 * measured nothing and would pass with either chip deleted.
 * `useWindowDimensions` measures in an effect and listens for `resize`, so the
 * event is what makes a new width land.
 */
function widen(to: number): void {
  (window as unknown as { innerWidth: number }).innerWidth = to;
  fireEvent(window, new Event('resize'));
}

afterEach(() => {
  (window as unknown as { innerWidth: number }).innerWidth = 1024;
});

describe('the description chip', () => {
  it('is absent when the description is empty', () => {
    draw({ description: '' });
    widen(1500);

    expect(screen.queryByTestId('mast-description')).toBeNull();
  });

  it('is dropped below 1401px, where Blade drops it, and the separator goes with it', () => {
    draw({ description: 'Everything for the September launch.' });

    // jsdom's own 1024 — and 1280, the width the page-4 screenshots were taken
    // at, where Blade draws nothing here either.
    expect(screen.queryByTestId('mast-description')).toBeNull();

    widen(1280);
    expect(screen.queryByTestId('mast-description')).toBeNull();

    widen(1401);
    expect(screen.queryByTestId('mast-description')).not.toBeNull();

    widen(1400);
    expect(screen.queryByTestId('mast-description')).toBeNull();
  });

  it('is present, and opens the editor, when the description is not empty and the reader can manage the board', () => {
    const onOpenIdentity = vi.fn();

    draw({ description: 'Everything for the September launch.', onOpenIdentity });
    widen(1500);

    const chip = screen.getByTestId('mast-description');

    expect(chip.textContent).toBe('Everything for the September launch.');

    fireEvent.click(chip);

    expect(onOpenIdentity).toHaveBeenCalledTimes(1);
  });

  it('is present, and static, for a reader who cannot manage the board', () => {
    draw({ description: 'Everything for the September launch.', canManage: false });
    widen(1500);

    expect(screen.getByTestId('mast-description').textContent).toBe('Everything for the September launch.');
  });

  /**
   * ⚠️ A ROUNDED, PADDED PILL AT REST, NOT JUST ON HOVER. `button.app-bar-
   * note` (app-chrome.css:759-764) carries its own radius and padding
   * unconditionally; a Pressable whose style callback answers `false` at
   * rest (`hovered && stylesOnly`) draws NONE of that box until hovered,
   * which is what made the hover tint a sharp-cornered rectangle hugging
   * the glyphs instead of a pill lighting up.
   */
  it('is a rounded, padded pressable at rest, before any hover', () => {
    draw({ description: 'Everything for the September launch.', onOpenIdentity: vi.fn() });
    widen(1500);

    const chip = screen.getByTestId('mast-description');

    // ⚠️ THE FOUR LONGHANDS, NOT THE SHORTHAND — react-native-web expands
    // `borderRadius` into `border-{top,bottom}-{left,right}-radius`; the
    // shorthand itself is never set.
    expect(chip.style.borderTopLeftRadius).toBe('6px');
    expect(chip.style.borderBottomRightRadius).toBe('6px');
    expect(chip.style.paddingLeft).toBe('4px');
    expect(chip.style.paddingRight).toBe('4px');
  });
});

describe('the count and total chips', () => {
  it('always draws the count chip, and the total chip only when given', () => {
    draw({ totalChip: null });
    widen(1500);

    expect(screen.getByTestId('mast-count-chip').textContent).toBe('18 files');
    expect(screen.queryByTestId('mast-total-chip')).toBeNull();
  });

  it('drops the total below 1181px, where `.app-bar-aside` dropped it, and keeps the count', () => {
    draw({});
    widen(1500);

    expect(screen.getByTestId('mast-total-chip').textContent).toBe('4.2 MB total');

    widen(1181);
    expect(screen.queryByTestId('mast-total-chip')).not.toBeNull();

    // 1180 and 375 — the width the rule names, and the phone the page-4
    // screenshots were taken at. The count survives both; it is not an aside.
    widen(1180);
    expect(screen.queryByTestId('mast-total-chip')).toBeNull();
    expect(screen.getByTestId('mast-count-chip').textContent).toBe('18 files');

    widen(375);
    expect(screen.queryByTestId('mast-total-chip')).toBeNull();
    expect(screen.getByTestId('mast-count-chip').textContent).toBe('18 files');
  });

  it('keeps the audience at every width — it is a control, not an aside', () => {
    draw({});
    widen(375);

    expect(screen.queryByTestId('mast-audience')).not.toBeNull();
  });
});

describe('the actions', () => {
  it('draws quick add and AI assist when offered, and the pin and settings gear', () => {
    const onPin = vi.fn();
    const onNavigate = vi.fn();

    draw({ onPin, onNavigate });

    expect(screen.getByTestId('mast-quick-add').textContent).toBe('Add task');
    expect(screen.getByTestId('mast-plan-ai').textContent).toBe('Extract with AI');

    fireEvent.click(screen.getByTestId('mast-pin'));
    expect(onPin).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('mast-settings'));
    expect(onNavigate).toHaveBeenCalledWith('/spaces/13-marketing-site/settings');
  });

  it('draws none of the quick-add controls when quickAdd is null, and no pin on a personal board', () => {
    draw({ quickAdd: null, pin: null });

    expect(screen.queryByTestId('mast-quick-add')).toBeNull();
    expect(screen.queryByTestId('mast-plan-ai')).toBeNull();
    expect(screen.queryByTestId('mast-pin')).toBeNull();
  });

  /**
   * F2 — `space-header-menus.blade.php:77-108`. Never ported when Files and
   * Notes crossed, and that partial argues at length that it is the ONLY door
   * to a board's own bin: the page has been served at `?view=trash` for as
   * long as the bin has existed and nothing anywhere linked to it.
   */
  it('draws the bin, names it, and navigates to ?view=trash when pressed', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    const bin = screen.getByTestId('mast-bin');

    expect(bin.getAttribute('aria-label')).toBe('Trash');
    expect(bin.querySelector('[data-testid="icon:fas fa-trash-can"]')).not.toBeNull();

    fireEvent.click(bin);

    expect(onNavigate).toHaveBeenCalledWith('/spaces/13-marketing-site?view=trash');
  });

  /**
   * ⚠️ BETWEEN THE PIN AND THE GEAR, WHICH IS THE RAIL'S OWN ORDER — that
   * partial states it: "the bin leads because a deleted task is still work,
   * nearer to the board than its setup is." A bin after the gear would still
   * pass a presence check.
   */
  it('sits after the pin and before the settings gear', () => {
    draw({});

    const row = screen.getByTestId('mast-actions');
    const order = Array.from(row.children).map((node) => node.getAttribute('data-testid'));

    expect(order).toEqual(['mast-quick-add', 'mast-plan-ai', 'mast-pin', 'mast-bin', 'mast-settings']);
  });

  it('draws no bin where the server sends none', () => {
    draw({ bin: null });

    expect(screen.queryByTestId('mast-bin')).toBeNull();
  });

  // ⚠️ FIX ROUND — real press, not a `data-*` attribute. `dataSet={{
  // quickAddOpen: '' }}`/`{ planAiOpen: '' }` never worked (RNW's
  // `PressResponder` stops a click before it can ever reach `web/quickAdd/box.ts`'s/
  // `web/planWithAi.ts`'s document-level delegates, both files now deleted too
  // (round 4b-ii and round 6) — see this file's own
  // docblock) and are gone; these two prove what replaced them.
  it('calls onQuickAdd/onAiAssist when the two buttons are pressed, and renders neither dead data attribute', () => {
    const onQuickAdd = vi.fn();
    const onAiAssist = vi.fn();

    draw({ onQuickAdd, onAiAssist });

    const quickAddBtn = screen.getByTestId('mast-quick-add');
    const planAiBtn = screen.getByTestId('mast-plan-ai');

    expect(quickAddBtn.hasAttribute('data-quick-add-open')).toBe(false);
    expect(planAiBtn.hasAttribute('data-plan-ai-open')).toBe(false);

    fireEvent.click(quickAddBtn);
    expect(onQuickAdd).toHaveBeenCalledTimes(1);

    fireEvent.click(planAiBtn);
    expect(onAiAssist).toHaveBeenCalledTimes(1);
  });

  // `MastViewProps.onQuickAdd`'s own docblock: optional because `MastHost.tsx`
  // does not supply it yet — a press must not throw while that is true.
  it('does not throw pressing quick add or AI assist when onQuickAdd/onAiAssist are not supplied', () => {
    draw({ onQuickAdd: undefined, onAiAssist: undefined });

    expect(() => fireEvent.click(screen.getByTestId('mast-quick-add'))).not.toThrow();
    expect(() => fireEvent.click(screen.getByTestId('mast-plan-ai'))).not.toThrow();
  });
});

it('opens personal help on hover and dismisses it on Escape or leaving the badge', () => {
  draw({ personal: true, audience: null, personalNote: { word: 'Personal', title: 'Personal — only you', body: 'Only you.', points: [] } });
  const trigger = screen.getByTestId('mast-personal-note');
  fireEvent.pointerEnter(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  expect(trigger.getAttribute('aria-describedby')).toBe(screen.getByRole('note').id);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('note')).toBeNull();
  fireEvent.pointerLeave(screen.getByTestId('mast-personal'));
  fireEvent.pointerEnter(trigger);
  expect(screen.getByRole('note')).toBeTruthy();
  fireEvent.pointerLeave(screen.getByTestId('mast-personal'));
  expect(screen.queryByRole('note')).toBeNull();
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyUp(trigger, { key: 'Enter' });
  // jsdom does not synthesize a native button's keyboard click.
  fireEvent.click(trigger, { detail: 0 });
  expect(screen.getByRole('note')).toBeTruthy();
  fireEvent.blur(trigger);
  expect(screen.queryByRole('note')).toBeNull();
});
