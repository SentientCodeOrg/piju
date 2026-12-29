import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { View } from '@piju/ui';
const page = vi.hoisted(() => ({ props: { locale: 'ar' as unknown } }));
vi.mock('@inertiajs/react', () => ({ usePage: () => page }));
import { LocaleBoundary } from '../LocaleBoundary';

it('uses the page locale in SSR and live navigation without a DOM wrapper', () => {
  const tree = <LocaleBoundary><View testID="content" style={{ marginStart: 13 }} /></LocaleBoundary>;
  expect(renderToString(tree)).toContain('margin-right:13px');
  const { container, rerender } = render(tree);
  expect(container.firstElementChild).toBe(screen.getByTestId('content'));
  expect(getComputedStyle(screen.getByTestId('content')).marginRight).toBe('13px');
  page.props.locale = 'en';
  rerender(<LocaleBoundary><View testID="content" style={{ marginStart: 13 }} /></LocaleBoundary>);
  expect(getComputedStyle(screen.getByTestId('content')).marginLeft).toBe('13px');
});
