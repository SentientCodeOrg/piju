/**
 * The keychain adapter. The only file under `src/session/` that names a native
 * module, and nothing under test imports it — `src/session/index.ts` does not
 * re-export it, exactly as `src/store/index.ts` withholds `./expo`.
 *
 * ⚠️ `keychainAccessible` IS PASSED ON `set`, NEVER `get`. iOS's own query for
 * a read (`SecureStoreModule.swift`'s `query()`) carries no
 * `kSecAttrAccessible` at all, so a read finds the item under WHATEVER
 * accessibility it was written with — this file need only get writes right.
 * `platform.ts`'s `keychain()` passes `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`,
 * because the default, `WHEN_UNLOCKED`, refuses a read while the phone is
 * locked — which a background sync (`session/backgroundTask.ts`) typically
 * runs while. iOS's own `SecItemUpdate` applies a changed `keychainAccessible`
 * to an item that already exists, so an ordinary `savePairing` migrates one
 * written under the old default the next time it runs (`ui/state.tsx`'s
 * launch effect forces one).
 */

import type { SecureStore } from './secure';

/** The slice of `expo-secure-store` this needs. */
export interface ExpoSecureStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: { keychainAccessible?: number }): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export function expoSecureStore(store: ExpoSecureStore, options?: { keychainAccessible?: number }): SecureStore {
  return {
    get: (key) => store.getItemAsync(key),
    set: (key, value) => store.setItemAsync(key, value, options),
    remove: (key) => store.deleteItemAsync(key),
  };
}
