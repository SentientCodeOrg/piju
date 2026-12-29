/**
 * The wire: everything this client needs to talk to PiJu, and nothing that
 * needs a screen or a database.
 *
 * Phase 1 of `piju:dev-docs/2026-09-04-pijuapp-mobile-client.md`. No React, no
 * SQLite, no native module — which is what lets every test in here run headless
 * against recorded fixtures.
 */

export * from './types';
export * from './rank';
export * from './batch';
export * from './results';
export * from './pull';
export * from './workspaces';
export * from './invitations';
export * from './people';
export * from './attachments';
export * from './push';
export * from './profile';
export * from './live';

// ⚠️ `./transport` IS EXPORTED AND IS STILL THE ONLY FILE HERE THAT MAKES A
// REQUEST. It lived in the phone's `src/session/` until this package existed,
// which read as "the transport belongs to the signed-in session" — it does not:
// it takes a `Fetch` and a base URL and has no opinion about either. The web
// needs the same thing, against a cookie rather than a bearer token, so it
// moved to the layer both clients share. Nothing about it changed.
export * from './transport';
