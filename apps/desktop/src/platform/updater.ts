import { Channel, invoke } from '@tauri-apps/api/core';

export interface UpdateCandidate {
  version: string;
  notes?: string | null;
  /** The feed's `urgent_below` is above this copy: a security or bug fix it must not skip. */
  urgent?: boolean;
  download(progress: (bytes: number, total: number | null) => void): Promise<void>;
  install(): Promise<void>;
  close(): Promise<void>;
}
export interface UpdatePort {
  check(): Promise<UpdateCandidate | null>;
  restart(): Promise<void>;
}
export type UpdateState = { kind: 'idle' | 'checking' | 'current' | 'deferred' | 'installed' | 'failed' | 'restart-failed' }
  | { kind: 'available'; version: string; notes?: string | null; urgent?: boolean }
  | { kind: 'downloading'; bytes: number; total: number | null }
  | { kind: 'installing' };

/** Checks may run on a timer (`quiet`); download and install always belong to a user action. */
export class DesktopUpdater {
  state: UpdateState = { kind: 'idle' };
  private candidate: UpdateCandidate | null = null;
  private busy = false;
  private generation = 0;
  private listeners = new Set<() => void>();
  constructor(
    private readonly port: UpdatePort,
    private readonly safety: () => { migrating: boolean; syncing: boolean },
    private readonly exclusive: (work: () => Promise<boolean>) => Promise<boolean>,
  ) {}
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(state: UpdateState) { this.state = state; this.listeners.forEach(listener => listener()); }
  /** Session replacement invalidates every pending continuation, including downloaded bytes. */
  invalidate(): void {
    this.generation += 1;
    this.candidate = null;
    this.set({ kind: 'idle' });
    // Do not discard native global state here: a newer session may already own
    // it. Its next explicit check replaces the previous candidate and archive.
  }
  /** Native state says an update is already installed (a reopened window, or main told so): offer the restart. */
  markInstalled(): void { this.set({ kind: 'installed' }); }
  /** `quiet`: a background check — only from a settled state, and a failure leaves that state as it was. */
  async check(quiet = false): Promise<void> {
    if (this.busy || this.state.kind === 'installed' || this.state.kind === 'restart-failed') return;
    const before = this.state;
    if (quiet && !['idle', 'current', 'failed', 'available'].includes(before.kind)) return;
    this.busy = true;
    const generation = this.generation;
    if (!quiet) this.set({ kind: 'checking' });
    try {
      await this.candidate?.close();
      if (generation !== this.generation) return;
      this.candidate = null;
      const candidate = await this.port.check();
      if (generation !== this.generation) return;
      this.candidate = candidate;
      this.set(this.candidate ? { kind: 'available', version: this.candidate.version, ...(this.candidate.notes ? { notes: this.candidate.notes } : {}), ...(this.candidate.urgent ? { urgent: true } : {}) } : { kind: 'current' });
    } catch { if (generation === this.generation) this.set(quiet ? before : { kind: 'failed' }); }
    finally { this.busy = false; }
  }
  /** What another window's own check found (`about:checked`): the state follows it, unless an install has begun. */
  observe(version: string | null, urgent = false): void {
    if (this.state.kind === 'installed' || this.state.kind === 'restart-failed') return;
    if (version === null) this.set({ kind: 'current' });
    else if (this.state.kind !== 'available' || this.state.version !== version || !!this.state.urgent !== urgent) this.set({ kind: 'available', version, ...(urgent ? { urgent: true } : {}) });
  }
  async installWhenSafe(): Promise<{ installed: boolean }> {
    if (this.busy || !this.candidate || this.state.kind === 'installed' || this.state.kind === 'restart-failed') return { installed: false };
    const unsafe = () => { const state = this.safety(); return state.migrating || state.syncing; };
    if (unsafe()) { this.set({ kind: 'deferred' }); return { installed: false }; }
    this.busy = true;
    const generation = this.generation;
    const candidate = this.candidate;
    try {
      this.set({ kind: 'downloading', bytes: 0, total: null });
      await candidate.download((bytes, total) => { if (generation === this.generation) this.set({ kind: 'downloading', bytes, total }); });
      if (generation !== this.generation) return { installed: false };
      // Installing from here on: the wait for main's hold is part of it, not a finished download.
      this.set({ kind: 'installing' });
      const installed = await this.exclusive(async () => {
        if (generation !== this.generation || unsafe()) return false;
        await candidate.install();
        return true;
      });
      if (generation === this.generation) this.set({ kind: installed ? 'installed' : 'deferred' });
      return { installed };
    } catch { if (generation === this.generation) this.set({ kind: 'failed' }); return { installed: false }; }
    finally { this.busy = false; }
  }
  async restart(): Promise<void> {
    if (this.state.kind !== 'installed' && this.state.kind !== 'restart-failed') return;
    try { await this.port.restart(); } catch { this.set({ kind: 'restart-failed' }); }
  }
}

/** Native commands are unavailable unless the build embeds a real signed-release config. */
export const nativeUpdatePort: UpdatePort = {
  async check() {
    const details = await invoke<{ version: string; notes: string | null; urgent?: boolean } | null>('release_check');
    return details === null ? null : {
      ...details,
      async download(progress) {
        const onProgress = new Channel<[number, number | null]>();
        onProgress.onmessage = ([bytes, total]) => progress(bytes, total);
        await invoke('release_download', { onProgress });
      },
      async install() { await invoke('release_install'); },
      async close() { await invoke('release_discard'); },
    };
  },
  async restart() { await invoke('release_restart'); },
};

/** Main's quiet check: the feed's details only (`release_peek`), never the native candidate the About window owns. It installs nothing. */
export const peekUpdatePort: UpdatePort = {
  async check() {
    const details = await invoke<{ version: string; notes: string | null; urgent?: boolean } | null>('release_peek');
    return details === null ? null : { ...details, async download() {}, async install() {}, async close() {} };
  },
  async restart() {},
};
