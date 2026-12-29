import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MineCalendarModes, type MineCalendarModesProps } from '@piju/ui/components/app/mine/MineCalendarDetails';
import { useMinePickerGroup } from '@piju/ui/components/app/mine/MinePickerGroup';

/**
 * Both hosts fill the calendar's tab; navigation still belongs to their existing mode links.
 * Given `tab` (every other view, `ViewSwitchTabs`), the tab's own link stays and a caret opens the list.
 */
export function CalendarModeMenu({ tab, ...props }: MineCalendarModesProps & { tab?: ReactNode }) {
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  const [slot, setSlot] = useState<Element | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = group ? group.isOpen('tasks-calendar-modes') : solo;
  const setOpen = (value: boolean) => group ? value ? group.open('tasks-calendar-modes') : group.close('tasks-calendar-modes') : setSolo(value);
  const current = props.modes.find(mode => mode.mode === props.currentMode);
  useEffect(() => { if (!tab) setSlot(document.querySelector('[data-mine-calendar-tab-slot]')); }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, group]);
  // Escape on the root, not the panel: the caret keeps focus when the menu opens, and
  // Activity/Files/Notes have no coordinator to close it for them.
  const menu = <div className="tasks-picker tasks-calendar-tab-menu" data-calendar-mode-menu ref={root}
    onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); trigger.current?.focus(); } }}>
    {tab}
    <button className={tab ? 'tasks-calendar-tab-caret' : 'tasks-calendar-tab-button active'} type="button" aria-haspopup="true" aria-expanded={open}
      title={props.label} aria-label={tab ? props.label : undefined} data-picker-toggle="tasks-calendar-modes" data-testid="mine-calendar-modes-trigger"
      ref={node => { trigger.current = node; group?.register('tasks-calendar-modes', node); }}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-calendar-mode]')?.focus()); }
      }}>
      {!tab && <>{current && props.icon(current.glyph)}<span className="tasks-segmented-label">{current?.label ?? props.label}</span></>}<i className="fas fa-chevron-down" aria-hidden="true" />
    </button>
    <div className="tasks-picker-panel" hidden={!open} data-picker-panel="tasks-calendar-modes"
      onClick={event => { if ((event.target as Element).closest('a')) setOpen(false); }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const links = [...(root.current?.querySelectorAll<HTMLElement>('[data-calendar-mode]') ?? [])];
          const at = links.indexOf(document.activeElement as HTMLElement);
          links[(at + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length]?.focus();
        }
      }}><MineCalendarModes {...props} /></div>
  </div>;
  return slot ? createPortal(menu, slot) : menu;
}
