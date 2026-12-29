/**
 * Who a board's tasks may be given to — `GET /spaces/{space}/assignable`,
 * asked once per board and never again.
 *
 * ⚠️ THIS IS `assignee-pick.js:290-340`, PORTED, AND THE CACHE IS THE POINT.
 * That file's own words: *"ONE REQUEST PER SPACE, NOT PER ROW. My tasks can
 * list a dozen rows from one space, and a fetch per menu would ask the same
 * question a dozen times. The promise is cached so rows opened while one is in
 * flight wait for it rather than starting another."* `list-fields.js:349`
 * caches label vocabularies the same way for the same reason.
 *
 * ⚠️ A FAILURE IS NOT CACHED — the same file, `:341-345`: *"A network blip
 * must not make this space's people unfetchable for the life of the page."*
 * The entry is dropped so the next menu open asks again, and the answer is an
 * empty list meanwhile, which leaves the picker offering "Unassigned" and
 * whoever already holds the task — more than the printed cell this replaced.
 *
 * ⚠️ AND IT LIVES HERE, ONE DIRECTORY ABOVE `web/app`, FOR A RULE.
 * `WorkSurfacesWriteWithFetchTest` refuses the word `fetch(` anywhere under
 * `resources/js/web/app` — every WRITE on a work surface goes through
 * `web/write.ts`. This is a READ that `write.ts` has no shape for, so it
 * belongs to a module beside it rather than to the screen, exactly as
 * `web/richEditor.ts`'s own two lookups do and for the reason that file
 * states.
 *
 * ⚠️ `users` IS THE ENDPOINT'S KEY, NOT `admins` — `assignee-pick.js:335`
 * carries the same warning, pointing at the same mistake made once in
 * `task-drawer.js`'s `loadAssignees()`.
 */

/** One person `SpaceController::assignable()` offers — its own `assignableAdmins()` shape. */
export interface AssignablePerson {
  id: number;
  name: string;
  /** `PersonInitials::of()`'s two letters — the SERVER's, never recomputed in the browser. */
  initials: string;
  /** A URL or null; nobody has a photo until they choose one. */
  avatar: string | null;
}

/** Which boards have already been asked, and with what promise. Module scope: one page, one cache. */
const asked = new Map<number, Promise<AssignablePerson[]>>();

function personFrom(entry: unknown): AssignablePerson | null {
  if (typeof entry !== 'object' || entry === null) return null;

  const record = entry as Record<string, unknown>;
  const id = Number(record.id);

  if (!Number.isFinite(id) || id <= 0) return null;

  return {
    id,
    name: String(record.name ?? ''),
    initials: String(record.initials ?? ''),
    avatar: typeof record.avatar === 'string' && record.avatar !== '' ? record.avatar : null,
  };
}

/**
 * The people this board offers, fetched at most once.
 *
 * ⚠️ IT NEVER REJECTS — `web/linkTitle.ts:124-127`'s own contract for the same
 * reason: a refusal, a lapsed session, the network being gone, a body that is
 * not JSON. Every one of them means the same thing to the caller ("this board
 * offered nobody"), and a caller left to catch a rejection would have to
 * duplicate that branch at every call site.
 */
export function assignablePeople(spaceId: number, limit: number = 10): Promise<AssignablePerson[]> {
  const held = asked.get(spaceId);

  if (held !== undefined) return held;

  const url = limit > 0 ? `/spaces/${spaceId}/assignable?limit=${limit}` : `/spaces/${spaceId}/assignable`;

  const inFlight = fetch(url, {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then((response) => response.json())
    .then((payload: { users?: unknown }) =>
      (Array.isArray(payload.users) ? payload.users : [])
        .map(personFrom)
        .filter((person): person is AssignablePerson => person !== null)
        .slice(0, limit > 0 ? limit : undefined)
    )
    .catch(() => {
      asked.delete(spaceId);

      return [];
    });

  asked.set(spaceId, inFlight);

  return inFlight;
}

/** For the tests, and for a page that wants a clean slate — `TasksLinkTitle.forget()`'s own shape. */
export function forgetAssignable(): void {
  asked.clear();
}
