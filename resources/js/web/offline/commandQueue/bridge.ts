import type { DrainResult } from './drain';

interface CommandDrainer {
  drain(): Promise<DrainResult>;
}

interface LegacyOutbox {
  drain(): Promise<unknown>;
}

export function createCommandBridge(commands: CommandDrainer, outbox: LegacyOutbox): { drain(): Promise<DrainResult> } {
  return {
    async drain() {
      const result = await commands.drain();
      if (result === 'empty' || result === 'sent') {
        await outbox.drain();
      }

      return result;
    },
  };
}
