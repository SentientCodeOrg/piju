/**
 * Follow a link out of prose — `Prose`'s taps and the rich editor's "Open
 * link" (`editor/RichEditorView.tsx`). A path goes to the paired server in the
 * browser, `http(s)` to `expo-web-browser`, `mailto:`/`tel:` to the OS.
 *
 * ⚠️ `safeHref` AGAIN, EVEN FOR PROSE THAT WAS ALREADY PARSED: an `open` from
 * the editor's web view is untrusted, and anything the rule refuses does nothing.
 */
import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { safeHref } from '@piju/core/prose/parse';
import type { Db } from '@piju/core/store/db';
import { canEditBoard } from '@piju/core/view/allNotes';
import { deviceClock } from '@piju/core/when/clock';
import { isDay } from '@piju/core/when/day';
import { nav, showTask } from './sheets/host';

/**
 * `Shell`'s `openJournal`, while the shell is mounted: a `/notes/today` or `/notes/day/…` link (the Home line's web
 * address, a universal link, a link in prose) has no other way to the day's note. Unset, such a link goes to the browser.
 */
export const journalDoor: { open: ((day: string) => void) | null } = { open: null };

/** The web's own matcher (`noteIn()` in rich/editor.ts); a full URL counts only on the paired server. */
function linkIn(safe: string, serverUrl: string): { kind: 'note' | 'task'; id: number } | { kind: 'journal'; day: string } | null {
  let path = safe;

  if (!safe.startsWith('/')) {
    try {
      const url = new URL(safe);

      if (url.origin !== new URL(serverUrl).origin) return null;
      path = url.pathname + url.search + url.hash;
    } catch {
      return null;
    }
  }

  const note = /^\/notes\/(\d+)\/open(?:[?#]|$)/.exec(path);
  // `/t/{id}` (the short link; a task made offline is `/t/-5`, its local id), `/items/{id}/open`, and the legacy `/tasks/items/{id}/open`.
  const task = /^\/(?:t\/(-?\d+)|(?:tasks\/)?items\/(\d+)\/open)(?:[?#]|$)/.exec(path);

  // The day's note (daily-note plan D1): `/notes/today` in the device's own zone, `/notes/day/Y-m-d` for a real date.
  const day = /^\/notes\/day\/(\d{4}-\d{2}-\d{2})(?:[?#]|$)/.exec(path)?.[1];

  if (/^\/notes\/today(?:[?#]|$)/.test(path)) return { kind: 'journal', day: deviceClock().today() };
  if (isDay(day)) return { kind: 'journal', day };
  if (note) return { kind: 'note', id: Number(note[1]) };

  return task ? { kind: 'task', id: Number(task[1] ?? task[2]) } : null;
}

/** `db` given, a link to a note this phone holds opens that note in the app; anything else goes out as before. */
export function openHref(href: string, serverUrl: string, db?: Db): void {
  const safe = safeHref(href);

  if (safe === null) {
    return;
  }

  const link = db ? linkIn(safe, serverUrl) : null;

  if (link?.kind === 'journal' && journalDoor.open) {
    journalDoor.open(link.day);

    return;
  }

  if (db && link?.kind === 'task') {
    // Ids are global; the tenant comes from the row. A task this phone does not hold goes to the browser.
    void db.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [link.id]).then((row) => {
      if (row && nav.isReady()) showTask({ tenantId: Number(row.tenant_id), id: link.id }, true);
      else out(safe, serverUrl);
    }, () => out(safe, serverUrl));

    return;
  }

  const id = link?.kind === 'note' ? link.id : null;

  if (db && id !== null) {
    // Ids are global on the server, so the row is picked by id alone; its tenant rides along.
    void db.get<{ tenant_id: number; title: string; pinned_at: string | null; updated_at: string | null; folder_id: number | null; space_id: number }>(
      'select tenant_id, space_id, title, pinned_at, updated_at, folder_id from notes where id = ?', [id]
    ).then(async (row) => {
      // A viewer's note opens read-only, as the Notes screen opens it.
      const canEdit = row ? await canEditBoard(db, Number(row.tenant_id), Number(row.space_id)) : false;

      if (row && nav.isReady()) {
        nav.navigate('note', {
          tenantId: Number(row.tenant_id), id, title: row.title, preview: null, pinned: row.pinned_at !== null,
          updatedAt: row.updated_at, folderId: row.folder_id, folderName: null, canEdit,
        }, { pop: true });
      } else {
        out(safe, serverUrl);
      }
    }, () => out(safe, serverUrl));

    return;
  }

  out(safe, serverUrl);
}

function out(safe: string, serverUrl: string): void {

  const target = safe.startsWith('/') ? `${serverUrl}${safe}` : safe;

  if (/^https?:/i.test(target)) {
    void WebBrowser.openBrowserAsync(target);
  } else {
    void Linking.openURL(target);
  }
}
