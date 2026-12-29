import { describe, expect, it } from 'vitest';
import { fetchColumns, saveColumns } from '../columns';
import type { Transport, WireRequest, WireResponse } from '../types';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

const body = (over: Record<string, unknown> = {}): WireResponse => ({
  status: 200,
  headers: {},
  body: {
    space_id: 0,
    columns: [
      { key: 'due', hidden: false },
      { key: 'priority', hidden: true },
    ],
    ...over,
  },
});

describe('columns', () => {
  it('reads the server\'s space_id and columns', async () => {
    const { transport } = answering(body());

    const answer = await fetchColumns(transport);

    expect(answer.spaceId).toBe(0);
    expect(answer.columns).toEqual([
      { key: 'due', hidden: false },
      { key: 'priority', hidden: true },
    ]);
  });

  it('asks for one board by space_id', async () => {
    const { transport, asked } = answering(body({ space_id: 12 }));

    await fetchColumns(transport, 12);

    expect(asked[0].query).toEqual({ space_id: '12' });
  });

  it('defaults to space_id 0, my tasks / any board', async () => {
    const { transport, asked } = answering(body());

    await fetchColumns(transport);

    expect(asked[0].query).toEqual({ space_id: '0' });
  });

  it('sends the whole arrangement on a PATCH', async () => {
    const { transport, asked } = answering(body({ space_id: 12 }));

    await saveColumns(transport, 12, [
      { key: 'due', hidden: false },
      { key: 'priority', hidden: true },
    ]);

    expect(asked[0].method).toBe('PATCH');
    expect(asked[0].body).toEqual({
      space_id: 12,
      columns: [
        { key: 'due', hidden: false },
        { key: 'priority', hidden: true },
      ],
    });
  });

  it('throws with a readable message on a read-only token', async () => {
    const { transport } = answering({ status: 403, headers: {}, body: {} });

    await expect(saveColumns(transport, 0, [])).rejects.toThrow('read only');
  });

  it('throws on a board that cannot be found', async () => {
    const { transport } = answering({ status: 404, headers: {}, body: {} });

    await expect(saveColumns(transport, 999, [])).rejects.toThrow('could not be found');
  });

  it('throws when the answer carries no columns', async () => {
    const { transport } = answering({ status: 200, headers: {}, body: { space_id: 0 } });

    await expect(fetchColumns(transport)).rejects.toThrow('columns');
  });
});
