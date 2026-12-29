import { live, type OfflineLiveEntry } from './commands';

export const OFFLINE_BODY_CLASS = 'is-tasks-offline';
export const OFFLINE_BANNER_ID = 'tasks-offline-banner';
export const OFFLINE_SURFACES = [
  '[data-mine-cal-scope]', '#tasks-board', '[data-mine-list-scope]',
  '#tasks-mine-timeline-scope', '[data-home-scope]', '.tasks-menu',
];

export function offlineAgeBand(ageMs: number): '' | 'now' | 'minutes' | 'hours' | 'days' {
  if (!ageMs || ageMs < 0) return '';
  if (ageMs < 120000) return 'now';
  if (ageMs < 3600000) return 'minutes';
  if (ageMs < 86400000) return 'hours';
  return 'days';
}

export function offlineShouldSwallow(
  closest: ((selector: string) => Element | null) | null | undefined,
  entries: OfflineLiveEntry[],
  type?: string
): boolean {
  if (typeof closest !== 'function' || !OFFLINE_SURFACES.some((selector) => closest(selector) !== null)) return false;

  return !entries.some((entry) => closest(entry.selector) !== null && (entry.types === undefined || type === undefined || entry.types.includes(type)));
}

export function offlineViewIsOffline(navigator: Pick<Navigator, 'onLine'> | null | undefined): boolean {
  return navigator?.onLine === false;
}

type Translator = (key: string) => string;
type OfflineViewWindow = Window & { TasksOfflineView?: unknown; PijuT?: Translator; MessageChannel?: typeof MessageChannel };

export function installOfflineView(host: OfflineViewWindow = window, doc: Document = document): void {
  if (host.TasksOfflineView !== undefined || doc.body === null) return;

  const entries = live();
  const t: Translator = typeof host.PijuT === 'function' ? host.PijuT : (key) => key;
  const sentence = (band: ReturnType<typeof offlineAgeBand>): string => {
    const age = band === '' ? '' : t(`offline_age_${band}`);
    return `${age === '' ? t('offline_banner') : `${t('offline_banner')} ${age}`} ${t('offline_limit')}`;
  };
  let banner: HTMLElement | null = null;
  let resizeFrame = 0;
  const measure = (element: HTMLElement): void => doc.body?.style.setProperty('--tasks-offline-banner', `${element.offsetHeight}px`);
  const bannerElement = (): HTMLElement => {
    if (banner !== null) return banner;
    banner = doc.createElement('div');
    banner.id = OFFLINE_BANNER_ID;
    banner.className = 'tasks-offline-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.hidden = true;
    doc.body?.appendChild(banner);
    return banner;
  };
  const askAge = (say: (band: ReturnType<typeof offlineAgeBand>) => void): void => {
    const controller = host.navigator.serviceWorker?.controller;
    if (controller === null || controller === undefined || typeof host.MessageChannel !== 'function') { say(''); return; }
    const channel = new host.MessageChannel();
    let answered = false;
    channel.port1.onmessage = (event) => { answered = true; say(offlineAgeBand(Date.now() - (Number(event.data?.at) || 0))); };
    try { controller.postMessage({ type: 'cached-at', url: host.location.href }, [channel.port2]); } catch { say(''); return; }
    host.setTimeout(() => { if (!answered) say(''); }, 1500);
  };
  const paint = (): void => {
    const offline = offlineViewIsOffline(host.navigator);
    const element = bannerElement();
    doc.body?.classList.toggle(OFFLINE_BODY_CLASS, offline);
    if (!offline) { element.hidden = true; element.textContent = ''; doc.body?.style.removeProperty('--tasks-offline-banner'); return; }
    element.textContent = sentence(''); element.hidden = false; measure(element);
    askAge((band) => { if (!element.hidden) { element.textContent = sentence(band); measure(element); } });
  };

  host.TasksOfflineView = { BODY_CLASS: OFFLINE_BODY_CLASS, BANNER_ID: OFFLINE_BANNER_ID, LIVE: entries, SURFACES: OFFLINE_SURFACES, isOffline: offlineViewIsOffline, shouldSwallow: (closest: (selector: string) => Element | null, type?: string) => offlineShouldSwallow(closest, entries, type), ageBand: offlineAgeBand };
  (['click', 'submit', 'pointerdown'] as const).forEach((type) => doc.addEventListener(type, (event) => {
    if (!doc.body?.classList.contains(OFFLINE_BODY_CLASS)) return;
    const target = event.target;
    const closest = target instanceof Element ? (selector: string): Element | null => target.closest(selector) : null;
    if (offlineShouldSwallow(closest, entries, type)) { event.preventDefault(); event.stopPropagation(); }
  }, true));
  host.addEventListener('online', paint); host.addEventListener('offline', paint);
  host.addEventListener('resize', () => {
    if (resizeFrame || banner === null || banner.hidden) return;
    resizeFrame = host.requestAnimationFrame(() => { resizeFrame = 0; if (banner !== null && !banner.hidden) measure(banner); });
  });
  paint();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') installOfflineView();
