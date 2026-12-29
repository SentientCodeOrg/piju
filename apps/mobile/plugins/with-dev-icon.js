// Gives the dev variant (apps/mobile/app.config.js) a visibly different app
// icon from release — the existing "mono" folder under assets/icons/, same
// files with-app-icons.js already reads for its "Mono" alternate icon.
//
// A SEPARATE plugin, not a parameter on with-app-icons.js: this one is only
// ever added to `config.plugins` for APP_VARIANT=dev, so it never touches
// with-app-icons.js's own file — editing that shared file would move the
// release build's fingerprint (its raw source is one of @expo/fingerprint's
// `file:` sources) even though its resolved behaviour would stay identical.
// Runs AFTER with-app-icons.js in the plugin list, so its icon wins.
const fs = require('fs');
const path = require('path');

const ICON_DIR = path.join(__dirname, '..', 'assets', 'icons', 'mono');

function rel(file) {
  return './' + path.relative(path.join(__dirname, '..'), file).split(path.sep).join('/');
}

module.exports = function withDevIcon(config) {
  const background = JSON.parse(fs.readFileSync(path.join(ICON_DIR, 'background.json'), 'utf8')).background;

  config.ios = {
    ...config.ios,
    icon: {
      light: rel(path.join(ICON_DIR, 'ios-1024.png')),
      // Mono's own dark twin (a paper tile): its light icon is an ink tile,
      // which in Dark appearance is the release icon less one blue dot.
      dark: rel(path.join(ICON_DIR, 'ios-dark-1024.png')),
      tinted: rel(path.join(ICON_DIR, 'ios-tinted-1024.png')),
    },
  };
  config.android = {
    ...config.android,
    adaptiveIcon: {
      foregroundImage: rel(path.join(ICON_DIR, 'android-fg-432.png')),
      backgroundColor: background,
      monochromeImage: rel(path.join(ICON_DIR, 'android-mono-432.png')),
    },
  };

  return config;
};
