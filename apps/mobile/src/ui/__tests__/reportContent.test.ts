import { beforeEach, expect, it, vi } from 'vitest';

type Buttons = Array<{ text?: string; onPress?: () => void }>;
const { alert } = vi.hoisted(() => ({ alert: vi.fn<(title: string, body?: string, buttons?: Buttons) => void>() }));
vi.mock('react-native', () => ({ Alert: { alert } }));
vi.mock('../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));

import { reportContent } from '../reportContent';
import { strings } from '../strings';

const press = (label: string) => alert.mock.calls[0]![2]!.find((one) => one.text === label)!.onPress?.();
beforeEach(() => alert.mockClear());

it('sends nothing until the person confirms, then posts the text where bug reports go', async () => {
  const transport = vi.fn(async () => ({ status: 200, body: { success: true }, headers: {} }));
  reportContent(transport as never, 7, { kind: 'comment', id: 12, author: 'Sam', text: 'x'.repeat(6000) });
  expect(transport).not.toHaveBeenCalled();

  press(strings.report);
  await vi.waitFor(() => expect(alert).toHaveBeenLastCalledWith(strings.reportSent));
  const sent = (transport.mock.calls as unknown as Array<[{ path: string; body: Record<string, string> }]>)[0]![0];
  expect(sent.path).toBe('/api/v1/bug-reports');
  expect(sent.body.title).toBe('Reported content: comment 12');
  expect(sent.body.description).toContain('author: Sam');
  expect(sent.body.description).toHaveLength(5000);
  expect(sent.body.severity).toBe('high');
});

it('says so when it could not be sent', async () => {
  reportContent(null, 7, { kind: 'note', id: 3, text: 'words' });
  press(strings.report);
  await vi.waitFor(() => expect(alert).toHaveBeenLastCalledWith(strings.reportFailed));
});
