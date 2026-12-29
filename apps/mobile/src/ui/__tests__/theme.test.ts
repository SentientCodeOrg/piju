// @vitest-environment jsdom
/**
 * `applyPalette`'s contrast argument (Phase A, appearance parity row 7): the
 * early-return must compare it like scheme/accent, and `colour` must actually
 * switch to `lightContrast`/`darkContrast` tokens — not merely accept the
 * argument, which is what `nativePalette`'s own docblock used to say before
 * this shipped.
 */
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)) }));

import {
  activeBlack, activeContrast, activeDensity, applyPalette, colour, densityFactor, text, textFactor, themed,
} from '../theme';
import { darkBlack, lightContrast } from '@piju/ui/palette';

afterEach(() => {
  // Reset to the module's own defaults so tests do not leak into each other.
  applyPalette('light', 'indigo', 'light', 'standard', 'comfortable', 'default', false, false);
});

it('switches to the contrast tokens when the effective contrast is high', () => {
  applyPalette('light', 'indigo', 'light', 'high');

  expect(activeContrast()).toBe('high');
  expect(colour.muted).toBe(lightContrast.muted);
});

it('returns to the ordinary tokens once contrast drops back to standard', () => {
  applyPalette('light', 'indigo', 'light', 'high');
  applyPalette('light', 'indigo', 'light', 'standard');

  expect(activeContrast()).toBe('standard');
  expect(colour.muted).not.toBe(lightContrast.muted);
});

// ⚠️ THE EARLY RETURN MUST SEE CONTRAST TOO — before this, a theme/accent
// unchanged call with only contrast flipped would return early and never repaint.
it('repaints on contrast alone, scheme and accent unchanged', () => {
  applyPalette('light', 'indigo', 'light', 'standard');
  applyPalette('light', 'indigo', 'light', 'high');

  expect(colour.muted).toBe(lightContrast.muted);
});

// Row 7, adversarial review finding 6: a new density rebuilds densityFactor()
// and every themed() stylesheet that reads it — no mock of `themed` here, so
// this exercises the real `StyleSheet.create`/version-bump rebuild.
it('rebuilds densityFactor() and a themed() style on a density change alone', () => {
  applyPalette('light', 'indigo', 'light', 'standard', 'comfortable');
  const styles = themed(() => ({ row: { paddingVertical: 12 * densityFactor() } }));

  expect(styles.row.paddingVertical).toBe(12);

  applyPalette('light', 'indigo', 'light', 'standard', 'compact');

  expect(activeDensity()).toBe('compact');
  expect(styles.row.paddingVertical).toBe(12 * densityFactor());
  expect(styles.row.paddingVertical).not.toBe(12);
});

// Same rule, text size — `text.*` itself, AND a hand-built themed() style
// that reads `textFactor()` outside it (`MorePopover.tsx`'s own shape).
it('rebuilds text.* and a themed() style on a text-size change alone', () => {
  applyPalette('light', 'indigo', 'light', 'standard', 'comfortable', 'default');
  const beforeBody = text.body.fontSize;
  const styles = themed(() => ({ label: { fontSize: 12 * textFactor() } }));

  expect(styles.label.fontSize).toBe(12);

  applyPalette('light', 'indigo', 'light', 'standard', 'comfortable', 'large');

  expect(text.body.fontSize).toBe(beforeBody * 1.125);
  expect(styles.label.fontSize).toBe(12 * 1.125);
});

// Pure black (OLED): the dark-black grounds, reused from `@piju/ui/palette`
// rather than duplicated here — never applied outside dark.
it('merges the dark-black grounds only when dark and pure black are both in force', () => {
  applyPalette('dark', 'indigo', 'dark', 'standard', 'comfortable', 'default', false, true);

  expect(activeBlack()).toBe(true);
  expect(colour.paper).toBe(darkBlack.paper);
  expect(colour.surface).toBe(darkBlack.surface);
});

it('leaves light alone even when pure black is stored true', () => {
  applyPalette('light', 'indigo', 'light', 'standard', 'comfortable', 'default', false, true);

  expect(colour.paper).not.toBe(darkBlack.paper);
});

// ⚠️ THE EARLY RETURN MUST SEE BLACK TOO, `activeContrast`'s own reason above.
it('repaints on pure black alone, scheme and accent unchanged', () => {
  applyPalette('dark', 'indigo', 'dark', 'standard', 'comfortable', 'default', false, false);
  applyPalette('dark', 'indigo', 'dark', 'standard', 'comfortable', 'default', false, true);

  expect(colour.paper).toBe(darkBlack.paper);
});

// P9: the display face is for the sign-in family alone; title and heading are sans, as on the web.
it('draws title and heading in the sans face and keeps the serif for display', () => {
  expect(text.title.fontFamily).not.toBe(text.display.fontFamily);
  expect(text.heading.fontFamily).not.toBe(text.display.fontFamily);
  expect(text.title.fontWeight).toBe('700');
  expect(text.heading.fontWeight).toBe('600');
  expect(text.display.fontSize).toBe(text.title.fontSize);
});
