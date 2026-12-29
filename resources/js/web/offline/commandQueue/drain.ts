import type { CommandDatabase, StoredCommand } from './database';

export type DrainResult = 'empty' | 'sent' | 'paused-auth' | 'retry-later' | 'blocked';
type Fetcher = typeof fetch;

interface CommandResult {
  id: string;
  type: string;
  status: 'ok' | 'error' | 'skipped';
  error?: Record<string, unknown>;
  temp_id?: string;
  data?: Record<string, unknown>;
}

function envelope(command: StoredCommand): Record<string, unknown> {
  return {
    id: command.id,
    type: command.type,
    args: command.args,
    ...(command.tempId === undefined ? {} : { temp_id: command.tempId }),
  };
}

function validResults(results: unknown, commands: StoredCommand[]): results is CommandResult[] {
  if (!(Array.isArray(results)
    && results.length === commands.length
    && results.every((result, index) => typeof result === 'object' && result !== null
      && (result as CommandResult).id === commands[index].id
      && (result as CommandResult).type === commands[index].type
      && ['ok', 'error', 'skipped'].includes((result as CommandResult).status)))) {
    return false;
  }

  const firstTerminal = results.findIndex(({ status }) => status === 'error');
  return firstTerminal === -1
    ? results.every(({ status }) => status === 'ok')
    : results.every(({ status }, index) => index < firstTerminal ? status === 'ok' : index === firstTerminal ? status === 'error' : status === 'skipped');
}

export function createCommandDrainer(database: CommandDatabase, fetcher: Fetcher = fetch): { drain(): Promise<DrainResult> } {
  let inFlight: Promise<DrainResult> | undefined;
  const claim = crypto.randomUUID();
  const run = async (): Promise<DrainResult> => {
    let commands = await database.oldest(50);
    if (commands.length === 0) {
      return 'empty';
    }

    const claimed = await database.markSending(commands.map(({ id }) => id), claim);
    commands = commands.filter(({ id }) => claimed.includes(id));
    if (commands.length === 0) {
      return 'empty';
    }
    let response: Response;
    try {
      response = await fetcher('/api/v1/tasks/commands', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commands: commands.map(envelope) }),
      });
    } catch {
      await database.restoreSending();
      return 'retry-later';
    }

    if (response.status === 401 || response.status === 419) {
      await database.restoreSending();
      return 'paused-auth';
    }
    if (!response.ok) {
      await database.restoreSending();
      return 'retry-later';
    }

    const body = await response.json().catch(() => null) as { success?: unknown; results?: unknown } | null;
    if (!body || body.success !== true || !validResults(body.results, commands)) {
      await database.restoreSending();
      throw new Error('Malformed task command response');
    }

    const results = body.results;
    for (const result of results) {
      if (result.status === 'ok' && typeof result.temp_id === 'string' && typeof result.data?.task_id === 'number') {
        await database.rewriteTempId(result.temp_id, result.data.task_id);
      }
    }
    const firstTerminal = results.findIndex(({ status }) => status === 'error');
    const successes = results.slice(0, firstTerminal === -1 ? results.length : firstTerminal).filter(({ status }) => status === 'ok');
    await database.remove(successes.map(({ id }) => id));

    if (firstTerminal !== -1) {
      const terminal = results[firstTerminal];
      await database.putDead(terminal.id, terminal.error ?? {});
      await database.restoreSending();
      return 'blocked';
    }

    return 'sent';
  };

  return {
    drain() {
      inFlight ??= run().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  };
}
