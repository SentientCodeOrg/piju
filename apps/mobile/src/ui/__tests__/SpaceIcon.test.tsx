// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native-svg', () => ({
  default: ({ children, ...rest }: { children: React.ReactNode }) => <svg data-testid="icon" {...rest}>{children}</svg>,
  Path: (props: object) => <path {...props} />,
}));

import { spaceIcons } from '@piju/ui/generated/space-icons';
import { SpaceIcon } from '../SpaceIcon';

afterEach(cleanup);

it('has an outline for every class in SpaceIcons.php (rerun scripts/build-space-icons.py when this fails)', () => {
  const php = readFileSync(resolve(process.cwd(), '../../app/Services/SpaceIcons.php'), 'utf8');
  const classes = [...php.matchAll(/=> '(fas fa-[a-z0-9-]+)'/g)].map((m) => m[1]);

  expect(classes.length).toBeGreaterThan(60);
  expect(classes.filter((one) => !spaceIcons[one]?.d)).toEqual([]);
});

it('draws a path for a known class, in the colour and height asked', () => {
  const { container } = render(<SpaceIcon glyph="fas fa-inbox" size={20} color="#123456" />);

  expect(container.querySelector('path')?.getAttribute('d')).toBe(spaceIcons['fas fa-inbox'].d);
  expect(container.querySelector('path')?.getAttribute('fill')).toBe('#123456');
  expect(container.querySelector('svg')?.getAttribute('height')).toBe('20');
});

it('draws nothing for an unknown class', () => {
  const { container } = render(<SpaceIcon glyph="fas fa-nope" size={20} color="#000" />);

  expect(container.innerHTML).toBe('');
});
