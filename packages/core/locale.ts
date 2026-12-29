/** UI direction follows the resolved reader locale, never the OS or user content. */
export function localeDirection(locale: string | null | undefined): 'ltr' | 'rtl' {
  return /^(ar|he|fa)(?:[-_]|$)/i.test(locale ?? '') ? 'rtl' : 'ltr';
}
