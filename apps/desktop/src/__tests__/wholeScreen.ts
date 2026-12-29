/**
 * The time budget of a file that mounts the whole desktop screen
 * (`DesktopWork` or `App`) over a SQLite world — imported by `fixture.ts` and
 * by every such file that does not go through it. Per file, never global
 * (`vi.setConfig` scopes to the file that runs it).
 *
 * ⚠️ CPU, NOT WAITING. Alone, a first render costs ~0.5 s and one
 * `getByRole` sweep ~0.1 s (jsdom's computed-style walk), so the busiest
 * tests take 1–4 s against vitest's 5 s, and a first `findBy` takes half of
 * testing-library's 1 s. A full run on a shared host (four performance cores)
 * stretches every one of them several times over, and they failed as bare
 * timeouts — 6 to 148 a run at HEAD d10f4e87, each green alone. A find that
 * never matches still fails, and a hung test still times out: only later.
 */
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 20_000 });
