/**
 * `MineBoardDetails` — the board's "Card details" toolbar picker. Props and
 * callbacks only; every gate test below asserts the control is ABSENT under
 * the restrictive fixture (stage 3's own contract, §6), never merely
 * present-and-disabled.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineBoardDetails, type MineBoardDetailsProps } from '../../../components/app/mine/MineBoardDetails';
import { rem } from '../../rem';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';
// Tier B, imported only here: this test file is exempt from every Tier A
// restriction (`TierAStaysPortableTest`'s own `/__tests__/` carve-out), and
// this is the one place that needs it — proving this file's own LOCAL
// Escape handling (R4, untouched by stage 6) coexists with the
// coordinator's document-level one, rather than assuming it from reasoning
// alone.
import { useMinePickerEscape } from '../../../../../resources/js/web/app/mine/useMinePickerEscape';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(overrides: Partial<MineBoardDetailsProps> = {}): MineBoardDetailsProps {
  return {
    label: 'Card details',
    title: 'Card details',
    hiddenLanesCaption: 'Hidden columns',
  closeLabel: 'Close',
    choices: [
      { key: 'due', label: 'Due date' },
      { key: 'labels', label: 'Labels' },
      { key: 'priority', label: 'Priority' },
      { key: 'fields', label: 'Fields' },
    ],
    isChecked: () => true,
    onToggle: vi.fn(),
    isOn: false,
    everyone: null,
    hiddenLanes: [],
    onRestoreLane: vi.fn(),
    icon,
    testID: 'board-details',
    ...overrides,
  };
}

describe('the trigger', () => {
  it('draws the label and the fa-rectangle-list glyph', () => {
    render(<MineBoardDetails {...baseProps()} />);

    expect(screen.getByTestId('icon:fas fa-rectangle-list')).toBeTruthy();
    expect(screen.getByText('Card details')).toBeTruthy();
  });

  it('starts collapsed — aria-expanded false, no panel in the document', () => {
    render(<MineBoardDetails {...baseProps()} />);

    expect(screen.getByTestId('board-details-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('board-details-panel')).toBeNull();
  });

  it('opens the panel on press, and closes it again on a second press', () => {
    render(<MineBoardDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    expect(screen.getByTestId('board-details-trigger').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('board-details-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    expect(screen.getByTestId('board-details-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('board-details-panel')).toBeNull();
  });

  it('carries aria-haspopup', () => {
    render(<MineBoardDetails {...baseProps()} />);

    expect(screen.getByTestId('board-details-trigger').getAttribute('aria-haspopup')).toBe('true');
  });
});

describe('the choices', () => {
  it('draws one row per choice, in order, with its own label', () => {
    render(<MineBoardDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByText('Due date')).toBeTruthy();
    expect(screen.getByText('Labels')).toBeTruthy();
    expect(screen.getByText('Priority')).toBeTruthy();
    expect(screen.getByText('Fields')).toBeTruthy();
  });

  it('reflects isChecked per choice', () => {
    const isChecked = (key: string): boolean => key === 'due';

    render(<MineBoardDetails {...baseProps({ isChecked })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    // ⚠️ `role="switch"`, NOT `getByTestId` — react-native-web's `Switch`
    // puts `testID` on the outer decorative wrapper (spread through
    // `...other` in `Switch/index.js`) and renders the real `<input
    // type="checkbox" role="switch">` — the node that actually carries
    // `checked` and receives the click — as an unlabelled nested child.
    // `accessibilityLabel` is what reaches THAT input (`'aria-label':
    // ariaLabel || accessibilityLabel`), so the accessible name is what
    // disambiguates one switch from another here.
    expect((screen.getByRole('switch', { name: 'Due date' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('switch', { name: 'Labels' }) as HTMLInputElement).checked).toBe(false);
  });

  it('calls onToggle with the choice key from the switch', () => {
    const onToggle = vi.fn();

    render(<MineBoardDetails {...baseProps({ onToggle })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));
    fireEvent.click(screen.getByRole('switch', { name: 'Labels' }));

    expect(onToggle).toHaveBeenCalledWith('labels');
  });

  it('calls onToggle with the choice key from pressing the label too', () => {
    const onToggle = vi.fn();

    render(<MineBoardDetails {...baseProps({ onToggle })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));
    fireEvent.click(screen.getByTestId('board-details-choice-priority'));

    expect(onToggle).toHaveBeenCalledWith('priority');
  });
});

describe('everyone — absent unless the caller supplies it', () => {
  it('draws no "Save for everyone" block when everyone is null', () => {
    render(<MineBoardDetails {...baseProps({ everyone: null })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.queryByTestId('board-details-everyone')).toBeNull();
  });

  it('draws the LIVE sentence and the button, and calls onSave, when everyone is supplied', () => {
    const onSave = vi.fn();

    render(
      <MineBoardDetails
        {...baseProps({
          everyone: { sentence: 'Everyone gets due date, priority.', button: 'Save for everyone', onSave },
        })}
      />
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByText('Everyone gets due date, priority.')).toBeTruthy();
    expect(screen.getByText('Save for everyone')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-users')).toBeTruthy();

    fireEvent.click(screen.getByTestId('board-details-everyone-save'));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('the restore list — drawn only when something is put away', () => {
  it('draws nothing when hiddenLanes is empty', () => {
    render(<MineBoardDetails {...baseProps({ hiddenLanes: [] })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.queryByTestId('board-details-restore')).toBeNull();
  });

  it('names every hidden lane, and restoring one calls onRestoreLane with its hideKey', () => {
    const onRestoreLane = vi.fn();

    render(
      <MineBoardDetails
        {...baseProps({
          hiddenLanes: [
            { hideKey: '3', name: 'Marketing' },
            { hideKey: '5', name: 'Design' },
          ],
          onRestoreLane,
        })}
      />
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByText('Hidden columns')).toBeTruthy();
    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.getByText('Design')).toBeTruthy();

    fireEvent.click(screen.getByTestId('board-details-restore-5'));
    expect(onRestoreLane).toHaveBeenCalledWith('5');
  });

  it('THE EMPTY STRING LANE KEY — the unsectioned column — restores correctly, by its own real key', () => {
    const onRestoreLane = vi.fn();

    render(
      <MineBoardDetails
        {...baseProps({
          hiddenLanes: [{ hideKey: '', name: 'No section' }],
          onRestoreLane,
        })}
      />
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByText('No section')).toBeTruthy();

    fireEvent.click(screen.getByTestId('board-details-restore-unsectioned'));
    expect(onRestoreLane).toHaveBeenCalledWith('');
  });
});

describe('isOn', () => {
  it('is a prop this component only draws, never derives — off by default in the fixture', () => {
    render(<MineBoardDetails {...baseProps({ isOn: false })} />);

    // No stronger claim than "renders without the lit style crashing anything" —
    // the ACCENT TINT itself is a visual affordance; the functional claim
    // (composed from useMineCardDetails().isOn || any lane hidden) is the
    // caller's own contract, asserted in useMineCardDetails.test.ts and
    // useMineLanes.test.ts respectively.
    expect(screen.getByTestId('board-details-trigger')).toBeTruthy();
  });
});

// ── DOM hooks — C12, matching Blade's own markup for parity even though
// nothing on this page reads them back (see this file's own top docblock on
// why: the vanilla modules that would are page-entry bundles the Inertia
// host never loads). ─────────────────────────────────────────────────────

describe('DOM hooks named by Blade or by this file\'s own docblock (C12)', () => {
  it('the trigger carries id="tasks-card-details" and data-picker-toggle="tasks-card-details"', () => {
    render(<MineBoardDetails {...baseProps()} />);

    const trigger = screen.getByTestId('board-details-trigger');

    expect(trigger.getAttribute('id')).toBe('tasks-card-details');
    expect(trigger.getAttribute('data-picker-toggle')).toBe('tasks-card-details');
  });

  it('the panel carries data-picker-panel="tasks-card-details"', () => {
    render(<MineBoardDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByTestId('board-details-panel').getAttribute('data-picker-panel')).toBe('tasks-card-details');
  });

  it('each choice row carries data-detail="{key}" — detail-choices.blade.php:81-83, on the row (Switch cannot carry it, see the inline comment where it is drawn)', () => {
    const { container } = render(<MineBoardDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(container.querySelector('[data-detail="due"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="labels"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="priority"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="fields"]')).toBeTruthy();
  });

  it('the "Save for everyone" sentence and button carry the fixed ids board-menu.blade.php names', () => {
    render(
      <MineBoardDetails
        {...baseProps({
          everyone: { sentence: 'Everyone gets due date.', button: 'Save for everyone', onSave: vi.fn() },
        })}
      />
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(document.getElementById('tasks-card-everyone-hint')?.textContent).toBe('Everyone gets due date.');
    expect(document.getElementById('tasks-card-everyone')?.textContent).toContain('Save for everyone');
  });

  it('the restore group carries data-lane-restore, and only draws when something is hidden', () => {
    const { container, rerender } = render(<MineBoardDetails {...baseProps({ hiddenLanes: [] })} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(container.querySelector('[data-lane-restore]')).toBeNull();

    rerender(<MineBoardDetails {...baseProps({ hiddenLanes: [{ hideKey: '3', name: 'Marketing' }] })} />);

    expect(container.querySelector('[data-lane-restore]')).toBeTruthy();
  });

  it('each restore button carries data-lane-key/data-lane-name, including the empty-string unsectioned key', () => {
    const { container } = render(
      <MineBoardDetails
        {...baseProps({
          hiddenLanes: [
            { hideKey: '3', name: 'Marketing' },
            { hideKey: '', name: 'No section' },
          ],
        })}
      />
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    const marketing = container.querySelector('[data-lane-key="3"]');

    expect(marketing?.getAttribute('data-lane-name')).toBe('Marketing');

    // The empty string is a REAL key (the unsectioned lane) and must survive
    // as a bare, present attribute — `dataSet`'s own rule: "AN EMPTY STRING
    // IS RENDERED, undefined/null IS NOT."
    const unsectioned = container.querySelector('[data-lane-name="No section"]');

    expect(unsectioned?.hasAttribute('data-lane-key')).toBe(true);
    expect(unsectioned?.getAttribute('data-lane-key')).toBe('');
  });
});

// ── R4, stage 3's second fix round — Escape closes the panel and returns
// focus to the trigger. Tier A may not touch `document` (see this file's own
// top docblock), so this is a LOCAL `onKeyDown` on every `Pressable` inside
// the panel, not a global listener — `fireEvent.keyDown` on the element that
// has focus is what proves it works regardless of which one that is. ────────

describe('Escape (R4)', () => {
  it('from the trigger itself, closes the panel and keeps focus on the trigger', () => {
    render(<MineBoardDetails {...baseProps()} />);

    const trigger = screen.getByTestId('board-details-trigger');

    fireEvent.click(trigger);
    expect(screen.getByTestId('board-details-panel')).toBeTruthy();

    fireEvent.keyDown(trigger, { key: 'Escape' });

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('from a choice\'s own label, closes the panel and returns focus to the trigger', () => {
    render(<MineBoardDetails {...baseProps()} />);

    const trigger = screen.getByTestId('board-details-trigger');

    fireEvent.click(trigger);

    const dueLabel = screen.getByTestId('board-details-choice-due');

    dueLabel.focus();
    fireEvent.keyDown(dueLabel, { key: 'Escape' });

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('from the "Save for everyone" button, closes the panel', () => {
    render(
      <MineBoardDetails
        {...baseProps({
          everyone: { sentence: 'Everyone gets due date.', button: 'Save for everyone', onSave: vi.fn() },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    fireEvent.keyDown(screen.getByTestId('board-details-everyone-save'), { key: 'Escape' });

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
  });

  it('from a restore button, closes the panel', () => {
    render(
      <MineBoardDetails
        {...baseProps({
          hiddenLanes: [{ hideKey: '3', name: 'Marketing' }],
        })}
      />
    );

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    fireEvent.keyDown(screen.getByTestId('board-details-restore-3'), { key: 'Escape' });

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
  });

  it('a different key, from inside the panel, does not close it', () => {
    render(<MineBoardDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    fireEvent.keyDown(screen.getByTestId('board-details-choice-due'), { key: 'Enter' });

    expect(screen.getByTestId('board-details-panel')).toBeTruthy();
  });
});

// ── R6, stage 3's second fix round — the trigger and the (open) panel are
// SIBLINGS with no wrapping `View` of this component's own, which is what
// lets the caller's slot collapse them into the toolbar's own row via
// `display: contents` (a CSS mechanism Tier A cannot express — see this
// file's own top docblock). jsdom does no layout, so this only proves the DOM
// SHAPE; the row's actual width and position were checked in a real browser,
// against Blade, side by side. ───────────────────────────────────────────────

describe('the trigger and panel are siblings, not wrapped (R6)', () => {
  it('the trigger has no wrapping element of this component\'s own', () => {
    const { container } = render(<MineBoardDetails {...baseProps()} />);

    expect(screen.getByTestId('board-details-trigger').parentElement).toBe(container);
  });

  it('the open panel is also a direct child of the caller\'s own container, not nested inside a second box with the trigger', () => {
    const { container } = render(<MineBoardDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('board-details-trigger'));

    const trigger = screen.getByTestId('board-details-trigger');
    const panel = screen.getByTestId('board-details-panel');

    expect(panel.parentElement).toBe(container);
    expect(panel.parentElement).toBe(trigger.parentElement);
  });
});

// ── Stage 6 — joins `MinePickerGroup` as `tasks-card-details`, one of the
// coordinator's eight members (stage6-build-plan.md §1.1). Every test above
// this point renders the component with no provider and keeps passing
// unmodified — that is the `null` default's whole point
// (`MinePickerGroup.tsx`'s own top docblock) — so this block only adds what
// is NEW: mutual exclusion with another coordinator member, and the
// trigger's own registration for Escape's sake. ─────────────────────────────

function OtherPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`other-${id}`} onClick={() => group?.toggle(id)}>
      other
    </button>
  );
}

function FocusCaller({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`focus-caller-${id}`} onClick={() => group?.focusTrigger(id)}>
      focus it
    </button>
  );
}

describe('joining the coordinator (stage 6, MinePickerGroup)', () => {
  it('with no provider, behaves exactly as before — its own private open state', () => {
    render(<MineBoardDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByTestId('board-details-panel')).toBeTruthy();
  });

  it('with a provider, opening another coordinator member closes this one', () => {
    render(
      <MinePickerGroupProvider>
        <MineBoardDetails {...baseProps()} />
        <OtherPicker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('board-details-trigger'));
    expect(screen.getByTestId('board-details-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('other-tasks-filters-btn'));

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
    expect(screen.getByTestId('board-details-trigger').getAttribute('aria-expanded')).toBe('false');
  });

  it('with a provider, opening this one closes an already-open coordinator member', () => {
    render(
      <MinePickerGroupProvider>
        <MineBoardDetails {...baseProps()} />
        <OtherPicker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('other-tasks-filters-btn'));
    fireEvent.click(screen.getByTestId('board-details-trigger'));

    expect(screen.getByTestId('board-details-panel')).toBeTruthy();
  });

  it('registers its trigger with the coordinator, so focusTrigger moves DOM focus onto it', () => {
    render(
      <MinePickerGroupProvider>
        <MineBoardDetails {...baseProps()} />
        <FocusCaller id="tasks-card-details" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('focus-caller-tasks-card-details'));

    expect(document.activeElement).toBe(screen.getByTestId('board-details-trigger'));
  });

  it('unregisters on unmount — a later focusTrigger no longer reaches it', () => {
    function Wrapper({ mounted }: { mounted: boolean }): React.ReactElement {
      return (
        <MinePickerGroupProvider>
          {mounted && <MineBoardDetails {...baseProps()} />}
          <FocusCaller id="tasks-card-details" />
        </MinePickerGroupProvider>
      );
    }

    const { rerender } = render(<Wrapper mounted />);

    rerender(<Wrapper mounted={false} />);

    expect(() => fireEvent.click(screen.getByTestId('focus-caller-tasks-card-details'))).not.toThrow();
  });

  // This file's own LOCAL Escape handling (R4, above, untouched by stage 6)
  // and the coordinator's document-level one
  // (`useMinePickerEscape.ts`, Tier B) both exist at once once a provider is
  // present. Reasoned in `MineBoardDetails.tsx`'s own top docblock to be
  // harmless — the local handler moves focus to the trigger synchronously,
  // before the bubbling keydown ever reaches the document listener, so the
  // coordinator finds nothing to do — proven here empirically rather than
  // left as an assumption.
  it('with the real document-level Escape hook also active, Escape from inside the panel still closes it exactly once and leaves focus on the trigger', () => {
    function EscapeHost(): React.ReactElement {
      useMinePickerEscape();

      return <MineBoardDetails {...baseProps()} />;
    }

    render(
      <MinePickerGroupProvider>
        <EscapeHost />
      </MinePickerGroupProvider>
    );

    const trigger = screen.getByTestId('board-details-trigger');

    fireEvent.click(trigger);

    const dueLabel = screen.getByTestId('board-details-choice-due');

    dueLabel.focus();
    fireEvent.keyDown(dueLabel, { key: 'Escape' });

    expect(screen.queryByTestId('board-details-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

// ── The panel's own ✕, measured against `.tasks-picker-close`
// (`app.css:9701-9715`), which `toolbar-picker.js` injects into the head every
// panel already opens with. ──────────────────────────────────────
describe('the panel\'s own ✕ (FE fix round)', () => {
  function open(): void {
    render(<MineBoardDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('board-details-trigger'));
  }

  // ⚠️ MEASURED ON THE BUTTON, NOT THE GLYPH — react-native-web renders
  // `Pressable` as a real `<button>`, which inherits no font, exactly as the
  // Blade class sits directly on the injected button. Before this round the
  // node measured the UA default (black/13.3333px) and computed its box from
  // 4px/2px of padding instead of stating the rule's own 24x24.
  it('carries .tasks-picker-close\'s own box and font — 24x24, 6px radius, 13.12px, faint not muted', () => {
    open();

    const close = screen.getByTestId('board-details-close');

    expect(close.style.width).toBe('24px');
    expect(close.style.height).toBe('24px');
    expect(close.style.borderTopLeftRadius).toBe('6px');
    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });

  // `margin: -.2rem -.25rem -.2rem 0` at the page's own 16px/rem.
  it('pulls its box back into the head\'s padding on three sides, and no further', () => {
    open();

    const close = screen.getByTestId('board-details-close');

    expect(close.style.marginTop).toBe('-3.2px');
    expect(close.style.marginRight).toBe('-4px');
    expect(close.style.marginBottom).toBe('-3.2px');
  });

  it('states the same font on the `Text` that actually draws the glyph', () => {
    open();

    const glyph = screen.getByTestId('icon:fas fa-xmark').parentElement as HTMLElement;

    expect(glyph.style.fontSize).toBe(rem(13.12));
    expect(glyph.style.color).toBe('rgb(95, 111, 133)');
  });

  // `.tasks-picker-close:hover, :focus-visible { background: var(--surface-2);
  // color: var(--ink) }` — both halves of it, and on the button as well as the
  // glyph, for the same reason the resting state is stated twice.
  it('takes --surface-2 and --ink on hover, on the button and the glyph alike', () => {
    open();

    const close = screen.getByTestId('board-details-close');

    fireEvent.pointerEnter(close);

    expect(close.style.backgroundColor).toBe('rgb(246, 248, 252)');
    expect(close.style.color).toBe('rgb(30, 41, 59)');
    expect((screen.getByTestId('icon:fas fa-xmark').parentElement as HTMLElement).style.color).toBe('rgb(30, 41, 59)');
  });
});

// Step 8, finding 8b: this file had NO shape/surface/`justifyContent`
// assertion at all — reverting the panel to `flexWrap: 'wrap'`/`flexBasis:
// '100%'` (the old in-flow band shape) stayed green. Rendered with a hidden
// lane AND `everyone` set so every direct panel child (head, choices,
// everyone block, restore group) is present at once.
describe('the panel\'s own final shape and surface (decision A, F5)', () => {
  function openWithEverythingDrawn(): void {
    render(
      <MineBoardDetails
        {...baseProps({
          hiddenLanes: [{ hideKey: 'done', name: 'Done' }],
          everyone: { sentence: 'Everyone gets due date.', button: 'Save for everyone', onSave: vi.fn() },
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('board-details-trigger'));
  }

  it('carries a real 1px line border on every side, and a 10px radius on all four corners', () => {
    openWithEverythingDrawn();

    const panel = screen.getByTestId('board-details-panel');

    expect(getComputedStyle(panel).borderTopWidth).toBe('1px');
    expect(getComputedStyle(panel).borderBottomWidth).toBe('1px');
    expect(panel.style.borderTopColor).toBe('rgb(230, 234, 241)');
    expect(panel.style.borderTopLeftRadius).toBe('10px');
    expect(panel.style.borderBottomRightRadius).toBe('10px');
  });

  it('is a column, never wraps, and every direct child holds flexBasis: auto, flexGrow: 0, flexShrink: 0', () => {
    openWithEverythingDrawn();

    const panel = screen.getByTestId('board-details-panel');

    expect(panel.style.flexDirection).toBe('column');
    expect(panel.style.flexWrap).toBe('');

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexBasis).toBe('auto');
      expect(child.style.flexGrow).toBe('0');
      expect(child.style.flexShrink).toBe('0');
    }
  });
});
