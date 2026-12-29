import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SecurityLabels } from '../../../ui/settings/SecurityView';
import { ConnectAiDialog } from '../ConnectAi';

const LABELS = {
  connectOther: 'Other apps',
  connectAppName: 'PiJu',
  connectDialogTitle: 'Connect PiJu to :ai',
  connectDialogTitleOther: 'Connect PiJu to your AI',
  connectDialogLead: 'Takes about a minute.',
  connectName: 'Name',
  connectUrl: 'Server URL',
  connectWaiting: 'Waiting for your AI to connect…',
  connectConnected: 'Connected.',
  connectGaveUp: 'Not connected yet.',
  connectOpen: 'Open :ai',
  connectDone: 'Done',
  connectClose: 'Close',
  connectCopy: 'Copy',
  pairedCodeCopied: 'Copied',
  connectStepsClaude: 'Settings › Connectors\nPaste\nSign in to PiJu',
  connectStepsChatgpt: 'Developer mode\nCreate a connector\nSign in to PiJu',
  connectStepsLechat: 'Connectors\nPaste\nSign in to PiJu',
  connectStepsOther: 'Add a remote MCP server\nSign in to PiJu\nNo sign-in? Get a key',
} as unknown as SecurityLabels;

const ROW = { key: '9', name: 'My phone', abilities: 'Can read', meta: 'Never used', revokeUrl: '/r/9' };

describe('ConnectAiDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function draw(provider: string | null = 'claude') {
    const onConnected = vi.fn();
    const onClose = vi.fn();

    render(
      <ConnectAiDialog
        provider={provider}
        onClose={onClose}
        labels={LABELS}
        endpoint="https://app.piju.test/api/mcp"
        statusUrl="/account/security"
        paired={[ROW]}
        onConnected={onConnected}
      />
    );

    return { onConnected, onClose };
  }

  it('shows the steps, the name and the address, and waits', () => {
    draw('chatgpt');

    expect(screen.getByText('Connect PiJu to ChatGPT')).toBeTruthy();
    expect(screen.getByText('Create a connector')).toBeTruthy();
    expect(screen.getByText('https://app.piju.test/api/mcp')).toBeTruthy();
    expect(screen.getByText('Waiting for your AI to connect…')).toBeTruthy();
    expect(screen.getByText('Open ChatGPT ↗')).toBeTruthy();
  });

  it('gives other apps their commands and no open button', () => {
    draw('other');

    expect(screen.getByText('Connect PiJu to your AI')).toBeTruthy();
    expect(screen.getByText('codex mcp add piju --url https://app.piju.test/api/mcp')).toBeTruthy();
    expect(screen.queryByTestId('connect-ai-open')).toBeNull();
  });

  it('switches app inside the dialog', () => {
    draw('claude');

    fireEvent.click(screen.getByTestId('connect-ai-tab-lechat'));
    expect(screen.getByText('Connect PiJu to Le Chat')).toBeTruthy();
  });

  it('says Connected when a paired row it had not seen appears', async () => {
    const fresh = { ...ROW, key: '10', name: 'claude.ai, 29 Nov' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ apiDevices: [ROW] }) })
      .mockResolvedValue({ ok: true, json: async () => ({ apiDevices: [fresh, ROW] }) });
    vi.stubGlobal('fetch', fetchMock);

    const { onConnected } = draw('claude');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText('Waiting for your AI to connect…')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText('✓ Connected.')).toBeTruthy();
    expect(onConnected).toHaveBeenCalledWith([fresh, ROW]);
    expect(fetchMock.mock.calls[0]?.[1]?.headers['X-Tasks-Panel']).toBe('1');
  });

  it('draws nothing inside while shut', () => {
    draw(null);

    expect(screen.queryByTestId('connect-ai')).toBeNull();
  });
});
