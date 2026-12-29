/**
 * Signing in with a passkey — `resources/js/auth-passkey.js` (283 lines,
 * deleted by the flip), as a Tier B leaf `Auth/Login.tsx` calls.
 *
 * ⚠️ A COMPLETE SIGN-IN, NOT A SHORTCUT TO THE PASSWORD FIELD. The ceremony is
 * built with `userVerification: required`, so the authenticator has asked for a
 * fingerprint, a face or a PIN before it signs anything — which is what makes a
 * passkey two factors on its own and why nothing follows it.
 *
 * ⚠️ NOTHING HERE SENDS AN ADDRESS. The server finds the account from the
 * credential the authenticator returns. A sign-in endpoint that took an email
 * and behaved differently for one that exists is a way to ask which addresses
 * have accounts, and this one is reachable by anybody.
 *
 * ⚠️ TIER B, AND IT HAS TO BE — the same reason `web/settings/leaves/
 * passkeys.ts` (this file's registration twin) gives: WebAuthn is
 * `navigator.credentials`, the options and the assertion are `ArrayBuffer`s,
 * and `atob`/`btoa` are the DOM's, none of which Tier A may name. What crosses
 * back into the view is a boolean, a URL and a message.
 *
 * ⚠️ AND NOTHING IN IT RUNS AT IMPORT. `TheSsrBundleNeedsNoBrowserTest` refuses
 * `window.`/`document.` at MODULE SCOPE, and it is right to: the SSR process
 * imports whatever a guest screen imports, and a module that reads a browser
 * while it is being loaded throws inside Node — after which every guest page
 * silently client-renders with one log line a minute as the only trace. Every
 * read below is inside a function.
 *
 * ⚠️ THE CSRF TOKEN IS READ FROM THE META TAG, WHICH IS WHY THE GUEST ROOT VIEW
 * STILL CARRIES ONE. This host loads no `transport-interceptor.js`; a fetch
 * without the header gets a 419 and the button looks broken for a reason
 * nothing on screen explains. Inertia's own axios sends `X-XSRF-TOKEN` from the
 * cookie instead — Laravel accepts either, and there is deliberately no third.
 *
 * ⚠️ AND A CANCELLED CEREMONY IS NOT A FAILURE. Closing the system prompt
 * throws `NotAllowedError`; telling somebody who changed their mind that
 * something went wrong is how a working feature gets reported as broken. The
 * two cases are told apart here and the container picks which of the two
 * server-written sentences to show — or, on an automatic start, neither.
 */

/**
 * What the ceremony ended as.
 *
 * ⚠️ `redirect` IS THE SERVER'S, ALWAYS. `PasskeyLoginController::login()`
 * builds it from the two pending intents and configuration; a destination read
 * off the page would be an open redirect on the host that takes the password.
 */
export type SignInOutcome =
  | { ok: true; redirect: string }
  | { ok: false; cancelled: boolean };

/**
 * Whether this browser can run the ceremony at all.
 *
 * ⚠️ FOUR CHECKS, NOT ONE — `auth-passkey.js:153-156`. `PublicKeyCredential`
 * exists in browsers that cannot do a platform ceremony, and the whole API is
 * unavailable outside a secure context, which includes plain http on anything
 * but localhost and is the state a developer is most likely to be in.
 *
 * ⚠️ AND IT ANSWERS `false` UNDER NODE, WHICH IS WHAT THE SERVER RENDER NEEDS.
 * `typeof window` is the first term for that reason: the screen asks this in an
 * effect, so the server's paint and the client's first paint both draw no
 * button and there is no hydration mismatch to flash.
 */
export function canSignIn(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext === true &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator !== 'undefined' &&
    navigator.credentials !== undefined &&
    typeof navigator.credentials.get === 'function'
  );
}

