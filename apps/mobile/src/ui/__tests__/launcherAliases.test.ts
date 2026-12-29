import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const { moveLauncherToAliases } = createRequire(import.meta.url)('../../../plugins/with-app-icons.js');

const filter = (category: string) => ({ action: [{ $: { 'android:name': 'x' } }], category: [{ $: { 'android:name': category } }] });
const LAUNCHER = 'android.intent.category.LAUNCHER';
const LINK = 'android.intent.category.BROWSABLE';

it('takes the launcher off MainActivity (never disabled) and gives every icon a launcher-only alias', () => {
  const app: any = {
    activity: [{ $: { 'android:name': '.MainActivity' }, 'intent-filter': [filter(LAUNCHER), filter(LINK)] }],
    'activity-alias': [{ $: { 'android:name': '.MainActivityMono', 'android:enabled': 'false', 'android:targetActivity': '.MainActivity' }, 'intent-filter': [filter(LAUNCHER), filter(LINK)] }],
  };
  moveLauncherToAliases(app);
  const again = JSON.stringify(app);
  moveLauncherToAliases(app);

  expect(JSON.stringify(app)).toBe(again);
  expect(app.activity[0]['intent-filter']).toEqual([filter(LINK)]);
  expect(app['activity-alias'].map((a: any) => [a.$['android:name'], a.$['android:enabled'], a['intent-filter']])).toEqual([
    ['.MainActivityDefault', 'true', [filter(LAUNCHER)]],
    ['.MainActivityMono', 'false', [filter(LAUNCHER)]],
  ]);
});
