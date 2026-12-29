import { useCallback, useState } from 'react';

const key = (group: string): string => `app.rail.${group}`;

function read(groups: readonly string[]): ReadonlySet<string> {
  try {
    return new Set(groups.filter((group) => localStorage.getItem(key(group)) === '1'));
  } catch {
    return new Set();
  }
}

/**
 * Which rail groups (`RailLink.children`, today only "more") the reader left open,
 * remembered in this browser; shut by default. Shared by the web and desktop rail hosts.
 */
export function useRailGroups(groups: readonly string[]): [ReadonlySet<string>, (group: string) => void] {
  const [open, setOpen] = useState(() => read(groups));
  const toggle = useCallback((group: string) => {
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      try {
        localStorage.setItem(key(group), next.has(group) ? '1' : '0');
      } catch { /* still toggles for this run */ }
      return next;
    });
  }, []);
  return [open, toggle];
}
