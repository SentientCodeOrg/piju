import { describe, expect, it, vi } from 'vitest';

import { createCommandBridge } from '../bridge';

describe('the command queue bridge', () => {
  it('drains commands before asking the legacy outbox to drain', async () => {
    const order: string[] = [];
    const bridge = createCommandBridge(
      { drain: vi.fn(async () => { order.push('commands'); return 'sent' as const; }) },
      { drain: vi.fn(async () => { order.push('outbox'); }) },
    );

    await bridge.drain();

    expect(order).toEqual(['commands', 'outbox']);
  });

  it('does not release legacy writes after a blocked command', async () => {
    const outbox = { drain: vi.fn(async () => {}) };
    const bridge = createCommandBridge({ drain: vi.fn(async () => 'blocked' as const) }, outbox);

    await bridge.drain();

    expect(outbox.drain).not.toHaveBeenCalled();
  });
});
