/**
 * "Customise sidebar" — the frame around `RailLayoutEditor`, shared by the web
 * rail and the desktop's, which each supply the rows, the layout and what a save
 * IS (`onSave`): a POST here, a queued command there. Nothing in this file
 * imports Inertia or touches a transport.
 *
 * ⚠️ MOUNTED IFF OPEN, SO THERE IS NO `open` PROP. Every effect below runs on
 * open and every cleanup on close, and the draft is born from `layout` each
 * time — a reader who cancelled never finds yesterday's half-arranged list.
 *
 * ⚠️ PORTALLED TO `<body>`, because the sticky rail (and the `overflow` of the
 * column inside it) would clip a dialog drawn there. Escape is `openOverlay()`'s,
 * the page underneath is `inert` while it is up, and focus goes back to what
 * had it — declared AFTER the `inert` release for the reason
 * `FolderShareDialogHost.tsx` gives: an element inside an inert subtree is not
 * focusable, so a restore that ran first would be a silent no-op.
 *
 * ⚠️ THE DRAFT IS `[...top, '|', ...more]`. An arrow swaps a row with its
 * neighbour, so crossing the divider changes its block; the switch moves the row
 * to just after or just before the divider; a drag (`useRailPinOrder`, with
 * `row="rail-layout-row"` and the draft's slots as ids) carries any row, the
 * divider included, which moves the boundary. A save splits the draft on the
 * divider, and a result equal to `defaults` is sent as null: the server forgets
 * the row, and a layout nobody chose stays the default.
 */

import { RAIL_LAYOUT_DIVIDER, RailLayoutEditor, type RailLayoutItem } from '@piju/ui/components/app/chrome/RailLayoutEditor';
import type { RailLayout } from '@piju/core/view/railLayout';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { RAIL_CUSTOMISE } from '../contextMenu';
import { t } from '../t';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';
import { useRailPinOrder } from './useRailPinOrder';

/** One movable row, by the key the layout stores it under. */
export interface RailLayoutRow {
  key: string;
  label: string;
  /** A Font Awesome class list. */
  icon: string;
}

export interface RailLayoutDialogProps {
  /** Every movable row this reader has, in any order. */
  rows: RailLayoutRow[];
  /** What the rail draws now. */
  layout: RailLayout;
  /** What Reset returns to. */
  defaults: RailLayout;
  /** Persist it. `null` is the default. A rejection keeps the dialog open; the host says why. */
  onSave: (layout: RailLayout | null) => Promise<void>;
  onClose: () => void;
}

/** Under UIkit's own modals (1010), above the page chrome — `FolderShareDialogHost`'s layer, for its reason. */
const LAYER = 1000;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

/** The draft a layout opens as: the rows on top, the divider, the rows in More. */
function draftOf(layout: RailLayout, known: ReadonlySet<string>): string[] {
  const order = layout.order.filter((key) => known.has(key));

  return [...order.filter((key) => !layout.more.includes(key)), RAIL_LAYOUT_DIVIDER, ...order.filter((key) => layout.more.includes(key))];
}

function layoutOf(draft: readonly string[]): RailLayout {
  const at = draft.indexOf(RAIL_LAYOUT_DIVIDER);
  const more = draft.slice(at + 1);

  return { order: [...draft.slice(0, at), ...more], more };
}

const same = (a: RailLayout, b: RailLayout): boolean =>
  a.order.join() === b.order.join() && a.more.join() === b.more.join();

/** Whether the dialog is open, and the `document` event a menu item raises to open it. */
export function useRailCustomise(enabled = true): { open: boolean; show: () => void; hide: () => void } {
  const [open, setOpen] = useState(false);
  const show = useCallback((): void => setOpen(true), []);
  const hide = useCallback((): void => setOpen(false), []);

  useEffect(() => {
    // ⚠️ SHUT ON DISABLE: a host that unmounts the dialog while writes are
    // locked must not find it popping back open by itself when they unlock.
    if (!enabled) {
      setOpen(false);

      return undefined;
    }

    document.addEventListener(RAIL_CUSTOMISE, show);

    return () => {
      document.removeEventListener(RAIL_CUSTOMISE, show);
    };
  }, [enabled, show]);

  return { open, show, hide };
}

