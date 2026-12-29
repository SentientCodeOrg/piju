/**
 * The routing half of home-screen quick actions: id → the one call it makes.
 * `setupQuickActions`'s wiring (setItems, initial, addListener) is exercised
 * against a mocked `expo-quick-actions`; `runQuickAction` itself needs none.
 */
import { describe, expect, it, vi } from 'vitest';

const setItems = vi.fn((_items: unknown) => Promise.resolve());
const addListener = vi.fn((_listener: (action: { id: string }) => void) => ({ remove: vi.fn() }));
let initial: { id: string } | undefined;

vi.mock('expo-quick-actions', () => ({
  get initial() { return initial; },
  setItems: (items: unknown) => setItems(items),
  addListener: (listener: (action: { id: string }) => void) => addListener(listener),
}));
const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('@piju/ui/tab-bar-labels', () => ({ tabBarLabels: () => ({ myTasks: 'My tasks' }) }));
vi.mock('@piju/ui/mine-labels', () => ({ mineLabels: () => ({ addTask: 'Add task' }) }));
vi.mock('@piju/ui/focus-labels', () => ({ focusLabels: () => ({ focus: 'Focus' }) }));
vi.mock('@piju/ui/generated/search', () => ({ searchChrome: { en: { labels: { search: 'Search' } } } }));

const { runQuickAction, setupQuickActions, quickActionItems } = await import('../quickActions');
const { onSearchFocusRequest } = await import('../searchFocus');

describe('runQuickAction', () => {
  it('routes add to openCapture', () => {
    const openCapture = vi.fn();
    const go = vi.fn();

    runQuickAction('add', { openCapture, go });

    expect(openCapture).toHaveBeenCalledTimes(1);
    expect(go).not.toHaveBeenCalled();
  });

  it.each([
    ['mine', 'mine'],
    ['search', 'search'],
    ['focus', 'focus'],
  ] as const)('routes %s to go(%s)', (id, dest) => {
    const openCapture = vi.fn();
    const go = vi.fn();

    runQuickAction(id, { openCapture, go });

    expect(go).toHaveBeenCalledWith(dest);
    expect(openCapture).not.toHaveBeenCalled();
  });

  it('ignores an id the app never registered', () => {
    const openCapture = vi.fn();
    const go = vi.fn();

    runQuickAction('bogus', { openCapture, go });

    expect(openCapture).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });
});

describe('quickActionItems', () => {
  it('lists Add task, My tasks, Search, Focus in that order', () => {
    expect(quickActionItems('en').map((a) => a.id)).toEqual(['add', 'mine', 'search', 'focus']);
    expect(quickActionItems('en').map((a) => a.title)).toEqual(['Add task', 'My tasks', 'Search', 'Focus']);
  });

  it('gives every Android item a drawable the plugin generates (none draws an empty grey circle)', async () => {
    const { readFileSync } = await import('node:fs');
    const app = JSON.parse(readFileSync(new URL('../../../app.json', import.meta.url), 'utf8'));
    const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-quick-actions');
    platform.OS = 'android';

    try {
      const icons = quickActionItems('en').map((a) => a.icon);
      expect(icons.every((icon) => typeof icon === 'string' && icon in plugin[1].androidIcons)).toBe(true);
    } finally {
      platform.OS = 'ios';
    }
  });
});

describe('setupQuickActions', () => {
  it('sets the items and runs a warm tap through the same routing', () => {
    initial = undefined;

    const openCapture = vi.fn();
    const go = vi.fn();
    const when = (fn: () => void) => fn();

    setupQuickActions({ locale: 'en', when, openCapture, go });

    expect(setItems).toHaveBeenCalled();

    const lastCall = addListener.mock.calls.at(-1);
    const tap = lastCall?.[0] as (a: { id: string }) => void;

    onSearchFocusRequest(() => {})(); // drain a request held from the routing table above
    const focus = vi.fn();
    const off = onSearchFocusRequest(focus);
    tap({ id: 'search' });
    expect(go).toHaveBeenCalledWith('search');
    expect(focus).toHaveBeenCalledTimes(1);
    off();
  });

  it('runs a cold-launch initial action through `when`, once', () => {
    initial = { id: 'mine' };

    const openCapture = vi.fn();
    const go = vi.fn();
    const when = (fn: () => void) => fn();

    setupQuickActions({ locale: 'en', when, openCapture, go });

    expect(go).toHaveBeenCalledWith('mine');
  });
});
