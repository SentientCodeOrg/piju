import { beforeEach, expect, it, vi } from 'vitest';

// The words name the product, so a call that forgets `app` shows `:app` on screen.
vi.mock('../t', () => ({ t: (key: string, params?: { app?: string }) => `${key} ${params?.app ?? ':app'}` }));

import { answerConfirm, answerOther, forgetPendingConfirm, readPendingConfirm } from '../chrome/confirmStore';
import { reportContent } from '../reportContent';
import { forgetFlashes, readFlashes } from '../chrome/flashStore';

beforeEach(() => forgetPendingConfirm());

it('asks first, and Cancel sends nothing', async () => {
  const send = vi.fn();
  reportContent({ kind: 'note', id: 4 }, send);
  expect(readPendingConfirm()).toMatchObject({
    title: 'report_title PiJu', body: 'report_body PiJu', confirm: 'report_to_admins PiJu', other: { label: 'report_to_team PiJu' },
  });
  answerConfirm(false);
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
});

it('sends each yes to its own reader, once', async () => {
  const send = vi.fn(async () => null);
  reportContent({ kind: 'comment', id: 9 }, send);
  answerConfirm(true);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith({ kind: 'comment', id: 9, to: 'admins' }));

  reportContent({ kind: 'comment', id: 9 }, send);
  answerOther();
  expect(readPendingConfirm()).toBeNull();
  await Promise.resolve();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith({ kind: 'comment', id: 9, to: 'team' });
});

it('says it failed when the call itself rejects', async () => {
  forgetFlashes();
  reportContent({ kind: 'comment', id: 9 }, () => Promise.reject(new Error('timed out')));
  answerConfirm(true);
  await vi.waitFor(() => expect(readFlashes().map((one) => one.message)).toEqual(['report_failed PiJu']));
});
