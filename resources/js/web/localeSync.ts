import { router } from '@inertiajs/react';
import { localeDirection } from '@piju/core/locale';

/** Blade paints the initial locale; Inertia visits and history restores update it live. */
export function installLocaleSync(initialLocale: unknown): void {
  const apply = (locale: unknown): void => {
    if (typeof locale !== 'string') return;
    document.documentElement.lang = locale.replace(/_/g, '-');
    document.documentElement.dir = localeDirection(locale);
  };
  apply(initialLocale);
  router.on('navigate', event => apply(event.detail.page.props.locale));
}
