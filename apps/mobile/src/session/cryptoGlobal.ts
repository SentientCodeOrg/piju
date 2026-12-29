/**
 * ⚠️ HERMES HAS NO `crypto.getRandomValues`, and core's default random source
 * (`systemRandomBytes`) reads exactly that. Every write handed no `random`
 * minted its `client_token` there and threw — `section.create` (Add section did
 * nothing), `section.duplicate`, `habit.create`, `view.create`. Installed once,
 * before anything can append, from `expo-crypto`: the same bytes
 * `deviceRandomBytes` already uses, never `Math.random()`.
 */
import * as Crypto from 'expo-crypto';

const scope = globalThis as { crypto?: { getRandomValues?: unknown } };

if (typeof scope.crypto?.getRandomValues !== 'function') {
  scope.crypto = { ...scope.crypto, getRandomValues: Crypto.getRandomValues };
}
