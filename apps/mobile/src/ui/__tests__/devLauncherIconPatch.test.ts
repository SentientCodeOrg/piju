import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { patchDevLauncher } = createRequire(import.meta.url)('../../../plugins/with-app-icons.js');

// expo-dev-launcher's createBasicAppIntent(), as SDK 58 ships it.
const SOURCE = `    } else {
      Intent(context, sLauncherClass!!)
    }.apply { addFlags(NEW_ACTIVITY_FLAGS) }`;

describe('with-app-icons dev-launcher fallback', () => {
  it('falls back to the launch intent when MainActivity is disabled by an alternate icon', () => {
    const out = patchDevLauncher(SOURCE);

    expect(out).toContain('getComponentEnabledSetting(it.component!!) != android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED');
    expect(out).toContain('?: checkNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName))');
    expect(patchDevLauncher(out)).toBe(out);
  });

  it('refuses a source it does not recognise instead of shipping unpatched', () => {
    expect(() => patchDevLauncher('Intent(context, Other::class.java)')).toThrow(/no launcher-class intent/);
  });
});