/**
 * base64url, padded or not, to bytes.
 *
 * ⚠️ THE ALPHABET IS NOT DECORATION. WebAuthn's JSON shape is base64url; the
 * API wants and returns `ArrayBuffer`s. Getting the padding or the `-_`
 * alphabet wrong produces a challenge the authenticator signs happily and the
 * server then rejects, which reads as "passkeys are broken" rather than as an
 * encoding bug. Lifted unchanged from `auth-passkey.js:32-47`.
 */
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

/** The server's JSON options as `navigator.credentials.get` wants them. */
function decodeRequestOptions(options: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  const decoded = {
    ...options,
    challenge: fromBase64Url(String(options.challenge)),
  } as unknown as PublicKeyCredentialRequestOptions;

  if (Array.isArray(options.allowCredentials)) {
    (decoded as { allowCredentials: unknown[] }).allowCredentials = (
      options.allowCredentials as Array<{ id: string }>
    ).map((credential) => ({ ...credential, id: fromBase64Url(credential.id) }));
  }

  return decoded;
}

/** The assertion in the JSON shape the server deserialises. */
function encodeAssertion(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAssertionResponse;

  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      authenticatorData: toBase64Url(response.authenticatorData),
      signature: toBase64Url(response.signature),
      // ⚠️ NULL WHEN THE AUTHENTICATOR SENDS NONE, not an empty string. The
      // server passes this straight to the ceremony's user-handle check, and
      // '' is a handle that matches nothing while null means "the
      // authenticator did not say".
      userHandle: response.userHandle === null ? null : toBase64Url(response.userHandle),
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}

function csrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

/**
 * Options, ceremony, sign in — the three legs, in order.
 *
 * ⚠️ THE OPTIONS ARE FETCHED, NOT EMBEDDED IN THE PROPS. Each carries a
 * challenge spent on first use, so one baked into the page would be stale the
 * moment the browser came back from the back/forward cache — and a challenge
 * that can be reused is the one thing a ceremony must not have.
 *
 * ⚠️ THE ZONE RIDES ALONG BECAUSE THIS DOOR POSTS JSON. Every other sign-in
 * carries `timezone` on the form; a passkey reader would otherwise be the one
 * person whose zone is never learnt. `App\Support\BrowserTimezone` checks its
 * shape and discards it when it fails — deliberately not a validation rule, so
 * a privacy extension that blanks `Intl` costs a default zone and never an
 * account.
 *
 * ⚠️ AND `remember` RIDES THE SAME WAY, FOR THE SAME REASON. `SignInView`
 * draws "keep me signed in" and the passkey button on one card; there is no
 * separate box for this door, so the one already ticked has to be the
 * answer. `PasskeyLoginController::login()` reads it off the JSON body next
 * to `timezone`.
 */
export async function signIn(opts: {
  optionsUrl: string;
  loginUrl: string;
  timezone: string;
  remember: boolean;
}): Promise<SignInOutcome> {
  try {
    const optionsResponse = await fetch(opts.optionsUrl, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-CSRF-TOKEN': csrfToken() },
      credentials: 'same-origin',
    });

    if (!optionsResponse.ok) throw new Error('options');

    const options = (await optionsResponse.json()) as Record<string, unknown>;

    const credential = (await navigator.credentials.get({
      publicKey: decodeRequestOptions(options),
    })) as PublicKeyCredential | null;

    if (credential === null) throw new Error('cancelled');

    const signedIn = await fetch(opts.loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-TOKEN': csrfToken(),
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        credential: encodeAssertion(credential),
        timezone: opts.timezone,
        remember: opts.remember,
      }),
    });

    const body = (await signedIn.json()) as { redirect?: string; error?: string };

    if (!signedIn.ok || typeof body.redirect !== 'string') throw new Error(body.error ?? 'login');

    return { ok: true, redirect: body.redirect };
  } catch (error) {
    const name = error instanceof Error ? error.name : '';

    return { ok: false, cancelled: name === 'NotAllowedError' };
  }
}
