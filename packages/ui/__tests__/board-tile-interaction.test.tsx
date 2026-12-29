import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
  os: 'ios',
  props: {} as Record<string, any>,
}));

// Exercise the shared tile's real style callback with the state provided by
// each renderer; native adapter state forwarding has its own contract tests.
vi.mock('../index', async () => {
  const React = await import('react');
  const component = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    Platform: { get OS() { return host.os; } },
    StyleSheet: { create: (styles: unknown) => styles },
    Pressable: (props: Record<string, any>) => {
      host.props = props;
      return <div>{props.children}</div>;
    },
    View: component,
    Text: component,
    Image: () => null,
  };
});
vi.mock('../tokens', () => ({
  useTokens: () => ({ surface: '#ffffff', 'surface-2': '#eeeeee', line: '#cccccc', 'line-strong': '#999999' }),
}));

import { BoardTile } from '../components/app/boards/BoardTile';

const board = {
  id: 7, name: 'Launch plan',
  face: { kind: 'emoji' as const, class: 'board', emoji: '🚀', url: null },
  accent: null, openText: '4 open', lateText: null,
};
const style = (pressed: boolean, hovered = false) => Object.assign(
  {}, ...host.props.style({ pressed, hovered, focused: false }).filter(Boolean),
);

describe('BoardTile renderer feedback', () => {
  it.each(['ios', 'android'])('highlights a held %s tile and restores it on release', (os) => {
    host.os = os;
    const onPress = vi.fn(), onLongPress = vi.fn();
    render(<BoardTile board={board} icon={() => null} onPress={onPress} onLongPress={onLongPress} delayLongPress={600} wide />);
    expect(style(false).backgroundColor).toBe('#ffffff');
    expect(style(true).backgroundColor).toBe('#eeeeee');
    expect(style(false).backgroundColor).toBe('#ffffff');
    expect(style(true).width).toBe('100%');
    expect(host.props.onPress).toBe(onPress);
    expect(host.props.onLongPress).toBe(onLongPress);
    expect(host.props.delayLongPress).toBe(600);
  });

  it('keeps browser hover elevation and does not add a native pressed background', () => {
    host.os = 'web';
    render(<BoardTile board={board} icon={() => null} href="/spaces/7-launch-plan" />);
    expect(style(true).backgroundColor).toBe('#ffffff');
    expect(style(false, true)).toMatchObject({ transform: [{ translateY: -1 }], borderColor: '#999999', shadowOpacity: 0.22 });
    expect(style(true, true).backgroundColor).toBe('#ffffff');
    expect(style(false).transform).toBeUndefined();
    expect(host.props.href).toBe('/spaces/7-launch-plan');
    expect(host.props.onPress).toBeUndefined();
  });
});
