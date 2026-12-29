/**
 * Thin stand-ins for `@react-navigation/bottom-tabs/unstable` and
 * `@react-navigation/native-stack` (aliased in `vitest.config.ts`). The ROUTERS are real — `useNavigationBuilder`
 * over `TabRouter`/`StackRouter` — and only the native view is faked: a stack
 * draws every route with the ones below the top `hidden`, tabs draw each
 * visited tab (the rest are lazy) and a button per tab carrying its badge
 * and, for a bitmap icon, an `<img>` of it.
 *
 * ⚠️ A re-press of the focused tab pops its stack to the root here, which is
 * what the native host does (`specialEffects.repeatedTabSelection.popToRoot`).
 * That half is this fake's, not the app's — a device check, not evidence.
 */
import React, { useRef } from 'react';
import { createRequire } from 'node:module';
import {
  createNavigatorFactory, StackActions, StackRouter, TabRouter, useNavigationBuilder,
  type ParamListBase, type StackNavigationState, type TabNavigationState,
} from '@react-navigation/native';

// Metro turns `require('x.png')` into an asset id; here it is the file's path,
// so a test can check the bitmap is really there.
createRequire(import.meta.url).extensions['.png'] = (module, file) => { module.exports = file; };

type Icon = { type: 'image'; source: string } | { type: 'sfSymbol'; name: string };
type Props = Parameters<typeof useNavigationBuilder>[1] & { children: React.ReactNode };

function ThinStack(props: Props): React.ReactElement {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  const stack = state as StackNavigationState<ParamListBase>;

  return (
    <NavigationContent>
      {stack.routes.map((route, i) => (
        <div key={route.key} hidden={i !== stack.index} data-route={route.name}>
          {descriptors[route.key].render()}
        </div>
      ))}
    </NavigationContent>
  );
}

function ThinTabs(props: Props): React.ReactElement {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder(TabRouter, props);
  const tabs = state as TabNavigationState<ParamListBase>;
  const visited = useRef(new Set<string>());
  const focused = tabs.routes[tabs.index];

  visited.current.add(focused.key);

  return (
    <NavigationContent>
      {tabs.routes.map((route) => {
        const { options } = descriptors[route.key] as {
          options: { title?: string; tabBarBadge?: string | number; tabBarSelectionEnabled?: boolean; tabBarIcon?: Icon | ((state: { focused: boolean }) => Icon) };
        };
        const icon = typeof options.tabBarIcon === 'function' ? options.tabBarIcon({ focused: route.key === focused.key }) : options.tabBarIcon;

        return (
          <button
            key={route.key}
            data-testid={`tab-${route.name}`}
            onClick={() => {
              const nested = route.state;

              // The native host's order: `tabPress` fires, and a tab with selection off stays unselected.
              navigation.emit({ type: 'tabPress', target: route.key });
              if (options.tabBarSelectionEnabled === false) return;

              if (route.key === focused.key && nested?.key && (nested.index ?? 0) > 0) {
                navigation.dispatch({ ...StackActions.popToTop(), target: nested.key });
              } else {
                navigation.navigate(route.name);
              }
            }}
          >
            {icon?.type === 'image' ? <img data-testid={`icon-${route.name}`} src={icon.source} alt="" /> : null}
            {options.title}
            {options.tabBarBadge !== undefined ? <span data-testid={`badge-${route.name}`}>{options.tabBarBadge}</span> : null}
          </button>
        );
      })}
      {tabs.routes.filter((route) => visited.current.has(route.key)).map((route) => (
        <div key={route.key} hidden={route.key !== focused.key}>{descriptors[route.key].render()}</div>
      ))}
    </NavigationContent>
  );
}

export const createNativeStackNavigator = createNavigatorFactory(ThinStack);
export const createNativeBottomTabNavigator = createNavigatorFactory(ThinTabs);
