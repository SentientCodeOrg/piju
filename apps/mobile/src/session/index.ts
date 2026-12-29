/**
 * Who this device is.
 *
 * ⚠️ `./expo` IS NOT RE-EXPORTED, for the same reason `@piju/core`'s store
 * barrel withholds its own: a barrel that reaches a native module is a barrel
 * no test can import.
 *
 * ⚠️ AND THE TRANSPORT IS NO LONGER HERE. It read as "how this device reaches
 * the server", which was never true of the file — it takes a `Fetch` and a
 * base URL and has no opinion about either — and the web needs the same thing
 * against a cookie. It is `@piju/core/wire/transport` now. What stays here is
 * the pairing and the sign-in, which are about a *device* holding a bearer
 * token and have no web counterpart at all.
 */

export * from './secure';
export * from './signin';
