/** Native renderer. Browser URLs, tooltips, datasets, keyboard/paste events,
 * tab order, caret-click inspection and HTML input validation stay on the web adapter. Navigation and
 * date picking belong to the native container; onPress is the shared action. */
import React, { useState } from 'react';
import {
  Image as RNImage, Pressable as RNPressable, ScrollView as RNScrollView,
  Switch as RNSwitch, Text as RNText, TextInput as RNTextInput, View as RNView,
  type AccessibilityRole, type ImageStyle, type TextStyle, type ViewStyle,
  type TextInputProps as RNTextInputProps,
} from 'react-native';
import { flatten, assertStyle, type StyleProp } from './style';
import { checking } from './style-environment';
import type { ViewProps, TextProps, PressableProps, ScrollViewProps, TextInputProps, SwitchProps, ImageProps } from './primitive-types';
export type { ViewProps, TextProps, PressableProps, ScrollViewProps, TextInputProps, SwitchProps, ImageProps, LayoutEvent, PressableState } from './primitive-types';

/**
 * The stored text-size setting, this platform's own knob — `web/primitives.tsx`'s
 * `remify()` has none of this: a browser scales `rem` off the root font-size,
 * and React Native has no root to answer to, which is that file's own
 * docblock. `theme.ts`'s `applyPalette` is the one caller, the moment it
 * learns the account's `textSize`; default 1 leaves every number exactly as
 * written.
 */
let textScale = 1;

export function setTextScale(scale: number): void {
  textScale = scale;
}

/**
 * ⚠️ EVERY NUMERIC `fontSize`/`lineHeight` THAT REACHES A NATIVE HOST GOES
 * THROUGH HERE, because `nativeStyle()` is the one funnel `View`, `Text`,
 * `Pressable`, `TextInput`, `ScrollView` and `Image` all call — the same
 * reach `remify()` is given on `View` for CSS inheritance (that file's own
 * docblock), so a `View`'s own hand-set `fontSize` scales too rather than
 * only `Text`'s.
 *
 * ⚠️ A `'13px'` STRING IS THE PORTABLE "DO NOT SCALE" (`Avatar`'s initials,
 * sized to a disc that does not grow): the web's `remify()` passes it through,
 * but Android's `RCTText` throws on any string `fontSize` ("String cannot be
 * cast to Double") and takes the whole screen down. Read it here as the bare,
 * unscaled number.
 */
function size(value: unknown): unknown {
  if (typeof value === 'number') return value * textScale;

  return typeof value === 'string' && value.endsWith('px') ? parseFloat(value) : value;
}

function scaleText(flat: ViewStyle & TextStyle & ImageStyle): ViewStyle & TextStyle & ImageStyle {
  const { fontSize, lineHeight } = flat;

  if (fontSize === undefined && lineHeight === undefined) return flat;

  return {
    ...flat,
    ...(fontSize !== undefined ? { fontSize: size(fontSize) as number } : {}),
    ...(lineHeight !== undefined ? { lineHeight: size(lineHeight) as number } : {}),
  };
}

// The existing portable contract accepts dynamic style keys. Validate it at
// this one renderer boundary; individual props/events are never cast to RN.
function nativeStyle(style: StyleProp): ViewStyle & TextStyle & ImageStyle {
  // Native Text wraps without the browser's long-word wrapping hint.
  const { overflowWrap: _overflowWrap, ...flat } = flatten(style);
  if (checking()) assertStyle(flat);
  return scaleText(flat as ViewStyle & TextStyle & ImageStyle);
}

const warned = new Set<string>();
function browserOnly(feature: string, supplied: boolean): void {
  if (!supplied || !checking() || warned.has(feature)) return;
  warned.add(feature);
  console.warn(`[piju/ui native] ${feature} has no native implementation; supply the behavior in a native container.`);
}

const roles: Record<string, AccessibilityRole> = {
  button: 'button', link: 'link', heading: 'header', img: 'image', image: 'image',
  text: 'text', checkbox: 'checkbox', radio: 'radio', radiogroup: 'radiogroup',
  switch: 'switch', tab: 'tab', tablist: 'tablist', list: 'list',
  menu: 'menu', menuitem: 'menuitem', progressbar: 'progressbar', search: 'search',
  // A day in a month grid. React Native has no grid vocabulary, so the cell
  // keeps the one trait that matters on a touch screen — it can be pressed.
  // Unmapped, it announced as nothing at all; the `grid`/`row` wrappers around
  // it stay unmapped because they are containers with no native equivalent.
  gridcell: 'button',
  alert: 'alert', summary: 'summary', none: 'none', timer: 'timer', toolbar: 'toolbar',
};
function common(props: Omit<ViewProps, 'style'>) {
  return {
    nativeID: props.id,
    testID: props.testID,
    accessibilityRole: props.role === undefined ? undefined : roles[props.role],
    accessibilityLabel: props.accessibilityLabel,
    accessibilityElementsHidden: props['aria-hidden'],
    importantForAccessibility: props['aria-hidden'] ? 'no-hide-descendants' as const : undefined,
    accessibilityLabelledBy: props['aria-labelledby'],
    accessibilityState: props['aria-disabled'] === undefined ? undefined : { disabled: props['aria-disabled'] },
    onLayout: props.onLayout,
    onPointerEnter: props.onPointerEnter,
    onPointerLeave: props.onPointerLeave,
    pointerEvents: props.pointerEvents,
  };
}

