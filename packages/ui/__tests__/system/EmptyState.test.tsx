import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { EmptyState } from '../../components/system/EmptyState';

describe('EmptyState', () => {
  it('draws the icon and the sentence, and no button without an action', () => {
    render(<EmptyState icon={<i data-testid="glyph" />} text="Nothing here yet" testID="empty" />);

    expect(screen.getByTestId('glyph')).toBeTruthy();
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
    expect(screen.queryByTestId('empty-action')).toBeNull();
  });

  it('presses its one action', () => {
    const onPress = vi.fn();
    render(<EmptyState text="Nothing matches these filters" action={{ label: 'Clear filters', onPress }} testID="empty" />);

    fireEvent.click(screen.getByText('Clear filters'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
