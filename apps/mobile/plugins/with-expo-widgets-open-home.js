// Makes the root Column that wraps EVERY Android widget render open `piju://home` —
// iOS's `widgetURL`. Written when expo-widgets had no launch action; since 58.0.33 a
// layout can ask for one itself with the `openURL` modifier, which this patch predates.
// The tick buttons are clickable children and keep their own broadcast: a touch goes to
// the deepest clickable view.
// Patched in the converter, not by overriding the generated TodayProvider: every
// redraw after a snapshot or a tick goes through `WidgetsUpdater`, which builds its
// own ExpoWidgetsPeekWidget and never asks the provider, so a provider-level
// wrapper would lose the click on the first update.
// Patched here, not in a postinstall: the repo's .npmrc sets ignore-scripts. Every
// native build prebuilds, and gradle compiles expo-widgets from this source after.
// Every kind: Today, Latest tasks and Spaces all open Home, where the same cards
// live (`source` names the kind here, so a per-kind URL is one `when` away if one
// ever needs another place).
// ponytail: Home only; a per-row task link would need the same patch keyed by a
// prop the converter does not carry. Delete this once every Android layout's root
// carries `openURL('piju://home')`.
const fs = require('fs');
const path = require('path');

const ANCHOR = `  return EmittableColumn().also { root ->
    root.children += toPeekNodes(converterContext, source)`;
const PATCH = `  return EmittableColumn().also { root ->
    // PiJu patch (apps/mobile/plugins/with-expo-widgets-open-home.js): a tap anywhere else opens Home.
    root.modifier = GlanceModifier.fillMaxSize().clickable(
      androidx.glance.appwidget.action.actionStartActivity(
        android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("piju://home")).setPackage(context.packageName)
      )
    )
    root.children += toPeekNodes(converterContext, source)`;

module.exports = function withExpoWidgetsOpenHome(config) {
  const tree = path.join(
    path.dirname(require.resolve('expo-widgets/package.json')),
    'android/src/main/java/expo/modules/widgets/ExpoWidgetEmittableTree.kt',
  );
  const source = fs.readFileSync(tree, 'utf8');

  if (source.includes('with-expo-widgets-open-home.js')) return config;
  if (!source.includes(ANCHOR)) {
    throw new Error(`with-expo-widgets-open-home: expo-widgets' toPeekRoot changed; re-check ${tree} before building.`);
  }

  fs.writeFileSync(tree, source.replace(ANCHOR, PATCH));

  return config;
};
