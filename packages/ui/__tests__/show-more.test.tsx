import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ShowMore } from '../components/app/home/ShowMore';

describe('ShowMore', () => {
  it('draws the finished sentence and fires onPress once', () => {
    const onPress = vi.fn();

    render(<ShowMore showMore={{ text: 'Show 2 more', from: 3 }} onPress={onPress} />);

    fireEvent.click(screen.getByText('Show 2 more'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
