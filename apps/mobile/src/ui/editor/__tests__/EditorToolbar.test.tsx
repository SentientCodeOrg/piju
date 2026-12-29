// @vitest-environment jsdom
/** The full-page editor's native bar: the owner's order, one command per button, the caret's formats lit. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';

const held = vi.hoisted(() => ({ os: 'ios', keyboard: {} as Record<string, () => void> }));
vi.mock('react-native', async () => ({ ...await import('@piju/ui'),
  Platform: { get OS() { return held.os; } },
  Keyboard: { addListener: (event: string, fn: () => void) => { held.keyboard[event] = fn; return { remove: () => { delete held.keyboard[event]; } }; } },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('../../theme', () => ({ colour: {}, radius: {}, space: {}, themed: () => ({}) }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: {} }));

import { EditorToolbar } from '../EditorToolbar';

const words = richEditorChrome.en;

function mount(active: string[] = []) {
  const props = { labels: words.labels, hideKeyboardLabel: words.page.hideKeyboard, active: active as never, onCommand: vi.fn(), onHideKeyboard: vi.fn() };
  render(<EditorToolbar {...props} />);

  return props;
}
const bar = () => screen.getByTestId('editor-toolbar');

afterEach(cleanup);
beforeEach(() => { held.os = 'ios'; held.keyboard = {}; });

it('keyboard first, then @, link, H1–H3, B, I, U and the rest (highlight and the sub-task too) — each sending its own command', () => {
  const props = mount();
  const buttons = [...document.querySelectorAll('[data-testid^="editor-toolbar-"]')].map((one) => one.getAttribute('data-testid')!.replace('editor-toolbar-', ''));

  expect(buttons).toEqual(['hide-keyboard', 'mention', 'link', 'h1', 'h2', 'h3', 'bold', 'italic', 'underline', 'highlight', 'strikeThrough',
    'insertUnorderedList', 'insertOrderedList', 'checklist', 'quote', 'code', 'subtask']);
  for (const one of buttons.slice(1)) fireEvent.click(screen.getByTestId(`editor-toolbar-${one}`));
  expect(props.onCommand.mock.calls.map(([what]) => what)).toEqual(buttons.slice(1));
  expect(props.onHideKeyboard).not.toHaveBeenCalled();
  expect(screen.getByTestId('editor-toolbar-bold').getAttribute('aria-label')).toBe(words.labels.bold);
});

it('hide keyboard: its own callback, no command', () => {
  const props = mount();

  fireEvent.click(screen.getByTestId('editor-toolbar-hide-keyboard'));

  expect(props.onHideKeyboard).toHaveBeenCalledOnce();
  expect(props.onCommand).not.toHaveBeenCalled();
  expect(screen.getByTestId('editor-toolbar-hide-keyboard').getAttribute('aria-label')).toBe(words.page.hideKeyboard);
});

it('lights exactly the formats the caret stands in', () => {
  mount(['bold', 'insertOrderedList']);

  expect(screen.getByTestId('editor-toolbar-bold').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId('editor-toolbar-insertOrderedList').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId('editor-toolbar-italic').getAttribute('aria-selected')).toBe('false');
});

for (const [os, show, hide] of [['ios', 'keyboardWillShow', 'keyboardWillHide'], ['android', 'keyboardDidShow', 'keyboardDidHide']]) {
  it(`${os}: the safe-area gap only with the keyboard down (${show} / ${hide})`, () => {
    held.os = os;
    mount();

    expect(Object.keys(held.keyboard).sort()).toEqual([show, hide].sort());
    expect(getComputedStyle(bar()).paddingBottom).toBe('34px');
    act(() => held.keyboard[show]());
    expect(getComputedStyle(bar()).paddingBottom).not.toBe('34px');
    act(() => held.keyboard[hide]());
    expect(getComputedStyle(bar()).paddingBottom).toBe('34px');
  });
}

it('the composer’s short bar: a tinted keyboard button, native acts, the chosen commands in BUTTONS order, then the trailing slot', () => {
  const onCommand = vi.fn();
  const photo = vi.fn();
  render(<EditorToolbar labels={words.labels} hideKeyboardLabel={words.page.hideKeyboard} active={[]} onCommand={onCommand} onHideKeyboard={vi.fn()}
    buttons={['bold', 'mention', 'link']} leading={[{ key: 'say-photo', icon: 'photo', label: 'Photo', onPress: photo }]}
    trailing={<button data-testid="send">send</button>} />);

  const buttons = [...document.querySelectorAll('[data-testid^="editor-toolbar-"]')].map((one) => one.getAttribute('data-testid')!.replace('editor-toolbar-', ''));
  expect(buttons).toEqual(['hide-keyboard', 'say-photo', 'mention', 'link', 'bold']);
  fireEvent.click(screen.getByTestId('editor-toolbar-say-photo'));
  expect(photo).toHaveBeenCalledOnce();
  expect(screen.getByTestId('editor-toolbar-say-photo').getAttribute('aria-label')).toBe('Photo');
  fireEvent.click(screen.getByTestId('editor-toolbar-link'));
  expect(onCommand).toHaveBeenCalledWith('link');
  expect(bar().contains(screen.getByTestId('send'))).toBe(true);
});
