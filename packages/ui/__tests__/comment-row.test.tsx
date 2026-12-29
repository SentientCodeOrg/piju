import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CommentRow } from '../components/app/task/CommentRow';
import { Text, Pressable } from '../index';

it('keeps host badges and interactive body controls while forwarding row hover', () => {
  const enter = vi.fn(), leave = vi.fn(), edit = vi.fn();
  render(<CommentRow author="Ada Lovelace" avatar={<Text>AL</Text>} whenLabel="Today 09:00" badges={<Text>Pinned</Text>} testID="row" onPointerEnter={enter} onPointerLeave={leave}>
    <Pressable role="button" onPress={edit}><Text>Edit</Text></Pressable>
  </CommentRow>);
  expect(screen.getByText('Pinned')).toBeTruthy();
  expect(screen.getByText('Today 09:00')).toBeTruthy();
  fireEvent.pointerEnter(screen.getByTestId('row'));
  fireEvent.pointerLeave(screen.getByTestId('row'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(enter).toHaveBeenCalledOnce(); expect(leave).toHaveBeenCalledOnce(); expect(edit).toHaveBeenCalledOnce();
});

it('replaces an unconfirmed time with status and reveals the server time once sent', () => {
  const props = { author: 'Somebody', avatar: <Text>?</Text>, whenLabel: 'Today 09:00', children: <Text>Reply</Text> };
  const view = render(<CommentRow {...props} status={<Text>Sending</Text>} />);
  expect(screen.queryByText('Today 09:00')).toBeNull();
  view.rerender(<CommentRow {...props} />);
  expect(screen.queryByText('Sending')).toBeNull();
  expect(screen.getByText('Today 09:00')).toBeTruthy();
});

it('draws a personal row with a 3px gold edge on its logical start, an ordinary one without', () => {
  const props = { author: 'Somebody', avatar: <Text>?</Text>, whenLabel: 'Today 09:00', children: <Text>Reply</Text> };
  const view = render(<CommentRow {...props} personal testID="row" />);
  // RNW resolves the logical start to the left edge in LTR (and the right one in RTL).
  const row = () => screen.getByTestId('row');
  expect(row().style.borderLeftWidth).toBe('3px');
  expect(row().style.borderLeftColor).toBe('rgb(183, 121, 31)');
  view.rerender(<CommentRow {...props} testID="row" />);
  expect(row().style.borderLeftWidth).toBe('');
});
