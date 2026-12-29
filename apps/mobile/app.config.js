// Expo's standard APP_VARIANT pattern (see docs/handbook/workflow/phone-builds.md,
// "Dev variant"): with APP_VARIANT=dev, produces a "PiJu Dev" app that installs
// ALONGSIDE the release app — its own bundle id, app group and widgets extension
// id, OTA disabled (dev loads from Metro). Unset (every release build, and every
// plain `npx expo config`/`expo-updates fingerprint:generate`), this returns
// `config` UNCHANGED so the release runtime fingerprint never moves.
module.exports = ({ config: base }) => {
  // Store scripts pass PIJU_BUILD_NUMBER (a per-upload counter). The fingerprint
  // skips ios.buildNumber / android.versionCode, so the runtime never moves.
  const n = process.env.PIJU_BUILD_NUMBER;
  const config = n ? { ...base, ios: { ...base.ios, buildNumber: n }, android: { ...base.android, versionCode: Number(n) } } : base;
  if (process.env.APP_VARIANT !== 'dev') {
    return config;
  }

  const bundleId = 'app.piju.mobile.dev';
  const appGroup = `group.${bundleId}`;

  return {
    ...config,
    name: 'PiJu Dev',
    // `INAlternativeAppNames` (app.json): both variants sharing "Piju"/"Pi
    // Ju"/"Pee Joo" makes Siri's own alternate-name matching ambiguous about
    // which installed app "Piju" means once dev is alongside release — its
    // own, distinct name only.
    ios: {
      ...config.ios,
      bundleIdentifier: bundleId,
      infoPlist: { ...config.ios.infoPlist, INAlternativeAppNames: [{ INAlternativeAppName: 'PiJu Dev' }] },
    },
    android: { ...config.android, package: bundleId },
    updates: { ...config.updates, enabled: false },
    // NOTE: `scheme` (piju://) stays "piju" for both variants. The app's own
    // deep links (widgets, Siri's Add-a-task, Focus Live, notifications, the
    // OAuth/pairing redirects) are literal `piju://…` strings across JS,
    // Kotlin (modules/focus-live) and Swift (modules/add-task-intent, and the
    // Android widget's open-home patch) — parameterizing every one of them
    // on the variant is a much larger change than this pass covers. Giving
    // dev a distinct scheme without also doing that would make its OWN
    // widgets/Siri-shortcut/notifications open the wrong app. Until that
    // refactor happens, don't run both apps' widgets side by side and expect
    // deep links to resolve to the right one — this is a disclosed gap, not
    // a silent one.
    plugins: [
      ...config.plugins.map((entry) => {
        const [name, options] = Array.isArray(entry) ? entry : [entry, undefined];

        if (name === 'expo-widgets') {
          return [name, { ...options, bundleIdentifier: `${bundleId}.widgets`, groupIdentifier: appGroup }];
        }
        if (name === 'expo-sharing') {
          return [name, { ...options, ios: { ...options.ios, appGroupId: appGroup } }];
        }
        return entry;
      }),
      // After with-app-icons.js, so its icon wins — see the plugin's own docblock.
      './plugins/with-dev-icon.js',
    ],
  };
};
