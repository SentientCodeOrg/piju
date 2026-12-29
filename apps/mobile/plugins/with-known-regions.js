// Expo's `locales` writes each `<lang>.lproj/InfoPlist.strings` but leaves the
// project's `knownRegions` at `en, Base`, so Xcode does not list the app as
// localised in those languages. Add every `expo.locales` key to it.
// ponytail: delete once Expo's own withLocales adds the regions itself.
const { withXcodeProject } = require('expo/config-plugins');

module.exports = function withKnownRegions(config) {
  return withXcodeProject(config, (cfg) => {
    const regions = Object.keys(cfg.locales ?? {});
    const root = cfg.modResults.pbxProjectSection()[cfg.modResults.getFirstProject().uuid];
    root.knownRegions = [...new Set([...(root.knownRegions ?? []), ...regions])];
    return cfg;
  });
};
