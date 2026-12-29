/** Native-only copy projected from the same locale catalogues as the shared views. */
// ⚠️ THE NOTICE ITSELF, ITS HEADLINES, ITS PER-REASON SENTENCES AND THE
// CALM LINE ALL MOVED TO `packages/ui/sync-labels.ts` (generated from
// `lang/{locale}/app.php`'s `js` group). This catalogue supplies the other native messages.
import { nativeStrings } from '@piju/ui/generated/native';

type NativeKey = keyof typeof nativeStrings.en;
type PlainKey = Exclude<NativeKey, 'confirmationBody' | 'uploading' | 'openParentTask'>;
type NativeStrings = Record<PlainKey, string> & {
  confirmationBody: (email: string) => string;
  uploading: (name: string) => string;
  openParentTask: (name: string) => string;
  sorts: Record<string, string>;
};

/** Before sign-in, follow the device; a paired account supplies its saved language. */
export function deviceLocale(language: string | null): string {
  const bits = language?.replace(/_/g, '-').split('-') ?? [];
  const base = bits[0]?.toLowerCase();
  if (/^oc-provenc(?:-grclass)?$/i.test(bits.join('-')) && Object.hasOwn(nativeStrings, 'oc-provenc')) return 'oc-provenc';
  const script = bits[1]?.length === 4 ? bits[1].toLowerCase() : undefined;
  const region = (script ? bits[2] : bits[1])?.toUpperCase();
  const exact = `${base}-${region}`;
  if (Object.hasOwn(nativeStrings, exact)) return exact;
  if (base === 'no') return 'nb';
  if (base === 'pt') return 'pt-PT';
  if (base === 'zh' && (script === 'hans' || (!script && (!region || region === 'CN' || region === 'SG')))) return 'zh-Hans';
  return base && Object.hasOwn(nativeStrings, base) ? base : 'en';
}

let locale = 'en';

// ponytail: one ambient value per phone, as with setDateLocale; pass labels if two accounts render together.
export function setNativeLocale(tag: string): void { locale = tag; }
/** The language native copy speaks now, for code that runs outside a render (an Alert raised from a transport). */
export function nativeLocale(): string { return locale; }

const words: Record<string, Record<NativeKey, string>> = nativeStrings;
/** The product's name: catalogue sentences say `:app`, as the server's do. */
export const APP_NAME = 'PiJu';

const word = (key: NativeKey): string => (words[locale]?.[key] ?? key).replaceAll(':app', APP_NAME);

/** Getters read at render time, so a language switch also updates existing native screens. */
export const strings = Object.defineProperties({
  confirmationBody: (email: string) => word('confirmationBody').replace(':email', () => email || word('confirmationAddress')),
  uploading: (name: string) => word('uploading').replace(':name', () => name),
  openParentTask: (name: string) => word('openParentTask').replace(':name', () => name),
  get sorts(): Record<string, string> {
    return { when: word('sort_when'), title: word('sort_title'), priority: word('sort_priority'), assignee: word('sort_assignee') };
  },
}, Object.fromEntries(
  (Object.keys(nativeStrings.en) as NativeKey[])
    .filter(key => !['confirmationBody', 'uploading', 'openParentTask'].includes(key))
    .map(key => [key, { enumerable: true, get: () => word(key) }]),
)) as NativeStrings;

/** A localized count of overdue tasks. */
export function lateLine(count: number): string {
  // Number-neutral labels avoid noun inflections beyond one/other.
  if (['pl', 'ro', 'cs', 'sk', 'uk'].includes(locale)) return `${strings.lateMany}: ${count}`;
  return `${count} ${count === 1 ? strings.lateOne : strings.lateMany}`;
}

/**
 * The name of a language, in that language.
 *
 * ⚠️ IN ITS OWN LANGUAGE, NEVER TRANSLATED INTO THE READER'S. Somebody looking
 * for Italian is looking for the word "Italiano"; a list that said "Italian" in
 * English is a list they have to translate before they can use it — and the one
 * person who most needs this row is the one who cannot read the current
 * language.
 *
 * ⚠️ AND AN UNKNOWN TAG IS DRAWN AS THE TAG. The server sends the list, so a
 * language shipped after this build reads as `de` rather than not appearing.
 */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  it: 'Italiano',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pl: 'Polski',
  ro: 'Română',
  nl: 'Nederlands',
  da: 'Dansk',
  el: 'Ελληνικά',
  bg: 'Български',
  'sv': 'Svenska',
  'nb': 'Norsk bokmål',
  'fi': 'Suomi',
  'cs': 'Čeština',
  'sk': 'Slovenčina',
  'hu': 'Magyar',
  'uk': 'Українська',
  'tr': 'Türkçe',
  'id': 'Bahasa Indonesia',
  'ja': '日本語',
  'ko': '한국어',
  'zh-Hans': '简体中文',
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  lb: 'Lëtzebuergesch',
  ca: 'Català',
  gl: 'Galego',
  'oc-provenc': 'Provençau',
  nap: 'Napulitano',
  scn: 'Sicilianu',
  sc: 'Sardu',
};

/**
 * The languages the server accepts (`Locales::shipped()`: every `lang/` directory but `pt`), for a screen that has
 * never read the server's own list. ⚠️ A TAG NOT IN IT IS REFUSED, AND DRAWS AS RAW KEYS UNTIL THEN.
 * `strings.test.ts` pins it to the directories.
 */
export const SHIPPED_LANGUAGES = [
  'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'hu', 'id', 'it', 'ja', 'ko', 'nb', 'nl', 'pl',
  'pt-BR', 'pt-PT', 'ro', 'sk', 'sv', 'tr', 'uk', 'zh-Hans',
];

export function languageName(tag: string): string {
  return LANGUAGE_NAMES[tag] ?? tag;
}

/** `system` reads as a sentence rather than as a value. */
export function themeName(theme: string): string {
  const named: Record<string, string> = {
    system: word('themeSystem'),
    light: word('themeLight'),
    dark: word('themeDark'),
  };

  return named[theme] ?? theme;
}

/**
 * ⚠️ CAPITALISED FROM THE SERVER'S SLUG RATHER THAN LISTED. The accents are
 * `config/theme.php`'s and the phone is told the names at runtime; a hand-typed
 * list here would be a second place to add a colour, which is exactly what the
 * generated palette file exists to avoid.
 */
export function accentName(accent: string): string {
  return accent.charAt(0).toUpperCase() + accent.slice(1);
}
