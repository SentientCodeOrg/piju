/**
 * `MinePickerGroup` — the toolbar's one-open-at-a-time coordinator. Tests
 * under `__tests__/` are exempt from every `TierAStaysPortableTest` check
 * (that test's own `tierA()` filters this whole directory out), so this
 * file uses Testing Library and the DOM freely to observe what the hook
 * and its provider do — the file under test may not, and does not.
 *
 * A tiny generic `Picker` harness stands in for a real one: `ViewSwitch.
 * test.tsx`, `MineBoardDetails.test.tsx` and `MineCalendarDetails.test.tsx`
 * each separately prove their OWN retrofit wires up to this file correctly;
 * this file proves the coordinator's own rules once, exactly as
 * stage6-build-plan.md §6's own gate for this batch asks: two pickers
 * cannot be open at once, register/focusTrigger move focus through a handle
 * that is never a DOM type, and (the click/typing halves of the gate)
 * belong to `useMinePickerEscape.test.tsx`, which tests the document-level
 * listener this file deliberately does not have.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React, { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';

function Picker({ id, focusSpy }: { id: MinePickerId; focusSpy?: () => void }): React.ReactElement {
  const group = useMinePickerGroup();

  useEffect(() => {
    const handle = { focus: focusSpy ?? ((): void => undefined) };

    group?.register(id, handle);

    return () => group?.register(id, null);
  }, [group, id, focusSpy]);

  return (
    <div>
      <button data-testid={`${id}-open`} onClick={() => group?.open(id)}>
        open
      </button>
      <button data-testid={`${id}-close`} onClick={() => group?.close(id)}>
        close
      </button>
      <button data-testid={`${id}-toggle`} onClick={() => group?.toggle(id)}>
        toggle
      </button>
      <button data-testid={`${id}-focus`} onClick={() => group?.focusTrigger(id)}>
        focus
      </button>
      <span data-testid={`${id}-state`}>{group?.isOpen(id) === true ? 'open' : 'closed'}</span>
    </div>
  );
}

function CloseAllButton(): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid="close-all" onClick={() => group?.closeAll()}>
      close all
    </button>
  );
}

describe('outside a provider', () => {
  it('useMinePickerGroup() returns null, so a lone picker falls back to its own state', () => {
    function Lone(): React.ReactElement {
      const group = useMinePickerGroup();

      return <span data-testid="result">{group === null ? 'null' : 'present'}</span>;
    }

    render(<Lone />);

    expect(screen.getByTestId('result').textContent).toBe('null');
  });

  it('register/close/open/closeAll/focusTrigger on a null group is simply unreachable, never a throw', () => {
    // `Picker`/`CloseAllButton` above always guard with `group?.`, which is
    // the contract every real consumer (ViewSwitch, MineBoardDetails,
    // MineCalendarDetails) follows too — this proves the guard is enough.
    expect(() => render(<Picker id="tasks-filters-btn" />)).not.toThrow();
  });
});

describe('one open at a time (gate a)', () => {
  it('starts with nothing open', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <Picker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
    expect(screen.getByTestId('tasks-sort-btn-state').textContent).toBe('closed');
  });

  it('open(id) opens that one and leaves an untouched one closed', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <Picker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-open'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('open');
    expect(screen.getByTestId('tasks-sort-btn-state').textContent).toBe('closed');
  });

  it('GATE (a) — opening a second picker closes the first; two are never open together', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <Picker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-open'));
    fireEvent.click(screen.getByTestId('tasks-sort-btn-open'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
    expect(screen.getByTestId('tasks-sort-btn-state').textContent).toBe('open');
  });

  it('toggle opens a closed picker and closes it again on a second press', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    const toggle = screen.getByTestId('tasks-filters-btn-toggle');

    fireEvent.click(toggle);
    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('open');

    fireEvent.click(toggle);
    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
  });

  it('toggle on a picker that is not the open one opens IT instead, closing the other', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <Picker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-toggle'));
    fireEvent.click(screen.getByTestId('tasks-sort-btn-toggle'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
    expect(screen.getByTestId('tasks-sort-btn-state').textContent).toBe('open');
  });
});

describe('close — a no-op unless the id is the one open', () => {
  it('closing a picker that is not open changes nothing', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <Picker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-open'));
    fireEvent.click(screen.getByTestId('tasks-sort-btn-close'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('open');
  });

  it('closing the open picker closes it', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-open'));
    fireEvent.click(screen.getByTestId('tasks-filters-btn-close'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
  });
});

describe('closeAll', () => {
  it('closes whichever picker is open', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <CloseAllButton />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-open'));
    fireEvent.click(screen.getByTestId('close-all'));

    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
  });

  it('is harmless when nothing is open', () => {
    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" />
        <CloseAllButton />
      </MinePickerGroupProvider>
    );

    expect(() => fireEvent.click(screen.getByTestId('close-all'))).not.toThrow();
    expect(screen.getByTestId('tasks-filters-btn-state').textContent).toBe('closed');
  });
});

describe('register and focusTrigger — a focus handle, never a DOM type', () => {
  it("calls the registered handle's own focus()", () => {
    const focusSpy = vi.fn();

    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-filters-btn" focusSpy={focusSpy} />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('tasks-filters-btn-focus'));

    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('does nothing, and does not throw, where no handle is registered for that id', () => {
    const sortFocusSpy = vi.fn();

    function CallUnregistered(): React.ReactElement {
      const group = useMinePickerGroup();

      return (
        <button data-testid="call-unregistered" onClick={() => group?.focusTrigger('tasks-filters-btn')}>
          call
        </button>
      );
    }

    render(
      <MinePickerGroupProvider>
        <Picker id="tasks-sort-btn" focusSpy={sortFocusSpy} />
        <CallUnregistered />
      </MinePickerGroupProvider>
    );

    expect(() => fireEvent.click(screen.getByTestId('call-unregistered'))).not.toThrow();
    expect(sortFocusSpy).not.toHaveBeenCalled();
  });

  it('unregisters on unmount — a later focusTrigger no longer reaches the withdrawn handle', () => {
    const focusSpy = vi.fn();

    function CallFocus({ id }: { id: MinePickerId }): React.ReactElement {
      const group = useMinePickerGroup();

      return (
        <button data-testid="call-focus" onClick={() => group?.focusTrigger(id)}>
          call
        </button>
      );
    }

    function Wrapper({ mounted }: { mounted: boolean }): React.ReactElement {
      return (
        <MinePickerGroupProvider>
          {mounted && <Picker id="tasks-filters-btn" focusSpy={focusSpy} />}
          <CallFocus id="tasks-filters-btn" />
        </MinePickerGroupProvider>
      );
    }

    const { rerender } = render(<Wrapper mounted />);

    fireEvent.click(screen.getByTestId('call-focus'));
    expect(focusSpy).toHaveBeenCalledTimes(1);

    rerender(<Wrapper mounted={false} />);

    fireEvent.click(screen.getByTestId('call-focus'));
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('the most recent registration for an id wins — re-registering with a new handle replaces the old', () => {
    const firstSpy = vi.fn();
    const secondSpy = vi.fn();

    function CallFocus(): React.ReactElement {
      const group = useMinePickerGroup();

      return (
        <button data-testid="call-focus" onClick={() => group?.focusTrigger('tasks-filters-btn')}>
          call
        </button>
      );
    }

    function Wrapper({ spy }: { spy: () => void }): React.ReactElement {
      return (
        <MinePickerGroupProvider>
          <Picker id="tasks-filters-btn" focusSpy={spy} />
          <CallFocus />
        </MinePickerGroupProvider>
      );
    }

    const { rerender } = render(<Wrapper spy={firstSpy} />);

    rerender(<Wrapper spy={secondSpy} />);
    fireEvent.click(screen.getByTestId('call-focus'));

    expect(secondSpy).toHaveBeenCalledTimes(1);
    expect(firstSpy).not.toHaveBeenCalled();
  });
});
