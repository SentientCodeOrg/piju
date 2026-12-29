import { afterEach, expect, it, vi } from 'vitest';

const fill = vi.hoisted(() => vi.fn(<T extends Uint8Array>(bytes: T) => bytes.fill(7)));
vi.mock('expo-crypto', () => ({ getRandomValues: fill }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

// Hermes has no `crypto`: core's default token source threw, and Add section did nothing.
it('gives a runtime with no crypto.getRandomValues the device one, so a write can mint its token', async () => {
  vi.stubGlobal('crypto', undefined);
  await import('../cryptoGlobal');

  const { mintClientToken } = await import('@piju/core/wire/batch');
  expect(mintClientToken()).toBe('07'.repeat(16));
  expect(fill).toHaveBeenCalled();
});

it('leaves a runtime that has one alone', async () => {
  const own = { getRandomValues: vi.fn() };
  vi.stubGlobal('crypto', own);
  await import('../cryptoGlobal');

  expect((globalThis as { crypto?: unknown }).crypto).toBe(own);
});
