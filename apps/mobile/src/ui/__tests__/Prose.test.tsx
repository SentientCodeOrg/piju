// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface PressableStubProps {
  onPress?: (event: React.MouseEvent) => void;
  accessibilityRole?: string;
  accessibilityState?: { checked?: boolean };
  testID?: string;
  children?: React.ReactNode;
}

// ⚠️ ROLE PICKS THE ELEMENT, real-RNW's own rule (see `@piju/ui`'s
// `Pressable` docblock): `'button'` (the default) renders a `<button>`,
// anything else — `'checkbox'` included — a plain `<div role="…">`. That is
// what keeps `TaskBox`'s box from nesting one `<button>` inside
// `DrawerSheet`'s own, which real HTML would silently un-nest and jsdom's
// `fireEvent.click` would not bubble through the way a real tap does.
function PressableStub({ onPress, accessibilityRole, accessibilityState, testID, children }: PressableStubProps): React.ReactElement {
  const Tag = accessibilityRole === undefined || accessibilityRole === 'button' ? 'button' : 'div';

  return React.createElement(Tag, {
    type: Tag === 'button' ? 'button' : undefined,
    role: accessibilityRole ?? 'button',
    tabIndex: 0,
    'aria-checked': accessibilityState?.checked,
    'data-testid': testID,
    onClick: onPress,
  }, children);
}

vi.mock('react-native', async () => ({ ...await import('@piju/ui'), Platform: { OS: 'ios' }, Pressable: PressableStub }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
vi.mock('../sheets/host', () => ({ nav: { isReady: () => false, navigate: vi.fn() } }));
vi.mock('../state', () => ({
  useApp: () => ({ serverUrl: 'https://piju.test' }),
  useView: () => null,
}));
vi.mock('../icons', () => ({ Glyph: () => <span data-testid="tick">tick</span> }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  font: new Proxy({}, { get: () => 'System' }),
  radius: new Proxy({}, { get: () => 4 }),
  space: new Proxy({}, { get: (_, key) => (key === 'xs' ? 2 : 8) }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
  textFactor: () => 1,
}));

import { Pressable } from 'react-native';
import { Prose } from '../Prose';
import { taskStates, toggleTaskItem } from '@piju/core/prose';

afterEach(cleanup);

describe('Prose, checklist boxes', () => {
  it('renders a plain, non-interactive box with no onToggleTask, same as before', () => {
    render(<Prose source={'- [ ] one\n- [x] two'} />);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('renders a pressable box per checklist item, in document order, when given onToggleTask', () => {
    const onToggleTask = vi.fn();
    render(<Prose source={'- [ ] one\n- [x] two'} onToggleTask={onToggleTask} />);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].getAttribute('aria-checked')).toBe('false');
    expect(boxes[1].getAttribute('aria-checked')).toBe('true');

    fireEvent.click(boxes[1]);
    expect(onToggleTask).toHaveBeenCalledWith(1);
  });

  it('counts a nested box after its parent, matching @piju/core/prose taskStates order', () => {
    const onToggleTask = vi.fn();
    render(<Prose source={'- [ ] parent\n  - [ ] child'} onToggleTask={onToggleTask} />);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);

    fireEvent.click(boxes[1]);
    expect(onToggleTask).toHaveBeenCalledWith(1);
  });

  it('numbers a sibling after a nested box the way taskStates does', () => {
    const onToggleTask = vi.fn();
    const source = '- [ ] A\n  - [ ] A1\n- [ ] B';
    render(<Prose source={source} onToggleTask={onToggleTask} />);
    const boxes = screen.getAllByRole('checkbox');
    expect(taskStates(source)).toHaveLength(3);

    fireEvent.click(boxes[2]);
    expect(onToggleTask).toHaveBeenLastCalledWith(2);
    fireEvent.click(boxes[1]);
    expect(onToggleTask).toHaveBeenLastCalledWith(1);
  });

  // parse() trims as the server does: the first box is `x`, and toggleTaskItem flips `x` for index 0.
  it('draws a body opening with four spaces as the server does, so box 0 is the one ticked', () => {
    const onToggleTask = vi.fn();
    const source = '    - [ ] x\n\n- [ ] y';
    render(<Prose source={source} onToggleTask={onToggleTask} />);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(taskStates(source)).toHaveLength(2);

    fireEvent.click(boxes[0]);
    expect(onToggleTask).toHaveBeenCalledWith(0);
    expect(toggleTaskItem(source, 0)).toBe('    - [x] x\n\n- [ ] y');
  });

  it('does not bubble the tap to a parent Pressable that opens the editor — DrawerSheet\'s own shape', () => {
    const onToggleTask = vi.fn();
    const onOpenEditor = vi.fn();

    render(
      <Pressable onPress={onOpenEditor} testID="opens-editor">
        <Prose source={'- [ ] one'} onToggleTask={onToggleTask} />
      </Pressable>
    );

    fireEvent.click(screen.getByRole('checkbox'));
    expect(onToggleTask).toHaveBeenCalledWith(0);
    expect(onOpenEditor).not.toHaveBeenCalled();
  });
});

// ⚠️ `parse()` GAINED AN IMAGE AND A WIKI KIND FOR `@piju/core/prose/html`,
// behind an opt-in `Prose` never passes: here an image is still a link to its
// file and `[[x]]` is still the brackets somebody typed.
describe('Prose, what the client renderer reads differently', () => {
  it('draws an image as a link to itself, and a wiki link as text', async () => {
    const { openBrowserAsync } = await import('expo-web-browser');

    render(<Prose source={'![shot.png](/attachments/5/preview) and [[Rota]]'} />);

    expect(screen.getByText(/and \[\[Rota\]\]/)).toBeTruthy();
    fireEvent.click(screen.getByText('shot.png'));
    expect(openBrowserAsync).toHaveBeenCalledWith('https://piju.test/attachments/5/preview');
  });
});

describe('Prose, loose lists', () => {
  const gapAround = (word: string): string => screen.getByText(word).parentElement!.parentElement!.parentElement!.style.gap;

  it('spaces a loose list as paragraphs, and a tight one closely', () => {
    render(<Prose source={'- one\n\n- two'} />);
    const loose = gapAround('one');
    cleanup();
    render(<Prose source={'- one\n- two'} />);

    expect(loose).toBe('8px');
    expect(gapAround('one')).toBe('2px');
  });
});
