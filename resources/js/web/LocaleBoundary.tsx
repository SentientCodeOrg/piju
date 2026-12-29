import { usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { localeDirection } from '@piju/core/locale';
import { DirectionProvider } from '@piju/ui/web/direction';

/** Lives inside Inertia's context so navigation updates direction in place. */
export function LocaleBoundary({ children }: { children: ReactNode }) {
  const { locale } = usePage().props;
  return <DirectionProvider direction={localeDirection(typeof locale === 'string' ? locale : null)}>{children}</DirectionProvider>;
}

export const withLocale = (page: ReactNode): ReactNode => <LocaleBoundary>{page}</LocaleBoundary>;
