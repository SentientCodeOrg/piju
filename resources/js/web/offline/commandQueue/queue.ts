import { COMMAND_TYPES } from '../commands';
import type { CommandDatabase, CommandEnvelope, StoredCommand } from './database';

export interface CommandInput {
  type: string;
  args: Record<string, unknown>;
  tempId?: string;
}

export interface CommandQueue {
  enqueue(input: CommandInput): Promise<CommandEnvelope>;
  pending(): Promise<StoredCommand[]>;
  pendingIds(): Promise<string[]>;
  queued(type: string): Promise<StoredCommand[]>;
}

function validate(input: CommandInput): void {
  if (!COMMAND_TYPES.has(input.type)) {
    throw new Error(`Cannot queue unknown command type: ${input.type}`);
  }

  if (input.type === 'task.create' && typeof input.args.client_token !== 'string') {
    throw new Error('task.create requires a client_token');
  }

  if (input.tempId !== undefined && input.type !== 'task.create') {
    throw new Error('Only task.create may introduce a temporary ID');
  }
}

export function createCommandQueue(database: CommandDatabase): CommandQueue {
  return {
    async enqueue(input) {
      validate(input);

      const command: CommandEnvelope = {
        id: crypto.randomUUID(),
        type: input.type,
        args: input.args,
        tempId: input.tempId,
        createdAt: new Date().toISOString(),
      };
      await database.insert(command);

      return command;
    },
    async pending() {
      return database.oldest();
    },
    async pendingIds() {
      return (await database.oldest()).map(({ id }) => id);
    },
    async queued(type) {
      return (await database.oldest()).filter((command) => command.type === type);
    },
  };
}
