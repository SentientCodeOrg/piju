/**
 * Share into quick add (D17 of dev-docs/2026-09-23-mobile-web-parity.md).
 *
 * `expo-sharing`'s config plugin draws the doors — Android's `SEND` intent
 * filters and the iOS share extension, which writes the payload to the App
 * Group (`group.app.piju.mobile`, the widget's) and opens the app. This file is
 * the one decision on this side: what a share becomes in the quick-add box.
 * Text and links are the line; images, videos and files are held files, the
 * same ones the box's own attach button holds.
 *
 * ⚠️ NOT `useIncomingShare`. The hook resolves EVERY payload, which fetches
 * every shared link with a GET: offline the whole batch fails and the share is
 * lost, a link to a PDF comes back as a "file" on an https path, and a one-time
 * link is spent by the phone. It also caches the last payload, so sharing the
 * same thing twice files nothing. So text and links come from the raw store,
 * and resolving (which copies Android's `content://` files somewhere readable)
 * runs only for a share with no link in it.
 *
 * ⚠️ THE SHARED TEXT NEVER GOES INTO A URL. The extension opens the app by its
 * scheme alone; the payload travels through the App Group / the intent.
 */

import type { ResolvedSharePayload, SharePayload } from 'expo-sharing';
import type { Pickable } from '@piju/core/wire/attachments';
import { nameFor } from './attach';

export interface SharedCapture {
  value: string;
  files: Pickable[];
}

export interface ShareStore {
  get(): SharePayload[];
  resolve(): Promise<ResolvedSharePayload[]>;
  clear(): void;
  /** Moves a shared file somewhere of the app's own under a unique folder, so a
   *  later share with the same name (iOS overwrites the App Group copy) never
   *  swaps the bytes under a held file. Answers the new URI. */
  keep(uri: string, name: string): string;
}

const isWords = (one: SharePayload): boolean => one.shareType === 'text' || one.shareType === 'url';

/** Takes (and clears) whatever was shared; null when nothing was. An empty
 *  share still answers (an empty box): Siri's "Add a task to PiJu" (D19,
 *  `modules/add-task-intent/`) writes an empty text to say "open quick add". */
export async function takeShare(store: ShareStore): Promise<SharedCapture | null> {
  const raw = store.get();

  if (raw.length === 0) return null;

  const value = raw.filter(isWords).map((one) => one.value.trim()).filter((said) => said !== '').join(' ');
  let found: Pickable[] = [];

  if (raw.some((one) => !isWords(one))) {
    const fromRaw = (): Pickable[] => raw.filter((one) => !isWords(one)).map((one) => {
      const type = one.mimeType ?? 'application/octet-stream';

      return { uri: one.value, name: nameFor(one.value, type), type, size: null };
    });

    if (raw.some((one) => one.shareType === 'url')) {
      found = fromRaw();
    } else {
      try {
        found = (await store.resolve())
          .filter((one) => one.contentUri !== null && one.contentType !== 'text' && one.contentType !== 'website' && !/^https?:/i.test(one.contentUri))
          .map((one) => {
            const type = one.contentMimeType ?? one.mimeType ?? 'application/octet-stream';
            const uri = one.contentUri as string;

            return { uri, name: one.originalName ?? nameFor(uri, type), type, size: one.contentSize };
          });
      } catch {
        found = fromRaw();
      }
    }
  }

  store.clear();

  const files = found.map((file) => {
    try {
      return { ...file, uri: store.keep(file.uri, file.name) };
    } catch {
      return file;
    }
  });

  return { value, files };
}
