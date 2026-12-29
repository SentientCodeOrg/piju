/**
 * Where the device is plugged in.
 *
 * ⚠️ THE ONLY FILE UNDER `src/ui/` THAT NAMES A NATIVE MODULE, and it exists so
 * that stays true. Everything else in this client takes its SQLite driver, its
 * keychain, its `fetch` and its randomness as arguments — which is why 400-odd
 * tests run on plain Node with no device, no server and no network. A component
 * that imported `expo-sqlite` directly would end that, quietly, on the first
 * screen that needed a row.
 */

import { deviceLocale } from './strings';
import type { Uploader } from '@piju/core/wire/attachments';
import { TENANT_HEADER } from '@piju/core/wire/types';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';

import { expoSecureStore } from '../session/expo';
import { expoDriver } from '@piju/core/store/expo';
import { migrate } from '@piju/core/store/schema';
import { openDb, type Db } from '@piju/core/store/db';
import type { FileFetcher } from './task-attachment-open';
import type { RandomBytes } from '@piju/core/wire/batch';
import type { Sha256 } from '../session/signin';
import type { SecureStore as Keychain } from '../session/secure';

/** The one file on the device. WAL and the schema are `migrate()`'s business. */
export const DATABASE = 'piju.db';

let store: Promise<Db> | null = null;

/**
 * ⚠️ MEMOISED, ONE CONNECTION FOR THE WHOLE PROCESS. `db.ts`'s serialisation
 * (the promise-chain `tx()` queues on) lives on the `Db` WRAPPER, not on the
 * file — two wrappers opened over the same `expo-sqlite` handle each queue
 * only their own calls, so their two `BEGIN IMMEDIATE`s can land on the shared
 * native connection at once: a nested transaction, not a queued one, which
 * SQLite refuses as "cannot start a transaction within a transaction". That
 * is exactly what a background sync (`session/backgroundTask.ts`) calling
 * this while the foreground `AppProvider` already holds one open would do.
 * Caching the one `Db` here is what makes them share its queue instead.
 *
 * ⚠️ A REJECTION CLEARS ITS OWN SLOT. A phone opened once to a full disk or a
 * corrupt file would otherwise cache that failure forever — every later
 * caller, foreground or background, awaiting the SAME rejected promise
 * instead of trying again next launch or next task run.
 */
export function openStore(): Promise<Db> {
  store ??= (async () => {
    const db = openDb(expoDriver(await SQLite.openDatabaseAsync(DATABASE)));

    await migrate(db);

    return db;
  })().catch((error: unknown) => {
    store = null;
    throw error;
  });

  return store;
}

/**
 * ⚠️ `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, NOT THE DEFAULT `WHEN_UNLOCKED` —
 * see `session/expo.ts`. A locked phone is the ordinary condition a
 * background sync runs under; `WHEN_UNLOCKED` would make `loadPairing` find
 * nothing and the task would do nothing, forever, on exactly the phones that
 * left it locked in a pocket.
 */
export function keychain(): Keychain {
  return expoSecureStore(SecureStore, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}

/**
 * ⚠️ `expo-crypto`, NEVER `Math.random()`. These bytes become an
 * `X-Idempotency-Key` and a `client_token` — one of them decides whether a
 * replayed batch lands twice and the other is the server's last defence against
 * a duplicated create. `systemRandomBytes` throws rather than falling back for
 * exactly this reason; this is what it is asking for.
 */
export const deviceRandomBytes: RandomBytes = (length) => Crypto.getRandomBytes(length);

/**
 * `base64url(sha256(input))` — the PKCE challenge, in RFC 7636's S256.
 *
 * ⚠️ BASE64 AND THEN TRANSLATED, BECAUSE `expo-crypto` HAS NO BASE64URL. The
 * two differ in three characters and the padding, and a challenge that kept
 * `+`, `/` or `=` would be refused by the server's own pattern — which is the
 * good failure: it would be refused at the door rather than mismatching later
 * against a verifier that was fine all along.
 */
export const deviceSha256: Sha256 = async (input) => {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });

  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/**
 * What this phone calls itself in the paired-apps list.
 *
 * ⚠️ THE NAME IS FOR THE REVOKE SCREEN, so it has to mean something to the
 * person reading it there. "Alessandro's iPhone" is a row somebody can act on;
 * "Phone" on all four of their devices is four rows nobody can tell apart.
 */
