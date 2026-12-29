import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Rail as PortableRail } from '@piju/ui/components/app/chrome/Rail';
import type { RailLens, RailLit, RailPin } from '@piju/ui/components/app/chrome/Rail';
import { LensPanel } from '../../../../resources/js/web/chrome/RailPanels';
import { RailLayoutDialog, useRailCustomise } from '../../../../resources/js/web/chrome/RailLayoutDialog';
import { useRailGroups } from '../../../../resources/js/web/chrome/useRailGroups';
import { useRailPinOrder } from '../../../../resources/js/web/chrome/useRailPinOrder';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { desktopLocale } from '../screens/workLabels';
import { t } from '../../../../resources/js/web/t';
import { AccountMenu } from './AccountMenu';
import type { DesktopChrome } from './types';

const COLLAPSED_KEY = 'sentientos.app-rail.collapsed';

export function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch { /* toggle still works */ }
}

/** What the shared rail draws a Font Awesome class list as. `web/chrome/Rail.tsx`'s own one-liner. */
function icon(glyph: string): ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

/**
 * ⚠️ THIS FILE NO LONGER DRAWS A ROW. `@piju/ui/components/app/chrome/Rail`
 * does — the same component the web host mounts — so what is left here is the
 * desktop's half of the contract: the `<aside>`/`.app-sidebar-sticky` wrapper
 * `app-sidebar.css` measures (see that file's own note on why the web host
 * keeps it too), and the mapping from `DesktopChrome` onto the shared props.
 *
 * ⚠️ `onReorder` ONLY — a queued `space.reorder_pins` — AND NO `RailPin.onUnpin`
 * OR `href`. Absent is the contract for "not drawn": the ✕ vanishes on its own,
 * and so do the grab mark, Alt+↑/↓ and the hint while writes are locked.
 *
 * ⚠️ `RailPin.id` IS `spaceId`, NOT THE `tenantId:spaceId` PAIR THE OLD ROW KEY
 * USED. `spaces` is a bigint identity primary key, so `spaceId` alone is
 * globally unique — the `spaces_id_tenant_uq` composite is a foreign-key
 * target, not a uniqueness rescue. `tenantId` still rides on `DesktopPin` for
 * `onSelect`, which needs both to open the right workspace's board.
 */
