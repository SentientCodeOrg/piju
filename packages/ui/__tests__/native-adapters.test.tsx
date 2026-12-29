import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ props: {} as Record<string, any>, width: 390 }));
vi.mock('react-native', async () => {
  const React = await import('react');
  const component = (name: string) => React.forwardRef((props: any, _ref) => {
    native.props[name] = props;
    return React.createElement('div', {}, props.children);
  });
  return Object.fromEntries([
    ...['View', 'Text', 'Pressable', 'ScrollView', 'TextInput', 'Switch', 'Image'].map(name => [name, component(name)]),
    ['Platform', { OS: 'ios' }], ['useWindowDimensions', () => ({ width: native.width, height: 844 })],
  ]);
});
import { Pressable, ScrollView, setTextScale, Switch, TextInput, View, Text } from '../primitives.native';
import { Platform, useBreakpoint } from '../platform.native';

describe('native adapter contract (RN hosts mocked, no browser renderer)', () => {
  it('maps semantics and excludes browser props instead of spreading them into native', () => {
    render(<View role="heading" id="section" aria-hidden dataSet={{ hook: '' }} tabIndex={0} style={[{ padding: 4, overflowWrap: 'anywhere' }, false, { padding: 8 }]} />);
    expect(native.props.View).toMatchObject({ nativeID: 'section', accessibilityRole: 'header', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', style: { padding: 8 } });
    expect(native.props.View).not.toHaveProperty('dataSet');
    expect(native.props.View).not.toHaveProperty('tabIndex');
    // A month grid's day: `gridcell` has no native role, and unmapped it
    // announced as nothing rather than as something pressable.
    render(<Pressable role="gridcell" accessibilityLabel="2026-09-21" />);
    expect(native.props.Pressable.accessibilityRole).toBe('button');
    render(<Text aria-live="off" aria-disabled>label</Text>);
    expect(native.props.Text).toMatchObject({ accessibilityLiveRegion: 'none', accessibilityState: { disabled: true } });
    // A nested maxHeight list (the reminders panel's time list) inside the drawer's own ScrollView can't scroll on Android without this.
    render(<ScrollView />);
    expect(native.props.ScrollView.nestedScrollEnabled).toBe(true);
  });

  it('lifts an inlineIcon beside its label: row, centred, 6 gap, the label\'s colour, size and weight', () => {
    const Icon = (props: any) => { native.props.Icon = props; return null; };
    render(<Text style={{ color: '#f00', fontSize: 12, fontWeight: 700 }}><Icon inlineIcon />Delete</Text>);
    expect(native.props.Icon).toMatchObject({ color: '#f00', size: 12, weight: 'bold' });
    expect(native.props.View.style).toEqual({ flexDirection: 'row', alignItems: 'center', gap: 6 });
    expect(native.props.Text.children).toEqual(['Delete']);
  });

  it('combines native press state with tracked focus/hover and unwraps callbacks', () => {
    const onPress = vi.fn(), onPressDown = vi.fn(), onFocus = vi.fn();
    const style = vi.fn(({ pressed, focused, hovered }) => ({ opacity: pressed ? 0.5 : 1, borderWidth: focused ? 2 : 0, padding: hovered ? 8 : 4 }));
    render(<Pressable style={style} onPress={onPress} onPressDown={onPressDown} onFocus={onFocus} aria-pressed />);
    expect(native.props.Pressable.style({ pressed: false })).toEqual({ opacity: 1, borderWidth: 0, padding: 4 });
    act(() => { native.props.Pressable.onFocus({}); native.props.Pressable.onHoverIn({}); });
    expect(native.props.Pressable.style({ pressed: true })).toEqual({ opacity: 0.5, borderWidth: 2, padding: 8 });
    native.props.Pressable.onPress({ nativeEvent: {} });
    native.props.Pressable.onPressIn({ nativeEvent: {} });
    expect(onPress).toHaveBeenCalledWith();
    expect(onPressDown).toHaveBeenCalledWith();
    expect(onFocus).toHaveBeenCalledWith();
    expect(native.props.Pressable.accessibilityState.selected).toBe(true);
    act(() => { native.props.Pressable.onBlur({}); native.props.Pressable.onHoverOut({}); });
    expect(native.props.Pressable.style({ pressed: false }).borderWidth).toBe(0);
  });

  it('preserves a delayed native long press without forwarding its event', () => {
    const held = vi.fn();
    render(<Pressable onLongPress={held} delayLongPress={600} />);
    expect(native.props.Pressable.delayLongPress).toBe(600);
    native.props.Pressable.onLongPress({ nativeEvent: {} });
    expect(held).toHaveBeenCalledExactlyOnceWith();
  });

  it('hands a screen reader its named actions and unwraps the chosen one', () => {
    const chosen = vi.fn();
    render(<Pressable accessibilityActions={[{ name: 'rename', label: 'Rename' }]} onAccessibilityAction={chosen} />);
    expect(native.props.Pressable.accessibilityActions).toEqual([{ name: 'rename', label: 'Rename' }]);
    native.props.Pressable.onAccessibilityAction({ nativeEvent: { actionName: 'rename' } });
    expect(chosen).toHaveBeenCalledExactlyOnceWith('rename');
  });

  it('selects native thumb colour for both switch states', () => {
    const { rerender } = render(<Switch value onValueChange={() => {}} thumbColor="white" activeThumbColor="red" trackColor={{ false: 'gray', true: 'blue' }} />);
    expect(native.props.Switch).toMatchObject({ thumbColor: 'red', ios_backgroundColor: 'gray' });
    expect(native.props.Switch).not.toHaveProperty('activeThumbColor');
    rerender(<Switch value={false} onValueChange={() => {}} thumbColor="white" activeThumbColor="red" />);
    expect(native.props.Switch.thumbColor).toBe('white');
  });

  it('keeps text callbacks portable and measures native multiline content', () => {
    const submit = vi.fn(), scroll = vi.fn(), focus = vi.fn();
    render(<TextInput multiline sizesToContent spellCheck={false} onSubmitEditing={submit} onFocus={focus} onScroll={scroll} onPaste={() => {}} onKeyDown={() => {}} type="number" autoComplete="current-password" />);
    native.props.TextInput.onSubmitEditing({ nativeEvent: { text: 'hello' } });
    native.props.TextInput.onFocus({});
    native.props.TextInput.onScroll({ nativeEvent: { contentOffset: { x: 3, y: 7 } } });
    expect(submit).toHaveBeenCalledWith();
    expect(focus).toHaveBeenCalledWith();
    expect(scroll).toHaveBeenCalledWith({ x: 3, y: 7 });
    expect(native.props.TextInput).toMatchObject({ inputMode: 'numeric', autoCorrect: false, autoComplete: 'current-password' });
    expect(native.props.TextInput).not.toHaveProperty('onKeyPress');
    expect(native.props.TextInput).not.toHaveProperty('onPaste');
    act(() => native.props.TextInput.onContentSizeChange({ nativeEvent: { contentSize: { height: 72 } } }));
    expect(native.props.TextInput.style).toContainEqual({ height: 72 });
  });

  it('carries aria-invalid through to the native input instead of dropping it', () => {
    render(<TextInput aria-invalid />);
    expect(native.props.TextInput['aria-invalid']).toBe(true);
    render(<TextInput />);
    expect(native.props.TextInput['aria-invalid']).toBeUndefined();
  });

  it('warns when a browser link has no native action', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Text href="https://piju.app">PiJu</Text>);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Text href without onPress'));
    warn.mockRestore();
  });

  // ⚠️ ROW 7D: `setTextScale` IS THE PHONE'S ONLY KNOB FOR A SHARED
  // COMPONENT'S OWN HAND-SET `fontSize`/`lineHeight` — `theme.ts`'s `text.*`
  // scale is this file's private mirror, not what `TaskRowContent`/`BoardTile`
  // etc. actually read.
  it('scales a numeric fontSize/lineHeight by the stored text-size factor, and leaves the default alone', () => {
    render(<Text style={{ fontSize: 16, lineHeight: 20 }}>a</Text>);
    expect(native.props.Text.style).toMatchObject({ fontSize: 16, lineHeight: 20 });

    setTextScale(1.25);
    try {
      render(<Text style={{ fontSize: 16, lineHeight: 20 }}>b</Text>);
      expect(native.props.Text.style).toMatchObject({ fontSize: 20, lineHeight: 25 });

      // A string (already-formatted) size passes through untouched.
      render(<View style={{ fontSize: '1rem' as unknown as number }} />);
      expect(native.props.View.style).toMatchObject({ fontSize: '1rem' });

      // A px string is the portable "do not scale" (Avatar's initials): it
      // reaches native as the bare, unscaled number — Android's RCTText
      // throws on a string fontSize and crashed the task drawer.
      render(<Text style={{ fontSize: '8.8px' as unknown as number, lineHeight: '10.56px' as unknown as number }}>AR</Text>);
      expect(native.props.Text.style).toMatchObject({ fontSize: 8.8, lineHeight: 10.56 });
    } finally {
      setTextScale(1);
    }
  });

  it('uses native dimensions and native platform choices', () => {
    let breakpoint: string | undefined;
    function Probe() { breakpoint = useBreakpoint(); return null; }
    const { rerender } = render(<Probe />);
    expect(breakpoint).toBe('compact');
    native.width = 1200;
    rerender(<Probe />);
    expect(breakpoint).toBe('wide');
    expect(Platform.select({ web: 'browser', native: 'phone', default: 'fallback' })).toBe('phone');
    expect(Platform.select({ default: 'fallback' })).toBe('fallback');
  });
});
