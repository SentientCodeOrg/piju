export const KEEP_PLACE_KEY = 'app.place';

export interface StoredPlace {
  at: string;
  y: number;
}

export function screenOf(location: Pick<Location, 'pathname' | 'search'>): string {
  return String(location.pathname || '') + String(location.search || '');
}

export function parsePlace(raw: string | null): StoredPlace | null {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);

    if (parsed === null || typeof parsed !== 'object') return null;

    const { at, y } = parsed as Partial<StoredPlace>;

    return typeof at === 'string' && typeof y === 'number' && Number.isFinite(y) && y >= 0 ? { at, y } : null;
  } catch {
    return null;
  }
}

export function restorePlaceTo(stored: StoredPlace | null, here: string, navigation: string): number | null {
  return navigation === 'reload' && stored !== null && stored.at === here && stored.y > 0 ? stored.y : null;
}

interface Presented {
  isPrerendering(): boolean;
  when(callback: () => void): void;
}

interface Scroller {
  position(): number;
  scrollTo(y: number): void;
}

type KeepPlaceWindow = Window & {
  TasksKeepPlace?: unknown;
  TasksPresented?: Presented;
  TasksScroller?: Scroller;
};

export function installKeepPlace(host: KeepPlaceWindow = window, doc: Document = document): void {
  if (host.TasksKeepPlace !== undefined) return;

  host.TasksKeepPlace = { KEY: KEEP_PLACE_KEY, screenOf, parse: parsePlace, restoreTo: restorePlaceTo };

  host.addEventListener('pagehide', () => {
    if (host.TasksPresented?.isPrerendering() === true) return;

    try {
      host.sessionStorage.setItem(
        KEEP_PLACE_KEY,
        JSON.stringify({ at: screenOf(host.location), y: host.TasksScroller?.position() ?? host.scrollY ?? 0 })
      );
    } catch {
      // Storage is optional, particularly in private browsing.
    }
  });

  const restore = (): void => {
    let raw: string | null;

    try {
      raw = host.sessionStorage.getItem(KEEP_PLACE_KEY);
      host.sessionStorage.removeItem(KEEP_PLACE_KEY);
    } catch {
      return;
    }

    const timing = host.performance?.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const y = restorePlaceTo(parsePlace(raw), screenOf(host.location), timing?.type ?? '');

    if (y === null) return;

    const place = (): void => {
      host.requestAnimationFrame(() => {
        if (host.TasksScroller !== undefined) {
          host.TasksScroller.scrollTo(y);
        } else {
          host.scrollTo(0, y);
        }
      });
    };

    if (doc.readyState === 'complete') {
      place();
    } else {
      host.addEventListener('load', place, { once: true });
    }
  };

  if (host.TasksPresented !== undefined) {
    host.TasksPresented.when(restore);
  } else {
    restore();
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installKeepPlace();
}
