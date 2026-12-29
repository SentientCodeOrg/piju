// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSpacePictures } from '../useSpacePictures';
import type { NavigationSpace } from '@piju/core/view/spaceNavigation';

const cache = vi.hoisted(() => vi.fn(async () => 'file:///cache/space.png'));
vi.mock('../state', () => ({ useApp: () => ({ pairing: { baseUrl: 'https://app.piju.test', token: 'device-bearer' } }) }));
vi.mock('../platform', () => ({ cachePersonPhoto: cache }));

it('loads space pictures through the authenticated API and retains a face while loading', async () => {
  const spaces: NavigationSpace[] = [{ key: '4:10', id: 10, tenantId: 4, name: 'Launch', workspace: 'North', pinned: false, taskCount: 1,
    face: { kind: 'image', class: 'fas fa-leaf', emoji: '🌱', url: '/spaces/10-launch/icon?v=2' } }];
  const { result } = renderHook(() => useSpacePictures(spaces));
  expect(result.current[0].face?.kind).toBe('emoji');
  await waitFor(() => expect(result.current[0].face?.url).toBe('file:///cache/space.png'));
  expect(cache).toHaveBeenCalledWith('s4_10', 'https://app.piju.test/api/v1/spaces/10/icon?v=2', 'device-bearer', 4, 'https://app.piju.test');
});
