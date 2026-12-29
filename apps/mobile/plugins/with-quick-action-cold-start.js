// expo-quick-actions 6.0.2 fills `QuickActions.initial` only from the app delegate's
// launch options. Under SDK 58's scene life cycle a quick action that cold-starts the
// app arrives in the scene's `connectionOptions.shortcutItem` instead; Expo forwards it
// as a performActionFor event, but before JS listens, so the tap was lost. Hand the
// item to the library's own launch hook BEFORE `super` starts React Native, so
// `initial` carries it. Warm taps need nothing: ExpoAppSceneDelegate's
// windowScene(_:performActionFor:) already reaches the library's listener.
// ponytail: delete this plugin once expo-quick-actions reads connectionOptions itself.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const MARKER = '// Extension point for config plugins.';

const OVERRIDE = `${MARKER}

  // PiJu: apps/mobile/plugins/with-quick-action-cold-start.js
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    if let item = connectionOptions.shortcutItem {
      _ = ExpoQuickActionsAppDelegate().application(UIApplication.shared, didFinishLaunchingWithOptions: [.shortcutItem: item])
    }
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }`;

function patchSceneDelegate(source) {
  if (source.includes('ExpoQuickActionsAppDelegate')) return source;
  if (!source.includes(MARKER)) throw new Error('with-quick-action-cold-start: SceneDelegate.swift has no extension point');

  return source.replace('internal import Expo', 'internal import Expo\ninternal import ExpoQuickActions').replace(MARKER, OVERRIDE);
}

function withQuickActionColdStart(config) {
  return withDangerousMod(config, ['ios', (cfg) => {
    const file = path.join(cfg.modRequest.platformProjectRoot, cfg.modRequest.projectName, 'SceneDelegate.swift');
    fs.writeFileSync(file, patchSceneDelegate(fs.readFileSync(file, 'utf8')));
    return cfg;
  }]);
}

module.exports = withQuickActionColdStart;
module.exports.patchSceneDelegate = patchSceneDelegate;
