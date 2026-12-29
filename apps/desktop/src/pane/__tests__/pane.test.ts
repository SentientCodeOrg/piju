import { describe, expect, it, vi } from 'vitest';
import { closePane, openPane, requestPaneHandoff } from '../pane';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('desktop pane helpers', () => {
  it('requests a pane handoff and returns the redemption url', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, url: 'https://web.piju.app/pane/redeem?code=abc123' }),
    });

    const url = await requestPaneHandoff(
      'https://web.piju.app',
      'test-token',
      '/activity',
      mockFetch as unknown as typeof fetch,
    );

    expect(url).toBe('https://web.piju.app/pane/redeem?code=abc123');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://web.piju.app/api/v1/pane/handoff',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-token',
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ destination: '/activity' }),
      }),
    );
  });

  it('throws when the handoff request fails', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
    });

    await expect(
      requestPaneHandoff('https://web.piju.app', 'read-token', '/activity', mockFetch as unknown as typeof fetch),
    ).rejects.toThrow('Failed to mint pane handoff: 403');
  });

  it('invokes tauri open_pane and close_pane commands', async () => {
    const { invoke } = await import('@tauri-apps/api/core');

    await openPane('https://web.piju.app/pane/redeem?code=abc123');
    expect(invoke).toHaveBeenCalledWith('open_pane', { url: 'https://web.piju.app/pane/redeem?code=abc123' });

    await closePane();
    expect(invoke).toHaveBeenCalledWith('close_pane');
  });
});
