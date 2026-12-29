import { useEffect, useState } from 'react';
import type { NavigationSpace } from '@piju/core/view/spaceNavigation';
import { useApp } from './state';

/** Reuse the authenticated photo cache, including its offline disk copy. */
export function useSpacePictures(spaces: readonly NavigationSpace[]): NavigationSpace[] {
  const app = useApp();
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const version = JSON.stringify(spaces.filter(space => space.face?.kind === 'image').map(space => [space.key, space.face?.url]));
  useEffect(() => {
    const pairing = app.pairing;
    if (!pairing || !spaces.some(space => space.face?.kind === 'image')) return;
    let active = true;
    void import('./platform').then(async ({ cachePersonPhoto }) => {
      const found = await Promise.all(spaces.filter(space => space.face?.kind === 'image' && space.face.url).map(async space => {
        const source = space.face!.url!;
        const query = source.includes('?') ? source.slice(source.indexOf('?')) : '';
        const uri = await cachePersonPhoto(`s${space.tenantId}_${space.id}`, `${pairing.baseUrl}/api/v1/spaces/${space.id}/icon${query}`, pairing.token, space.tenantId, pairing.baseUrl);
        return [source, uri] as const;
      }));
      if (active) setPictures(Object.fromEntries(found.flatMap(([source, uri]) => uri ? [[source, uri]] : [])));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [version, app.pairing]);
  return spaces.map(space => space.face?.kind !== 'image' ? space : { ...space, face: pictures[space.face.url ?? '']
    ? { ...space.face, url: pictures[space.face.url!] }
    : { ...space.face, kind: space.face.emoji ? 'emoji' : 'class', url: null } });
}
