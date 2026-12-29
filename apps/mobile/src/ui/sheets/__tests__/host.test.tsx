// @vitest-environment jsdom
/**
 * `useSheet`/`useSheetRoute` (D23): a ticket is all a route's params ever
 * carry, and the props behind it — callbacks included — live in the module
 * map these two halves share. Exercised over the thin navigators
 * (`../../__tests__/navigators.tsx`, aliased in `vitest.config.ts`) so the
 * router doing the popping is real.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

// react-native-web under @piju/ui: `@react-navigation/native` reads Linking, BackHandler and I18nManager.
vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...(await import('@piju/ui')) }));

import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { _sheetRegistrySize, nav, useControlledSheet, useSheet, useSheetRoute } from '../host';

afterEach(() => cleanup());

interface Props { label: string; onPick: (value: string) => void; onClose: () => void }

const Stack = createNativeStackNavigator();
const spied = {
  onPick: vi.fn<(value: string) => void>(),
  onClose: vi.fn<() => void>(),
};

/** The `settle` of every route drawn, by label — to call one after its removal. */
const settles: Record<string, (then?: () => void) => void> = {};
/** A save in flight, resolved by the test. */
let release: () => void = () => {};

function SheetRoute(): React.ReactElement | null {
  const { props, settle, hold } = useSheetRoute<Props & { count?: number; onBump?: () => void }>();

  if (!props) return null;
  settles[props.label] = settle;

  return (
    <>
      <span data-testid="label">{props.label}</span>
      {props.count !== undefined ? <span data-testid="count">{props.count}</span> : null}
      <button onClick={() => settle(() => props.onPick(props.label))}>choose {props.label}</button>
      <button onClick={() => props.onBump?.()}>bump</button>
      {/* When's shape: the save is held, then the body closes. */}
      <button onClick={() => void hold(() => new Promise<void>((done) => { release = done; })).then(() => settle(props.onClose))}>save</button>
    </>
  );
}

function Home({ label }: { label: string }): React.ReactElement {
  const open = useSheet<Props>('sheet');

  return <button onClick={() => open({ label, onPick: spied.onPick, onClose: spied.onClose })}>open {label}</button>;
}

function Controlled(): React.ReactElement {
  const [count, setCount] = React.useState(0);
  const open = useControlledSheet<Props & { count: number; onBump: () => void }>('sheet', {
    label: 'live', count, onBump: () => setCount((was) => was + 1), onPick: spied.onPick, onClose: spied.onClose,
  });

  return <button onClick={open}>open live</button>;
}

function Root({ label = 'hi' }: { label?: string } = {}): React.ReactElement {
  return (
    <NavigationContainer ref={nav}>
      <Stack.Navigator>
        <Stack.Screen name="home">{() => <><Home label={label} /><Home label="second" /><Controlled /></>}</Stack.Screen>
        <Stack.Screen name="sheet" component={SheetRoute} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

afterEach(() => { spied.onPick.mockClear(); spied.onClose.mockClear(); });

it('open registers the ticket, choosing fires the callback once and pops the route', async () => {
  const before = _sheetRegistrySize();

  render(<Root label="pick one" />);
  await act(async () => { fireEvent.click(screen.getByText('open pick one')); });

  expect(screen.getByTestId('label').textContent).toBe('pick one');
  expect(_sheetRegistrySize()).toBe(before + 1);

  await act(async () => { fireEvent.click(screen.getByText('choose pick one')); });

  expect(spied.onPick).toHaveBeenCalledExactlyOnceWith('pick one');
  expect(spied.onClose).not.toHaveBeenCalled();
  expect(screen.queryByTestId('label')).toBeNull();
  // The ticket is gone after remove.
  expect(_sheetRegistrySize()).toBe(before);
});

it('back without a choice fires onClose, and the ticket is gone after remove', async () => {
  const before = _sheetRegistrySize();

  render(<Root />);
  await act(async () => { fireEvent.click(screen.getByText('open hi')); });
  expect(_sheetRegistrySize()).toBe(before + 1);

  // A native swipe/back never calls the wrapped `onClose` — it just pops.
  await act(async () => { nav.goBack(); });

  expect(spied.onClose).toHaveBeenCalledOnce();
  expect(spied.onPick).not.toHaveBeenCalled();
  expect(screen.queryByTestId('label')).toBeNull();
  expect(_sheetRegistrySize()).toBe(before);
});

const routes = () => nav.getRootState()?.routes.map((one) => one.name);

it('settles only its own route in a chain: B stays up, A is gone', async () => {
  render(<Root />);
  await act(async () => { fireEvent.click(screen.getByText('open hi')); });
  await act(async () => { fireEvent.click(screen.getByText('open second')); });
  expect(routes()).toEqual(['home', 'sheet', 'sheet']);

  await act(async () => { fireEvent.click(screen.getByText('choose hi')); });

  expect(spied.onPick).toHaveBeenCalledExactlyOnceWith('hi');
  expect(routes()).toEqual(['home', 'sheet']);
  expect(screen.getByTestId('label').textContent).toBe('second');
});

it('pushes one route per open, and ignores a double tap', async () => {
  render(<Root />);
  await act(async () => {
    fireEvent.click(screen.getByText('open hi'));
    fireEvent.click(screen.getByText('open hi'));
  });

  expect(routes()).toEqual(['home', 'sheet']);
});

it('makes settle a no-op once the route is gone', async () => {
  render(<Root />);
  await act(async () => { fireEvent.click(screen.getByText('open hi')); });
  await act(async () => { nav.goBack(); });
  expect(spied.onClose).toHaveBeenCalledOnce();

  const then = vi.fn();
  await act(async () => { settles.hi(then); });

  expect(then).not.toHaveBeenCalled();
  expect(spied.onClose).toHaveBeenCalledOnce();
  expect(routes()).toEqual(['home']);
});

it('refuses back while a save is held, then closes once when it lands', async () => {
  render(<Root />);
  await act(async () => { fireEvent.click(screen.getByText('open hi')); });
  await act(async () => { fireEvent.click(screen.getByText('save')); });
  await act(async () => { nav.goBack(); });

  expect(routes()).toEqual(['home', 'sheet']);
  expect(spied.onClose).not.toHaveBeenCalled();

  await act(async () => { release(); });

  expect(spied.onClose).toHaveBeenCalledOnce();
  expect(routes()).toEqual(['home']);
});

it('drops the ticket of a route removed before it ever mounted', async () => {
  const before = _sheetRegistrySize();

  render(<Root />);
  await act(async () => {
    fireEvent.click(screen.getByText('open hi'));
    nav.goBack();
  });

  expect(routes()).toEqual(['home']);
  expect(_sheetRegistrySize()).toBe(before);
});

it('registers nothing and pushes nothing when the container is not ready', async () => {
  const before = _sheetRegistrySize();

  render(<Home label="loose" />);
  await act(async () => { fireEvent.click(screen.getByText('open loose')); });

  expect(nav.isReady()).toBe(false);
  expect(_sheetRegistrySize()).toBe(before);
});

it('keeps a controlled route live: the opener’s next render redraws it', async () => {
  render(<Root />);
  await act(async () => { fireEvent.click(screen.getByText('open live')); });
  expect(screen.getByTestId('count').textContent).toBe('0');

  await act(async () => { fireEvent.click(screen.getByText('bump')); });
  await act(async () => { fireEvent.click(screen.getByText('bump')); });

  expect(screen.getByTestId('count').textContent).toBe('2');
});
