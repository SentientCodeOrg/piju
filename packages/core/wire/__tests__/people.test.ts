import { describe, expect, it } from 'vitest';
import { TENANT_HEADER, type Transport, type WireRequest, type WireResponse } from '../types';
import { PeopleError, people } from '../people';
import { recorded } from './fixtures';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

const body = (over: Record<string, unknown>): WireResponse => ({
  status: 200,
  headers: {},
  body: { success: true, me: { id: 1, name: 'Owner', initials: 'O' }, people: [], ...over },
});

describe('the directory', () => {
  it('reads what the endpoint actually answered', async () => {
    const { transport } = answering(recorded.people);

    const directory = await people(transport, 1);

    // The recorded workspace has two people on the board, which is what makes
    // the fixture worth having: one row lets a client pass while only ever
    // drawing the first.
    expect(directory.people.map((one) => one.name)).toEqual(['Marta', 'Owner']);
    expect(directory.me?.id).toBe(1);
  });

  /**
   * ⚠️ THE ONE FACT A BEARER TOKEN CANNOT WORK OUT ABOUT ITSELF. Without it
   * "assigned to me" has no left-hand side, which is why it is checked as its
   * own claim and not as a row of the list that happens to match.
   */
  it('says which of these people the reader is', async () => {
    const { transport } = answering(body({ me: { id: 7, name: 'Ada Lovelace', initials: 'AL' } }));

    expect((await people(transport, 1)).me).toEqual({ id: 7, name: 'Ada Lovelace', initials: 'AL' });
  });

  /**
   * ⚠️ PASSED THROUGH, NOT VALIDATED — `assertPerson` checks only `id`, `name`
   * and `initials`, the same three fields the server promised before this
   * field existed. A server that sends none must not crash a sync either.
   */
  it('carries the avatar URL through when the server sends one, and null when it does not', async () => {
    const { transport } = answering(body({
      people: [
        { id: 4, name: 'Jo', initials: 'J', avatar: 'https://piju.test/api/v1/people/4/photo' },
        { id: 5, name: 'Sam', initials: 'S', avatar: null },
      ],
    }));

    const directory = await people(transport, 1);

    expect(directory.people[0].avatar).toBe('https://piju.test/api/v1/people/4/photo');
    expect(directory.people[1].avatar).toBeNull();
  });

  it('names the workspace it is asking about, unlike the workspace list', async () => {
    const { transport, asked } = answering(body({}));

    await people(transport, 42);

    // The roster is intersected with one workspace's boards on the server; a
    // request that named none would be answered for the default one and merged
    // into whichever store the caller happened to be filling.
    expect(asked[0].headers?.[TENANT_HEADER]).toBe('42');
  });

  it('refuses a person with no name rather than drawing an empty disc', async () => {
    const { transport } = answering(body({ people: [{ id: 1, initials: 'O' }] }));

    await expect(people(transport, 1)).rejects.toBeInstanceOf(PeopleError);
  });

  it('refuses a person with no initials, because the server owns that rule', async () => {
    const { transport } = answering(body({ people: [{ id: 1, name: 'Owner' }] }));

    await expect(people(transport, 1)).rejects.toBeInstanceOf(PeopleError);
  });

  /**
   * ⚠️ AN OLDER SERVER MUST NOT CRASH A SYNC. This endpoint arrived after the
   * first paired builds, and what is lost without `me` is the "mine" filter —
   * exactly what the client did without before it existed.
   */
  it('accepts an answer with no `me` and keeps the list', async () => {
    const { transport } = answering(body({ me: null, people: [{ id: 4, name: 'Jo', initials: 'J' }] }));

    const directory = await people(transport, 1);

    expect(directory.me).toBeNull();
    expect(directory.people).toHaveLength(1);
  });

  it('reads a 401 as a credential to re-pair, not as a server error', async () => {
    const { transport } = answering({ status: 401, headers: {}, body: {} });

    await expect(people(transport, 1)).rejects.toThrow(/paired again/);
  });

  it('reads a 403 as this token or this workspace, not as a bug', async () => {
    const { transport } = answering({ status: 403, headers: {}, body: {} });

    await expect(people(transport, 1)).rejects.toThrow(/may not read/);
  });
});
