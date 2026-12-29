// expo-widgets 58.0.6 bundles its widget runtime against a React stub with no
// `memo`, while @expo/ui 58.0.6 calls `memo()` when DataListForEach loads. The
// runtime throws on load and every widget draws "Please adopt containerBackground API".
// Patched here, not in a postinstall: the repo's .npmrc sets ignore-scripts. Every
// native build prebuilds (ios/ and android/ are gitignored), and Xcode builds the
// widget bundle from this stub afterwards.
// ponytail: delete this plugin once expo-widgets' react-stub exports memo.
const fs = require('fs');
const path = require('path');

module.exports = function withExpoWidgetsMemo(config) {
  const stub = path.join(path.dirname(require.resolve('expo-widgets/package.json')), 'bundle/react-stub.ts');
  const source = fs.readFileSync(stub, 'utf8');

  if (!/export const memo\b/.test(source)) {
    fs.writeFileSync(stub, `${source}\n// PiJu patch (apps/mobile/plugins/with-expo-widgets-memo.js).\nexport const memo = <T>(component: T): T => component;\n`);
  }

  return config;
};
