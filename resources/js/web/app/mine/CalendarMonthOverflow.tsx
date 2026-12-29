import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../t';

/** Measure real chip heights; details, translations and spans need no guessed chip limit. */
export function CalendarMonthOverflow() {
  const [days, setDays] = useState<Array<{ cell: HTMLElement; count: number }>>([]);
  useEffect(() => {
    const scope = document.getElementById('tasks-mine-calendar-scope');
    if (!scope) return;
    let frame = 0;
    const observed = new Set<Element>();
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    function measure() {
      const next: typeof days = [];
      for (const cell of scope!.querySelectorAll<HTMLElement>('[data-mine-cal-grid="month"] [data-mine-cal-day]')) {
        const expanded = cell.hasAttribute('data-month-expanded');
        let count = 0;
        for (const selector of ['[data-mine-cal-dayzone]', '[data-mine-cal-spanlane]']) {
          const zone = cell.querySelector<HTMLElement>(selector);
          if (!zone) continue;
          if (!observed.has(zone)) { observed.add(zone); resize?.observe(zone); }
          const box = zone.getBoundingClientRect();
          for (const child of [...zone.children] as HTMLElement[]) {
            // Empty span lanes reserve alignment but are not tasks.
            if (!child.matches('[data-mine-cal-chip], [data-mine-cal-span-continues]')) continue;
            if (!observed.has(child)) { observed.add(child); resize?.observe(child); }
            const rect = child.getBoundingClientRect();
            const hidden = !expanded && box.height > 0 && rect.height > 0 && rect.bottom > box.bottom + 1;
            child.toggleAttribute('data-month-overflow-hidden', hidden);
            child.inert = hidden;
            if (hidden) count++;
          }
        }
        if (count) next.push({ cell, count });
      }
      for (const node of observed) if (!node.isConnected) { resize?.unobserve(node); observed.delete(node); }
      setDays(was => was.length === next.length && was.every((day, i) => day.cell === next[i].cell && day.count === next[i].count) ? was : next);
    }
    const mutations = new MutationObserver(schedule);
    mutations.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-month-expanded'] });
    const collapse = (event: KeyboardEvent) => {
      const cell = (event.target as Element)?.closest<HTMLElement>('[data-month-expanded]');
      if (event.key !== 'Escape' || !cell) return;
      cell.removeAttribute('data-month-expanded'); cell.scrollTop = 0; event.preventDefault(); schedule();
    };
    scope.addEventListener('keydown', collapse);
    // Details toggle the size of chip contents without changing the cell's box.
    resize?.observe(scope); schedule();
    return () => {
      cancelAnimationFrame(frame); resize?.disconnect(); mutations.disconnect(); scope.removeEventListener('keydown', collapse);
      scope.querySelectorAll<HTMLElement>('[data-month-overflow-hidden]').forEach(node => { node.removeAttribute('data-month-overflow-hidden'); node.inert = false; });
    };
  }, []);
  return days.map(({ cell, count }) => createPortal(
    <button type="button" className="tasks-month-more" aria-label={t('shared_home_show_more_count', { count })}
      onClick={() => { cell.setAttribute('data-month-expanded', ''); cell.tabIndex = 0; cell.focus(); }}>
      +{count}
    </button>, cell, cell.dataset.mineCalDay));
}