export function deviceLabel(): string {
  const named = Device.deviceName ?? '';
  const model = Device.modelName ?? 'Phone';

  return named !== '' ? named : model;
}

/**
 * `X-Piju-Client` — which app and build this is, for /system/apps: the store
 * version, then the running OTA update's id (none on the embedded bundle).
 */
export function appClient(): string {
  const version = Application.nativeApplicationVersion ?? '0';
  const update = Updates.isEmbeddedLaunch ? null : Updates.updateId;

  return `${Platform.OS}/${version}${update ? ` ${update}` : ''}`;
}

/**
 * Where this app signs in. One address, in every build.
 *
 * ⚠️ A CONSTANT, NOT A FIELD, AND NO LONGER AN OVERRIDE EITHER. An app talks to
 * one product, and asking for a server address on the first screen is asking a
 * question almost nobody can answer.
 *
 * ⚠️ AND `__DEV__` USED TO SWAP IN `http://localhost:8100`, WHICH IS WRONG ON
 * EVERY PHONE. That branch was written when the target was the simulator, where
 * `localhost` is the Mac running the server. On a device `localhost` is the
 * device, so a development build opened on a real iPhone shipped a first screen
 * pointing at an address that cannot answer — and the only way past it was the
 * field this commit removed.
 *
 * ⚠️ ANOTHER DEPLOYMENT IS STILL REACHABLE, BY QR. `piju://pair?url=…&token=…`
 * carries its own address, so a self-hosted server — or this repository's own
 * development machine — is paired from its web app rather than typed. Plain
 * HTTP is refused there unless the host is loopback or `*.local`; see
 * `PLAINTEXT_OK` in `src/session/secure.ts`, which is what makes
 * `http://<mac>.local:8100` the address a phone can actually use.
 */
export const DEFAULT_BASE_URL = 'https://web.piju.app';

/**
 * Where the sign-in requests go: `/api/v1/tokens*` is on `auth_paths`, so the
 * application host answers them with a 307 to this one.
 *
 * ⚠️ ASKED DIRECTLY, NOT THROUGH THE REDIRECT. A dev-client build's network
 * inspector turns a POST body into a one-shot stream that cannot be re-sent,
 * so the 307 hangs until the transport's 30 s abort — "The request got no
 * answer." The pairing still records `DEFAULT_BASE_URL`.
 */
export const AUTH_BASE_URL = 'https://piju.app';

/**
 * The multipart upload, which is the one request this app makes with a body
 * that is not a JSON string.
 *
 * ⚠️ THE NATIVE UPLOADER, NOT `fetch` + `FormData`. A dev-client build's network
 * inspector wraps every `fetch` and cannot stream a `{uri, name, type}` part:
 * the request rejected before it left the phone, on iOS and Android alike, and
 * read as "There was no connection" (the same inspector that hung sign-in,
 * 8daa0bb8). `uploadAsync` streams the file from disk natively, so a 25 MB
 * video still stays out of the JS heap, and it writes its own boundary.
 *
 * ⚠️ THE COPY IS FOR THE NAME. The native uploader names the part after the
 * file on disk, and a picked photo sits in the cache as a UUID; the server
 * keeps that as the attachment's name. So the file is copied under the name
 * the picker gave, into a folder of its own, and the folder goes afterwards.
 */
export const deviceUploader: Uploader = async ({ url, headers, file, fieldName, fields }) => {
  const folder = new Directory(Paths.cache, 'uploading', Crypto.randomUUID());

  folder.create({ intermediates: true });

  try {
    const named = new File(folder, file.name.replace(/[/\\]/g, '-') || 'attachment');

    await new File(file.uri).copy(named);

    const response = await uploadAsync(url, named.uri, {
      httpMethod: 'POST',
      headers,
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName: fieldName ?? 'file',
      mimeType: file.type,
      parameters: fields,
    });

    let body: unknown = null;

    try {
      body = response.body === '' ? null : JSON.parse(response.body);
    } catch {
      // A body that is not JSON is a body this client has nothing to say about;
      // the status is what `uploadAttachment` decides on.
      body = null;
    }

    return { status: response.status, body };
  } finally {
    folder.delete();
  }
};

