/** Stable web adapter: existing callers keep putting the real link on `board.href`. */
import React from 'react';
import {
  BoardTile as SharedBoardTile,
  type BoardFace,
  type BoardTileShape as SharedBoardTileShape,
} from '@piju/ui/components/app/boards/BoardTile';

export type { BoardFace };
export interface BoardTileShape extends SharedBoardTileShape { href: string }
export interface BoardTileProps {
  board: BoardTileShape;
  icon: (glyph: string) => React.ReactNode;
  /** Present only when the caller wants a press instead of the real link — see `BoardsStrip`'s `onOpenBoard`. */
  onPress?: () => void;
  /** Drawn beside the name when `board.pinned` — see the shared `BoardTile`'s own prop. Absent on the web, unchanged. */
  pinnedIcon?: React.ReactNode;
  accessibilityLabel?: string;
  /** The day sheet's tile — see the shared `BoardTile`. */
  figureLabels?: { open: string; late: string; done: string };
  wide?: boolean;
  testID?: string;
}

export function BoardTile(props: BoardTileProps): React.ReactElement {
  const { onPress, ...rest } = props;

  return onPress === undefined ? <SharedBoardTile {...rest} href={props.board.href} /> : <SharedBoardTile {...rest} onPress={onPress} />;
}
