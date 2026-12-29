/**
 * The one seam between this package and a real SQLite.
 *
 * ⚠️ A PORT, FOR THE SAME REASON `Transport` IS ONE. `expo-sqlite` is a native
 * module: importing it here would make every test in this directory need a
 * device or a simulator, and the queue is exactly the code that must be
 * testable by killing a process. So the driver is supplied — `expo-sqlite` on
 * the phone, `node:sqlite` under vitest — and nothing below imports either.
 *
 * ⚠️ AND IT IS A PORT OVER SQLite, NOT OVER "SOME STORE".
 * `piju:resources/js/offline-store.js` had three floors because a browser may
 * refuse all of them; there is one here, it is always there, and it is
 * transactional. That is the whole reason this phase can promise what the web
 * outbox had to hedge about: `atomic` and `durable` are not questions a caller
 * has to ask, so there is no `floor()` and no lease. A single OS process owns
 * this file, and `BEGIN IMMEDIATE` is a lock rather than a lease.
 */

export type SqlValue = string | number | null | Uint8Array;

/**
 * What an adapter has to provide. Two exist: `expoDriver` (the phone) and the
 * one under `__tests__`, over `node:sqlite`.
 */
export interface Driver {
  /** One statement, with bound parameters. Rows for a SELECT, empty otherwise. */
  execute(sql: string, params: SqlValue[]): Promise<unknown[]>;
  /** Several statements, no parameters — the schema, and PRAGMAs. */
  executeScript(sql: string): Promise<void>;
  close(): Promise<void>;
}

export interface Db {
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /**
   * Run `work` inside a transaction.
   *
   * ⚠️ `BEGIN IMMEDIATE`, NEVER A BARE `BEGIN`. A deferred transaction takes no
   * lock until its first write, so two of them can both read the queue, both
   * decide, and the second gets `SQLITE_BUSY` at COMMIT — with its work already
   * done and now discarded. Taking the write lock at BEGIN turns that into a
   * wait, which is what the queue needs from a transaction in the first place.
   *
   * ⚠️ AND CALLS ARE SERIALISED, WHICH IS NOT THE SAME AS SQLite BEING SAFE.
   * One `Db` is one connection. This used to keep a depth counter and open a
   * SAVEPOINT whenever it found itself inside a transaction — correct for a
   * call NESTED in the work, and silently wrong for a second, unrelated caller
   * that merely overlapped it. JavaScript has no async context to tell those
   * apart (Hermes has no `AsyncLocalStorage`), and the two want opposite
   * things: the first to join the transaction, the second never to. A screen
   * writing while a sync runs is the second, and its write would have been
   * committed or rolled back by whatever the sync decided.
   *
   * So there is no nesting. Overlapping calls queue behind each other, and a
   * `tx` opened from INSIDE another one is a programming error this throws on
   * rather than deadlocking against its own lock — which is why every helper
   * that runs both alone and inside a caller's transaction has a `...Within`
   * form taking the plain statements.
   */
  tx<T>(work: () => Promise<T>): Promise<T>;
  /**
   * Statements that must stand on their own, whatever else is in flight.
   *
   * ⚠️ THE ONE THING `run` CANNOT DO, AND THE REASON A FOLD WENT MISSING.
   * `run` hands its statement straight to the driver, so a write issued from a
   * screen while `applyPull`'s `BEGIN IMMEDIATE` is open lands INSIDE that
   * transaction — and is rolled back with it when the sync fails. `tx` is not
   * the answer either: its `inTx` guard cannot tell a nested call from an
   * overlapping one (see above) and rejects the overlapping one outright. This
   * queues behind whatever transaction is open, exactly as `tx` does, and then
   * runs its statements in one of its own.
   *
   * ⚠️ NEVER FROM INSIDE `tx`'s OWN `work` — it would wait for the transaction
   * it is already running in. Every caller is a screen or a sync step; a
   * helper called from within a transaction takes the plain statements.
   */
  alone(statements: readonly Statement[]): Promise<void>;
  close(): Promise<void>;
}

/** One statement for {@link Db.alone}. */
export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export class DbError extends Error {
  readonly reason?: unknown;

  constructor(message: string, reason?: unknown) {
    super(message);
    this.name = 'DbError';
    this.reason = reason;
  }
}

export function openDb(driver: Driver): Db {
  // ⚠️ A PROMISE CHAIN, NOT A COUNTER. Every transaction waits for the previous
  // one to settle, so two callers cannot interleave BEGIN and COMMIT on one
  // connection. `inTx` is what turns a re-entrant call into an error rather
  // than a deadlock against this same chain.
  let queue: Promise<unknown> = Promise.resolve();
  let inTx = false;

  const db: Db = {
    async run(sql, params = []) {
      await driver.execute(sql, params);
    },

    async all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
      return (await driver.execute(sql, params)) as T[];
    },

    async get<T>(sql: string, params: SqlValue[] = []): Promise<T | null> {
      const rows = (await driver.execute(sql, params)) as T[];

      return rows.length ? rows[0] : null;
    },

    async exec(sql) {
      await driver.executeScript(sql);
    },

    tx<T>(work: () => Promise<T>): Promise<T> {
      if (inTx) {
        return Promise.reject(new DbError(
          'A transaction is already open on this connection. Use the plain statements, or the '
          + '`...Within` form of the helper you meant \u2014 opening a second one here would wait for itself.'
        ));
      }

      return serialise(work);
    },

    alone(statements) {
      return serialise(async () => {
        for (const one of statements) {
          await driver.execute(one.sql, one.params ?? []);
        }
      });
    },

    async close() {
      await driver.close();
    },
  };

  // ⚠️ THE QUEUE IS THE WHOLE POINT, not the BEGIN. `tx` and `alone` differ
  // only in what they refuse; both have to take their turn on this one chain,
  // or a write lands inside somebody else's transaction.
  function serialise<T>(work: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      await driver.execute('BEGIN IMMEDIATE', []);
      inTx = true;

      try {
        const answer = await work();

        await driver.execute('COMMIT', []);

        return answer;
      } catch (error) {
        try {
          await driver.execute('ROLLBACK', []);
        } catch {
          // ⚠️ SWALLOWED ON PURPOSE, AND ONLY HERE. A rollback that fails has
          // almost always failed because the transaction is already gone — an
          // error SQLite rolled back itself. Letting it out would replace the
          // real cause with a confusing second one.
        }

        throw error;
      } finally {
        inTx = false;
      }
    };

    const answer = queue.then(run, run);

    // ⚠️ THE CHAIN ITSELF NEVER REJECTS, or one failed transaction would
    // reject every write queued behind it. The caller's own promise still does.
    queue = answer.then(() => undefined, () => undefined);

    return answer;
  }

  return db;
}