export function RailLayoutDialog(props: RailLayoutDialogProps): React.ReactElement | null {
  const known = new Set(props.rows.map((row) => row.key));
  const byKey = new Map(props.rows.map((row) => [row.key, row]));
  const [draft, setDraft] = useState(() => draftOf(props.layout, known));
  const [busy, setBusy] = useState(false);
  const backdrop = useRef<HTMLDivElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const opener = useRef<Element | null>(null);
  const inerted = useRef<HTMLElement[]>([]);

  // ⚠️ READ THROUGH REFS, so a host that rebuilds its handlers on every render
  // cannot re-run the effects below — a re-run of `openOverlay` jumps back to
  // the top of the overlay stack.
  const closeRef = useRef(props.onClose);
  const busyRef = useRef(busy);

  closeRef.current = props.onClose;
  busyRef.current = busy;

  const dismiss = useCallback((): void => {
    if (!busyRef.current) closeRef.current();
  }, []);

  // Declared first: the capture must precede the focus move below.
  useEffect(() => {
    opener.current = document.activeElement;
  }, []);

  useEffect(() => openOverlay(dismiss, backdrop.current), [dismiss]);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    inerted.current = sweepInert(backdrop.current);

    return () => {
      releaseInert(inerted.current);
      inerted.current = [];
    };
  }, []);

  useEffect(
    () => () => {
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
    },
    []
  );

  // ------------------------------------------------------------ the drag

  const ids = draft.map((_, at) => at);
  const landed = useRef<(perm: number[]) => void>(() => undefined);
  const settle = useCallback((perm: number[]): void => landed.current(perm), []);
  const { order, dragging, revert } = useRailPinOrder({
    band: box,
    ids,
    arrangeable: !busy,
    save: settle,
    row: 'rail-layout-row',
  });

  // The drop is the new draft; the hook's own order goes back to the identity so
  // the next drag starts from what is on screen.
  landed.current = (perm) => {
    setDraft((was) => perm.map((at) => was[at] as string));
    revert();
  };

  // --------------------------------------------------- arrows and the switch

  const move = useCallback((key: string, direction: -1 | 1): void => {
    setDraft((was) => {
      const from = was.indexOf(key);
      const to = from + direction;

      if (from === -1 || to < 0 || to >= was.length) return was;

      const next = was.slice();

      next[from] = was[to] as string;
      next[to] = key;

      return next;
    });
  }, []);

  const toggle = useCallback((key: string): void => {
    setDraft((was) => {
      const inMore = was.indexOf(key) > was.indexOf(RAIL_LAYOUT_DIVIDER);
      const next = was.filter((entry) => entry !== key);
      const at = next.indexOf(RAIL_LAYOUT_DIVIDER);

      next.splice(inMore ? at : at + 1, 0, key);

      return next;
    });
  }, []);

  const save = useCallback((): void => {
    const wanted = layoutOf(draft);

    setBusy(true);
    props
      .onSave(same(wanted, props.defaults) ? null : wanted)
      .then(() => {
        closeRef.current();
      })
      .catch(() => {
        // The host has said why; the arrangement stays for another try.
        setBusy(false);
      });
  }, [draft, props.defaults, props.onSave]);

  // ---------------------------------------------------------------- drawing

  const items: RailLayoutItem[] = order.map((slot) => {
    const key = draft[slot] as string;
    const row = byKey.get(key);

    return key === RAIL_LAYOUT_DIVIDER
      ? { id: key, slot, label: t('rail_more'), icon: '' }
      : { id: key, slot, label: row?.label ?? key, icon: row?.icon ?? '' };
  });

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={backdrop}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid="rail-layout-backdrop"
      // `mousedown` on the backdrop ITSELF, not `click`: a press that starts in
      // the box and is released out here is a drag, not a request to leave.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rail-layout-title"
        data-testid="rail-layout-dialog"
        // `display: block`: the Tier A root is a react-native-web `View`, which
        // is `flex-shrink: 0` — as a flex item it would overflow this box.
        style={{
          boxSizing: 'border-box',
          display: 'block',
          width: '100%',
          maxWidth: 'min(480px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          borderRadius: 12,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <RailLayoutEditor
          titleId="rail-layout-title"
          items={items}
          icon={icon}
          draggingSlot={dragging}
          busy={busy}
          text={{
            title: t('rail_customise_title'),
            fixed: t('rail_customise_fixed'),
            more: t('rail_more'),
            inMore: t('rail_customise_in_more'),
            moveUp: (name) => t('rail_customise_up', { name }),
            moveDown: (name) => t('rail_customise_down', { name }),
            reset: t('rail_customise_reset'),
            save: t('rail_customise_save'),
            cancel: t('rail_customise_cancel'),
          }}
          onMove={move}
          onToggle={toggle}
          onReset={() => setDraft(draftOf(props.defaults, known))}
          onCancel={dismiss}
          onSave={save}
          testID="rail-layout"
        />
      </div>
    </div>,
    document.body
  );
}