export function Rail({ chrome, collapsed, onSearch }: {
  chrome: DesktopChrome; collapsed: boolean;
  /** The quick box. The Search row opens it over this page rather than leaving it, as `web/chrome/Rail.tsx` claims that row. */
  onSearch?(): void;
}) {
  const band = useRef<HTMLElement | null>(null);
  const [openGroups, toggleGroup] = useRailGroups(['more']);
  // "Customise sidebar" — from the open More group and the right-click menu; absent while writes are locked.
  const customise = chrome.customise;
  const customising = useRailCustomise(customise !== undefined);

  // The web's own list (`RailPanels.tsx`), answered in the page rather than by a load.
  const source = chrome.lens;
  const lens: RailLens | null = source === null ? null : {
    label: source.label,
    said: source.said,
    tooltip: source.tooltip,
    image: source.image,
    narrowed: source.narrowed,
    disabled: source.disabled,
    panel: (open, close) => <LensPanel band={band} open={open} onClose={close} options={source.options} onChoose={source.onChoose} />,
  };

  // ⚠️ HELD ACROSS RENDERS: the shared rail shuts its panels whenever `lit`
  // changes identity — every re-read would shut an open lens otherwise.
  const litPinId = chrome.litPin?.spaceId ?? null;
  const lit: RailLit = useMemo(() => ({
    keys: new Set(chrome.lit === null ? [] : [chrome.lit]),
    pins: new Set(litPinId === null ? [] : [litPinId]),
    more: false,
  }), [chrome.lit, litPinId]);

  // The web's own order and drag (`useRailPinOrder.ts`); saving is a queued command here.
  const onReorder = useRef(chrome.onReorder);
  onReorder.current = chrome.onReorder;
  // A write this device refused puts the rows back where they were saved.
  const revertOrder = useRef<() => void>(() => undefined);
  const save = useCallback((ids: number[]) => {
    void onReorder.current?.(ids).then(saved => { if (!saved) revertOrder.current(); });
  }, []);
  const { order, dragging, reorder, revert } = useRailPinOrder({
    band, ids: chrome.pins.map(pin => pin.spaceId), arrangeable: chrome.onReorder !== undefined, save,
  });
  revertOrder.current = revert;
  const bySpace = new Map(chrome.pins.map(pin => [pin.spaceId, pin]));

  const pins: RailPin[] = order.flatMap(id => bySpace.get(id) ?? []).map(pin => ({
    id: pin.spaceId,
    name: pin.name,
    workspace: pin.workspace,
    color: pin.color,
    icon: pin.icon ?? '',
    emoji: pin.emoji ?? '',
    image: pin.image ?? '',
    onSelect: pin.onSelect,
  }));

  return (
    <aside className="app-sidebar" ref={band} data-rail-customisable={customise === undefined ? undefined : ''}>
      <div className="app-sidebar-sticky">
        <PortableRail
          brand={
            <button type="button" className="app-sidebar-brand" aria-label={chrome.brandLabel} onClick={chrome.onHome}>
              <img className="app-sidebar-brand-wide" src={chrome.brandWide} alt="" aria-hidden="true" />
            </button>
          }
          icon={icon}
          // The web's Search row (`searchModal.ts`): the modal, not the page — the
          // page is reached from the modal's "Advanced search". Its keys ride on
          // the row itself (`buildChrome`'s `shortcut`).
          primary={chrome.destinations.map(link => (link.key !== 'search' ? link
            : { ...link, onSelect: onSearch ?? link.onSelect }))}
          // The web's identity card and account menu, at the rail's foot as on the web.
          userSlot={<AccountMenu account={chrome.account} />}
          pins={pins}
          lens={lens}
          openGroups={openGroups}
          onToggleGroup={toggleGroup}
          onCustomise={customise === undefined ? undefined : customising.show}
          lit={lit}
          collapsed={collapsed}
          onReorder={chrome.onReorder !== undefined ? reorder : undefined}
          draggingPin={dragging}
          labels={{
            customise: customise === undefined ? undefined : t('rail_customise'),
            collapse: chrome.collapseLabel,
            expand: chrome.expandLabel,
            pinned: chrome.pinnedLabel,
            pinnedEmpty: chrome.pinnedEmpty,
            // Never drawn: `unpin` wants `RailPin.onUnpin`, which this host does not pass.
            unpin: '',
            reorderHint: surfaceLabels(desktopLocale()).pinnedReorderHint,
            // ⚠️ THE ONE LABEL THE OLD DESKTOP RAIL HAD AND WEB NEVER DID:
            // `<ul className="app-sidebar-menu" aria-label="Task views">`.
            nav: t('desktop_task_views_label'),
          }}
        />
      </div>
      {customise !== undefined && customising.open && (
        <RailLayoutDialog rows={customise.rows} layout={customise.layout} defaults={customise.defaults} onSave={customise.onSave} onClose={customising.hide} />
      )}
    </aside>
  );
}

/**
 * The lens's choice, remembered per profile: one choice for every page that
 * wears the lens, as `RemembersWorkspaceLens` keeps one per session on the
 * web — not one per page. No profile (a preview, a test): in memory only.
 */
export function useRailLens(profileId: string | undefined, owner: unknown): [number | null, (id: number | null) => void] {
  const key = profileId === undefined ? null : `app.lens.${profileId}`;
  const read = (): number | null => {
    try {
      const saved = key === null ? null : Number(localStorage.getItem(key));
      return saved !== null && Number.isInteger(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  };
  // ⚠️ TAGGED WITH WHOSE IT IS, like `DesktopWork`'s other per-database state:
  // this tree can stay mounted across a profile or database switch, and a
  // choice read once would follow the reader into the next profile.
  const [held, setHeld] = useState(() => ({ key, owner, lens: read() }));
  const current = held.key === key && held.owner === owner ? held : { key, owner, lens: read() };
  if (current !== held) setHeld(current);
  const choose = useCallback((id: number | null) => {
    setHeld({ key, owner, lens: id });
    try {
      if (key !== null) {
        if (id === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(id));
      }
    } catch { /* the choice still holds for this run */ }
  }, [key, owner]);
  return [current.lens, choose];
}

export function useRailCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = useCallback(() => {
    setCollapsed(was => {
      const next = !was;
      rememberCollapsed(next);
      return next;
    });
  }, []);
  return [collapsed, toggle];
}

/** Keep body classes so app-chrome.css / app-sidebar.css activate work-surface layout. */
export function useAppBodyClass(): void {
  useEffect(() => {
    const body = document.body.classList;
    body.add('app', 'app-chrome');
    return () => { body.remove('app', 'app-chrome'); };
  }, []);
}