/**
 * Where a file is written on its way from the server to whatever opens it.
 *
 * ⚠️ THE CACHE, WHICH THE OS MAY RECLAIM, AND THAT IS THE POINT. These bytes
 * are a copy of something the server holds; losing them costs one tap. A
 * directory under the app's documents would be this app quietly keeping every
 * attachment anybody ever looked at, on a phone, for ever — the retention
 * design the parity plan says this capability does not have yet.
 */
const OPENED = 'opened-attachments';

/** Where {@link cacheOwnPhoto} keeps the reader's face, away from OPENED. */
const FACE = 'own-photo';

/** Where {@link deviceExportFetcher} streams a download, away from OPENED's per-fetch sweep. */
const EXPORTS = 'exported-notes';

/** Where {@link cachePersonPhoto} keeps everybody else's, one file per id and photo version. */
const FACES = 'people-photos';

/**
 * Wipes both photo caches on sign-out — the sign-out path's own call, beside
 * `forgetEverything`.
 *
 * ⚠️ A FACE IS A FACT ABOUT THIS ACCOUNT'S SESSION. `cacheOwnPhoto` and
 * `cachePersonPhoto` are keyed by an id (and, below, the URL's own version) —
 * ids that mean nothing once this device is unpaired, and that a DIFFERENT
 * account re-paired on the same phone could otherwise collide with if it
 * reused the same numeric ids. `personPhotoCache`'s in-memory half goes with
 * it, or a colleague named 5 on the next account would draw whatever id 5
 * happened to answer moments before this ran.
 */
export function forgetCachedPhotos(): void {
  for (const name of [FACE, FACES]) {
    const folder = new Directory(Paths.cache, name);

    if (folder.exists) {
      folder.delete();
    }
  }

  personPhotoCache.clear();
}

/**
 * A short, synchronous, non-cryptographic hash — a filename suffix, never a
 * credential. `apiUrlFor()`'s own `v=` query param already changes when a
 * photo does, so hashing the WHOLE url (not just that param) costs nothing
 * extra and needs no URL parsing.
 */
function hashOfUrl(url: string): string {
  let hash = 0;

  for (let i = 0; i < url.length; i += 1) {
    hash = (Math.imul(31, hash) + url.charCodeAt(i)) | 0;
  }

  return (hash >>> 0).toString(36);
}

/** `${personId}-${hashOfUrl(url)}` (a workspace's picture passes `w${tenantId}`, so it never shares a name with a person) — see {@link forgetCachedPhotos} and {@link cachePersonPhoto}'s own docblocks for why both halves are there. */
function personPhotoName(personId: number | string, url: string): string {
  return `${personId}-${hashOfUrl(url)}`;
}

/**
 * One promise per URL, kept for the life of the process — a reopened drawer,
 * a second row naming the same colleague, or a stacked drawer over this one
 * all share the one fetch in flight rather than starting their own.
 *
 * ⚠️ A FAILED FETCH IS NOT KEPT. Caching `null` would mean a photo that
 * failed once (no connection, a moment offline) never gets a second try for
 * the rest of the session — the same reason `cacheOwnPhoto`/
 * `cachePersonPhoto` themselves never throw, just less permanent.
 */
const personPhotoCache = new Map<string, Promise<string | null>>();

