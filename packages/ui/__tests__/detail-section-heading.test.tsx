import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DetailSectionHeading } from '../components/app/task/DetailSectionHeading';
it('renders a static caption without an inert toggle or a zero count', () => {
  render(<DetailSectionHeading label="Subtasks" count="" />);
  expect(screen.getByRole('heading', { name: 'Subtasks' })).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('0')).toBeNull();
});
it('retains fold accessibility, count and caller-owned toggle behavior', () => {
  const toggle = vi.fn();
  const view = render(<DetailSectionHeading label="Subtasks" count="2/3" open={false} onToggle={toggle} testID="children" />);
  const button = screen.getByRole('button', { name: 'Subtasks, 2/3' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-controls')).toBe('children-body');
  fireEvent.click(button); expect(toggle).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('2/3')); expect(toggle).toHaveBeenCalledTimes(2);
  view.rerender(<DetailSectionHeading label="Subtasks" count="2/3" open onToggle={toggle} testID="children" />);
  expect(screen.getByText('2/3')).toBeTruthy();
  expect(button.getAttribute('aria-expanded')).toBe('true');
});
