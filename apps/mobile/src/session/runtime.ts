import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';

export class EmailUnconfirmed extends Error {
  readonly email: string;
  constructor(email: string) {
    super('Confirm your email address to resume syncing.');
    this.name = 'EmailUnconfirmed';
    this.email = email;
  }
}

/** Preserve other 403 responses, such as a read-only device. */
export function confirmationAware(transport: Transport): Transport {
  return async (request) => {
    const response = await transport(request);
    const body = response.body as { error?: { code?: string; email?: string } } | null;
    if (response.status === 403 && body?.error?.code === 'email_unconfirmed') {
      throw new EmailUnconfirmed(typeof body.error.email === 'string' ? body.error.email : '');
    }
    return response;
  };
}

/** Revoke while the credential still exists; offline sign-out still erases this device. */
export async function signOutDevice(
  transport: Transport | null, clearData: () => Promise<void>, clearCredential: () => Promise<void>,
): Promise<void> {
  try {
    if (transport) await transport({ method: 'DELETE', path: '/api/v1/devices/current', headers: { Accept: 'application/json' } });
  } catch {
    // Best effort: the paired-devices page can revoke an unreachable device later.
  } finally {
    // Keep the credential if erasure fails: an unowned old database must never
    // be inherited by the next account. The caller can retry cleanup.
    await clearData();
    await clearCredential();
  }
}

export async function resendConfirmation(transport: Transport, key: string): Promise<void> {
  const response = await transport({ method: 'POST', path: '/api/v1/profile/confirmation/resend', headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: key } });
  if (response.status !== 200) throw new Error('The email could not be sent. Try again when you have a connection.');
}


/** Serialize sign-out and any pairing that arrives before erasure finishes. */
export function createSignOutGate() {
  let pending: Promise<void> | null = null;
  return {
    run(operation: () => Promise<void>): Promise<void> {
      if (pending) return pending;
      pending = operation().finally(() => { pending = null; });
      return pending;
    },
    async wait(): Promise<void> { if (pending) await pending; },
  };
}
