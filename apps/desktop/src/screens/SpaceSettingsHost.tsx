/**
 * A board's Settings — A5 of `dev-docs/2026-09-24-desktop-settings-and-language.md`.
 * The web's own container (`web/app/spaceSettings/SpaceSettingsPanes.tsx`,
 * Inertia-free) over the bearer: its props from `GET /api/v1/spaces/{id}/
 * settings`, its writes through `spaceWire.ts`, its reload a re-read. Opened
 * from the masthead's gear (and the roster's "Publish & manage", on Share).
 *
 * ⚠️ OVER THE BOARD, AS THE WEB'S `SpaceSettingsModal` IS — never a page, and
 * never inside the account's Settings. The web's gear opens `/spaces/{id}/
 * settings` in a dialog over the board so the reader keeps the board's scroll;
 * this is that dialog: the same head ("Settings for …", ✕), the same body, the
 * same size (`.piju-space-settings-modal`). Not a native `<dialog>`: the top
 * layer would draw over the confirm the panes ask (`ConfirmSlot`, z 1015), and
 * `showModal()` would make it inert. Escape, the ✕ and a press on the backdrop
 * close it. The web's "open in page" control has no page to open here.
 *
 * ⚠️ SECTIONS ARE QUEUED, NOT MIRRORED, AND READ FROM THE LOCAL STORE. Their
 * web paths go through `sectionCommand()` into this device's own command queue
 * (`onCommand`, as the board's list writes them — offline too), which predicts
 * each into `sections`; the pane's rows are that table, re-read on every
 * `revision`, mapped as `SpaceSettingsController` maps them. A section made
 * here is its `-seq` until it settles, and an edit to it queues behind it.
 *
 * ⚠️ THE PUBLISHED ADDRESS IS NEVER KEPT. The read withholds it (a standing
 * read key); publish and regenerate answer it once and the container holds it
 * in its own state until its next reload. The cache below strips `url` again
 * whatever the server says, and Share otherwise offers the browser.
 * O19: an owner's EXISTING address is read on demand (`GET …/publication`,
 * no-store) into this component's state only — fed to the pane as its
 * publication's `url`, so Share shows and copies it without re-publishing.
 * Never cached, never logged; re-read after every settings read, so a
 * regenerate is followed.
 *
 * ⚠️ OFFLINE: the last read, greyed and inert under `mobile_needs_connection`,
 * re-read when the connection comes back — Settings' own rule.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@piju/ui/components/system/Button';
import type { SpaceSettingsData } from '@piju/ui/components/app/spaceSettings/types';
import type { Transport } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { sections as storedSections } from '@piju/core/store/store';
import { sectionCommand } from '@piju/core/actions/sectionPaths';
import type { DesktopCommand } from '../actions/commands';
import type { WriteResult } from '../../../../resources/js/web/write';
import { SpaceSettingsPanes } from '../../../../resources/js/web/app/spaceSettings/SpaceSettingsPanes';
import { t } from '../../../../resources/js/lang/store.js';
import { openWeb } from './SettingsWorkspace';
import { spaceSender } from './spaceWire';

/** `${account}:${spaceId}` → the last read, its address stripped. */
const held = new Map<string, SpaceSettingsData>();

/**
 * Item 5c — bumped by `forgetSpaceSettingsCache()`, so an in-flight `load()`
 * from BEFORE a sign-out can tell it happened. Without this, a slow read
 * started under the account that just signed out lands AFTER `held.clear()`
 * and writes its answer straight back in — the cache `forgetSettings()` just
 * emptied, repopulated with the departed account's own data, for whichever
 * new account (or none) is current by the time it resolves.
 */
let cacheGeneration = 0;

/** `settingsCache.ts`'s `forgetSettings()`. */
export function forgetSpaceSettingsCache(): void {
  held.clear();
  cacheGeneration += 1;
}

/** Test-only: what the cache holds for `${account}:${spaceId}`. */
export function peekSpaceSettingsCache(key: string): SpaceSettingsData | undefined {
  return held.get(key);
}

export interface SpaceSettingsHostProps {
  account: string;
  transport: Transport;
  online: boolean;
  spaceId: number;
  /** The board's workspace: a queued command names it. Sections need it; absent, the tab is not drawn. */
  tenantId?: number;
  /** Queue one write on this device — `DesktopWork`'s `quietCommand()`: null when held, else the refusal the pane toasts. */
  onCommand?(command: DesktopCommand): Promise<string | null>;
  /** The store the Sections pane reads, and its revision — `DesktopWork`'s `revision + localRevision`. */
  db?: Db;
  revision?: number;
  /** The opener's fragment — `#tasks-publish-url` opens Share. */
  focusHash?: string;
  onClose(): void;
  /** Any accepted write: wakes sync, so the board, its labels and the rail follow. */
  onSaved?(): void;
  /** The board is gone. */
  onDeleted(): void;
  /** The copy exists; `id` when the answer named it. */
  onDuplicated(space: { id?: number; href: string }): void;
}

