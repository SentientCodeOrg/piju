/**
 * ⚠️ WITHOUT THIS, EVERY SECOND `render()` LEAVES ITS TREE IN THE DOCUMENT and
 * the failure reads as "found multiple elements" in a test that has nothing
 * wrong with it. Testing Library registers its own cleanup only when `afterEach`
 * is a global, which vitest does not provide unless asked; one import is
 * cheaper than making every `describe` come from nowhere.
 */

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { setDateLocale } from './packages/core/when/format';

afterEach(() => {
  cleanup();
  setDateLocale('en'); // the date words are one ambient value; a test that set another must not leak it
});
