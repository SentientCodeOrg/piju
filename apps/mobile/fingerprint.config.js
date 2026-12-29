// Local Expo modules (`modules/*`) are native code, but the fingerprint's own
// autolinking scan saw only modules/drag-menu/ios: a change to any other
// module's Swift/Kotlin left the runtime unchanged, so an OTA could reach a
// binary without the native half it calls. Hash every module whole.
// ponytail: one runtime for both platforms' modules — an iOS-only change also
// bumps Android's runtime (one extra Release build, never a crash).
const fs = require('fs');
const path = require('path');

const modules = path.join(__dirname, 'modules');

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  // Folders only: Finder drops a `.DS_Store` beside them.
  extraSources: fs.readdirSync(modules, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => ({
    type: 'dir',
    filePath: path.join('modules', name),
    reasons: ['localModule'],
  })),
};