// `onFocusWithin` is typed for the web's sake and dropped: native focus does not bubble.
export const View = React.forwardRef<RNView, ViewProps & { onFocusWithin?: () => void }>(function View(props, ref) {
  return <RNView {...common(props)} ref={ref} style={nativeStyle(props.style)}>{props.children}</RNView>;
});

/**
 * A leading glyph the host marked `inlineIcon` (a `props.icon()` node dropped into a
 * `<Text>` with its label). Inline in a native Text it sits glued to the word,
 * high, and in its own colour — so it is lifted into a row beside the text and
 * given the text's colour, size and weight.
 */
function leadingIcon(children: React.ReactNode): { icon: React.ReactElement<Record<string, unknown>>; rest: React.ReactNode[] } | null {
  const kids = React.Children.toArray(children);
  const at = kids.findIndex((kid) => React.isValidElement(kid) && (kid.props as { inlineIcon?: boolean }).inlineIcon === true);

  return at < 0 || kids.length < 2 ? null : { icon: kids[at] as React.ReactElement<Record<string, unknown>>, rest: kids.filter((_, i) => i !== at) };
}

export const Text = React.forwardRef<RNText, TextProps>(function Text(props, ref) {
  browserOnly('Text href without onPress', props.href !== undefined && props.onPress === undefined);
  const style = nativeStyle(props.style);
  const lead = leadingIcon(props.children);
  const text = <RNText {...common(props)} ref={ref} style={style}
    numberOfLines={props.numberOfLines} accessibilityState={{ disabled: props['aria-disabled'] }}
    accessibilityLiveRegion={props['aria-live'] === 'off' ? 'none' : props['aria-live']}
    onPress={props.onPress === undefined ? undefined : () => props.onPress?.()}>{lead ? lead.rest : props.children}</RNText>;

  if (!lead) return text;

  return <RNView style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    {React.cloneElement(lead.icon, {
      ...(style.color !== undefined ? { color: style.color } : {}),
      ...(style.fontSize !== undefined ? { size: style.fontSize } : {}),
      ...(Number(style.fontWeight) >= 600 || style.fontWeight === 'bold' ? { weight: 'bold' } : {}),
    })}
    {text}
  </RNView>;
});

export const Pressable = React.forwardRef<RNView, PressableProps>(function Pressable(props, ref) {
  browserOnly('Pressable href without onPress', props.href !== undefined && props.onPress === undefined);
  browserOnly('Pressable onKeyDown', props.onKeyDown !== undefined);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return <RNPressable {...common(props)} ref={ref}
    accessibilityRole={roles[props.role ?? (props.href ? 'link' : 'button')]}
    accessibilityState={{ ...props.accessibilityState,
      selected: props.accessibilityState?.selected ?? props['aria-pressed'],
      disabled: props.disabled ?? props.accessibilityState?.disabled }}
    disabled={props.disabled}
    onPress={props.onPress === undefined ? undefined : () => props.onPress?.()}
    onLongPress={props.onLongPress === undefined ? undefined : () => props.onLongPress?.()}
    onPressOut={props.onPressOut === undefined ? undefined : () => props.onPressOut?.()}
    delayLongPress={props.delayLongPress}
    accessibilityActions={props.accessibilityActions === undefined ? undefined : [...props.accessibilityActions]}
    onAccessibilityAction={props.onAccessibilityAction === undefined ? undefined : (event) => props.onAccessibilityAction?.(event.nativeEvent.actionName)}
    hitSlop={props.hitSlop}
    onPressIn={props.onPressDown === undefined ? undefined : () => props.onPressDown?.()}
    onHoverIn={() => { setHovered(true); props.onHoverIn?.(); }}
    onHoverOut={() => { setHovered(false); props.onHoverOut?.(); }}
    onFocus={() => { setFocused(true); props.onFocus?.(); }}
    onBlur={() => { setFocused(false); props.onBlur?.(); }}
    style={({ pressed }) => nativeStyle(typeof props.style === 'function'
      ? props.style({ pressed, hovered, focused }) : props.style)}>{props.children}</RNPressable>;
});

