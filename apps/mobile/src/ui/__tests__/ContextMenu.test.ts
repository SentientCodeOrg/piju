import { expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui'), Platform: { OS: 'ios' } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../parts', () => ({ Chip: () => null }));
vi.mock('../surface', () => ({ Chrome: () => null }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, shadow: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
}));

import { pointOf } from '../sheets/ContextMenu';

const press = (nativeEvent: object) => ({ nativeEvent }) as never;

it('says where a finger landed', () => {
  expect(pointOf(press({ pageX: 120, pageY: 300 }))).toEqual({ x: 120, y: 300 });
});

// ⚠️ A screen reader's long-press carries no point, so its caller opens the sheet.
it('says nothing for a press with no point, rather than the corner', () => {
  expect(pointOf()).toBeUndefined();
  expect(pointOf(press({}))).toBeUndefined();
  expect(pointOf(press({ pageX: 0, pageY: 0 }))).toBeUndefined();
});
