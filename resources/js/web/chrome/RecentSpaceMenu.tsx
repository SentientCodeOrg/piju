import React, { useEffect, useRef, useState } from 'react';
import { HoistedPanel } from '../app/task/HoistedPanel';

/** Shared by web and desktop; the portal keeps Home's scroller from clipping the menu. */
export function RecentSpaceMenu({ children, label, onHide }: {
  children: React.ReactElement; label: string; onHide(): void;
}): React.ReactElement {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!anchor) return;
    const outside = (event: PointerEvent) => { if (!panel.current?.contains(event.target as Node)) setAnchor(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setAnchor(null); anchor.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [anchor]);
  return <div style={{ display: 'contents' }} onContextMenuCapture={event => {
    event.preventDefault(); event.stopPropagation(); setAnchor(event.target as HTMLElement);
  }} onKeyDownCapture={event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault(); event.stopPropagation(); setAnchor(event.target as HTMLElement);
    }
  }}>
    {children}
    {anchor && <HoistedPanel slot={() => anchor}><div ref={panel} className="tasks-menu" role="menu" aria-label={label} style={{ position: 'relative', inset: 'auto', transform: 'none' }}>
      <button autoFocus type="button" className="tasks-menu-item" role="menuitem" onClick={() => { setAnchor(null); onHide(); }}>
        <i className="fas fa-eye-slash" aria-hidden="true" /><span>{label}</span>
      </button>
    </div></HoistedPanel>}
  </div>;
}
