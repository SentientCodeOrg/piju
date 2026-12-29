import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { BoardTile, type BoardTileShape } from '../components/app/boards/BoardTile';

function board(overrides: Partial<BoardTileShape> = {}): BoardTileShape {
  return {
    id: 7,
    name: 'Launch plan',
    face: { kind: 'emoji', class: 'board', emoji: '🚀', url: null },
    accent: '#336699',
    openText: '4 open',
    lateText: null,
    ...overrides,
  };
}

describe('BoardTile', () => {
  it('uses a host callback when rendered as an app row', () => {
    const onPress = vi.fn();

    render(<BoardTile board={board()} icon={() => null} onPress={onPress} testID="board" wide />);
    fireEvent.click(screen.getByTestId('board'));

    expect(onPress).toHaveBeenCalledOnce();
  });

  it('uses the host accessible name on the press control', () => {
    render(<BoardTile board={board()} icon={() => null} onPress={() => {}} accessibilityLabel="Open board: Launch plan — Studio" />);
    expect(screen.getByRole('button', { name: 'Open board: Launch plan — Studio' })).toBeTruthy();
  });

  it('shows the host pin glyph only for a pinned board', () => {
    const { rerender } = render(
      <BoardTile board={board()} icon={() => null} pinnedIcon={<span>pinned</span>} onPress={() => {}} />
    );

    expect(screen.queryByText('pinned')).toBeNull();
    rerender(
      <BoardTile board={board({ pinned: true })} icon={() => null} pinnedIcon={<span>pinned</span>} onPress={() => {}} />
    );
    expect(screen.getByText('pinned')).toBeTruthy();
  });
});
