/**
 * Settings › Desktop › "Import from Reminders…" — S1b of
 * `dev-docs/2026-09-25-desktop-os-integration.md`. One-off, not a toggle: the
 * reader picks a Reminders.app list and a board, taps Import, and every
 * incomplete reminder in it becomes a task through the queue
 * (`chrome/remindersImport.ts`). A re-import is a no-op (idempotent by
 * `client_token`); Reminders.app is never written to, and a source reminder
 * is never marked done. Denied or restricted access says why, beside a
 * button to the Reminders privacy pane — `MacCalendars.tsx`'s own shape.
 * macOS only (`Shortcuts.tsx`).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { NoteBoardPicker } from '@piju/ui/components/app/notes/NoteBoardPicker';
import type { Board } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import { allNotes, type EditableBoard } from '@piju/core/view/allNotes';
import type { Db } from '@piju/core/store/db';
import { t } from '../../../../resources/js/lang/store.js';
import {
  importReminders, reminderAccess, reminderAccessRequest, reminderItems, reminderLists, REMINDERS_IMPORT_CHANGED,
  type ImportSummary, type ReminderList, type RemindersFound,
} from '../chrome/remindersImport';
import { Button, useWorkStyles } from '../views/shared';

const icon = (glyph: string): ReactNode => <i className={glyph} aria-hidden="true" />;

/** Privacy & Security › Reminders — granted to main by this exact URL (`capabilities/default.json`). */
export const REMINDERS_PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders';

export interface RemindersImportProps {
  db: Db;
  profileId?: string;
  locked?: boolean;
  onImported?: () => void;
}

/**
 * {@link EditableBoard}s (`allNotes.ts`'s own edit-filtered, personal-first
 * list — the same machinery `Notes.tsx` composes into) → the picker's own
 * {@link Board} shape.
 *
 * ⚠️ `tenantId: null` FOR THE PERSONAL BOARD, on purpose — `Notes.tsx`'s own
 * convention (its line ~938) and `groupBoards`'s own key
 * (`quickAddCalc.ts`): a null `tenantId` is what draws it first, under no
 * workspace heading. It is display-only; {@link RemindersImport.doImport}
 * resolves the REAL tenant by looking the picked `spaceId` back up in
 * {@link EditableBoard}[], the same lookup `Notes.tsx`'s `onSelectBoard` does,
 * rather than trusting the null through to a `task.create`.
 */
function toPickerBoards(editable: readonly EditableBoard[]): Board[] {
  return editable.map((board): Board => ({
    id: board.spaceId,
    name: board.name,
    spaceId: board.spaceId,
    workspace: board.personal ? '' : (board.workspace ?? ''),
    tenantId: board.personal ? null : board.tenantId,
  }));
}

