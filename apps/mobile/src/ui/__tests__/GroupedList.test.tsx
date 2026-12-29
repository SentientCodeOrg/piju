// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ native: true, holdGroups: [] as unknown[] }));

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')), Animated: { View: ({ children }: { children: React.ReactNode }) => <div>{children}</div> } }));
vi.mock('../../../modules/drag-menu', () => ({ get DragMenuRow() { return held.native ? () => null : null; } }));
// The native long-press menu, kept: what it was handed.
vi.mock('../MoreMenu', () => ({ HoldMenu: ({ groups, children }: { groups: unknown[]; children: React.ReactNode }) => { held.holdGroups = groups; return <>{children}</>; } }));
vi.mock('../dragReorder', () => ({ DropArea: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../parts', () => ({ SectionHeading: ({ label }: { label: string }) => <span>{label}</span> }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../theme', () => ({ colour: {}, space: {}, themed: (factory: () => unknown) => factory() }));

import { GroupedList } from '../GroupedList';

afterEach(() => { cleanup(); held.native = true; held.holdGroups = []; });

const group = { key: 'section:7:3', label: 'Doing', cards: [] };
const draw = (over: Partial<React.ComponentProps<typeof GroupedList>> = {}) => render(
  <GroupedList
    view={{ groups: [group], sections: [], fields: [] } as never}
    groupBy="section"
    locale="en"
    drag={{ zone: {}, arrange: () => [], head: () => ({}), row: () => ({}) } as never}
    pool={[] as never}
    collapsed={() => false}
    onToggle={() => {}}
    testIDPrefix="t"
    row={() => <></>}
    {...over}
  />,
);
const menu = [{ key: 'section', items: [{ key: 'rename', label: 'Rename', onPress: () => {} }] }];

// iOS: the heading's long-press is the system's own menu.
it('hands a heading its native menu', () => {
  const onHold = vi.fn();
  draw({ onHold, holdGroups: () => menu });

  expect(held.holdGroups).toEqual(menu);
});

it('keeps the JS long press where there is no native menu', () => {
  held.native = false;
  draw({ onHold: vi.fn(), holdGroups: () => menu });

  expect(held.holdGroups).toEqual([]);
});