/**
 * Fetch one attachment's bytes into a file the app can show.
 *
 * ⚠️ `fetch` FOR THE STATUS, NOT `File.downloadFileAsync`. The helper does
 * refuse a non-2xx — it rejects with `UnableToDownload` and writes no file —
 * but the status only reaches the caller inside that error's MESSAGE, and this
 * client has four different sentences to choose between: re-pair, not yours,
 * gone, try again. A number picks one; parsing English does not.
 *
 * ⚠️ AND IT IS THE RUNTIME'S OWN `fetch`, NEVER THE `expo/fetch` IMPORT. The
 * named import was tried first and hangs on this app's own plain-HTTP loopback
 * pairing: no socket is ever opened, the promise never settles, and the drawer
 * sits on "Opening…" for ever — while `globalThis.fetch`, which
 * `packages/core/wire/transport.ts` and the upload beside this both use
 * against the same address, answers. Measured on an iOS 26.5 simulator,
 * 2026-09-22.
 *
 * ⚠️ BUFFERED, AND BOUNDED BY THE SERVER'S OWN CEILING.
 * `TaskAttachmentService` refuses anything over 25 MB at upload, so that is
 * the largest thing this can hold. ponytail: buffered read; an export (no ceiling)
 * streams through {@link deviceExportFetcher} instead.
 *
 * ⚠️ THE SWEEP IS ON THE WAY IN, NEVER ON THE WAY OUT. The previous preview's
 * file is cleared at the start of the next fetch rather than when a preview
 * closes: on Android the share sheet is handed a URI and reads it after the
 * sheet has gone, and `Sharing.shareAsync` resolving is not the receiving app
 * being finished with the bytes. The last file is left for the OS to reclaim
 * with the rest of the cache.
 *
 * ⚠️ WHICH ALSO MEANS TWO FETCHES AT ONCE WOULD RUIN EACH OTHER — the second
 * sweep would delete the file the first is writing, and two attachments called
 * `scan.pdf` would end up sharing one path. `DrawerSheet` holds the press to
 * one at a time; this directory belongs to whichever fetch is in flight.
 */
export const deviceFileFetcher: FileFetcher = async ({ url, headers, name, signal }) => {
  const response = await fetch(url, { headers, signal });

  if (!response.ok) {
    return { status: response.status, uri: null };
  }

  const folder = new Directory(Paths.cache, OPENED);

  if (folder.exists) {
    folder.delete();
  }

  folder.create({ intermediates: true });

  const file = new File(folder, name);

  file.create();
  await file.write(new Uint8Array(await response.arrayBuffer()));

  return { status: response.status, uri: file.uri };
};

/**
 * A note's export or a folder's zip, streamed to disk — never held in memory (a folder zip has
 * no ceiling). It has a folder of its own: `deviceFileFetcher` sweeps OPENED on every fetch.
 *
 * ⚠️ THERE IS NO RESPONSE TO READ A CONTENT-TYPE FROM, and a non-2xx rejects with the status in
 * its message — both are recovered here. Markdown that comes back as a zip (attachments bundled)
 * is told by its `PK` magic, and `nameFor` then names it.
 */
export const deviceExportFetcher: FileFetcher = async ({ url, headers, name, nameFor, signal }) => {
  const folder = new Directory(Paths.cache, EXPORTS);

  if (folder.exists) {
    folder.delete();
  }

  folder.create({ intermediates: true });

  let file: File;

  try {
    file = await File.downloadFileAsync(url, new File(folder, name), { headers, signal });
  } catch (failure) {
    const status = /status:? (\d{3})/.exec(failure instanceof Error ? failure.message : '')?.[1];

    if (status === undefined) throw failure;

    return { status: Number(status), uri: null };
  }

  let type: string | null = null;

  if (nameFor) {
    const handle = file.open(FileMode.ReadOnly);
    const [first, second] = handle.readBytesSync(2);

    handle.close();
    type = first === 0x50 && second === 0x4b ? 'application/zip' : null;

    const named = nameFor(type);

    if (named !== name) file.move(new File(folder, named));
  }

  return { status: 200, uri: file.uri, type };
};

/**
 * Hand a cached file to the rest of the phone.
 *
 * ⚠️ THIS IS WHERE "SAVE IMAGE", "SAVE TO FILES" AND EVERY OTHER APP LIVE.
 * PiJu draws a preview; it does not reimplement the OS. `mimeType` is
 * Android's half of the question and iOS infers its own from the extension,
 * which is why the cached copy keeps the uploaded name.
 */
/**
 * The reader's own picture, fetched with the credential and kept on disk.
 *
 * ⚠️ BECAUSE `Image` CANNOT BE TRUSTED TO CARRY THE TOKEN. React Native takes
 * `headers` on an image source and iOS honours them; Android's loader drops
 * them, so the same screen that drew a face on an iPhone asked the server for
 * one with no credential and got a 401 — measured in the access log, 200 from
 * CFNetwork and 401 from okhttp, same account, same minute. An avatar that
 * silently does not load is the kind of defect nobody reports for months.
 *
 * ⚠️ ITS OWN DIRECTORY, NOT THE ONE ATTACHMENTS USE. `deviceFileFetcher`
 * clears its folder at the start of every fetch — that is what keeps two
 * attachments called `scan.pdf` from sharing a path — and a face living there
 * would be deleted by the next file somebody opened.
 */
