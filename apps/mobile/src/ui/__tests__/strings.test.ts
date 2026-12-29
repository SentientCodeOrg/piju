import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { nativeStrings } from '@piju/ui/generated/native';
import { deviceLocale, setNativeLocale, strings, themeName, lateLine, languageName, SHIPPED_LANGUAGES } from '../strings';

afterEach(() => setNativeLocale('en'));

it('matches regional tags only when a native catalog exists', () => {
  const catalogs = nativeStrings as Record<string, typeof nativeStrings.en>;
  const additions = ['lb', 'ca', 'gl', 'oc-provenc', 'nap', 'scn', 'sc'];
  const previous = Object.fromEntries(additions.map(tag => [tag, catalogs[tag]]));
  try {
    for (const tag of additions) catalogs[tag] = nativeStrings.en;
    for (const [tag, locale] of [['lb-LU', 'lb'], ['ca-ES', 'ca'], ['gl-ES', 'gl'], ['nap-IT', 'nap'], ['scn-IT', 'scn'], ['sc-IT', 'sc'], ['oc-provenc', 'oc-provenc'], ['OC-PROVENC-GRCLASS', 'oc-provenc']]) {
      expect(deviceLocale(tag)).toBe(locale);
      expect(languageName(locale)).not.toBe(locale);
    }
    expect(deviceLocale('oc')).toBe('en');
    expect(deviceLocale('oc-provenc-grmistr')).toBe('en');
    expect(deviceLocale('nap/../en')).toBe('en');
  } finally {
    for (const tag of additions) {
      if (previous[tag]) catalogs[tag] = previous[tag];
      else delete catalogs[tag];
    }
  }
});

it.each([
  ['fr', 'Enregistrer', 'Annuler'],
  ['de', 'Speichern', 'Abbrechen'],
  ['pl', 'Zapisz', 'Anuluj'],
  ['ro', 'Salvează', 'Anulează'],
  ['nl', 'Opslaan', 'Annuleren'],
  ['da', 'Gem', 'Annuller'],
  ['el', 'Αποθήκευση', 'Ακύρωση'],
  ['bg', 'Запази', 'Отказ'],
  ['sv', 'Spara', 'Avbryt'],
  ['nb', 'Lagre', 'Avbryt'],
  ['fi', 'Tallenna', 'Peruuta'],
  ['cs', 'Uložit', 'Zrušit'],
  ['sk', 'Uložiť', 'Zrušiť'],
  ['hu', 'Mentés', 'Mégse'],
  ['uk', 'Зберегти', 'Скасувати'],
  ['tr', 'Kaydet', 'İptal'],
  ['id', 'Simpan', 'Batal'],
  ['ja', '保存', 'キャンセル'],
  ['ko', '저장', '취소'],
  ['zh-Hans', '保存', '取消'],
  ['pt-BR', 'Salvar', 'Cancelar'],
  ['pt-PT', 'Guardar', 'Cancelar'],

])('updates existing native words and interpolated messages in %s', (locale, save, cancel) => {
  setNativeLocale(locale);
  expect(strings.save).toBe(save);
  expect(strings.cancel).toBe(cancel);
  expect(strings.signInTitle).not.toBe(nativeStrings.en.signInTitle);
  expect(strings.confirmationBody('reader@example.test')).toContain('reader@example.test');
  expect(strings.confirmationBody('')).not.toContain(':email');
  expect(strings.uploading('report.pdf')).toContain('report.pdf');
  expect(strings.openParentTask('Plan')).toContain('Plan');
  expect(strings.openParentTask('$& :name')).toContain('$& :name');
  expect(strings.uploading('$&.pdf')).toContain('$&.pdf');
  expect(themeName('system')).not.toBe('Follow the phone');
  expect(strings.sorts.when).not.toBe('Due date');
  setNativeLocale('en');
  expect(strings.save).toBe('Save');
});

it('makes unsupported native languages visible as keys', () => {
  setNativeLocale('xx');
  expect(strings.save).toBe('save');
});

it('uses a supported device language before sign-in', () => {
  expect(deviceLocale('fr-CA')).toBe('fr');
  expect(deviceLocale('de-CH')).toBe('de');
  expect(deviceLocale(null)).toBe('en');
  expect(deviceLocale('xx')).toBe('en');
});

it.each(['pl', 'ro', 'cs', 'sk', 'uk'])('keeps overdue counts grammatical in %s', (locale) => {
  setNativeLocale(locale);
  for (const count of [1, 2, 5, 21, 22]) expect(lateLine(count)).toBe(`${strings.lateMany}: ${count}`);
});

it.each([
  ['pt-Latn-BR', 'pt-BR'], ['pt-BR', 'pt-BR'], ['pt_BR', 'pt-BR'], ['pt-PT', 'pt-PT'], ['pt', 'pt-PT'],
  ['zh-Hans-CN', 'zh-Hans'], ['zh-CN', 'zh-Hans'], ['zh-SG', 'zh-Hans'],
  ['zh', 'zh-Hans'], ['zh-Hant', 'en'], ['zh-Hant-CN', 'en'], ['zh-TW', 'en'],
  ['no-NO', 'nb'], ['nb-NO', 'nb'], ['ja-JP', 'ja'], ['ko-KR', 'ko'],
])('matches device language %s to %s', (tag, locale) => {
  expect(deviceLocale(tag)).toBe(locale);
});

// The server accepts only `Locales::shipped()`: every lang/ directory. A tag outside it is refused and draws as raw keys.
it('offers offline only languages the server ships', () => {
  const lang = resolve(__dirname, '../../../../../lang');
  const shipped = readdirSync(lang, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name);

  // Exactly the server's set: a new catalog fails here until the phone offers it too.
  expect([...SHIPPED_LANGUAGES].sort()).toEqual(shipped.sort());
});
