import { describe, expect, it, vi } from 'vitest';

import { admitUnreachable } from '../admit';

const command = {
  type: 'task.create',
  args: { space_id: 7, title: 'Offline task', client_token: 'token-7' },
};

describe('admitUnreachable', () => {
  it('admits an unreachable write only after the command is durable', async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);

    await expect(
      admitUnreachable({ kind: 'refused', error: null, body: {}, unreachable: true }, command, { enqueue })
    ).resolves.toEqual({ kind: 'queued' });
    expect(enqueue).toHaveBeenCalledWith(command);
  });

  it('keeps an HTTP refusal visible without enqueueing it', async () => {
    const enqueue = vi.fn();
    const refused = { kind: 'refused' as const, error: 'No longer allowed', body: {} };

    await expect(admitUnreachable(refused, command, { enqueue })).resolves.toBe(refused);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('keeps a transport refusal visible when durable insertion fails', async () => {
    const enqueue = vi.fn().mockRejectedValue(new Error('database unavailable'));
    const unreachable = { kind: 'refused' as const, error: null, body: {}, unreachable: true as const };

    await expect(admitUnreachable(unreachable, command, { enqueue })).resolves.toBe(unreachable);
  });
});
