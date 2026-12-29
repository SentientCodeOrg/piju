/**
 * `with-expo-widgets-open-home`: every widget render's root opens `piju://home`,
 * patched once into expo-widgets' converter, and the tick buttons keep their
 * own broadcast action.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const tree = path.join(path.dirname(require.resolve('expo-widgets/package.json')), 'android/src/main/java/expo/modules/widgets/ExpoWidgetEmittableTree.kt');

it('patches the root of every render to open Home, once, leaving the buttons their own action', () => {
  const plugin = require('../../../../plugins/with-expo-widgets-open-home.js');
  const config = { name: 'PiJu' };

  expect(plugin(config)).toBe(config);

  const source = readFileSync(tree, 'utf8');
  const root = source.slice(source.indexOf('internal fun ReadableMap.toPeekRoot'), source.indexOf('internal fun createErrorRoot'));

  expect(root).toContain('Uri.parse("piju://home")).setPackage(context.packageName)');
  expect(root.indexOf('root.modifier = GlanceModifier.fillMaxSize().clickable(')).toBeLessThan(root.indexOf('root.children += toPeekNodes'));
  expect(source.match(/with-expo-widgets-open-home\.js/g)).toHaveLength(1);
  // A Button is still its own clickable, with the widget interaction as its action.
  expect(source).toContain('it.modifier = if (props.enabled && action != null) {\n      modifier.clickable(action)');

  expect(plugin(config)).toBe(config);
  expect(readFileSync(tree, 'utf8')).toBe(source);
});
