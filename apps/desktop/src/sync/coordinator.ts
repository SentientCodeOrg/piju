import { buried, nextAttemptAt, type Buried } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { storedWorkspaces } from '@piju/core/store/store';
import { sync, windowFor, type SyncOptions, type SyncReport } from '@piju/core/sync/sync';
import { TransportError } from '@piju/core/wire/transport';
import { prefetchCalendarFeed } from '@piju/core/wire/calendarFeed';
import { deviceClock } from '@piju/core/when/clock';
import type { SyncRetentionWindow, Transport, WireRequest, WireResponse } from '@piju/core/wire/types';

import { idleSyncState, reviewState, type DesktopSyncState } from './status';
import { createHistoryHydrator, type HistoryHydrator } from './history';
import { t } from '../../../../resources/js/web/t';

export type Connectivity = () => boolean | Promise<boolean>;
export type OnlineListener = (refresh: () => void) => () => void;

/** Metadata-only vault boundary. A bearer token never crosses into this file's public state. */
export interface ProfileCredentialVault {
  remove(profileId: string): Promise<void>;
}

export interface DesktopSyncCoordinatorOptions {
  /** A non-secret profile identifier; each open profile gets exactly one owner. */
  profileId: string;
  db: Db;
  transport: Transport;
  isOnline: Connectivity;
  retention?: SyncRetentionWindow;
  onOnline?: OnlineListener;
  vault?: ProfileCredentialVault;
  /** Native host operation constrained to the supplied profile's app-data database. */
  removeProfileDatabase?(profileId: string): Promise<void>;
  now?: () => Date;
  schedule?(work: () => void, delayMs: number): unknown;
  cancelSchedule?(handle: unknown): void;
  runSync?(db: Db, transport: Transport, options: SyncOptions): Promise<SyncReport>;
  readReview?(db: Db): Promise<Buried[]>;
}

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const;

/**
 * A run with no request starting or settling for this long is wedged (a native
 * SQLite call or a fetch that never answers): it is abandoned as a lost
 * connection, so `syncing` and the coalesced `inFlight` cannot hold forever.
 * Twice the transport's own 30s request timeout, so a slow request is never it.
 */
export const SYNC_STALL_MS = 60_000;

/** A visible, retryable ownership failure with no account or credential detail. */
export class SyncOwnershipError extends Error {
  constructor() {
    super(t('desktop_sync_already_active'));
    this.name = 'SyncOwnershipError';
  }
}

/**
 * One profile's sole owner of network sync.
 *
 * Core remains responsible for command FIFO, backoff keys, and deciding which
 * commands are buried. This boundary owns only desktop liveness and recovery
 * presentation, so it never deletes command records to make a failure vanish.
 */
export class DesktopSyncCoordinator {
  private static readonly owners = new Map<string, DesktopSyncCoordinator>();
  readonly history: HistoryHydrator;

  private readonly retention: SyncRetentionWindow;
  private readonly schedule: (work: () => void, delayMs: number) => unknown;
  private readonly cancelSchedule: (handle: unknown) => void;
  private readonly runSync: (db: Db, transport: Transport, options: SyncOptions) => Promise<SyncReport>;
  private readonly readReview: (db: Db) => Promise<Buried[]>;
  private readonly listeners = new Set<(state: DesktopSyncState) => void>();
  private stateValue: DesktopSyncState = idleSyncState();
  private inFlight: Promise<void> | null = null;
  /**
   * The core sync itself, settled-only. Outlives `inFlight` when a stalled run
   * is abandoned: that run keeps going (it cannot be cancelled) and still owns
   * the connection's open transaction, so nothing else may touch the database
   * — a retry, a hydrate, a sign-out closing the file — until it settles.
   */
  private running: Promise<void> | null = null;
  private historyFlight: Promise<unknown> | null = null;
  private historyGeneration = 0;
  private inFlightGeneration: number | null = null;
  private retryHandle: unknown | null = null;
  private retryAttempt = 0;
  private unlistenOnline: (() => void) | null = null;
  private started = false;
  private signedOut = false;
  private updateHeld = false;
  lastSuccessfulSync: string | null = null;
  /**
   * One completed attempt (success or failure) is enough to know the delay is
   * safe: an offline launch's retry loop otherwise re-enters `syncing` on
   * every cycle with `lastSuccessfulSync` still null, showing "Syncing…" at
   * once each time and flickering against the "Offline" chip between them.
   */
  private attempted = false;
  get attemptedSync(): boolean {
    return this.attempted;
  }
  /** Invalidates every asynchronous continuation from the preceding lifecycle. */
  private generation = 0;

