/**
 * ⚠️ WITHOUT THIS, EVERY SECOND `render()` LEAVES ITS TREE IN THE DOCUMENT and
 * the failure is `Found multiple elements by: [data-testid="v"]` in a test that
 * has nothing wrong with it. Testing Library registers its own cleanup only
 * when `afterEach` is a global, which vitest does not provide unless asked.
 * Asking here rather than turning `globals: true` on: one import is cheaper
 * than making every test file's `describe` come from nowhere.
 */

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);
