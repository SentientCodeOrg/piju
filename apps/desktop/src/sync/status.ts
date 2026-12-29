import type { Buried } from '@piju/core/store/queue';

/** The reviewed portion of a core queue record that is safe to enter React. */
export type SyncReviewCommand = Pick<Buried, 'id' | 'type' | 'reason'>;

/**
 * The only sync facts a rendered desktop screen receives. Command arguments,
 * server detail, and credentials remain below this boundary.
 */
export type DesktopSyncState =
  | { kind: 'idle'; mutationsLocked: false }
  | { kind: 'syncing'; mutationsLocked: false }
  | { kind: 'offline'; mutationsLocked: false; retryInMs: number | null }
  | { kind: 'parked'; mutationsLocked: true }
  | { kind: 'review'; mutationsLocked: false; commands: readonly SyncReviewCommand[] };

export const idleSyncState = (): DesktopSyncState => ({ kind: 'idle', mutationsLocked: false });

/**
 * Project durable records at the desktop boundary. Fields such as command args,
 * detail, and server messages never become coordinator state or React props.
 */
export function reviewState(commands: readonly Buried[]): DesktopSyncState {
  return {
    kind: 'review',
    mutationsLocked: false,
    commands: commands.map(({ id, type, reason }) => ({ id, type, reason })),
  };
}
