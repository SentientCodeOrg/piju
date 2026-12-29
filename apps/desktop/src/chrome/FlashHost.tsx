/**
 * Desktop flash host — fixed bottom-right wrapper around the shared Flash box.
 * Minimal module store; no sessionStorage, no multi-corner layout.
 */

import { useSyncExternalStore, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Flash, type FlashItem, type FlashStatus } from '@piju/ui/components/app/Flash';
import { dismissFlash as dismissWebFlash, readFlashes, subscribeFlash } from '../../../../resources/js/web/chrome/flashStore';
import { OVERLAY_ATTR } from '../../../../resources/js/web/chrome/overlayInert';
import { t } from '../../../../resources/js/web/t';

type Entry = FlashItem;

let nextId = 1;
let entries: Entry[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function snapshot(): Entry[] {
  return entries;
}

/** Raise a toast — with the shared box's own "Open it" `link`, when there is a way in, and an "Undo" `action`, when there is one. Returns its id so a caller can dismiss it later. */
export function flash(message: string, status: FlashStatus = 'primary', link?: FlashItem['link'], action?: FlashItem['action']): number {
  const id = nextId++;
  entries = [...entries, { id, message, status, ...(link ? { link } : {}), ...(action ? { action } : {}) }];
  emit();
  return id;
}

/**
 * The one thing Tier A's `link` cannot carry — a web-store `href` — resolved
 * here to a real desktop navigation. `DesktopWork` is the only screen that
 * knows what a task/board/note id opens to, so it registers itself once
 * mounted; unregistered (or an `href` it does not recognise) draws no link at
 * all rather than one that goes nowhere.
 */
let resolveLink: ((href: string) => (() => void) | null) | null = null;

/** `DesktopWork` calls this once mounted, and again with `null` on unmount. */
export function setFlashLinkResolver(resolver: ((href: string) => (() => void) | null) | null): void {
  resolveLink = resolver;
}

export function dismissFlash(id: number): void {
  entries = entries.filter(item => item.id !== id);
  emit();
}

/**
 * ⚠️ AND THE WEB'S OWN STORE BESIDE THIS ONE. The web modules the desktop
 * mounts — the drag engines, the calendar composer — say a refusal through
 * `seams.flash()`/`window.TasksFlash`, which land in `web/chrome/flashStore.ts`.
 * Nothing drew that store here, so their one toast was silent; drawn here under
 * negative ids, it is the only toast a refused drop or create raises.
 */
export function FlashHost(): ReactElement | null {
  const own = useSyncExternalStore(subscribe, snapshot, snapshot);
  const web = useSyncExternalStore(subscribeFlash, readFlashes, readFlashes);
  const flashes: Entry[] = [...own, ...web.map(record => {
    // The store's `link` is a web `href`; `resolveLink` turns it into a real
    // desktop navigation, or nothing when there is none — see this file's
    // own note on `resolveLink` above.
    const onOpen = record.link ? resolveLink?.(record.link.href) ?? null : null;
    return {
      id: -record.id,
      message: record.message,
      status: record.status,
      ...(record.action ? { action: record.action } : {}),
      ...(onOpen ? { link: { label: record.link!.label, onPress: onOpen } } : {}),
    };
  })];
  if (flashes.length === 0) return null;
  // ⚠️ PORTALLED TO <body>, WEARING `OVERLAY_ATTR` (L3) — drawn inside
  // `Shell.tsx`'s own tree before this, so the settings modal's `sweepInert`
  // (a `<body>`-children sweep) inerted the whole app shell it sat in,
  // taking this host with it: a toast's dismiss button went dead, and a
  // screen reader skipped it, the moment Settings was open.
  return createPortal(
    <div
      style={{
        position: 'fixed',
        right: 10,
        bottom: 10,
        width: 350,
        zIndex: 1250,
        pointerEvents: 'none',
      }}
      data-testid="desktop-flash-host"
      {...{ [OVERLAY_ATTR]: '' }}
    >
      <div style={{ pointerEvents: 'auto' }}>
        <Flash flashes={flashes} onDismiss={id => (id < 0 ? dismissWebFlash(-id) : dismissFlash(id))} closeLabel={t('flash_dismiss')} testID="desktop-flash" />
      </div>
    </div>,
    document.body,
  );
}
