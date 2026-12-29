import type { WriteResult } from '../../write';
import type { CommandInput } from './queue';

/** The command-queue surface exposed after its durable store has opened. */
export interface CommandQueueClient {
  enqueue(input: CommandInput): Promise<unknown>;
}

/**
 * The optional bridge installed by commandQueue/bootstrap.ts. A missing bridge
 * means the legacy route outbox remains responsible for an opted-in write.
 */
export function commandQueue(host: Window = window): CommandQueueClient | undefined {
  const candidate = (host as Window & { PijuCommandQueue?: CommandQueueClient }).PijuCommandQueue;

  return typeof candidate?.enqueue === 'function' ? candidate : undefined;
}

/**
 * Converts a transport-only refusal to queued after, and only after, inserting
 * the equivalent command into the durable queue. Server refusals and failed
 * insertion remain visible to the caller so it never claims an unsaved write.
 */
export async function admitUnreachable(
  result: WriteResult,
  command: CommandInput,
  queue: CommandQueueClient | undefined = commandQueue()
): Promise<WriteResult> {
  if (result.kind !== 'refused' || result.unreachable !== true || queue === undefined) {
    return result;
  }

  try {
    await queue.enqueue(command);

    return { kind: 'queued' };
  } catch {
    return result;
  }
}
