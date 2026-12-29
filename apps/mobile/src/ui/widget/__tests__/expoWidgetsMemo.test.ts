import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

describe('with-expo-widgets-memo', () => {
  it('leaves the widget runtime stub exporting memo, which @expo/ui calls at load', () => {
    const plugin = require('../../../../plugins/with-expo-widgets-memo.js');
    const config = { name: 'PiJu' };

    expect(plugin(config)).toBe(config);

    const stub = readFileSync(path.join(path.dirname(require.resolve('expo-widgets/package.json')), 'bundle/react-stub.ts'), 'utf8');
    expect(stub.match(/export const memo\b/g)).toHaveLength(1);
    expect(plugin(config)).toBe(config);
    expect(readFileSync(path.join(path.dirname(require.resolve('expo-widgets/package.json')), 'bundle/react-stub.ts'), 'utf8')).toBe(stub);
  });
});
