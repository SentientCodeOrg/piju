const CURSOR = 'is-cursor';
const ROW_SHAPES = ['.tasks-notes-row[data-note-row]', '[data-notes-list] [data-note-row]'];
const ROWS = ROW_SHAPES.join(', ');
const shaped = (suffix: string): string => ROW_SHAPES.map((shape) => `${shape}${suffix}`).join(', ');
const CURRENT = `${shaped('.is-current')}, ${shaped('[aria-current="true"]')}, ${shaped(':has([aria-current="true"])')}`;
export const NOTE_FOLLOW_AFTER = 320;

interface RowCursorApi {
  isNavigable(row: Element): boolean;
  isPlainArrow(event: KeyboardEvent): boolean;
  consumesArrows(target: EventTarget | null): boolean;
  step<T>(rows: T[], current: T | null, direction: number): T | null;
}

// `PijuRowCursorOverlays`: the desktop's menus and dialogs, which wear no `.tasks-note-menu` — `row.ts`'s own seam.
type NoteWindow = Window & { TasksRowCursor?: RowCursorApi; TasksNoteCursor?: unknown; PijuRowCursorOverlays?: string };

function anchor(row: Element): HTMLElement {
  return (row.getAttribute('href') === null ? row.querySelector<HTMLElement>('[href]') : row as HTMLElement) ?? row as HTMLElement;
}

function isCurrent(row: Element): boolean {
  return row.classList.contains('is-current') || row.getAttribute('aria-current') === 'true' || row.querySelector('[aria-current="true"]') !== null;
}

export function installNoteCursor(host: NoteWindow = window, doc: Document = document): void {
  if (host.TasksNoteCursor !== undefined) return;

  const shared = (): RowCursorApi | undefined => host.TasksRowCursor;
  const rows = (): Element[] => Array.from(doc.querySelectorAll(ROWS)).filter((row) => shared()?.isNavigable(row) ?? true);
  const from = (): Element | null => {
    const cursor = doc.querySelector(shaped(`.${CURSOR}`));
    if (cursor !== null) return cursor;
    const focused = doc.activeElement?.closest?.(ROWS);
    if (focused !== null && focused !== undefined) return focused;
    const current = doc.querySelector(CURRENT);
    return current?.closest(ROWS) ?? current;
  };
  const reading = (): boolean => doc.querySelector('.tasks-note-read, [data-note-read]') !== null;
  let following: number | null = null;
  const follow = (row: Element): void => {
    if (following !== null) host.clearTimeout(following);
    following = host.setTimeout(() => {
      following = null;
      const href = anchor(row).getAttribute('href');
      // A row a re-render (or a screen change) took away in the pause follows nowhere.
      if (row.isConnected && !isCurrent(row) && href !== null && href !== '') host.location.assign(href);
    }, NOTE_FOLLOW_AFTER);
  };
  const land = (row: Element): void => {
    doc.querySelectorAll(shaped(`.${CURSOR}`)).forEach((other) => other.classList.remove(CURSOR));
    row.classList.add(CURSOR);
    const target = anchor(row);
    try { target.focus({ preventScroll: true }); } catch { target.focus(); }
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (reading()) follow(row);
  };
  host.TasksNoteCursor = { ROWS, CURRENT, FOLLOW_AFTER: NOTE_FOLLOW_AFTER, isCurrent, anchor, rows, from, reading };
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const api = shared();
    if (api === undefined || !api.isPlainArrow(event) || api.consumesArrows(event.target) || doc.querySelector(['.tasks-note-menu', '[data-note-link-menu]', host.PijuRowCursorOverlays].filter(Boolean).join(', ')) !== null) return;
    const next = api.step(rows(), from(), event.key === 'ArrowDown' ? 1 : -1);
    // Nothing to land on — no list here, or its end — leaves the key to the page, which scrolls.
    if (next === null) return;
    event.preventDefault();
    land(next);
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') installNoteCursor();
