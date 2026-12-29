/**
 * Building one command batch, and holding its idempotency key across retries.
 *
 * ⚠️ THE WHOLE BATCH IS ONE IDEMPOTENCY KEY, NOT ONE PER COMMAND. A POST is
 * this whole batch — there is no per-command HTTP request for a per-command key
 * to attach to — so a replayed batch replays as a single unit and the server
 * answers with the first attempt's response verbatim. Which is right, because
 * that response already recorded, per command, which of them applied.
 *
 * ⚠️ SO THE KEY MUST SURVIVE THE RETRY. A batch that mints a fresh key on every
 * attempt has no idempotency at all: the server has never seen the new key, and
 * a lost reply becomes a second execution. {@link Batch.key} is minted once, at
 * construction, and {@link Batch.request} returns it unchanged for ever.
 */

import {
  IDEMPOTENCY_HEADER,
  MAX_COMMANDS,
  MINTS_TASK,
  TENANT_HEADER,
  type Command,
  type CommandType,
  type WireRequest,
} from './types';

export class BatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchError';
  }
}

/** `IdempotentWrite::KEY_PATTERN` — a malformed key is treated as no key at all, silently. */
export const KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

/**
 * Random bytes.
 *
 * ⚠️ INJECTABLE BECAUSE THIS PACKAGE MAY NOT IMPORT A NATIVE MODULE. On the
 * device this is `expo-crypto`; under vitest it is Node's own. A caller that
 * supplies neither gets an error rather than `Math.random()`, which would put a
 * predictable value on a credential-shaped header.
 */
export type RandomBytes = (length: number) => Uint8Array;

export const systemRandomBytes: RandomBytes = (length) => {
  const source = (globalThis as { crypto?: Crypto }).crypto;

  if (!source || typeof source.getRandomValues !== 'function') {
    throw new BatchError(
      'No crypto.getRandomValues in this runtime. Pass a RandomBytes — expo-crypto on the device.'
    );
  }

  return source.getRandomValues(new Uint8Array(length));
};

/** A 32-character key inside `KEY_PATTERN`. */
export function mintIdempotencyKey(random: RandomBytes = systemRandomBytes): string {
  const bytes = random(32);
  let key = '';

  for (let i = 0; i < bytes.length; i++) {
    key += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  }

  return key;
}

/**
 * A `client_token`: globally unique, and the server's last defence against a
 * replayed create landing twice.
 *
 * ⚠️ GLOBALLY UNIQUE, NEVER PER WORKSPACE. The active workspace is exactly what
 * changed while the write sat in the queue, so a tenant-scoped token would miss
 * the replay it exists to catch. Unique constraints ignore row-level security,
 * so the global index still catches it.
 */
export function mintClientToken(random: RandomBytes = systemRandomBytes): string {
  const bytes = random(16);
  let hex = '';

  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }

  return hex;
}

function mintsTask(type: CommandType): boolean {
  return MINTS_TASK.includes(type);
}

/**
 * ⚠️ AN ALL-DIGIT NAME IS REFUSED SO THE SET OF REAL IDS AND THE SET OF LEGAL
 * NAMES CANNOT OVERLAP. The server asks the same question — `TempIdMap::REAL_ID`
 * — and refusing here means the reader is told by their own client rather than
 * by a 422 after the queue has already stopped.
 */
function assertTempIdShape(tempId: string): void {
  if (tempId === '' || tempId.length > 64) {
    throw new BatchError(`A temp_id is 1 to 64 characters; got ${JSON.stringify(tempId)}.`);
  }

  if (/^\d+$/.test(tempId)) {
    throw new BatchError(
      `A temp_id may not be all digits — ${JSON.stringify(tempId)} could be mistaken for a real id.`
    );
  }
}

export interface BatchOptions {
  /** The workspace to act in. Omitted means the account's default workspace, which is rarely what a phone wants. */
  tenantId?: number;
  random?: RandomBytes;
  /**
   * A key this batch has already been given, instead of minting one.
   *
   * ⚠️ THIS IS HOW A BATCH SURVIVES THE PROCESS THAT BUILT IT. A durable queue
   * writes the key onto its rows and commits BEFORE the request goes out, so a
   * client killed mid-send reopens holding a batch that knows its own name and
   * re-sends it unchanged — see `src/store/queue.ts`. Minting here instead
   * would give the resent batch a name the server has never seen, which is a
   * second execution of every command in it.
   */
  key?: string;
}

