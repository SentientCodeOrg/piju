/**
 * The `/system` search box: submits the typed text, not the prop it started
 * from — the same rule `TrashView`'s own search field is tested against —
 * and, separately, reports every keystroke through the optional `onDraft`
 * for a sibling control that cannot wait for Enter or Go.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SearchBar } from '../../components/system/SearchBar';

describe('the search field', () => {
  it('starts from defaultValue', () => {
    render(
      <SearchBar
        label="Search"
        defaultValue="marketing"
        placeholder="Search users"
        goLabel="Go"
        onSearch={vi.fn()}
      />
    );

    expect((screen.getByPlaceholderText('Search users') as HTMLInputElement).value).toBe('marketing');
  });

  it('submits the typed text on Enter, not the prop it started from', () => {
    const onSearch = vi.fn();

    render(<SearchBar label="Search" defaultValue="old term" placeholder="Search users" goLabel="Go" onSearch={onSearch} />);

    const field = screen.getByPlaceholderText('Search users');

    fireEvent.change(field, { target: { value: 'product' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSearch).toHaveBeenCalledWith('product');
  });

  it('submits through the Go button too', () => {
    const onSearch = vi.fn();

    render(<SearchBar label="Search" defaultValue="" placeholder="Search users" goLabel="Go" onSearch={onSearch} />);

    fireEvent.change(screen.getByPlaceholderText('Search users'), { target: { value: 'q3' } });
    fireEvent.click(screen.getByText('Go'));

    expect(onSearch).toHaveBeenCalledWith('q3');
  });

  it('draws the label', () => {
    render(<SearchBar label="Find a user" defaultValue="" placeholder="Search users" goLabel="Go" onSearch={vi.fn()} />);

    expect(screen.getByText('Find a user')).toBeTruthy();
  });

  it('reports every keystroke through onDraft, without submitting', () => {
    const onDraft = vi.fn();
    const onSearch = vi.fn();

    render(
      <SearchBar
        label="Search"
        defaultValue=""
        placeholder="Search users"
        goLabel="Go"
        onSearch={onSearch}
        onDraft={onDraft}
      />
    );

    const field = screen.getByPlaceholderText('Search users');

    fireEvent.change(field, { target: { value: 'be' } });
    fireEvent.change(field, { target: { value: 'beta' } });

    expect(onDraft).toHaveBeenNthCalledWith(1, 'be');
    expect(onDraft).toHaveBeenNthCalledWith(2, 'beta');
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('works with no onDraft at all', () => {
    render(<SearchBar label="Search" defaultValue="" placeholder="Search users" goLabel="Go" onSearch={vi.fn()} />);

    expect(() =>
      fireEvent.change(screen.getByPlaceholderText('Search users'), { target: { value: 'x' } })
    ).not.toThrow();
  });
});
