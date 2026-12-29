/**
 * `App/Workspace/Ai`: the container wiring for `AiView`. R1 is the whole
 * point of this file's test — the write action carries `?workspace=` and
 * NO `tenant_id` in the body, because `AiSettingsController::update()` reads
 * its target workspace from the POST's own query string.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
}));

const { saved } = vi.hoisted(() => ({ saved: vi.fn() }));

vi.mock('../../../../write', () => ({ saved }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../../seams', () => ({ flash }));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import Ai from '../Ai';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps(workspaceQuery = '') {
  return {
    title: 'AI assist',
    url: '/workspace/ai',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery,
    canEdit: true,
    aiEnabled: true,
    aiInstructions: 'Keep it terse.',
    aiHasApiKey: true,
    spendLine: 'This month, $12.40 has been spent.',
    noKeyNotice: null,
    instructionsMaxLength: 2000,
    text: {
      aiAssist: 'AI assist',
      dateline: 'For Alpha Org',
      intro: 'Break a task into steps.',
      breakHeading: 'Break into steps',
      enabledLabel: 'Offer it',
      enabledHint: 'A member may still turn it off per task.',
      instructionsLabel: 'Instructions',
      instructionsPlaceholder: 'How does your team like tasks written?',
      instructionsHint: 'Sent with every call, up to 2000 characters.',
      save: 'Save',
      readOnly: 'Only an admin may change this.',
    },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  chromeFixtureValue.value = chromeFixture();
  saved.mockReset();
  flash.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('R1 — the write that lands in the wrong company', () => {
  it('posts to /workspace/ai with the workspaceQuery appended, and no tenant_id in the body', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'Saved.', body: { ok: true } });

    render(<Ai {...baseProps('?workspace=9')} />);

    fireEvent.click(screen.getByTestId('ai-save'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/workspace/ai?workspace=9', {
        ai_enabled: true,
        ai_instructions: 'Keep it terse.',
      })
    );

    const [, body] = saved.mock.calls[0] as [string, Record<string, unknown>];
    expect(Object.prototype.hasOwnProperty.call(body, 'tenant_id')).toBe(false);
  });

  it('posts to the bare path when workspaceQuery is empty — the session\'s own workspace', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: null, body: { ok: true } });

    render(<Ai {...baseProps('')} />);

    fireEvent.click(screen.getByTestId('ai-save'));

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace/ai', expect.anything()));
  });
});

it('reports a refusal through the flash seam, since AiView draws no error prop', async () => {
  saved.mockResolvedValueOnce({ kind: 'refused', error: 'Forbidden.', errors: {}, body: {} });

  render(<Ai {...baseProps('?workspace=9')} />);

  fireEvent.click(screen.getByTestId('ai-save'));

  await waitFor(() => expect(flash).toHaveBeenCalledWith('Forbidden.', 'danger'));
});

it('toggling the switch and editing instructions changes what the next save sends', async () => {
  saved.mockResolvedValueOnce({ kind: 'ok', message: null, body: { ok: true } });

  render(<Ai {...baseProps('?workspace=9')} />);

  fireEvent.click(screen.getByLabelText('Offer it'));
  fireEvent.change(screen.getByLabelText('Instructions'), { target: { value: 'Be verbose.' } });
  fireEvent.click(screen.getByTestId('ai-save'));

  await waitFor(() =>
    expect(saved).toHaveBeenCalledWith('/workspace/ai?workspace=9', {
      ai_enabled: false,
      ai_instructions: 'Be verbose.',
    })
  );
});

it('D6: the notes switch is drawn from aiNotesEnabled and sent as ai_notes_enabled', async () => {
  saved.mockResolvedValueOnce({ kind: 'ok', message: null, body: { ok: true } });
  const base = baseProps('?workspace=9');

  render(<Ai {...base} aiNotesEnabled={false} text={{ ...base.text, notesEnabledLabel: 'Let the AI read notes', notesEnabledHint: 'Off by default.' }} />);

  fireEvent.click(screen.getByLabelText('Let the AI read notes'));
  fireEvent.click(screen.getByTestId('ai-save'));

  await waitFor(() =>
    expect(saved).toHaveBeenCalledWith('/workspace/ai?workspace=9', {
      ai_enabled: true,
      ai_instructions: 'Keep it terse.',
      ai_notes_enabled: true,
    })
  );
});
