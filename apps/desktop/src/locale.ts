/**
 * The account's language on the desktop (B2 of
 * `dev-docs/2026-09-24-desktop-settings-and-language.md`).
 *
 * ⚠️ LITERAL PATHS, so Vite emits es and it as their own chunks. Each generated
 * module also `load()`s itself on first evaluation, which is why no desktop
 * file imports one for its side effect any more: evaluated after another
 * locale was loaded, it would put English back. A second import is a cache
 * hit, so the switch always calls `load()` with the default export.
 */
import { emit } from '@tauri-apps/api/event';
import { load, locale } from '../../../resources/js/lang/store.js';
import { setDateLocale } from '@piju/core/when/format';
import { localeDirection } from '@piju/core/locale';
import { relabelMenus } from './platform/menuLabels';

type Strings = { default: Record<string, string> };
const LOADERS: Record<string, () => Promise<Strings>> = {
  en: () => import('../../../resources/js/lang/en.js'),
  es: () => import('../../../resources/js/lang/es.js'),
  it: () => import('../../../resources/js/lang/it.js'),
  fr: () => import('../../../resources/js/lang/fr.js'),
  de: () => import('../../../resources/js/lang/de.js'),
  pl: () => import('../../../resources/js/lang/pl.js'),
  ro: () => import('../../../resources/js/lang/ro.js'),
  nl: () => import('../../../resources/js/lang/nl.js'),
  da: () => import('../../../resources/js/lang/da.js'),
  el: () => import('../../../resources/js/lang/el.js'),
  bg: () => import('../../../resources/js/lang/bg.js'),
  'sv': () => import('../../../resources/js/lang/sv.js'),
  'nb': () => import('../../../resources/js/lang/nb.js'),
  'fi': () => import('../../../resources/js/lang/fi.js'),
  'cs': () => import('../../../resources/js/lang/cs.js'),
  'sk': () => import('../../../resources/js/lang/sk.js'),
  'hu': () => import('../../../resources/js/lang/hu.js'),
  'uk': () => import('../../../resources/js/lang/uk.js'),
  'tr': () => import('../../../resources/js/lang/tr.js'),
  'id': () => import('../../../resources/js/lang/id.js'),
  'ja': () => import('../../../resources/js/lang/ja.js'),
  'ko': () => import('../../../resources/js/lang/ko.js'),
  'zh-Hans': () => import('../../../resources/js/lang/zh-Hans.js'),
  'pt-BR': () => import('../../../resources/js/lang/pt-BR.js'),
  'pt-PT': () => import('../../../resources/js/lang/pt-PT.js'),
};

/** Whether this build carries `tag`'s strings; anything else loads as English. */
export function loadable(tag: string | null | undefined): tag is string {
  return typeof tag === 'string' && Object.prototype.hasOwnProperty.call(LOADERS, tag);
}

/** Main's current locale, for the post-it and quick windows (same origin, same storage). Only main writes it. */
const MIRROR = 'desktop.locale';
/** B3: main's word to the post-it and quick windows that its locale is now the payload. */
export const LOCALE_CHANGED = 'locale-changed';

/** The locale `t()` is answering in — read at call time, never captured. */
export function desktopLocale(): string {
  return locale() || 'en';
}

const localeListeners = new Set<() => void>();
export function onDesktopLocale(listener: () => void): () => void {
  localeListeners.add(listener);
  return () => { localeListeners.delete(listener); };
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Load `wanted`'s strings (English for anything unknown, or when its chunk
 * will not load); calls apply in order. `mirror` is main's alone: it also
 * tells the other windows (`LOCALE_CHANGED`) and relabels the native menu and
 * tray — at first paint, a sign-in, a switch, a launch refresh and a sign-out alike.
 */
export function applyLocale(wanted: string | null | undefined, { mirror = true } = {}): Promise<string> {
  const asked = loadable(wanted) ? wanted : 'en';
  const done = chain.then(async () => {
    let tag = asked;
    let strings: Strings;
    try { strings = await LOADERS[tag](); } catch { tag = 'en'; strings = await LOADERS.en(); }
    load(tag, strings.default);
    setDateLocale(tag);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = tag;
      document.documentElement.dir = localeDirection(tag);
    }
    for (const listener of localeListeners) listener();
    if (mirror) {
      try { localStorage.setItem(MIRROR, tag); } catch { /* the other windows fall back to English */ }
      void emit(LOCALE_CHANGED, tag).catch(() => undefined);
      void relabelMenus();
    }
    return tag;
  });
  chain = done.catch(() => undefined);
  return done;
}

/** What main last loaded; a post-it or quick window starts in it. */
export function mirroredLocale(): string | null {
  try { return localStorage.getItem(MIRROR); } catch { return null; }
}
