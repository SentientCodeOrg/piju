import { afterEach, expect, it } from 'vitest';
import { menuLabels, setMenuUpdateVersion } from '../menuLabels';
import { applyLocale } from '../../locale';
import '../../../../../resources/js/lang/en.js';

afterEach(() => { setMenuUpdateVersion(null); });

it('reads "Update to PiJu X…" while a version is available, the normal label otherwise, and a locale change keeps it', async () => {
  expect(menuLabels()['piju-check-updates']).toBe('Check for Updates…');
  expect(setMenuUpdateVersion('2.0.0')).toBe(true);
  expect(setMenuUpdateVersion('2.0.0')).toBe(false);
  expect(menuLabels()['piju-check-updates']).toBe('Update to PiJu 2.0.0…');
  await applyLocale('it', { mirror: false });
  try {
    expect(menuLabels()['piju-check-updates']).toBe('Aggiorna a PiJu 2.0.0…');
    setMenuUpdateVersion(null);
    expect(menuLabels()['piju-check-updates']).toBe('Controlla aggiornamenti…');
  } finally { await applyLocale('en', { mirror: false }); }
});
