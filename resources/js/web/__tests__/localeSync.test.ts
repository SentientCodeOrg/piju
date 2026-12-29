import { afterEach, expect, it, vi } from 'vitest';

const { on } = vi.hoisted(() => ({ on: vi.fn() }));
vi.mock('@inertiajs/react', () => ({ router: { on } }));
import { installLocaleSync } from '../localeSync';

afterEach(() => {
  on.mockClear();
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

it('sets the initial language and direction and switches both on navigation and history restores', () => {
  installLocaleSync('ar_EG');
  expect(document.documentElement.lang).toBe('ar-EG');
  expect(document.documentElement.dir).toBe('rtl');
  const navigate = on.mock.calls[0][1];
  for (const [locale, direction] of [['en', 'ltr'], ['he', 'rtl'], ['fa-IR', 'rtl'], ['fr', 'ltr']]) {
    navigate({ detail: { page: { props: { locale } } } });
    expect(document.documentElement.lang).toBe(locale);
    expect(document.documentElement.dir).toBe(direction);
  }
});

it('retains the document locale if a partial visit omits it', () => {
  installLocaleSync('he');
  on.mock.calls[0][1]({ detail: { page: { props: {} } } });
  expect(document.documentElement.lang).toBe('he');
  expect(document.documentElement.dir).toBe('rtl');
});
