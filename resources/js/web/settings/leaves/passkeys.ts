/**
 * Registering a passkey — the one control on the Security tab that is a
 * browser API call rather than a form post, lifted out of
 * `resources/js/app/security-passkeys.js` (249 lines, deleted by the flip).
 *
 * ⚠️ TIER B, AND IT HAS TO BE. WebAuthn is `navigator.credentials`, the
 * options and the attestation are `ArrayBuffer`s, and `atob`/`btoa` are the
 * DOM's — none of which Tier A may name. What crosses back into the view is a
 * boolean (`canEnrol`), a name and a message.
 *
 * ⚠️ AND IT IS NOT `useSettingsForm`. Every other write on this tab posts a
 * `FormData` body through that hook; this one posts a NESTED `credential`
 * object as JSON, which `FormData` has no shape for, and its first leg
 * (`/account/security/passkeys/options`) is not a save at all — it is a
 * challenge being minted. `SecurityController::storePasskey()` keeps its own
 * `{ok, id, name}` envelope for the same reason, and the phone client will
 * call it the same way.
 *
 * ⚠️ THE BASE64URL HERE IS NOT DECORATION. WebAuthn's JSON shape is base64url
 * strings; the API wants and returns `ArrayBuffer`s. Getting the padding or
 * the `-_` alphabet wrong produces a challenge the authenticator signs happily
 * and the server then rejects, which reads as "passkeys are broken" rather
 * than as an encoding bug. Lifted unchanged from `security-passkeys.js:32-62`.
 *
 * ⚠️ AND A CANCELLED CEREMONY IS NOT A FAILURE. Closing the system prompt
 * throws `NotAllowedError`, and telling somebody who changed their mind that
 * something went wrong is how a working feature gets reported as broken —
 * `security-passkeys.js:229-233`. The two cases are told apart here and the
 * container picks which of the two server-written sentences to show.
 */

/** One passkey as `SecurityController::passkeyRow()` finishes it. */
export interface PasskeyRow {
  key: string;
  name: string;
  meta: string;
  deleteUrl: string;
}

export type EnrolOutcome =
  | { ok: true; passkey: PasskeyRow | null; message: string | null }
  | { ok: false; cancelled: boolean };

/**
 * Whether this browser can run the ceremony at all.
 *
 * ⚠️ THREE CHECKS, NOT ONE — `security-passkeys.js:144-161`.
 * `PublicKeyCredential` exists in browsers that cannot do a platform ceremony,
 * and the whole API is unavailable outside a secure context, which includes
 * plain http on anything but localhost and is the state a developer is most
 * likely to be in. The Blade shipped the block `hidden` and revealed it from
 * this test; the container passes the answer to the view as `canEnrol`, and a
 * button that opens nothing is never drawn.
 */
export function canEnrol(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext === true &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator !== 'undefined' &&
    navigator.credentials !== undefined &&
    typeof navigator.credentials.create === 'function'
  );
}

/** base64url, padded or not, to bytes. */
export function fromBase64Url(value: string): Uint8Array {
  let padded = String(value).replace(/-/g, '+').replace(/_/g, '/');

  while (padded.length % 4 !== 0) {
    padded += '=';
  }

  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

/** Bytes to unpadded base64url — what the server's decoder expects. */
export function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';

  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] as number);
  }

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The server's JSON options as `navigator.credentials.create` wants them. */
function decodeCreationOptions(options: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const user = options.user as { id: string } & Record<string, unknown>;

  const decoded = {
    ...options,
    challenge: fromBase64Url(String(options.challenge)),
    user: { ...user, id: fromBase64Url(user.id) },
  } as unknown as PublicKeyCredentialCreationOptions;

  if (Array.isArray(options.excludeCredentials)) {
    (decoded as { excludeCredentials: unknown[] }).excludeCredentials = (
      options.excludeCredentials as Array<{ id: string }>
    ).map((credential) => ({ ...credential, id: fromBase64Url(credential.id) }));
  }

  return decoded;
}

/** The attestation in the JSON shape the server deserialises. */
function encodeAttestation(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAttestationResponse;

  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      attestationObject: toBase64Url(response.attestationObject),
      // ⚠️ SENT WHEN THE BROWSER OFFERS IT. Transports are what let a later
      // sign-in prompt say "use your security key" rather than offering every
      // method at once; they are stored with the credential and are not
      // security-relevant on their own.
      transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}

function csrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

/**
 * Options, ceremony, store — the three legs, in order.
 *
 * ⚠️ THE OPTIONS ARE FETCHED, NOT EMBEDDED IN THE PAGE. Each carries a
 * challenge that is spent on first use, so one baked into the props would be
 * stale the moment the page came back from the back/forward cache — and a
 * challenge that can be reused is the one thing a ceremony must not have.
 *
 * ⚠️ AND THE ANSWER REPLACES A RELOAD. `security-passkeys.js:224` finished
 * with `window.location.reload()`, which inside the settings dialog destroyed
 * the dialog. `storePasskey()` hands back the finished row instead, and the
 * container appends it to the list it is already holding.
 */
export async function enrol(opts: {
  name: string;
  optionsUrl: string;
  storeUrl: string;
}): Promise<EnrolOutcome> {
  try {
    const optionsResponse = await fetch(opts.optionsUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'X-CSRF-TOKEN': csrfToken(),
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
    });

    if (!optionsResponse.ok) throw new Error('options');

    const options = (await optionsResponse.json()) as Record<string, unknown>;

    const credential = (await navigator.credentials.create({
      publicKey: decodeCreationOptions(options),
    })) as PublicKeyCredential | null;

    if (credential === null) throw new Error('cancelled');

    const stored = await fetch(opts.storeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-TOKEN': csrfToken(),
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ name: opts.name, credential: encodeAttestation(credential) }),
    });

    if (!stored.ok) throw new Error('store');

    const payload = (await stored.json()) as { passkey?: PasskeyRow; message?: string };

    return {
      ok: true,
      passkey: payload.passkey ?? null,
      message: typeof payload.message === 'string' ? payload.message : null,
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : '';

    return { ok: false, cancelled: name === 'NotAllowedError' };
  }
}
