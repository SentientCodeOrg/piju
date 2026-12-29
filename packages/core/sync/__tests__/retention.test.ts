import { describe, expect, it } from 'vitest';
import type { Transport, WireRequest } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import { freshDb } from '../../store/node';
import { sync, windowFor } from '../sync';

describe('desktop retained history', () => {
  it('sends the desktop retention window on an initial pull', async () => {
    const db = await freshDb();
    const requests: WireRequest[] = [];
    const emptyHeaders: Record<string, string> = {};

    const transport: Transport = async (request) => {
      requests.push(request);

      if (request.path === '/api/v1/workspaces') {
        return {
          status: 200,
          headers: emptyHeaders,
          body: { success: true, workspaces: [{ id: 1, name: 'Test Org', is_default: true }] },
        };
      }

      if (request.path === '/api/v1/tasks/sync') {
        return { ...recorded.syncFirst, headers: { 'X-Tenant-Id': '1' } };
      }

      return { status: 404, headers: emptyHeaders, body: {} };
    };

    await sync(db, transport, { pullOnly: true, retention: windowFor('2026-09-19') });

    const pull = requests.find((request) => request.path === '/api/v1/tasks/sync');

    expect(pull?.query).toMatchObject({
      retain_completed_since: '2026-06-21',
      calendar_from: '2025-09-19',
      calendar_to: '2027-09-19',
    });
  });
});
