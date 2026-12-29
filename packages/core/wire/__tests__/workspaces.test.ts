import { describe, expect, it } from 'vitest';
import type { Transport, WireRequest, WireResponse } from '../types';
import { WorkspaceError, defaultWorkspace, workspaces } from '../workspaces';
import { recorded } from './fixtures';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

const body = (workspaces: unknown): WireResponse => ({
  status: 200, headers: {}, body: { success: true, workspaces },
});

describe('listing the workspaces', () => {
  it('reads what the endpoint actually answered', async () => {
    const { transport } = answering(recorded.workspaces);

    const rows = await workspaces(transport);

    // The recorded account is in two, which is the whole point of the endpoint.
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.name)).toEqual(['Second Org', 'Test Org']);
    expect(rows.filter((row) => row.is_default).map((row) => row.id)).toEqual([1]);
  });

  it('names no workspace, because that is the question it is asking', async () => {
    const { transport, asked } = answering(recorded.workspaces);

    await workspaces(transport);

    // A stale X-Tenant-Id is refused with a 403, so sending one here would
    // break the one request that exists to recover from being removed from a
    // workspace.
    expect(asked[0].headers['X-Tenant-Id']).toBeUndefined();
    expect(asked[0].path).toBe('/api/v1/workspaces');
    expect(asked[0].method).toBe('GET');
  });

  it('refuses an is_default that is not a boolean', async () => {
    const { transport } = answering(body([{ id: 1, name: 'A', is_default: 1 }]));

    // 1 is truthy: a looser guard would make every row the default.
    await expect(workspaces(transport)).rejects.toThrow(WorkspaceError);
  });

  it('carries the picture URL, and refuses one that is not a string', async () => {
    const url = 'https://piju.test/api/v1/workspaces/1/image?v=abc';
    expect((await workspaces(answering(body([{ id: 1, name: 'A', is_default: true, image: url }])).transport))[0].image).toBe(url);
    await expect(workspaces(answering(body([{ id: 1, name: 'A', is_default: true, image: 7 }])).transport)).rejects.toThrow(/image/);
  });

  it('refuses a row that is missing a name', async () => {
    const { transport } = answering(body([{ id: 1, is_default: true }]));

    await expect(workspaces(transport)).rejects.toThrow(/name/);
  });

  it('refuses a body with no workspaces array', async () => {
    const { transport } = answering({ status: 200, headers: {}, body: { success: true } });

    await expect(workspaces(transport)).rejects.toThrow(/workspaces/);
  });

  it('says the credential is dead on a 401', async () => {
    const { transport } = answering({ status: 401, headers: {}, body: { message: 'Unauthenticated.' } });

    await expect(workspaces(transport)).rejects.toThrow(/paired again/);
  });

  it('says the token may not read on a 403', async () => {
    const { transport } = answering({ status: 403, headers: {}, body: {} });

    await expect(workspaces(transport)).rejects.toThrow(/tasks:read/);
  });
});

describe('the default', () => {
  it('is the row the server marked', () => {
    const rows = recorded.workspaces.body as { workspaces: { id: number; name: string; is_default: boolean }[] };

    expect(defaultWorkspace(rows.workspaces)?.id).toBe(1);
  });

  it('falls back to the first row rather than to nothing', () => {
    // The server always acts in one, so "no row said default" must not read as
    // "no workspace" — that would draw an empty app for a working account.
    expect(defaultWorkspace([
      { id: 4, name: 'A', is_default: false },
      { id: 9, name: 'B', is_default: false },
    ])?.id).toBe(4);
  });

  it('is null only for an empty list', () => {
    expect(defaultWorkspace([])).toBeNull();
  });
});
