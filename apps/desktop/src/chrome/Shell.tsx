import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { closeQuickAdd, openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { AppBar } from './AppBar';
import { FlashHost } from './FlashHost';
import { PromptSlot } from './PromptSlot';
import { ConfirmSlot } from './ConfirmSlot';
import { QuickAddSlot } from './QuickAddSlot';
import { QuitSyncSlot } from './QuitSyncSlot';
import type { DesktopQuickAddContext } from './quickAddPort';
import { Rail, useAppBodyClass, useRailCollapsed } from './Rail';
import { SearchSlot, type SearchSlotSource } from './SearchSlot';
import { bindChromeShortcuts, covered } from './shortcuts';
import type { DesktopChrome } from './types';

/**
 * The two global modals every desktop page shares, and everything that opens
 * them — a page's own masthead button, the rail's Search row, the bare
 * `q`/`s` keys, and File > New Task ⌘N / Edit > Find ⌘F from the native menu (`src-tauri/src/lib.rs`'s
 * `install_menu`). `QuickAddSlot`/`SearchSlot` draw the host only; Q4/S2 fill
 * their contents. Mounted once, here, for the same reason `web/chrome/
 * Shell.tsx` mounts `QuickAddHost`/`SearchOverlayHost` once in Inertia's
 * persistent layout: two of either would each mark the other's backdrop
 * inert the moment one opened.
 */
export function Shell({ chrome, syncStrip, trailing, children, aside, quickAdd, search, sidebar }: {
  chrome: DesktopChrome;
  syncStrip?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
  /** Drawn BESIDE the page, not in it — the task panel (`DrawerFrame`). The row
   * is there whether or not anything is in it, so opening one never moves the
   * page to another parent (and never remounts it). */
  aside?: ReactNode;
  /** Wires the quick-add box to this profile's db and commands — absent renders the dialog host unwired, `QuickAddSlot`'s own note. */
  quickAdd?: DesktopQuickAddContext;
  /** Wires the search box to this profile's db and the page it advances to — absent renders the dialog host unwired, `SearchSlot`'s own note. */
  search?: SearchSlotSource;
  /** A section's own column, drawn in the rail's place — the web's `SectionSidebar` swap (`web/chrome/Shell.tsx`), given the rail's shut state. */
  sidebar?: (collapsed: boolean) => ReactNode;
}) {
  const [collapsed, toggle] = useRailCollapsed();
  useAppBodyClass();
  // Wired, the ENGINE's `open` is quick add's truth (`QuickAddSlot`'s own
  // note); this flag only stands in for it while nothing is wired —
  // `openQuickAdd()` answers false then, exactly as it does for a web page
  // with no bundle.
  const [unwiredQuickAdd, setUnwiredQuickAdd] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const openQuick = useCallback(() => { if (!openQuickAdd()) setUnwiredQuickAdd(true); }, []);
  const closeQuick = useCallback(() => { closeQuickAdd(); setUnwiredQuickAdd(false); }, []);

  useEffect(() => bindChromeShortcuts({
    q: openQuick,
    s: () => setSearchOpen(true),
  }), [openQuick]);

  // Native menu events carry no payload (`lib.rs`'s `menu_event_channel`) —
  // a click just names which slot to open. `listen()` rejects with no Tauri
  // IPC bridge (a browser test, a window without the native shell), which is
  // not a failure: the `q`/`s` keys still work.
  //
  // ⚠️ `covered()` GUARDS ⌘N/⌘F TOO — the bare keys' own "under a dialog"
  // rule, or ⌘N over an open search stacks a second modal on the first.
  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    const on = (name: string, run: () => void) => {
      void listen(name, run).then(stop => { if (active) stops.push(stop); else stop(); }).catch(() => undefined);
    };
    on('menu://new-task', () => { if (!covered()) openQuick(); });
    on('menu://find', () => { if (!covered()) setSearchOpen(true); });
    return () => { active = false; stops.splice(0).forEach(stop => stop()); };
  }, [openQuick]);

  return (
    <div className={collapsed ? 'app-shell is-rail-collapsed desktop-active' : 'app-shell desktop-active'}>
      {sidebar ? sidebar(collapsed) : <Rail chrome={chrome} collapsed={collapsed} onSearch={() => setSearchOpen(true)} />}
      <div className="app-shell-main">
        <div className="app-page">
          <AppBar chrome={chrome} trailing={trailing} railToggle={sidebar ? null : { collapsed, onToggle: toggle }} />
          {syncStrip}
          <div className="desktop-split">
            <div className="app-section desktop-work">
              <div className="desktop-work-content">
                {children}
              </div>
            </div>
            {aside}
          </div>
        </div>
      </div>
      <FlashHost />
      <PromptSlot />
      <ConfirmSlot />
      <QuitSyncSlot />
      <QuickAddSlot unwiredOpen={unwiredQuickAdd} onClose={closeQuick} quickAdd={quickAdd} />
      <SearchSlot open={searchOpen} onClose={() => setSearchOpen(false)} source={search} />
    </div>
  );
}
