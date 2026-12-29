import { fireEvent, screen } from '@testing-library/react';

const ITEM = /-(share|rename|delete|subfolder|move|download)$/;

/** The folder heading's ⋯ menu row, opening the menu first if it is shut; null when no such row is drawn. */
export function menuItem(testId: string): HTMLElement | null {
  const prefix = testId.replace(ITEM, '');

  if (screen.queryByTestId(`${prefix}-actions-menu`) === null) {
    const button = screen.queryByTestId(`${prefix}-actions`);
    if (button !== null) fireEvent.click(button);
  }

  return screen.queryByTestId(testId);
}

/** Press a row of the ⋯ menu. */
export function pressItem(testId: string): void {
  const row = menuItem(testId);
  if (row === null) throw new Error(`no menu row ${testId}`);
  fireEvent.click(row);
}
