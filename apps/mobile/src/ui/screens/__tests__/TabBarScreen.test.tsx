// @vitest-environment jsdom
/**
 * The edit page's Android rows (D19) — vitest has no iOS, so the SwiftUI list
 * is a device check. Every tap must hand Shell the bar `nav.ts` would make.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', () => vi.importActual('react-native-web'));
vi.mock('../../theme', () => ({ activeScheme: () => 'light', colour: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory() }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('../../parts', () => ({ SectionHeading: ({ label }: { label: string }) => <h2>{label}</h2> }));
vi.mock('../../state', () => ({ useApp: () => ({ locale: 'en' }) }));
let asked: { choices: { value: number }[]; chosen: number; onChoose: (n: number) => void } | null = null;
vi.mock('../../sheets/host', () => ({ useSheet: () => (props: typeof asked) => { asked = props; return true; } }));

const { TabBarScreen } = await import('../TabBarScreen');
import type { Bar } from '../../nav';

afterEach(() => { cleanup(); asked = null; });

const draw = (bar: Bar) => {
  const onChange = vi.fn();

  render(<TabBarScreen bar={bar} onChange={onChange} />);

  return onChange;
};
const button = (label: string) => screen.getByLabelText(label) as HTMLElement;

it('moves, removes and adds through nav.ts, Home never moving', () => {
  const onChange = draw({ slots: ['home', 'mine', 'inbox'], max: 5 });

  expect(screen.queryByLabelText('Move up: Home')).toBeNull();
  expect(button('Move up: My tasks').getAttribute('aria-disabled')).toBe('true');

  fireEvent.click(button('Move down: My tasks'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'inbox', 'mine'], max: 5 });
  fireEvent.click(button('Move up: Inbox'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'inbox', 'mine'], max: 5 });
  fireEvent.click(button('Remove: Inbox'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'mine'], max: 5 });
  fireEvent.click(button('Add: Spaces'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'mine', 'inbox', 'boards'], max: 5 });
});

it('offers Calendar and Plan as destinations to add, each with its own symbol', () => {
  const onChange = draw({ slots: ['home', 'mine'], max: 5 });

  fireEvent.click(button('Add: Calendar'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'mine', 'calendar'], max: 5 });
  fireEvent.click(button('Add: Plan'));
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'mine', 'plan'], max: 5 });
});

it('2 destinations plus More is the floor: ⊖ disables and does nothing (D16)', () => {
  const onChange = draw({ slots: ['home', 'mine'], max: 5 });

  expect(button('Remove: My tasks').getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button('Remove: My tasks'));
  expect(onChange).not.toHaveBeenCalled();
});

it('a full bar disables ⊕ and says why', () => {
  const onChange = draw({ slots: ['home', 'mine'], max: 3 });

  expect(button('Add: Spaces').getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText('The bar is full. Remove one to add another.')).toBeTruthy();
  fireEvent.click(button('Add: Spaces'));
  expect(onChange).not.toHaveBeenCalled();
});

it('the max row asks 3, 4 or 5, and lowering it moves trailing slots out', () => {
  const onChange = draw({ slots: ['home', 'mine', 'inbox', 'search'], max: 5 });

  fireEvent.click(screen.getByText('Max number of tabs'));
  expect(asked!.choices.map((one) => one.value)).toEqual([3, 4, 5]);
  expect(asked!.chosen).toBe(5);

  asked!.onChoose(3);
  expect(onChange).toHaveBeenLastCalledWith({ slots: ['home', 'mine'], max: 3 });
});
