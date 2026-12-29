/**
 * A space's Font Awesome icon, drawn from its outline (`@piju/ui/generated/
 * space-icons`, written by `python3 scripts/build-space-icons.py`) because the
 * phone loads no icon font. A class the catalogue does not carry draws nothing,
 * so a caller falls back to its own glyph.
 */

import React from 'react';
import Svg, { Path } from 'react-native-svg';

import { spaceIcons } from '@piju/ui/generated/space-icons';

export const hasSpaceIcon = (glyph: string): boolean => glyph in spaceIcons;

export function SpaceIcon({ glyph, size, color }: { glyph: string; size: number; color: string }): React.ReactElement | null {
  const one = spaceIcons[glyph];
  if (!one) return null;
  const [, , width, height] = one.viewBox.split(' ').map(Number);

  return (
    <Svg accessible={false} width={(size * width) / height} height={size} viewBox={one.viewBox}>
      <Path fill={color} d={one.d} />
    </Svg>
  );
}
