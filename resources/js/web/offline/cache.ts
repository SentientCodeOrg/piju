export const OFFLINE_WORKER_SCRIPT = '/sw.js';
export const OFFLINE_WORKER_SCOPE = '/';

export interface OfflineCacheSettings {
  enabled: boolean;
  admin: string;
}

export function offlineCacheSettings(doc: Pick<Document, 'querySelector'>): OfflineCacheSettings {
  const meta = (name: string): string => String(doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '').trim();
  let admin = meta('current-admin-id');

  if (admin === '0') admin = '';

  return { enabled: meta('tasks-offline-cache') === '1' && admin !== '', admin };
}

export function offlineWorkerScriptFor(admin: string): string {
  return `${OFFLINE_WORKER_SCRIPT}?admin=${encodeURIComponent(admin)}`;
}

export function workerAlreadyRunning(registration: ServiceWorkerRegistration | { active?: { scriptURL?: string } | null; waiting?: { scriptURL?: string } | null; installing?: { scriptURL?: string } | null } | null | undefined, wanted: string): boolean {
  const worker = registration?.active ?? registration?.waiting ?? registration?.installing;

  if (!worker?.scriptURL) return false;

  try {
    const url = new URL(worker.scriptURL);
    return `${url.pathname}${url.search}` === wanted;
  } catch {
    return false;
  }
}

export function installOfflineCache(host: Window = window, doc: Document = document): void {
  const registry = host.navigator?.serviceWorker;

  if (registry === undefined) return;

  const standDown = (): void => {
    registry.getRegistrations?.().then((registrations) => {
      registrations.forEach((registration) => {
        try {
          if (new URL(registration.scope).pathname === OFFLINE_WORKER_SCOPE) void registration.unregister();
        } catch {
          // A malformed foreign registration is never ours to remove.
        }
      });
    }).catch(() => undefined);

    host.caches?.keys().then((names) => {
      names.filter((name) => name.startsWith('sentient-tasks-')).forEach((name) => void host.caches.delete(name));
    }).catch(() => undefined);
  };

  const settings = offlineCacheSettings(doc);

  if (!settings.enabled) {
    standDown();
    return;
  }

  const wanted = offlineWorkerScriptFor(settings.admin);
  registry.getRegistration(OFFLINE_WORKER_SCOPE).then((existing) => {
    if (!workerAlreadyRunning(existing, wanted)) return registry.register(wanted, { scope: OFFLINE_WORKER_SCOPE });
    return undefined;
  }).catch(() => undefined);

  doc.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof Element) || !form.classList.contains('logout-form')) return;
    registry.controller?.postMessage({ type: 'purge' });
    standDown();
  }, true);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (window as Window & { TasksOfflineCache?: unknown }).TasksOfflineCache = {
    SCRIPT: OFFLINE_WORKER_SCRIPT,
    SCOPE: OFFLINE_WORKER_SCOPE,
    settingsFrom: offlineCacheSettings,
    scriptFor: offlineWorkerScriptFor,
    alreadyRunning: workerAlreadyRunning,
  };
  installOfflineCache();
}
