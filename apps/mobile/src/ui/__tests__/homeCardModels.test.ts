/**
 * `homeSpaceCardShape()`'s own `knownClass` fallback (review round, batch H,
 * finding 2) — an uploaded picture (`kind: 'image'`) is a session-authed web
 * route this app never fetches, and a custom Font Awesome class this
 * device's own icon set does not map draws nothing at all through
 * `CardChrome`'s fallback — both used to reach `SpaceCardBody` unchanged and
 * draw an empty box. `latestCard()`/`spaceCard()` themselves are exercised
 * through `packages/ui/__tests__/app/home/cards/*.test.tsx` and this file's
 * sibling `HomeScreen.test.tsx`; this file is only the phone's own
 * `knownClass` adapter.
 */

import { describe, expect, it } from 'vitest';
import { homeLabels } from '@piju/ui/home-labels';
import type { HomeSpaceOverview } from '@piju/core/view/homeCards';
import { homeSpaceCardShape } from '../homeCardModels';

const words = homeLabels('en');

function overview(face: HomeSpaceOverview['face']): HomeSpaceOverview {
  return {
    slot: 1, tenantId: 7, spaceId: 13, name: 'Marketing site', face,
    open: 4, late: 0, soon: 0, doneWeek: 0, unassigned: 0, members: [], others: 0,
  };
}

const knownClass = (cls: string) => cls === 'fas fa-diagram-project';

it('draws the board’s own face when it is a bare class this device maps', () => {
  const shape = homeSpaceCardShape(overview({ kind: 'class', class: 'fas fa-diagram-project', emoji: null, url: null }), words, knownClass);

  expect(shape.face).toEqual({ kind: 'class', class: 'fas fa-diagram-project', emoji: null, url: null });
});

it('draws the board’s own emoji unchanged, never falling to the default glyph', () => {
  const shape = homeSpaceCardShape(overview({ kind: 'emoji', class: 'fas fa-table-columns', emoji: '🎯', url: null }), words, knownClass);

  expect(shape.face).toEqual({ kind: 'emoji', class: 'fas fa-table-columns', emoji: '🎯', url: null });
});

it('falls an uploaded picture back to the default glyph, never an empty box', () => {
  const shape = homeSpaceCardShape(overview({ kind: 'image', class: 'fas fa-table-columns', emoji: null, url: 'https://piju.test/icons/13.png' }), words, knownClass);

  expect(shape.face).toEqual({ kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null });
});

it('falls a custom class this device does not map back to the default glyph', () => {
  const shape = homeSpaceCardShape(overview({ kind: 'class', class: 'fas fa-rocket', emoji: null, url: null }), words, knownClass);

  expect(shape.face).toEqual({ kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null });
});
