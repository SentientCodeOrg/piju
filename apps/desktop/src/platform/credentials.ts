import { nativeCredentials, type NativeCredentialVault } from './native';

/** The only desktop-facing API for bearer credentials. Keep it out of UI props. */
export interface CredentialVault {
  load(profileId: string): Promise<string | null>;
  save(profileId: string, token: string): Promise<void>;
  remove(profileId: string): Promise<void>;
}

export function credentialVault(native: NativeCredentialVault): CredentialVault {
  return {
    load(profileId) {
      return native.credentialLoad(profileId);
    },

    async save(profileId, token) {
      await native.credentialSave(profileId, token);
    },

    async remove(profileId) {
      await native.credentialRemove(profileId);
    },
  };
}

export const desktopCredentialVault = credentialVault(nativeCredentials);
