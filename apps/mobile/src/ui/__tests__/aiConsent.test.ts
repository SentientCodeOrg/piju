import { beforeEach, expect, it, vi } from 'vitest';

import { taskDetailT } from '@piju/ui/task-detail-labels';

const alerts = vi.hoisted(() => [] as { title: string; body: string; buttons: { text: string; style?: string; onPress?: () => void }[]; options?: { onDismiss?: () => void } }[]);

vi.mock('react-native', () => ({
  Alert: {
    alert: (title: string, body: string, buttons: { text: string; onPress?: () => void }[], options?: { onDismiss?: () => void }) => alerts.push({ title, body, buttons, options }),
  },
}));

import { askAiConsent } from '../aiConsent';
import { setNativeLocale } from '../strings';

beforeEach(() => {
  alerts.length = 0;
  setNativeLocale('en');
});

it('names Anthropic and answers true on Allow, false on Not now', async () => {
  const t = taskDetailT('en');
  const allowed = askAiConsent();

  expect(alerts[0].title).toBe(t('ai_consent_title'));
  expect(alerts[0].body).toContain('Anthropic');
  expect(alerts[0].buttons.map((button) => button.text)).toEqual(['Not now', 'Allow']);
  alerts[0].buttons[1].onPress?.();
  expect(await allowed).toBe(true);

  const declined = askAiConsent();
  alerts[1].buttons[0].onPress?.();
  expect(await declined).toBe(false);
});

it('answers false when the Alert is dismissed, and speaks the language the phone speaks now', async () => {
  setNativeLocale('it');
  const dismissed = askAiConsent();

  expect(alerts[0].title).toBe(taskDetailT('it')('ai_consent_title'));
  expect(alerts[0].title).not.toBe(taskDetailT('en')('ai_consent_title'));
  alerts[0].options?.onDismiss?.();
  expect(await dismissed).toBe(false);
});
