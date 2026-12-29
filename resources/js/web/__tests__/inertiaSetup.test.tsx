/**
 * `pages/inertia.tsx`'s own `setup()` — plan D9/D10, finding #8. `@inertiajs/
 * react`'s `createInertiaApp({ setup({ el, App, props }) {…} })` hands
 * `setup` an `InertiaAppProps` (`initialPage`, `resolveComponent`, …), which
 * carries no `reader` of its own — the shared props Blade wrote for THIS
 * visit (`reader.region`, among them) live one level down, on
 * `initialPage.props`. `installRegionSync(props.reader)` read a path that
 * never exists and always ran with `undefined`; this pins the fixed call
 * reading `props.initialPage.props.reader` instead.
 *
 * ⚠️ EVERYTHING BUT `createInertiaApp` AND `installRegionSync` IS STUBBED.
 * This file's own module-scope glob eagerly imports every screen under
 * `resources/js/web/screens/`; letting that run for real is cheap and
 * faithful (it is the same import this app boots with). `Appearance`/
 * `Shell`/`installTooltips`/`../web/viewRefresh`/`../web/live` are stubbed
 * to keep the one thing under test — the prop path `setup()` reads off —
 * free of anything a missing DOM API in jsdom could otherwise trip over.
 *
 * ⚠️ ONE IMPORT FOR THE WHOLE FILE, NOT ONE PER TEST. The module runs
 * `createInertiaApp(...)` at its own top level the moment it is imported,
 * and the ES module cache means a second `import('../../pages/inertia')` would not
 * run it again — so `beforeAll` imports once and every test reuses the
 * SAME captured `setup`.
 */

import { act } from '@testing-library/react';
import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const { createInertiaAppSpy, installRegionSyncSpy, installLocaleSyncSpy, installReaderFlagsSpy } = vi.hoisted(() => ({
  createInertiaAppSpy: vi.fn(),
  installRegionSyncSpy: vi.fn(),
  installLocaleSyncSpy: vi.fn(),
  installReaderFlagsSpy: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({ createInertiaApp: createInertiaAppSpy }));
vi.mock('../viewRefresh', () => ({}));
vi.mock('../live', () => ({}));
vi.mock('../appearance', () => ({ Appearance: (props: { children: React.ReactNode }) => props.children }));
vi.mock('../regionSync', () => ({ installRegionSync: installRegionSyncSpy }));
vi.mock('../localeSync', () => ({ installLocaleSync: installLocaleSyncSpy }));
vi.mock('../readerFlags', () => ({ installReaderFlags: installReaderFlagsSpy }));
vi.mock('../tooltip', () => ({ installTooltips: vi.fn() }));
vi.mock('../chrome/Shell', () => ({ Shell: (props: { children: React.ReactNode }) => props.children }));

function FakeApp(): React.ReactElement | null {
  return null;
}

let setup: (options: unknown) => void;

beforeAll(async () => {
  await import('../../pages/inertia');

  expect(createInertiaAppSpy).toHaveBeenCalledTimes(1);
  setup = (createInertiaAppSpy.mock.calls[0][0] as { setup: (options: unknown) => void }).setup;
});

describe('setup() reads the reader off `initialPage.props`, never off `props` itself', () => {
  it('calls installRegionSync with `props.initialPage.props.reader`', () => {
    installRegionSyncSpy.mockClear();
    installLocaleSyncSpy.mockClear();

    const reader = { region: { weekStart: 7, clock: '12h' } };
    const mineFlags = { pinned: [3], held: [], today: '2026-10-12' };

    act(() => {
      setup({
        el: document.createElement('div'),
        App: FakeApp,
        props: {
          initialPage: { component: 'App/Home', props: { reader, locale: 'fa', mineFlags }, url: '/', version: null },
          resolveComponent: vi.fn(),
        },
      });
    });

    expect(installRegionSyncSpy).toHaveBeenCalledWith(reader);
    expect(installLocaleSyncSpy).toHaveBeenCalledWith('fa');
    expect(installReaderFlagsSpy).toHaveBeenCalledWith(mineFlags);
  });

  it('throws when the mount element is missing, before ever reading the reader', () => {
    installLocaleSyncSpy.mockClear();
    expect(() => {
      setup({
        el: null,
        App: FakeApp,
        props: {
          initialPage: { component: 'App/Home', props: { reader: { region: { weekStart: 1, clock: '24h' } } }, url: '/', version: null },
          resolveComponent: vi.fn(),
        },
      });
    }).toThrow(/No Inertia root element/);
    expect(installLocaleSyncSpy).not.toHaveBeenCalled();
  });
});
