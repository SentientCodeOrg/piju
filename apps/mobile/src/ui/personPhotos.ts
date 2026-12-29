import { useEffect, useRef, useState } from 'react';

import { cachePersonPhoto } from './platform';

/**
 * The assignee's face for one row, fetched with the device's own credential —
 * `TaskRowContent` itself can draw no `<Image>` of `card.assignee.avatar`
 * (a bare `GET /api/v1/people/{id}/photo` URL neither platform's `Image`
 * attaches a bearer token to), so this is the caller `usePersonPhotos`
 * (here) is for a roster: one person, `cachePersonPhoto`'s own
 * module-wide cache still doing the actual de-duplication and disk keeping.
 * `null` — no pairing, no photo, or a fetch that failed — draws nothing, and
 * `TaskRowContent` falls back to initials on its own.
 */
export function useAssigneeFace(pairing: { token: string; baseUrl: string } | null, tenantId: number, person: { id: number; avatar?: string | null } | null): string | null {
  const [uri, setUri] = useState<string | null>(null);
  const fetchedUrl = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    const url = person?.avatar;

    if (!pairing || !person || !url) {
      setUri(null);
      return;
    }

    if (fetchedUrl.current === url) return;

    fetchedUrl.current = url;
    void cachePersonPhoto(person.id, url, pairing.token, tenantId, pairing.baseUrl).then((face) => {
      if (mounted.current) setUri(face);
    });
  }, [pairing, tenantId, person?.id, person?.avatar]);

  return uri;
}

/**
 * Local file URIs for a set of people's remote avatar URLs — the assignee
 * field and the assign/add-person pickers all draw from this, keyed by id.
 *
 * ⚠️ `Image` CANNOT BE TRUSTED TO CARRY THE TOKEN, the same reason
 * `cacheOwnPhoto` exists: iOS honours a `headers` source and Android's loader
 * drops it, so a bare `GET /api/v1/people/{id}/photo` URL handed straight to
 * `Avatar` loads on one platform and 401s silently on the other.
 * `cachePersonPhoto` fetches with the credential and keeps the file; this
 * hook is what asks it for everybody the CALLER currently wants drawn.
 *
 * ⚠️ THE CALLER DECIDES THE LIST, NOT THIS HOOK. Nothing on this screen draws
 * a face for anybody but the assignee until a picker opens — no follower chip
 * and no sub-task row has one yet — so `DrawerSheet` passes just the assignee
 * by default and the whole roster only while `asking === 'assign'` or
 * `following` is set. `cachePersonPhoto`'s own module-wide cache (keyed on
 * the URL, surviving this hook's remounts) is what keeps opening a picker
 * from re-fetching a face this hook already asked for as the assignee.
 *
 * ⚠️ DEDUPED ON THE URL, NOT JUST THE ID. The URL carries the server's own
 * version token (`AvatarService::apiUrlFor()`'s own note), so a changed photo
 * is a changed URL — refetching only when it changes is what keeps a
 * replaced picture from going stale here without polling anything.
 *
 * ⚠️ `mounted`, NEVER `alive` SET BY THIS EFFECT'S OWN CLEANUP. `people` is
 * `storedPeople(...)`'s answer through `useView`, which returns a NEW array
 * on every `app.revision` bump — a sync landing, a queue draining — whether
 * or not any person actually changed. That re-runs this effect: the OLD
 * effect's cleanup used to flip `alive` to false while ITS OWN fetch was still
 * in flight, and because `fetchedUrl` had already marked that url done, the
 * NEW effect run skipped it too — so the fetch that was still on its way
 * finished into a closure that had already given up, and no later run ever
 * asked again. A ref that goes false only when the component itself unmounts
 * lets that same in-flight promise still update state when it resolves.
 */
export function usePersonPhotos(pairing: { token: string; baseUrl: string } | null, tenantId: number, people: readonly { id: number; avatar?: string | null }[]): Record<number, string | null> {
  const [photos, setPhotos] = useState<Record<number, string | null>>({});
  const fetchedUrl = useRef<Map<number, string>>(new Map());
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (pairing === null) {
      return;
    }

    for (const person of people) {
      const url = person.avatar;

      if (!url || fetchedUrl.current.get(person.id) === url) {
        continue;
      }

      fetchedUrl.current.set(person.id, url);
      void cachePersonPhoto(person.id, url, pairing.token, tenantId, pairing.baseUrl).then((uri) => {
        if (mounted.current) {
          setPhotos((prev) => ({ ...prev, [person.id]: uri }));
        }
      });
    }
  }, [pairing, tenantId, people]);

  return photos;
}
