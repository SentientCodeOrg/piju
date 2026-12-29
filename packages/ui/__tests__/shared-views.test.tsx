import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppearanceThemeAccent } from '../components/settings/AppearanceView';
import { LabelChip } from '../components/app/LabelChip';
import { DateChip } from '../components/app/DateChip';
import { TokensProvider } from '../tokens';
import { accents, nativePalette, type AccentName } from '../palette';
import { appearanceLabels } from '../appearance-labels';

describe('shared views on the native palette', () => {
  it('renders only supported Appearance controls and sends theme/accent choices', () => {
    const change = vi.fn();
    const content = appearanceLabels('it', 'dark');
    render(<TokensProvider tokens={nativePalette('dark', 'indigo', 'android')}>
      <AppearanceThemeAccent values={{ theme: 'system', accent: 'indigo' }} {...content} onChange={change} />
    </TokensProvider>);
    fireEvent.click(screen.getByTestId('appearance-theme-choice-dark'));
    fireEvent.click(screen.getByTestId('appearance-accent-choice-teal'));
    expect(change.mock.calls).toEqual([['theme', 'dark'], ['accent', 'teal']]);
    expect(screen.queryByTestId('appearance-density')).toBeNull();
    expect(screen.queryByTestId('appearance-save')).toBeNull();
    expect(screen.queryByTestId('appearance-reduce-motion')).toBeNull();
    expect(content.labels.themeHeading).not.toBe(appearanceLabels('en', 'dark').labels.themeHeading);
    expect(content.accents.find(one => one.value === 'teal')?.hex).toBe(accents.teal.dark.accent);
  });

  it('draws label and overdue date chips with the same supplied palette', () => {
    const tokens = nativePalette('dark', 'teal', 'android');
    render(<TokensProvider tokens={tokens}>
      <LabelChip label={{ id: 1, name: 'Shipping', color: null }} testID="label" />
      <DateChip chip={{ text: 'Yesterday', title: '18 September', tone: 'overdue' }} testID="date" />
    </TokensProvider>);
    expect(screen.getByText('Shipping').style.fontFamily).toBe('sans-serif');
    expect(screen.getByText('Yesterday').style.fontFamily).toBe('sans-serif');
    expect(screen.getByTestId('date').style.backgroundColor).not.toBe(screen.getByTestId('label').style.backgroundColor);
  });

  it('converts every native palette without leaving CSS variables, font stacks or color-mix', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const accent of Object.keys(accents) as AccentName[]) {
        for (const platform of ['ios', 'android']) {
          const tokens = nativePalette(theme, accent, platform);
          expect(JSON.stringify(tokens)).not.toMatch(/var\(|color-mix\(|NaN/);
          expect(tokens['font-sans']).not.toContain(',');
          expect(tokens.accent).toBe(accents[accent][theme].accent);
          expect(tokens['shadow-sm']).toContain('rgba(');
        }
      }
    }
    expect(appearanceLabels('unknown', 'light').title).toBe('appearance');
  });
});