type StoredSection = Awaited<ReturnType<typeof storedSections>>[number];

export function SpaceSettingsHost({ account, transport, online, spaceId, tenantId, onCommand, db, revision, focusHash, onClose, onSaved, onDeleted, onDuplicated }: SpaceSettingsHostProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const key = `${account}:${spaceId}`;
  const [data, setData] = useState<SpaceSettingsData | null>(() => held.get(key) ?? null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const latest = useRef(data);
  latest.current = data;
  /** The board's sections as this device holds them, queued edits included. */
  const [rows, setRows] = useState<StoredSection[] | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  useEffect(() => {
    if (!db || tenantId === undefined) return undefined;
    let live = true;
    void storedSections(db, tenantId, spaceId).then(found => { if (live) setRows(found); }, () => {});
    return () => { live = false; };
  }, [db, tenantId, spaceId, revision]);

  // Item 5c — a request counter: a re-read fired before an earlier one lands
  // (a fast retry, `reload()` racing the online effect) must not have its
  // OWN answer overwritten by the slower, now-stale one landing after it.
  const requestSeq = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    const seq = ++requestSeq.current;
    const gen = cacheGeneration;
    let ok = false;

    try {
      const answer = await transport({ method: 'GET', path: `/api/v1/spaces/${spaceId}/settings`, headers: { Accept: 'application/json' } });

      if (answer.status === 200 && typeof answer.body === 'object' && answer.body !== null) {
        const body = answer.body as SpaceSettingsData;
        const kept: SpaceSettingsData = { ...body, publication: body.publication === null ? null : { ...body.publication, url: '' } };

        // ⚠️ `gen` TOO, NOT JUST `seq` — a sign-out between the request and
        // this line is a DIFFERENT component instance's problem to have had
        // (see `cacheGeneration`'s own docblock): the write is refused
        // whether or not this instance is still the current one.
        if (seq === requestSeq.current && gen === cacheGeneration) { held.set(key, kept); setData(kept); }
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (seq === requestSeq.current) setFailed(!ok);

    return ok;
  }, [transport, spaceId, key]);

  useEffect(() => {
    if (!online) return undefined;
    void load();
  }, [load, online, retry]);

  const send = useMemo(() => spaceSender(transport, spaceId, () => ({
    labels: latest.current?.labels.map(row => row.id) ?? [],
    fields: latest.current?.fields.map(row => row.id) ?? [],
  })), [transport, spaceId]);

  /** A section path the way the queue takes it: each command admitted; the store's re-read draws it. */
  const sendSection = useCallback(async (webPath: string, body: Record<string, unknown>): Promise<WriteResult> => {
    if (tenantId === undefined || !onCommand) return { kind: 'refused', error: null, body: {} };
    const id = Number(webPath.match(/^\/sections\/(-?\d+)\//)?.[1]);
    const was = rowsRef.current?.find(row => Number(row.id) === id);
    let commands;
    try { commands = sectionCommand(webPath, body, was && { name: was.name, isDone: !!Number(was.is_done_section) }); } catch { return { kind: 'refused', error: null, body: {} }; }
    for (const one of commands) {
      const a = one.args as Record<string, any>;
      const sectionId = Number(a.section_id);
      const made: DesktopCommand = one.type === 'section.create' ? { type: 'section.create', tenantId, spaceId, name: a.name, isDone: a.is_done_section }
        : one.type === 'section.reorder' ? { type: 'section.reorder', tenantId, spaceId, sectionIds: a.section_ids }
        : one.type === 'section.rename' ? { type: 'section.rename', tenantId, sectionId, name: a.name }
        : one.type === 'section.done' ? { type: 'section.done', tenantId, sectionId, isDone: a.is_done_section }
        : one.type === 'section.colour' ? { type: 'section.colour', tenantId, sectionId, color: a.color }
        : one.type === 'section.description' ? { type: 'section.description', tenantId, sectionId, description: a.description }
        : one.type === 'section.limit' ? { type: 'section.limit', tenantId, sectionId, limit: a.limit }
        : one.type === 'section.delete' ? { type: 'section.delete', tenantId, sectionId }
        : { type: 'section.duplicate', tenantId, sectionId, body: (({ section_id, ...rest }) => rest)(a) };
      const refusal = await onCommand(made);
      // One toast: the pane raises this refusal itself.
      if (refusal !== null) return { kind: 'refused', error: refusal, body: {} };
    }
    return { kind: 'ok', body: {} };
  }, [tenantId, onCommand, spaceId]);

  const sendAny = useMemo(() => async (webPath: string, body: Record<string, unknown>): Promise<WriteResult> =>
    /^\/(sections\/-?\d+\/|spaces\/\d+(?:-[^/]*)?\/sections)/.test(webPath) ? sendSection(webPath, body) : send(webPath, body), [send, sendSection]);

  // The web's own first focus: the heading, so no action lights its tooltip
  // before the reader chose one. Item 5a: the web's own opener restore too
  // (`SpaceSettingsModal.tsx:70`) — the gear or "Publish & manage" that
  // opened this dialog gets focus back on close, rather than `<body>`.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;

    heading.current?.focus({ preventScroll: true });

    return () => { opener?.focus(); };
  }, []);

  // O19 — see the docblock. State only; `null` until read (or none to read).
  const [address, setAddress] = useState<string | null>(null);
  const owned = data !== null && data.canManage && !data.space.isPersonal && data.publication !== null;

  useEffect(() => {
    setAddress(null);
    if (!owned || !online) return undefined;
    let live = true;
    void (async () => {
      try {
        const answer = await transport({ method: 'GET', path: `/api/v1/spaces/${spaceId}/publication`, headers: { Accept: 'application/json' } });
        const url = (answer.body as { publication?: { url?: unknown } | null } | null)?.publication?.url;
        if (live && answer.status === 200 && typeof url === 'string') setAddress(url);
      } catch { /* Share offers the browser, as before */ }
    })();
    return () => { live = false; };
  }, [data, owned, online, transport, spaceId]);

  const shown = useMemo(() => {
    if (data === null) return data;
    // `SpaceSettingsController`'s own mapping (`colourValue($color, true)`), over this device's rows.
    const sections = rows === null ? data.sections : rows.map(row => {
      const hex = typeof row.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(row.color) ? row.color : null;
      return { id: Number(row.id), name: row.name, colour: { hex: hex ?? data.defaultColour, colored: hex !== null }, isDone: !!Number(row.is_done_section), description: (row.description ?? '').trim() };
    });
    const publication = data.publication !== null && address !== null ? { ...data.publication, url: address } : data.publication;
    return { ...data, sections, publication };
  }, [data, address, rows]);

  const stale = !online;
  let pane = null;
  if (data !== null && shown !== null) {
    pane = <SpaceSettingsPanes
      key={spaceId}
      {...shown}
      tabs={tenantId !== undefined && onCommand ? data.tabs : data.tabs.filter(tab => tab.key !== 'sections')}
      focusHash={focusHash}
      send={sendAny}
      reload={async () => { await load(); }}
      onChanged={onSaved}
      onDeleted={onDeleted}
      onDuplicated={onDuplicated}
      shareAddressElsewhere={{ label: t('desktop_settings_space_share_browser'), onPress: () => openWeb(`/spaces/${spaceId}/settings#tasks-publish-url`) }}
    />;
  } else if (failed) {
    pane = <div data-testid="space-settings-failed">
      <p role="status">{t('load_failed')}</p>
      <Button label={t('desktop_retry')} tone="ghost" onPress={() => setRetry(n => n + 1)} testID="space-settings-retry" />
    </div>;
  } else if (online) {
    pane = <p role="status">{t('loading')}</p>;
  }
  const title = data ? t('settings_for', { name: data.crumb }) : t('desktop_settings_space');

  return createPortal(<div className="piju-space-settings-layer" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label={title} className="piju-space-settings-modal" data-testid="desktop-space-settings"
      onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); onClose(); } }}>
      <div className="piju-space-settings-modal-head">
        <h2 ref={heading} tabIndex={-1} style={{ outline: 'none' }}>{title}</h2>
        <button type="button" className="piju-space-settings-modal-control" onClick={onClose} title={t('close_panel')} aria-label={t('close_panel')}
          data-testid="space-settings-close">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3L17 17M17 3L3 17" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
      </div>
      <div className="piju-space-settings-modal-body">
        {stale && <p role="status">{t('mobile_needs_connection')}</p>}
        {/* The panes' links (Share's "Open") would navigate this window: every one opens the browser instead. */}
        <div inert={stale} aria-disabled={stale || undefined} style={stale ? { opacity: 0.5 } : undefined} data-space-settings={spaceId}
          onClickCapture={event => {
            const link = (event.target as Element).closest('a[href]');
            if (!link) return;
            event.preventDefault();
            openWeb(link.getAttribute('href') ?? '');
          }}>
          {pane}
        </div>
      </div>
    </div>
  </div>, document.body);
}
