import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import SpaceSettings, { type Props } from '../../screens/App/SpaceSettings';
import { t } from '../../t';
import { readInertiaPage } from '../../readInertiaPage';
import { OVERLAY_ATTR } from '../../chrome/overlayInert';

/**
 * Reuses the settings transport and portable view without replacing the task screen.
 *
 * ⚠️ IT WEARS `OVERLAY_ATTR`, AND A NATIVE `<dialog>` NEEDS IT MORE THAN A
 * PORTALLED `<div>` DOES, NOT LESS. `showModal()` puts this element in the
 * browser's TOP LAYER, above every `z-index` on the document — so with no
 * mark, `shortcuts.ts`'s `covered()` answered false and `q` opened quick add
 * into `<body>`, which paints BELOW the top layer, while quick add's own
 * `sweepInert()` walked `document.body.children` and marked this open
 * `<dialog>` `inert`. Both halves dead to the pointer at once, with only
 * Escape to recover and nothing on screen saying so. The mark is read by
 * `isOverlayExempt()` (so the sweep spares this node) and by
 * `DIALOG_OVER_PAGE` (so the six fences see it) — `overlayInert.ts` has the
 * list.
 *
 * ⚠️ AND NO `openOverlay()` ENTRY, WHICH IS THE ONE PLACE THIS HOST PARTS
 * FROM `ConfirmDialogHost.tsx`'s SHAPE. Escape here is the platform's own
 * close request: the browser fires `cancel` on the top-layer dialog, which
 * is `close` below, and it already closes exactly the topmost one — the top
 * layer IS the stack for this element. An `openOverlay()` entry would
 * `preventDefault()` that close request and answer it in JavaScript
 * instead, replacing a correct platform behaviour with a reimplementation
 * of it. `closeOverlayAround()` has no caller that can reach in here either
 * (`menu/row.ts`'s ⋯ does not open inside this dialog).
 */
function pathAndHash(href: string): { path: string; focusHash: string | undefined } {
  const hashAt = href.indexOf('#');

  if (hashAt < 0) return { path: href, focusHash: undefined };

  return { path: href.slice(0, hashAt), focusHash: href.slice(hashAt) };
}

export function SpaceSettingsModal({ href, label, onClose }: { href: string; label: string; onClose: () => void }): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState<Props | null>(null);
  const [error, setError] = useState(false);
  const active = useRef(true);
  const dirty = useRef(false);
  const { path, focusHash } = pathAndHash(href);
  function close(): void {
    onClose();
    if (dirty.current) router.visit(window.location.href, { preserveState: true, preserveScroll: true });
  }
  async function load(): Promise<void> {
    try {
      const props = await readInertiaPage<Props>(path, 'App/SpaceSettings');
      if (active.current) { setPage(props); setError(false); }
    } catch {
      if (active.current) setError(true);
    }
  }
  useEffect(() => {
    active.current = true;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    // Native dialogs otherwise focus the first action and light its tooltip
    // and focus ring before the reader has chosen anything.
    heading.current?.focus({ preventScroll: true });
    void load();
    return () => { active.current = false; previous?.focus(); };
  }, [href]);
  return createPortal(
    <dialog ref={dialog} {...{ [OVERLAY_ATTR]: '' }} aria-label={page ? t('settings_for', { name: page.crumb }) : label} className="piju-space-settings-modal" onCancel={close} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="piju-space-settings-modal-head">
        <h2 ref={heading} tabIndex={-1} style={{ outline: 'none' }}>{page ? t('settings_for', { name: page.crumb }) : label}</h2>
        <a href={href} className="piju-space-settings-modal-control" data-tip={t('open_in_page')} aria-label={t('open_in_page')} onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) { event.preventDefault(); onClose(); router.visit(href); } }}>
          <i className="fas fa-up-right-from-square" aria-hidden="true" />
        </a>
        <button type="button" className="piju-space-settings-modal-control" onClick={close} title={t('close_panel')} aria-label={t('close_panel')}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3L17 17M17 3L3 17" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
      </div>
      <div className="piju-space-settings-modal-body">
        {error ? <button type="button" onClick={() => { void load(); }}>{t('save_failed')}</button>
          : page === null ? <p>{t('loading')}</p>
          : <SpaceSettings {...page} embedded focusHash={focusHash} onReload={load} onChanged={() => { dirty.current = true; }} />}
      </div>
    </dialog>, document.body
  );
}
