// expo-sharing's addPbxGroup adds its extension's `Info.plist` by bare path, and
// the xcode lib reuses the widget extension's reference to the same path: one
// PBXFileReference in two groups. Xcode 27 refuses to open such a project
// ("is a member of more than one group"). Give each extra group its own copy.
// ponytail: delete once expo-sharing makes its own reference.
const { withXcodeProject } = require('expo/config-plugins');

module.exports = function withUnsharedFileRefs(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const objects = project.hash.project.objects;
    const refs = objects.PBXFileReference;
    const seen = new Set();

    for (const [key, group] of Object.entries(objects.PBXGroup)) {
      if (key.endsWith('_comment')) continue;
      for (const child of group.children ?? []) {
        if (!refs[child.value]) continue;
        if (!seen.has(child.value)) {
          seen.add(child.value);
          continue;
        }
        const copy = project.generateUuid();
        refs[copy] = { ...refs[child.value] };
        refs[`${copy}_comment`] = refs[`${child.value}_comment`];
        child.value = copy;
      }
    }

    return cfg;
  });
};
