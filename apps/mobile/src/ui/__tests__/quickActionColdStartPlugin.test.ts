import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { patchSceneDelegate } = createRequire(import.meta.url)('../../../plugins/with-quick-action-cold-start.js');

// The SceneDelegate.swift SDK 58's prebuild template writes.
const TEMPLATE = `internal import Expo

@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
`;

describe('with-quick-action-cold-start', () => {
  it('hands the launch shortcut to expo-quick-actions before super starts React Native', () => {
    const out = patchSceneDelegate(TEMPLATE);

    expect(out).toContain('internal import Expo\ninternal import ExpoQuickActions\n');
    expect(out).toContain('override func scene(\n    _ scene: UIScene,\n    willConnectTo session: UISceneSession,\n    options connectionOptions: UIScene.ConnectionOptions\n  ) {');
    const seed = out.indexOf('ExpoQuickActionsAppDelegate().application(UIApplication.shared, didFinishLaunchingWithOptions: [.shortcutItem: item])');
    const sup = out.indexOf('super.scene(scene, willConnectTo: session, options: connectionOptions)');
    expect(seed).toBeGreaterThan(-1);
    expect(sup).toBeGreaterThan(seed);
  });

  it('is idempotent', () => {
    const once = patchSceneDelegate(TEMPLATE);
    expect(patchSceneDelegate(once)).toBe(once);
  });

  it('fails the prebuild when the template loses its extension point', () => {
    expect(() => patchSceneDelegate('class SceneDelegate {}')).toThrow(/extension point/);
  });
});
