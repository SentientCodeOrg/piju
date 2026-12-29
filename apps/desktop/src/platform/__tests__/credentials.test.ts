import { describe, expect, it, vi } from 'vitest';

import { credentialVault } from '../credentials';
import { nativePlatform } from '../native';

describe('credentialVault', () => {
  it('keeps a token out of the SQLite filename and command payload', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const platform = nativePlatform(invoke);
    const native = {
      credentialLoad: platform.credentials.credentialLoad,
      credentialSave: platform.credentials.credentialSave,
      credentialRemove: platform.credentials.credentialRemove,
    };
    const vault = credentialVault(native);

    await vault.save('42', 'secret-token');

    expect(invoke).toHaveBeenCalledWith('credential_save', {
      profileId: '42',
      token: 'secret-token',
    });
    expect(invoke.mock.calls.filter(([command]) => command.startsWith('sqlite_'))).toEqual([]);
  });
});
