/**
 * `QuickAddMenu` — the sigil completion menu on its own: that it renders
 * nothing for an empty option list, that a row's press reaches `onAccept`
 * with its own index, that the "create a label" row reads its sentence from
 * `labels.createLabel` rather than a hardcoded one, and mutation 5 from the
 * batch brief: `role="listbox"`, never `role="list"`.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { QuickAddMenu, type QuickAddMenuComponentProps } from '../../../components/app/quickAdd/QuickAddMenu';
import { rem } from '../../rem';
import type { Option } from '../../../components/app/quickAdd/quickAddSpec';

/** `SearchOverlay.test.tsx`'s own stub: a glyph is a marked, empty span. */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(overrides: Partial<QuickAddMenuComponentProps> = {}): QuickAddMenuComponentProps {
  return {
    options: [],
    active: -1,
    icon,
    onAccept: vi.fn(),
    onActivate: vi.fn(),
    labels: { createLabel: 'Create the label ":name"' },
    testID: 'menu',
    ...overrides,
  };
}

const ASSIGNEE_OPTION: Option = {
  kind: 'assignee',
  name: 'Mario Rossi',
  hint: 'mario',
  item: { id: 1, name: 'Mario Rossi', username: 'mario' },
};

const LABEL_OPTION: Option = {
  kind: 'label',
  name: 'urgent',
  hint: '',
  item: { id: 2, name: 'urgent', color: '#ff0000' },
};

const CREATE_OPTION: Option = {
  kind: 'create-label',
  name: 'brand-new',
  hint: '',
  item: null,
  create: true,
};

describe('QuickAddMenu', () => {
  it('renders nothing at all for an empty option list', () => {
    const { container } = render(<QuickAddMenu {...baseProps({ options: [] })} />);

    expect((container).innerHTML).toBe('');
  });

  // ── mutation 5: role="listbox", never role="list" ───────────────────────
  it('carries role="listbox" on its root, not role="list"', () => {
    render(<QuickAddMenu {...baseProps({ options: [LABEL_OPTION] })} />);

    const menu = screen.getByTestId('menu');

    expect(menu.getAttribute('role')).toBe('listbox');
  });

  it('marks the active row aria-selected, and no other', () => {
    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION, LABEL_OPTION], active: 1 })} />);

    const rows = screen.getAllByRole('option');

    expect(rows[0].getAttribute('aria-selected')).toBe('false');
    expect(rows[1].getAttribute('aria-selected')).toBe('true');
  });

  it('a press on a row reaches onAccept with that row\'s own index', () => {
    const onAccept = vi.fn();

    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION, LABEL_OPTION], onAccept })} />);

    fireEvent.mouseDown(screen.getByText('urgent'));
    expect(onAccept).toHaveBeenCalledWith(1);
  });

  /**
   * ⚠️ THE HALF OF THE PRESS THAT MATTERS, AND THE ONE A jsdom TEST CAN ONLY
   * HALF ANSWER. `box.ts:3901`: *"By click the browser has already moved focus
   * and taken the caret out of the box, so the replacement would land
   * nowhere."* A row that answered `click` would look identical in every
   * screenshot and lose the offset every accepted option is written at. The
   * focus half — that the default is prevented, so the sentence field never
   * blurs — has no meaning under jsdom and is proved in a real browser.
   */
  it('takes the press at pointer-down and NOT at click — the caret has gone by then', () => {
    const onAccept = vi.fn();

    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION, LABEL_OPTION], onAccept })} />);

    fireEvent.click(screen.getByText('urgent'));
    expect(onAccept).not.toHaveBeenCalled();

    fireEvent.mouseDown(screen.getByText('urgent'));
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  /** And it prevents the default, which is what keeps the field's focus. */
  it('prevents the mousedown default so the sentence field keeps focus and caret', () => {
    render(<QuickAddMenu {...baseProps({ options: [LABEL_OPTION] })} />);

    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    screen.getAllByRole('option')[0].dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  /**
   * ⚠️ OUT OF THE TAB ORDER, LIKE THE `<li>` IT REPLACES. react-native-web's
   * `Pressable` defaults to `tabIndex={0}`; every offered person, label and
   * space would otherwise be one more Tab inside the dialog's focus trap.
   */
  it('keeps its rows out of the tab order, as drawMenu()\'s own <li> rows are', () => {
    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION, LABEL_OPTION] })} />);

    screen.getAllByRole('option').forEach((row) => {
      expect(row.getAttribute('tabindex')).toBe('-1');
    });
  });

  it('an assignee row\'s hint carries the @ an ordinary hint does not', () => {
    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION] })} />);

    expect(screen.getByText('@mario')).toBeTruthy();
  });

  it('the "create label" row reads its sentence from labels.createLabel, not a hardcoded one', () => {
    render(
      <QuickAddMenu
        {...baseProps({
          options: [CREATE_OPTION],
          labels: { createLabel: 'quick_add_create_label(:name)' },
        })}
      />
    );

    expect(screen.getByText('quick_add_create_label(brand-new)')).toBeTruthy();
  });

  it('draws a colour dot for a label row and no dot at all for one with none', () => {
    render(<QuickAddMenu {...baseProps({ options: [LABEL_OPTION, ASSIGNEE_OPTION] })} />);

    const rows = screen.getAllByRole('option');

    // The label row's dot carries the label's own colour as a background.
    const dot = rows[0].firstElementChild as HTMLElement;

    expect(dot).toBeTruthy();
    expect(dot.style.backgroundColor).not.toBe('');

    // The assignee row draws no dot at all — its first child is the name text.
    expect(within(rows[1]).getByText('Mario Rossi')).toBe(rows[1].firstElementChild);
  });

  // ── round 4b-ii — finding 2: line-height on the row's own text ──────────
  /**
   * ⚠️ `.tasks-qa-option` (the `<li>`) AND ITS `<span>` NAME CARRY NO
   * `line-height` RULE IN `app-quick-add.css`, so both inherit the body's
   * `1.5` like any other paragraph text — a form control or an icon is the
   * one that does not. Measured in a real browser (this round's own
   * `fixbox/` fixture) before this fix: a row painted 31.4px tall where the
   * Blade's is 36. This pins the STYLE the gap came from; the real height is
   * the fixture's own job.
   */
  it('states the row name and its hint at 1.5x their own font size, not the button ratio', () => {
    render(<QuickAddMenu {...baseProps({ options: [ASSIGNEE_OPTION] })} />);

    const name = screen.getByText('Mario Rossi');
    const hint = screen.getByText('@mario');

    // 14.4 × 1.5 and 11.84 × 1.5 — stated directly, since JS float
    // multiplication does not round-trip `11.84 * 1.5` back to `17.76`.
    expect(name.style.fontSize).toBe(rem(14.4));
    expect(name.style.lineHeight).toBe(rem(21.6));
    expect(hint.style.fontSize).toBe(rem(11.84));
    expect(hint.style.lineHeight).toBe(rem(17.76));
  });
});
