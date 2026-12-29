// What `main.tsx` does before first paint, for a test that mounts a screen directly: English strings.
import '../../resources/js/lang/en.js';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
import { afterEach } from 'vitest';
import { setDateLocale } from '../../packages/core/when/format';

afterEach(() => setDateLocale('en'));