export async function cacheOwnPhoto(url: string, token: string): Promise<string | null> {
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

    if (!response.ok) {
      return null;
    }

    const folder = new Directory(Paths.cache, FACE);

    if (!folder.exists) {
      folder.create({ intermediates: true });
    }

    // ⚠️ ONE NAME, OVERWRITTEN. The URL already carries the version the server
    // last stamped, so a new picture replaces the old file rather than filling
    // the cache with every face this person has ever had.
    const file = new File(folder, 'face');

    if (file.exists) {
      file.delete();
    }

    file.create();
    await file.write(new Uint8Array(await response.arrayBuffer()));

    return file.uri;
  } catch {
    // A face is decoration. The initials behind it are already correct.
    return null;
  }
}

/**
 * A colleague's face, fetched with the credential and kept on disk —
 * {@link cacheOwnPhoto}'s general form, for `GET /api/v1/people/{id}/photo`
 * rather than the caller's own `/v1/profile/photo`.
 *
 * ⚠️ ONE FILE PER PERSON *AND* PHOTO VERSION, NOT ONE FIXED NAME PER PERSON.
 * `cacheOwnPhoto` overwrites a single `face` because there is only ever one
 * reader and one caller; this one is asked for several people at once, by a
 * drawer that can be stacked over another asking for the SAME person — two
 * callers racing a delete-then-recreate on one shared filename is exactly
 * what corrupted a face before this comment. Naming the file
 * `{personId}-{hash of the url}` (the URL already carries the server's own
 * version token) makes two callers for the same photo write the same bytes
 * to the same path rather than race each other, and {@link forgetCachedPhotos}
 * is what actually reclaims an old version's file, at sign-out.
 *
 * ⚠️ `X-Tenant-Id`, LIKE EVERY OTHER API CALL THIS DEVICE MAKES. A colleague
 * visible only on a non-default workspace's boards is still real — `/v1/
 * people/{id}/photo` is re-checked against `WorkspacePeople::isAssignable()`
 * for whichever workspace the header names, and an omitted header falls back
 * to the default one, 404ing a photo that is not merely missing but simply
 * being asked about in the wrong workspace.
 *
 * ⚠️ AND THE TOKEN NEVER LEAVES THIS SERVER. `url` is server-supplied but not
 * trusted blindly — a bearer credential is attached only when it starts with
 * `baseUrl`, the address this device is actually paired to, the same
 * discipline a redirect that changed host would get from any HTTP client
 * worth using.
 *
 * ⚠️ STILL SILENT ON FAILURE. A face is decoration; the initials behind it
 * are already correct, and a picker full of colleagues must not block or
 * flash an error over one photo that failed to load.
 */
export function cachePersonPhoto(personId: number | string, url: string, token: string, tenantId: number, baseUrl: string): Promise<string | null> {
  const cached = personPhotoCache.get(url);

  if (cached) {
    return cached;
  }

  const promise = fetchPersonPhoto(personId, url, token, tenantId, baseUrl);

  personPhotoCache.set(url, promise);
  void promise.then((uri) => { if (uri === null) personPhotoCache.delete(url); });

  return promise;
}

async function fetchPersonPhoto(personId: number | string, url: string, token: string, tenantId: number, baseUrl: string): Promise<string | null> {
  try {
    const folder = new Directory(Paths.cache, FACES);
    const name = personPhotoName(personId, url);
    const target = new File(folder, name);

    // ⚠️ THE DISK FIRST, THE NETWORK SECOND. `personPhotoCache` above is
    // gone on a cold start; the filename carries the URL's own version, so a
    // file already sitting at this exact name is this exact photo, and this
    // device need not ask the server for a face it already has.
    if (target.exists) {
      return target.uri;
    }

    if (!url.startsWith(baseUrl)) {
      return null;
    }

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: String(tenantId) },
    });

    // A redirect to a sign-in page can answer 200: never keep a non-image as the photo.
    if (!response.ok || !(response.headers?.get?.('content-type') ?? 'image/').startsWith('image/')) {
      return null;
    }

    if (!folder.exists) {
      folder.create({ intermediates: true });
    }

    // ⚠️ A TEMP FILE, MOVED IN — never delete-then-create at `target` itself.
    // Two stacked drawers can both reach this line for the same person before
    // either has written a byte; each writes its OWN temp file (a random
    // suffix), so neither can delete what the other is still writing, and
    // `.move()` is the rename the filesystem makes atomic.
    const temp = new File(folder, `${name}.tmp-${Crypto.randomUUID()}`);

    temp.create();
    await temp.write(new Uint8Array(await response.arrayBuffer()));

    try {
      temp.move(target);
    } catch {
      // The other writer's move already landed first — same URL, same bytes.
      if (temp.exists) {
        temp.delete();
      }
    }

    return target.exists ? target.uri : null;
  } catch {
    return null;
  }
}