/**
 * One batch: commands, its key, and the request it becomes.
 *
 * Immutable once {@link request} has been taken — the entries a batch was built
 * from are what the key promises, and adding to it afterwards would make the
 * key describe a body the server never saw.
 */
export class Batch {
  readonly key: string;

  private readonly commands: Command[] = [];
  private readonly ids = new Set<string>();
  private readonly tempIds = new Set<string>();
  private sealed = false;

  // ⚠️ A FIELD AND AN ASSIGNMENT, NOT A PARAMETER PROPERTY. That shorthand is
  // the one piece of TypeScript that cannot be erased — it emits code — so a
  // file using it cannot be run by anything that only strips types, Node's own
  // `.ts` support included. The crash test in `src/store/__tests__` is a plain
  // `node` process on this source, and it imports this class.
  private readonly options: BatchOptions;

  constructor(options: BatchOptions = {}) {
    this.options = options;

    if (options.key !== undefined && !KEY_PATTERN.test(options.key)) {
      // ⚠️ REFUSED RATHER THAN SENT. `IdempotentWrite` treats a malformed key
      // as NO key, silently — so a batch built with one has no idempotency at
      // all and nothing anywhere says so.
      throw new BatchError(`An idempotency key must match ${KEY_PATTERN}; the server ignores one that does not.`);
    }

    this.key = options.key ?? mintIdempotencyKey(options.random ?? systemRandomBytes);
  }

  get size(): number {
    return this.commands.length;
  }

  /** Whether one more command would exceed `MAX_COMMANDS` — ask before draining another queue entry. */
  get full(): boolean {
    return this.commands.length >= MAX_COMMANDS;
  }

  add(command: Command): this {
    if (this.sealed) {
      throw new BatchError('This batch has already been sent; its key describes the body the server saw.');
    }

    if (this.commands.length >= MAX_COMMANDS) {
      throw new BatchError(`A batch carries at most ${MAX_COMMANDS} commands.`);
    }

    if (command.id === '') {
      throw new BatchError('Every command needs an id; it is what the result is matched back to.');
    }

    if (this.ids.has(command.id)) {
      throw new BatchError(`Two commands share the id ${JSON.stringify(command.id)}.`);
    }

    if (command.temp_id !== undefined) {
      assertTempIdShape(command.temp_id);

      if (this.tempIds.has(command.temp_id)) {
        // The server refuses this too, and for the sharper reason: the last
        // bind would silently win, and a command queued behind it would act on
        // the wrong row.
        throw new BatchError(`Two commands declare the temp_id ${JSON.stringify(command.temp_id)}.`);
      }

      if (!mintsTask(command.type)) {
        throw new BatchError(
          `Only a create may be named; ${command.type} mints no task, so ${JSON.stringify(command.temp_id)} would bind to nothing.`
        );
      }

      // ⚠️ A temp_id REQUIRES A client_token, BECAUSE THE BATCH IS NOT
      // TRANSACTIONAL. An untokened create makes a second task on the retry,
      // the name binds to the duplicate, and the command queued behind it acts
      // on the wrong row.
      const token = (command.args ?? {}).client_token;

      if (typeof token !== 'string' || token === '') {
        throw new BatchError(
          `A temp_id needs a client_token beside it; ${JSON.stringify(command.temp_id)} has none.`
        );
      }

      this.tempIds.add(command.temp_id);
    }

    this.ids.add(command.id);
    this.commands.push({ ...command });

    return this;
  }

  /** Every command, in the order they were added — which is the order they are applied. */
  entries(): Command[] {
    return this.commands.map((command) => ({ ...command }));
  }

  /**
   * The request to send, and to send again unchanged on every retry.
   *
   * ⚠️ THE SAME OBJECT EVERY TIME, KEY INCLUDED. That is the point of the class.
   */
  request(): WireRequest {
    if (this.commands.length === 0) {
      throw new BatchError('An empty batch is a 422; do not send one.');
    }

    this.sealed = true;

    const headers: Record<string, string> = {
      [IDEMPOTENCY_HEADER]: this.key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    if (this.options.tenantId !== undefined) {
      headers[TENANT_HEADER] = String(this.options.tenantId);
    }

    return {
      method: 'POST',
      path: '/api/v1/tasks/commands',
      headers,
      body: { commands: this.entries() },
    };
  }
}