export function RemindersImport({ db, profileId, locked = false, onImported }: RemindersImportProps) {
  const styles = useWorkStyles();
  const [status, setStatus] = useState<RemindersFound['status'] | null>(null);
  const [lists, setLists] = useState<ReminderList[]>([]);
  const [listId, setListId] = useState<string | null>(null);
  const [editableBoards, setEditableBoards] = useState<EditableBoard[]>([]);
  const [board, setBoard] = useState<Board | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // The access status, again when a request is answered.
  useEffect(() => {
    let alive = true;
    const read = () => reminderAccess().then(next => { if (alive) setStatus(next); }).catch(() => undefined);
    void read();
    let stop: (() => void) | undefined;
    void listen(REMINDERS_IMPORT_CHANGED, read).then(off => { if (alive) stop = off; else off(); }).catch(() => undefined);
    return () => { alive = false; stop?.(); };
  }, []);

  // After "Allow access", read the status every second until it moves: the
  // answer's event alone left the button up in the signed app (2026-09-25).
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return undefined;
    let tries = 0;
    const tick = window.setInterval(() => {
      tries += 1;
      void reminderAccess().then(next => {
        if (next !== 'ask' || tries >= 120) { window.clearInterval(tick); setAsking(false); }
        setStatus(next);
      }).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [asking]);

  // The lists, once access is granted.
  useEffect(() => {
    if (status !== 'granted') { setLists([]); return undefined; }
    let alive = true;
    let tries = 0;
    let retry: number | undefined;
    // Right after a grant EventKit can answer with no list for a moment: ask again for a few seconds.
    const read = (): void => {
      void reminderLists().then(found => {
        if (!alive) return;
        const got = Array.isArray(found.lists) ? found.lists : [];
        setLists(got);
        if (got.length === 0 && ++tries < 10) retry = window.setTimeout(read, 1000);
      }).catch(() => undefined);
    };
    read();
    return () => { alive = false; window.clearTimeout(retry); };
  }, [status]);

  // The board picker's own list — every board this reader may edit, personal first (`allNotes.ts`'s own rule).
  useEffect(() => {
    let alive = true;
    void allNotes(db, { tenantId: null }).then(found => { if (alive) setEditableBoards(found.editableBoards); }).catch(() => undefined);
    return () => { alive = false; };
  }, [db]);

  const boardList = toPickerBoards(editableBoards);

  async function doImport(): Promise<void> {
    if (locked || listId === null || board === null || board.spaceId === null) return;
    // The REAL tenant, by `spaceId` — `board.tenantId` reads null for "My
    // tasks" (the picker's own display convention, {@link toPickerBoards}'s
    // own note); `Notes.tsx`'s `onSelectBoard` resolves the same way.
    const real = editableBoards.find(one => one.spaceId === board.spaceId);
    if (real === undefined) return;
    setBusy(true);
    setSaid(null);
    try {
      const items = await reminderItems(listId);
      const result = await importReminders(db, profileId ?? 'default', real.tenantId, real.spaceId, Array.isArray(items) ? items : []);
      setSummary(result);
      // A completed run nudges a sync even when nothing new was queued — an earlier, still-unsynced import may be waiting.
      onImported?.();
    } catch {
      setSaid(t('desktop_reminders_import_failed'));
    } finally {
      setBusy(false);
    }
  }

  const blocked = status === 'denied' || status === 'restricted' || status === 'unavailable' ? status : null;

  // The picker's list must cover the settings drawn after this block: raise
  // the card itself, now that it — not the plain `View` this used to be — is
  // the outer element the chain has to lift.
  return <View style={pickerOpen ? { zIndex: 30 } : undefined} testID="reminders-import">
    <SettingsGroup title={t('desktop_reminders_import')} hint={t('desktop_reminders_import_hint', { app: 'PiJu' })}>
    {said !== null && <Text role="alert" style={styles.text}>{said}</Text>}

    {status === 'ask' && <View style={{ flexDirection: 'row', gap: 8 }}>
      <Button onPress={() => { void reminderAccessRequest(); setAsking(true); }}>{t('desktop_reminders_import_grant')}</Button>
    </View>}

    {blocked !== null && <View style={styles.stack} testID="reminders-import-blocked">
      <Text role="alert" style={styles.text}>{t(
        blocked === 'denied' ? 'desktop_reminders_import_denied'
          : blocked === 'restricted' ? 'desktop_reminders_import_restricted'
            : 'desktop_reminders_import_unavailable', { app: 'PiJu' },
      )}</Text>
      {blocked !== 'unavailable' && <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button onPress={() => { void openUrl(REMINDERS_PRIVACY).catch(() => undefined); }}>{t('desktop_reminders_import_settings')}</Button>
      </View>}
    </View>}

    {status === 'granted' && <View style={[styles.stack, pickerOpen && { zIndex: 30 }]} testID="reminders-import-lists">
      <Text style={styles.text}>{t('desktop_reminders_import_choose_list')}</Text>
      {lists.length === 0
        ? <Text style={styles.text}>{t('desktop_reminders_import_none')}</Text>
        : <View style={styles.stack}>{lists.map(list => <label key={list.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="radio" name="reminders-import-list" checked={listId === list.id} onChange={() => setListId(list.id)} />
          <span aria-hidden="true" style={{ color: list.color ?? undefined }}>●</span>
          <Text style={styles.text}>{list.title}</Text>
        </label>)}</View>}

      <NoteBoardPicker
        value={board ? board.id : null}
        boards={boardList}
        accessibilityLabel={t('desktop_reminders_import_choose_board')}
        placeholder={t('desktop_reminders_import_choose_board')}
        labels={{ pickFilter: t('note_board_pick_filter'), boardNoMatch: t('board_no_match') }}
        icon={icon}
        onChange={picked => setBoard(picked)}
        onOpenChange={setPickerOpen}
        disabled={busy || locked}
        testID="reminders-import-board"
      />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button disabled={busy || locked || listId === null || board === null} onPress={() => { void doImport(); }}>{t('desktop_reminders_import_button')}</Button>
      </View>
    </View>}

    {summary !== null && <Text role="status" style={styles.text} testID="reminders-import-summary">
      {t('desktop_reminders_import_summary', { imported: summary.imported, already: summary.alreadyThere, repeats: summary.repeatsNotCarried })}
    </Text>}
    </SettingsGroup>
  </View>;
}
