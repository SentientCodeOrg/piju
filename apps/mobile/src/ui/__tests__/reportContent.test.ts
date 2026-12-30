import { beforeEach, expect, it, vi } from 'vitest';

type Buttons = Array<{ text?: string; onPress?: () => void }>;
const { alert } = vi.hoisted(() => ({ alert: vi.fn<(title: string, body?: string, buttons?: Buttons) => void>() }));
vi.mock('react-native', () => ({ Alert: { alert } }));
vi.mock('../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));

import { reportContent, reportWords } from '../reportContent';

const words = reportWords();
const press = (label: string) => alert.mock.calls[0]![2]!.find((one) => one.text === label)!.onPress?.();
beforeEach(() => alert.mockClear());

it('has its words, with the product named', () => {
  expect(words.toTeam).toBe('Tell PiJu');
  expect(Object.values(words).join(' ')).not.toMatch(/report_|:app/);
});

it('sends nothing until the person picks who to tell, then names the row and says who the server told', async () => {
  // Asked for the admins; an admin wrote it, so the server told the team.
  const transport = vi.fn(async () => ({ status: 200, body: { success: true, to: 'team' }, headers: {} }));
  reportContent(transport as never, 7, { kind: 'comment', id: 12 });
  expect(transport).not.toHaveBeenCalled();

  press(words.toAdmins);
  await vi.waitFor(() => expect(alert).toHaveBeenLastCalledWith(words.sentTeam));
  const sent = (transport.mock.calls as unknown as Array<[{ path: string; body: unknown }]>)[0]![0];
  expect(sent.path).toBe('/api/v1/content-reports');
  expect(sent.body).toEqual({ kind: 'comment', id: 12, to: 'admins' });
});

it('says so when it could not be sent', async () => {
  reportContent(null, 7, { kind: 'note', id: 3 });
  press(words.toTeam);
  await vi.waitFor(() => expect(alert).toHaveBeenLastCalledWith(words.failed));
});