export const ScrollView = React.forwardRef<RNScrollView, ScrollViewProps>(function ScrollView(props, ref) {
  // ⚠️ `nestedScrollEnabled` ALWAYS TRUE — a no-op on iOS, but without it a
  // maxHeight ScrollView (the reminders panel's time list) inside another
  // ScrollView (the drawer) cannot scroll at all on Android.
  return <RNScrollView {...common(props)} ref={ref} horizontal={props.horizontal} nestedScrollEnabled keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
    style={nativeStyle(props.style)} contentContainerStyle={nativeStyle(props.contentContainerStyle)}>{props.children}</RNScrollView>;
});

// HTML and native autofill vocabularies overlap, but are not interchangeable.
const autofill: Record<string, RNTextInputProps['autoComplete']> = {
  off: 'off', name: 'name', email: 'email', username: 'username',
  password: 'current-password', 'current-password': 'current-password',
  'new-password': 'new-password', 'one-time-code': 'one-time-code',
  tel: 'tel', 'given-name': 'given-name', 'family-name': 'family-name',
  'postal-code': 'postal-code', 'street-address': 'street-address',
};
export const TextInput = React.forwardRef<RNTextInput, TextInputProps>(function TextInput(props, ref) {
  browserOnly('TextInput onKeyDown', props.onKeyDown !== undefined);
  browserOnly('TextInput onPaste', props.onPaste !== undefined);
  browserOnly('TextInput onPressCaret', props.onPressCaret !== undefined);
  browserOnly('TextInput date picker', props.type === 'date');
  const [contentHeight, setContentHeight] = useState<number>();
  return <RNTextInput ref={ref} nativeID={props.id} testID={props.testID}
    accessibilityLabel={props.accessibilityLabel}
    accessibilityRole={props.role === undefined ? undefined : roles[props.role]}
    accessibilityState={{ expanded: props['aria-expanded'] }}
    // React Native has no "invalid" state to map to: the flag rides through so a native a11y layer that reads it sees it.
    aria-invalid={props['aria-invalid']}
    defaultValue={props.defaultValue} placeholder={props.placeholder}
    placeholderTextColor={props.placeholderTextColor} maxLength={props.maxLength}
    autoFocus={props.autoFocus} onChangeText={props.onChangeText}
    multiline={props.multiline} numberOfLines={props.numberOfLines}
    secureTextEntry={props.secureTextEntry}
    inputMode={props.inputMode ?? (props.type === 'number' ? 'numeric' : undefined)}
    autoComplete={props.autoComplete === undefined ? undefined : autofill[props.autoComplete]}
    autoCapitalize={props.autoCapitalize} spellCheck={props.spellCheck}
    autoCorrect={props.autoCorrect ?? props.spellCheck}
    onSubmitEditing={props.onSubmitEditing === undefined ? undefined : () => props.onSubmitEditing?.()}
    onFocus={props.onFocus === undefined ? undefined : () => props.onFocus?.()}
    onBlur={props.onBlur === undefined ? undefined : () => props.onBlur?.()}
    editable={props.editable} selectTextOnFocus={props.selectTextOnFocus}
    onScroll={props.onScroll === undefined ? undefined : event => props.onScroll?.(event.nativeEvent.contentOffset)}
    onContentSizeChange={props.sizesToContent && props.multiline
      ? event => setContentHeight(event.nativeEvent.contentSize.height) : undefined}
    style={[nativeStyle(props.style), props.sizesToContent && props.multiline && contentHeight !== undefined ? { height: contentHeight } : undefined]}
  />;
});

export const Switch = React.forwardRef<RNSwitch, SwitchProps>(function Switch(props, ref) {
  return <RNSwitch ref={ref} value={props.value} onValueChange={props.onValueChange}
    disabled={props.disabled} accessibilityLabel={props.accessibilityLabel}
    testID={props.testID} trackColor={props.trackColor}
    ios_backgroundColor={props.trackColor?.false}
    thumbColor={props.value ? props.activeThumbColor ?? props.thumbColor : props.thumbColor} />;
});

export const Image = React.forwardRef<RNImage, ImageProps>(function Image(props, ref) {
  return <RNImage ref={ref} source={props.source} accessibilityLabel={props.accessibilityLabel}
    accessible={props.accessibilityLabel !== undefined} testID={props.testID} style={nativeStyle(props.style)}
    onError={props.onError ? () => props.onError?.() : undefined} />;
});
