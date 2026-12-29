// Expo discovers the repository's npm workspaces and resolves shared packages.
const { getDefaultConfig } = require('expo/metro-config');
module.exports = getDefaultConfig(__dirname);