export async function shareDeviceFile(uri: string, name: string, mimeType: string | null): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('This phone cannot share files.');
  }

  await Sharing.shareAsync(uri, { mimeType: mimeType ?? undefined, dialogTitle: name });
}

/**
 * The characters in a cached file, for the previews that are text.
 *
 * ⚠️ BOUNDED, BECAUSE A PREVIEW IS NOT A READER. The web stops at half a
 * megabyte for the same reason (`AttachmentController::MARKDOWN_MAX_BYTES`):
 * past that the layout costs more than the reading is worth, and the share
 * sheet is the better answer.
 */
export const TEXT_PREVIEW_MAX_BYTES = 512 * 1024;

export async function deviceFileText(uri: string): Promise<string | null> {
  const file = new File(uri);

  if ((file.size ?? 0) > TEXT_PREVIEW_MAX_BYTES) {
    return null;
  }

  return file.text();
}

/**
 * The zone this handset believes it is in, as an IANA name.
 *
 * ⚠️ THE ONE THING A PHONE KNOWS BETTER THAN A DESK DOES. `users.timezone`
 * decides which tasks are late and when a reminder fires, and the case worth
 * serving is somebody who has moved — whose phone has already worked it out.
 *
 * ⚠️ AND IT IS GUARDED, BECAUSE HERMES HAS NOT ALWAYS SHIPPED FULL ICU. A build
 * without it answers `undefined` from `resolvedOptions()`, and reading `.timeZone`
 * off nothing is a crash on the one screen that offers to fix a wrong clock.
 */
export function deviceTimezone(): string | null {
  try {
    const found = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return typeof found === 'string' && found !== '' ? found : null;
  } catch {
    return null;
  }
}

/**
 * The shipped language matching the handset, retaining supported regions/scripts.
 *
 * Regions and scripts reach `deviceLocale` before fallback, so Brazilian
 * Portuguese and Simplified Chinese remain distinct. An unsupported device
 * language returns null rather than writing English onto the account.
 *
 * ⚠️ AND IT IS GUARDED FOR THE REASON `deviceTimezone()` IS. A Hermes build
 * without full ICU answers `undefined` from `resolvedOptions()`, and this runs
 * on a screen whose job is to be readable when everything else has failed.
 */
export function deviceLanguage(): string | null {
  try {
    const found = Intl.DateTimeFormat().resolvedOptions().locale;
    if (typeof found !== 'string' || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(found)) return null;
    const tag = deviceLocale(found);
    return tag === 'en' && !/^en(?:-|$)/i.test(found) ? null : tag;
  } catch {
    return null;
  }
}

/**
 * The share-into store `share.ts`'s `takeShare` reads (D17). `keep` MOVES the
 * file out of the App Group / Android's cache into a folder of its own, so the
 * copy never leaks and a later share of the same name cannot overwrite it.
 */
export const deviceShareStore: import('./share').ShareStore = {
  get: () => Sharing.getSharedPayloads(),
  resolve: () => Sharing.getResolvedSharedPayloadsAsync(),
  clear: () => Sharing.clearSharedPayloads(),
  keep: (uri, name) => {
    const folder = new Directory(Paths.cache, 'shared', Crypto.randomUUID());

    folder.create({ intermediates: true });
    const kept = new File(folder, name.replace(/[/\\]/g, '-') || 'attachment');
    new File(uri).move(kept);

    return kept.uri;
  },
};
