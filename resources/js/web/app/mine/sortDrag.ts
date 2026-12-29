/** Pointer reordering for the React sort picker, backed by the shared drag engine. */

type DragOptions = {
  container: HTMLElement;
  itemSelector: string;
  zoneSelector: string;
  handleSelector: string;
  requireHandle: boolean;
  onDrop: (row: Element, zone: Element, index: number) => void;
};

const ARMED = new WeakSet<HTMLElement>();
const VISIT = new WeakMap<HTMLElement, (href: string) => void>();

function dragWindow(): { TasksDrag?: { enable?: (options: DragOptions) => void } } {
  return window as unknown as { TasksDrag?: { enable?: (options: DragOptions) => void } };
}

function keys(zone: Element): string[] {
  return Array.from(zone.querySelectorAll('[data-sort-row]')).map((row) => row.getAttribute('data-sort-key') ?? '');
}

function destination(row: Element, orderedKeys: readonly string[]): string | null {
  const source = row.getAttribute('data-sort-dir-href');
  const movedKey = row.getAttribute('data-sort-key');

  if (!source || !movedKey) return null;

  const url = new URL(source, window.location.href);
  const flipped = (url.searchParams.get('sort') ?? '').split(',').filter(Boolean);
  const directions = new Map<string, string>();

  for (const entry of flipped) {
    const [key, direction] = entry.split(':');
    directions.set(key, key === movedKey ? (direction === 'desc' ? '' : ':desc') : direction === 'desc' ? ':desc' : '');
  }

  url.searchParams.set('sort', orderedKeys.map((key) => `${key}${directions.get(key) ?? ''}`).join(','));

  return `${url.pathname}${url.search}${url.hash}`.replaceAll('%2C', ',').replaceAll('%3A', ':');
}

export async function armSortDrag(container: HTMLElement, visit: (href: string) => void): Promise<void> {
  VISIT.set(container, visit);
  if (ARMED.has(container)) return;
  ARMED.add(container);

  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  await import('../../drag/engine').catch(() => {});

  const enable = dragWindow().TasksDrag?.enable;
  if (!enable) return;

  let originalNodes: Element[] = [];
  let originalKeys: string[] = [];

  container.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target;
      const zone = target instanceof Element ? target.closest('[data-sort-rows]') : null;
      originalNodes = zone ? Array.from(zone.querySelectorAll('[data-sort-row]')) : [];
      originalKeys = originalNodes.map((node) => node.getAttribute('data-sort-key') ?? '');
    },
    true
  );

  container.addEventListener('keydown', (event) => {
    const target = event.target;
    const grip = target instanceof Element ? target.closest('[data-sort-grip]') : null;
    const direction = event.key === 'ArrowUp' ? 'up' : event.key === 'ArrowDown' ? 'down' : null;

    if (!grip || direction === null) return;

    event.preventDefault();
    const row = grip.closest('[data-sort-row]');
    const link = row?.querySelector(`[data-sort-move-link="${direction}"]`);
    if (link instanceof HTMLAnchorElement) link.click();
  });

  container.setAttribute('data-sort-drag-ready', '');
  enable({
    container,
    itemSelector: '[data-sort-row]',
    zoneSelector: '[data-sort-rows]',
    handleSelector: '[data-sort-grip]',
    requireHandle: true,
    onDrop: (row, zone) => {
      const nextKeys = keys(zone);
      const href = destination(row, nextKeys);
      const changed = originalKeys.length > 0 && nextKeys.some((key, index) => key !== originalKeys[index]);

      for (const node of originalNodes) zone.appendChild(node);

      if (!changed || !href) return;
      VISIT.get(container)?.(href);
    },
  });
}