  constructor(private readonly options: DesktopSyncCoordinatorOptions) {
    this.history = { hydrate: input => this.hydrateHistory(input) };
    this.retention = options.retention ?? windowFor((options.now ?? (() => new Date()))().toISOString().slice(0, 10));
    this.schedule = options.schedule ?? ((work, delayMs) => setTimeout(work, delayMs));
    this.cancelSchedule = options.cancelSchedule ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.runSync = options.runSync ?? sync;
    this.readReview = options.readReview ?? buried;
  }

  get state(): DesktopSyncState {
    return this.stateValue;
  }

  subscribe(listener: (state: DesktopSyncState) => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  /** Claim this profile and wake on a browser/native online event. */
  start(): Promise<void> {
    return this.refresh();
  }

  /**
   * Coalesce refresh callers. Calling refresh also acquires an idle profile, so
   * a manual recovery action cannot accidentally run outside the sole owner.
   */
  refresh(): Promise<void> {
    if (this.updateHeld) return Promise.resolve();
    try {
      this.acquire();
    } catch (error) {
      return Promise.reject(error);
    }

    if (this.historyFlight) {
      // Reconciliation supersedes history requested against older membership
      // knowledge. Settle its guarded transaction before core can forget rows.
      this.historyGeneration += 1;
      const generation = this.generation;
      return this.historyFlight.catch(() => undefined).then(() => (
        this.isCurrent(generation) ? this.refresh() : undefined
      ));
    }

    if (this.inFlight) {
      if (this.inFlightGeneration === this.generation) {
        return this.inFlight;
      }

      // The old lifecycle cannot be cancelled at the transport boundary, but
      // its generation guards make it inert. Wait for it so two core syncs do
      // not overlap, then perform the fresh lifecycle's actual refresh.
      // A rejected stale run must not skip the fresh lifecycle's own refresh.
      return this.inFlight.catch(() => undefined).then(() => (
        this.isCurrent(this.generation) ? this.refresh() : undefined
      ));
    }

    if (this.running) {
      const waiting = this.generation;
      return this.running.then(() => (this.isCurrent(waiting) ? this.refresh() : undefined));
    }

    const generation = this.generation;
    let flight: Promise<void>;

    flight = this.refreshOnce(generation).finally(() => {
      if (this.inFlight === flight) {
        this.inFlight = null;
        this.inFlightGeneration = null;
      }
    });
    this.inFlight = flight;
    this.inFlightGeneration = generation;

    return flight;
  }

  /** A successful install holds sync until restart; a refusal/failure releases it. */
  async installUpdate(work: () => Promise<boolean>): Promise<boolean> {
    if (this.updateHeld || this.inFlight || this.running || this.historyFlight || this.signedOut) return false;
    this.updateHeld = true;
    let installed = false;
    try { installed = await work(); return installed; }
    finally { this.updateHeld = installed; }
  }

  private acquire(): void {
    if (this.signedOut) {
      throw new SyncOwnershipError();
    }

    const owner = DesktopSyncCoordinator.owners.get(this.options.profileId);

    if (owner && owner !== this) {
      // There is no hidden dropped start: callers receive the rejection, while
      // the coordinator has a generic state they can render and retry later.
      this.setState(reviewState([]));
      throw new SyncOwnershipError();
    }

    if (!this.started) {
      this.started = true;
      DesktopSyncCoordinator.owners.set(this.options.profileId, this);
      const listenerGeneration = this.generation;
      this.unlistenOnline = this.options.onOnline?.(() => {
        // Browser events may already be queued when stop() calls unlisten().
        // Do not let one revive a stopped profile by acquiring ownership again.
        if (this.isCurrent(listenerGeneration)) {
          void this.refresh();
        }
      }) ?? null;
    }
  }

  /** Release timers and availability listeners; local data remains available. */
  stop(): void {
    this.generation += 1;
    this.started = false;
    this.unlistenOnline?.();
    this.unlistenOnline = null;

    if (this.retryHandle !== null) {
      this.cancelSchedule(this.retryHandle);
      this.retryHandle = null;
    }

    if (DesktopSyncCoordinator.owners.get(this.options.profileId) === this) {
      DesktopSyncCoordinator.owners.delete(this.options.profileId);
    }
  }

  /**
   * A request outside sync (Settings, A1) had its credential refused: the same
   * answer sync gives its own 401 — keep the data, lock writes, ask to re-pair.
   */
  park(): void {
    if (this.signedOut) return;
    this.clearRetry();
    this.retryAttempt = 0;
    this.setState({ kind: 'parked', mutationsLocked: true });
  }

  /** Stop this owner and wait before its composition closes the database. */
  async suspend(): Promise<void> {
    this.stop();
    await this.inFlight?.catch(() => undefined);
    await this.running;
    await this.historyFlight?.catch(() => undefined);
  }

  /** Remove only this profile after the connection has released its file handle. */
  async signOut(): Promise<void> {
    this.signedOut = true;
    this.stop();

    // A transport request can still be holding a core transaction even though
    // this lifecycle is now invalidated. Let it settle (without reviving any
    // state) before closing and erasing the database it was using.
    await this.inFlight?.catch(() => undefined);
    await this.running;
    await this.historyFlight?.catch(() => undefined);

    await this.options.db.close();
    await this.options.vault?.remove(this.options.profileId);
    await this.options.removeProfileDatabase?.(this.options.profileId);
    this.retryAttempt = 0;
  }

  private isCurrent(generation: number): boolean {
    return !this.signedOut
      && this.started
      && this.generation === generation
      && DesktopSyncCoordinator.owners.get(this.options.profileId) === this;
  }

  private hydrateHistory(input: Parameters<HistoryHydrator['hydrate']>[0]): ReturnType<HistoryHydrator['hydrate']> {
    const generation = this.generation;
    const historyGeneration = this.historyGeneration;
    const assertCurrent = () => {
      if (!this.isCurrent(generation) || historyGeneration !== this.historyGeneration
        || this.updateHeld || this.stateValue.kind === 'parked') throw new SyncOwnershipError();
    };
    const previous = this.historyFlight ?? this.inFlight ?? this.running;
    const work = Promise.resolve(previous).catch(() => undefined).then(async () => {
      assertCurrent();
      const memberships = await storedWorkspaces(this.options.db);
      const ranges = Array.isArray(input) ? input : [input];
      if (ranges.some(range => !memberships.some(member => member.tenantId === range.tenantId))) throw new SyncOwnershipError();
      assertCurrent();

      // Guard the transaction's commit as well as the network continuation.
      // The marker write is normally outside applyPull's transaction; wrap
      // that standalone write too so stop cannot commit partial coverage.
      const db = this.options.db;
      let within = false;
      const guarded: Db = {
        ...db,
        tx: work => db.tx(async () => {
          assertCurrent();
          within = true;
          try { const value = await work(); assertCurrent(); return value; }
          finally { within = false; }
        }),
        run: (sql, params) => within ? db.run(sql, params) : guarded.tx(() => db.run(sql, params)),
        // A stand-alone write is still this run's write, so it answers to the
        // same supersede check every other statement here does.
        alone: statements => guarded.tx(async () => {
          for (const one of statements) await db.run(one.sql, one.params);
        }),
      };
      const transport: Transport = async request => {
        assertCurrent();
        const response = await this.options.transport(request);
        assertCurrent();
        if (response.status === 401 || response.status === 419) {
          this.clearRetry();
          this.setState({ kind: 'parked', mutationsLocked: true });
          throw new SyncOwnershipError();
        }
        return response;
      };
      return createHistoryHydrator(guarded, transport, this.options.isOnline).hydrate(input);
    });
    let flight: typeof work;
    flight = work.finally(() => { if (this.historyFlight === flight) this.historyFlight = null; });
    this.historyFlight = flight;
    return flight;
  }

  private async refreshOnce(generation: number): Promise<void> {
    if (!this.isCurrent(generation)) {
      return;
    }

    if (this.stateValue.kind === 'parked') {
      return;
    }

    try {
      await this.attemptRefresh(generation);
    } finally {
      // Every way out leaves `syncing`: nothing else would ever replace it.
      if (this.isCurrent(generation) && this.stateValue.kind === 'syncing') {
        this.setState(reviewState([]));
      }
      // Marked after the outcome lands, not before: the chip reads this
      // value while the FIRST `syncing` state is still on screen, so that one
      // attempt still bypasses the long-sync delay.
      if (this.isCurrent(generation)) {
        this.attempted = true;
      }
    }
  }

  private async attemptRefresh(generation: number): Promise<void> {
    const online = await this.options.isOnline();

    if (!this.isCurrent(generation)) {
      return;
    }

    if (!online) {
      this.clearRetry();
      this.setState({ kind: 'offline', mutationsLocked: false, retryInMs: null });

      return;
    }

    this.clearRetry();
    this.setState({ kind: 'syncing', mutationsLocked: false });
    let sawRejectedCredential = false;
    let stalled = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let onStall: () => void = () => undefined;
    const stall = new Promise<never>((_, reject) => {
      onStall = () => { stalled = true; reject(new TransportError('The sync stopped answering.')); };
    });
    const touch = () => { clearTimeout(stallTimer); stallTimer = setTimeout(onStall, SYNC_STALL_MS); };
    // Every request AND every statement is activity: applyPull's one long
    // transaction sends no request at all. An abandoned run is not cancellable,
    // only starved — its next call fails, and `running` holds everything else
    // off the connection until it has rolled back.
    const watch = <T>(call: () => Promise<T>): Promise<T> => {
      if (stalled) return Promise.reject(new TransportError('The sync stopped answering.'));
      touch();
      return call().finally(() => { if (!stalled) touch(); });
    };
    const base = this.options.db;
    const db: Db = {
      ...base,
      run: (sql, params) => watch(() => base.run(sql, params)),
      all: (sql, params) => watch(() => base.all(sql, params)),
      get: (sql, params) => watch(() => base.get(sql, params)),
      exec: sql => watch(() => base.exec(sql)),
      tx: work => watch(() => base.tx(work)),
      alone: statements => watch(() => base.alone(statements)),
    };
    const transport: Transport = async (request: WireRequest): Promise<WireResponse> => {
      const response = await watch(() => this.options.transport(request));

      if (response.status === 401 || response.status === 419) {
        sawRejectedCredential = true;
      }

      return response;
    };

    try {
      touch();
      const run = this.runSync(db, transport, { retention: this.retention, noteFiles: true, noteTemplates: true });
      const running = run.then(() => undefined, () => undefined);
      this.running = running;
      void running.then(() => { if (this.running === running) this.running = null; });
      const report = await Promise.race([run, stall]);
      clearTimeout(stallTimer);

      if (!this.isCurrent(generation)) {
        return;
      }

      if (sawRejectedCredential || report.parked) {
        this.retryAttempt = 0;
        this.setState({ kind: 'parked', mutationsLocked: true });

        return;
      }

      this.lastSuccessfulSync = (this.options.now ?? (() => new Date()))().toISOString();
      // Events on the calendar work offline from the months read here; not awaited, never fails the sync.
      void prefetchCalendarFeed(this.options.transport, this.options.db, deviceClock(undefined, this.options.now).today()).catch(() => undefined);
      const nextAttempt = await nextAttemptAt(this.options.db);
      if (report.results.some(result => result.drained?.retrying)
        || (nextAttempt !== null && nextAttempt > (this.options.now ?? (() => new Date()))().getTime())) {
        // Core owns the durable key and eligibility instant. This timer only
        // wakes that same drain; a successful pull did not deliver the write.
        this.scheduleTransportRetry(generation, nextAttempt);
        return;
      }
      this.retryAttempt = 0;
      await this.showReviewOrIdle(generation);
    } catch (error) {
      clearTimeout(stallTimer);
      if (!this.isCurrent(generation)) {
        return;
      }

      if (sawRejectedCredential) {
        this.retryAttempt = 0;
        this.setState({ kind: 'parked', mutationsLocked: true });

        return;
      }

      if (error instanceof TransportError) {
        this.scheduleTransportRetry(generation);

        return;
      }

      // A decided protocol failure is not retried. Preserve visible queue
      // records if any and give the reader a generic recovery surface instead
      // of exposing server or credential-adjacent exception text.
      this.retryAttempt = 0;
      await this.showReview(generation);
    }
  }

  private async showReviewOrIdle(generation: number): Promise<void> {
    if (!this.isCurrent(generation)) {
      return;
    }

    const commands = await this.readReview(this.options.db);

    if (this.isCurrent(generation)) {
      this.setState(commands.length > 0 ? reviewState(commands) : idleSyncState());
    }
  }

  private async showReview(generation: number): Promise<void> {
    if (!this.isCurrent(generation)) {
      return;
    }

    // A failed read still lands on the generic review, never back in `syncing`.
    const commands = await this.readReview(this.options.db).catch(() => []);

    if (this.isCurrent(generation)) {
      this.setState(reviewState(commands));
    }
  }

  private scheduleTransportRetry(generation: number, nextAttempt: number | null = null): void {
    if (!this.isCurrent(generation)) {
      return;
    }

    const delay = Math.max(
      RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)],
      nextAttempt === null ? 0 : nextAttempt - (this.options.now ?? (() => new Date()))().getTime(),
    );
    this.retryAttempt += 1;
    this.setState({ kind: 'offline', mutationsLocked: false, retryInMs: delay });
    let handle: unknown = null;

    handle = this.schedule(() => {
      if (this.retryHandle === handle) {
        this.retryHandle = null;
      }

      if (this.isCurrent(generation)) {
        void this.refresh();
      }
    }, delay);
    this.retryHandle = handle;
  }

  private clearRetry(): void {
    if (this.retryHandle !== null) {
      this.cancelSchedule(this.retryHandle);
      this.retryHandle = null;
    }
  }

  private setState(state: DesktopSyncState): void {
    this.stateValue = state;

    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
