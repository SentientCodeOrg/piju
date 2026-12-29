import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SearchMetadataRow } from '../components/app/search/SearchMetadataRow';
import { TokensProvider } from '../tokens';
import { nativePalette } from '../palette';

it('exposes the result context and activates only the host callback', () => {
  const open = vi.fn();
  render(<SearchMetadataRow title="Launch brief.pdf" detail="12 kB" hint="Open task: Review launch" onPress={open} testID="result" />);
  const result = screen.getByRole('button', { name: 'Launch brief.pdf. 12 kB. Open task: Review launch' });
  expect(result.getAttribute('href')).toBeNull();
  fireEvent.click(result);
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(screen.getByText('Open task: Review launch')).toBeTruthy();
});

it('uses supplied dark tokens and keeps a full title with optional context absent', () => {
  const tokens = nativePalette('dark', 'teal', 'ios');
  const title = 'A lengthy note title that still identifies the right document on a narrow screen';
  render(<TokensProvider tokens={tokens}><SearchMetadataRow title={title} detail={null} hint={null} onPress={() => {}} testID="result" /></TokensProvider>);
  expect(screen.getByRole('button', { name: title })).toBeTruthy();
  expect(screen.getByText(title).textContent).toBe(title);
  expect(screen.queryByTestId('result-detail')).toBeNull();
  expect(screen.queryByTestId('result-hint')).toBeNull();
  // Token propagation is required on native too; the container supplies the palette.
  const colorProbe = document.createElement('span');
  colorProbe.style.color = tokens.ink;
  expect(getComputedStyle(screen.getByText(title)).color).toBe(colorProbe.style.color);
});
