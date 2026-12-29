/**
 * `onLayout` reaches the real component — for all four wrappers.
 *
 * ⚠️ THIS IS A FORWARDING TEST AND IT HAS TO BE, because the failure it guards
 * is SILENT. Each wrapper in `primitives.tsx` hands react-native-web an
 * explicit allowlist of props, so a prop that is declared on `ViewProps` but
 * not destructured type-checks at every call site and then never reaches the
 * DOM — the same way `accessibilityState` and `title` were lost before their
 * own notes were written. A component that dropped `onLayout` would leave
 * `FileGrid` measuring nothing and re-flowing never, with no test failing.
 *
 * ⚠️ AND IT CANNOT BE A BEHAVIOURAL TEST. react-native-web implements
 * `onLayout` with a `ResizeObserver`, which jsdom does not provide, so a
 * rendered component never fires it here whether or not the prop was
 * forwarded — a passing "it was called" test would prove nothing at all. So
 * react-native-web is mocked for this one file and the props it is handed are
 * read directly. `vi.mock` is hoisted, which is why this lives in its own file
 * rather than beside the other primitive tests.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

/** What each stub was last handed, by component name. */
const handed: Record<string, Record<string, unknown>> = {};

vi.mock('react-native-web', () => {
  const stub = (name: string) => {
    const Component = React.forwardRef(function Stub(
      props: Record<string, unknown>,
      ref: React.ForwardedRef<HTMLDivElement>
    ) {
      handed[name] = props;

      return <div ref={ref} data-stub={name} />;
    });

    return Component;
  };

  return {
    View: stub('View'),
    Text: stub('Text'),
    Pressable: stub('Pressable'),
    ScrollView: stub('ScrollView'),
    Switch: stub('Switch'),
    TextInput: stub('TextInput'),
    Image: stub('Image'),
    StyleSheet: { create: (rules: unknown) => rules, flatten: (style: unknown) => style },
  };
});

const { View, Text, Pressable, ScrollView, TextInput } = await import('../primitives');

describe('onLayout', () => {
  it.each([
    ['View', View],
    ['Text', Text],
    ['Pressable', Pressable],
    ['ScrollView', ScrollView],
  ])('is forwarded by %s rather than being dropped by its allowlist', (name, Component) => {
    const onLayout = vi.fn();

    render(React.createElement(Component as React.ElementType, { onLayout, testID: 'measured' }));

    expect(handed[name].onLayout).toBe(onLayout);
  });

  it.each([
    ['View', View],
    ['Text', Text],
    ['Pressable', Pressable],
    ['ScrollView', ScrollView],
  ])('is undefined on %s when the caller does not ask to measure', (name, Component) => {
    render(React.createElement(Component as React.ElementType, { testID: 'unmeasured' }));

    expect(handed[name].onLayout).toBeUndefined();
  });

  it.each([
    ['View', View],
    ['Text', Text],
    ['ScrollView', ScrollView],
  ])('forwards dataSet from %s, which is how a Tier A control wears a data-* hook', (name, Component) => {
    render(
      React.createElement(Component as React.ElementType, { dataSet: { quickAddOpen: '' }, testID: 'hooked' })
    );

    // react-native-web turns this into `data-quick-add-open=""` in
    // createDOMProps; what this file can prove is that the prop is not
    // dropped by our own allowlist on the way there.
    expect(handed[name].dataSet).toEqual({ quickAddOpen: '' });
  });

  /**
   * ⚠️ `Pressable` IS TESTED APART FROM THE THREE ABOVE because it is the one
   * primitive that adds a `dataSet` entry of its own: `data-piju-pressable`,
   * the handle `resources/css/piju-ui.css` keys the keyboard focus ring on.
   * react-native-web's own class names are content hashes, so the stylesheet
   * needs a name this product controls.
   */
  it('adds its own data-piju-pressable to Pressable without losing the caller s hook', () => {
    render(<Pressable dataSet={{ quickAddOpen: '' }} testID="hooked" />);

    expect(handed.Pressable.dataSet).toEqual({ pijuPressable: '', quickAddOpen: '' });
  });

  it('carries data-piju-pressable on a Pressable that asked for no hook at all', () => {
    render(<Pressable testID="bare" />);

    expect(handed.Pressable.dataSet).toEqual({ pijuPressable: '' });
  });

  // The caller wins: the default is spread first, so a control that means to
  // say something else under the same name still can.
  it('lets a caller override data-piju-pressable deliberately', () => {
    render(<Pressable dataSet={{ pijuPressable: 'off' }} testID="overridden" />);

    expect(handed.Pressable.dataSet).toEqual({ pijuPressable: 'off' });
  });

  /**
   * ⚠️ `TextInput` IS TESTED APART FROM THE FOUR ABOVE because its props are
   * their own closed list — `TextInputProps` does not extend `ViewProps`, so it
   * cannot ride the `it.each` and it did not get `dataSet` for free when the
   * others did. That gap was real and it cost something: work surfaces page 7's
   * Notes pane needed its title field found by attribute, and with no `dataSet`
   * the batch had to wrap the field in a marked `View` and query
   * `[data-note-title-field] input` — a second element and a second selector
   * standing in for a prop the other four already had.
   */
  it('forwards dataSet from TextInput, whose props are their own closed list', () => {
    render(<TextInput dataSet={{ noteTitle: '' }} testID="titled" />);

    expect(handed.TextInput.dataSet).toEqual({ noteTitle: '', pijuTextInput: '' });
  });

  it('keeps the shared TextInput marker without caller-specific data', () => {
    render(<TextInput testID="plain" />);

    expect(handed.TextInput.dataSet).toEqual({ pijuTextInput: '' });
  });
});
