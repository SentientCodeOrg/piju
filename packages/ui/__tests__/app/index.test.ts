/**
 * The barrel resolves, and exports every leaf `resources/js/web/screens/App/
 * Stats.tsx` draws with — it imports `StatsView`/`StatsProps` from the
 * directory specifier `'../../../ui/app'`, not from `'../../../ui/app/
 * StatsView'` directly, so a name missing here is a screen that fails to
 * build. See `../index.ts`'s own docblock for why it is written `import`
 * then `export {}` rather than `export … from`.
 */

import { describe, expect, it } from 'vitest';

import * as UiApp from '../../components/app/index';

describe('the ui/app barrel', () => {
  it('exports every component the Stats screen draws with', () => {
    expect(UiApp.StatsView).toBeTypeOf('function');
    expect(UiApp.CardTitle).toBeTypeOf('function');
    expect(UiApp.StatTile).toBeTypeOf('function');
    expect(UiApp.Meter).toBeTypeOf('function');
    expect(UiApp.Bars).toBeTypeOf('function');
    expect(UiApp.Badge).toBeTypeOf('function');
    expect(UiApp.StatRow).toBeTypeOf('function');
  });

  it('exports every component the Activity screen draws with', () => {
    expect(UiApp.ActivityView).toBeTypeOf('function');
    expect(UiApp.ActivityRow).toBeTypeOf('function');
    expect(UiApp.DayHeading).toBeTypeOf('function');
    expect(UiApp.LensNote).toBeTypeOf('function');
  });
});
