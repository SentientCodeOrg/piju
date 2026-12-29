/**
 * A process that queues work, claims a batch, and is then killed outright.
 *
 * ⚠️ `SIGKILL` ON ITSELF, NOT `process.exit()`. An exit unwinds: `finally`
 * blocks run, buffers flush, SQLite closes its file cleanly. None of that is
 * available to a phone whose battery died or whose app the OS reclaimed, and
 * the whole question this phase has to answer is what the queue looks like
 * afterwards. So the child dies where it stands, and the parent opens the file
 * it left behind.
 *
 * Run by `crash.test.ts`; not a test itself.
 *
 * Usage: node --import ./ts-register.mjs crash-child.ts <db path> <stage>
 */

import { openDb } from '../db';
import { migrate } from '../schema';
import { append, claim } from '../queue';
import { applyPull } from '../store';
import { nodeDriver } from '../node';

const [path, stage] = process.argv.slice(2);

/** No unwinding, no flush, no close. */
function die(): never {
  process.kill(process.pid, 'SIGKILL');

  // Unreachable; SIGKILL is not catchable and not deliverable late.
  throw new Error('still alive');
}

const db = openDb(nodeDriver(path));

await migrate(db);

await applyPull(db, 1, {
  cursor: 'seeded',
  reset: true,
  spaces: [{
    id: 1, name: 'Gala', color: null, icon: null, icon_emoji: null, icon_url: null,
    visibility: 'private', archived_at: null, updated_at: null,
  }],
  sections: [],
  tasks: [{
    id: 1, space_id: 1, parent_task_id: null, title: 'Book the hall', description: null,
    client_token: null, type: 'task', assigned_to: null, start_date: null, due_date: null,
    due_time: null, duration_minutes: null,
    priority: 'medium', completed_at: null, updated_at: null,
  }],
  links: [{ task_id: 1, space_id: 1, section_id: null, rank: 'i', is_home: true }],
  labels: [],
  tombstones: { space: [], section: [], task: [] },
});

if (stage === 'mid-append') {
  // Killed with a write half made: the queue row is in, the overlay is not,
  // and nothing has committed.
  await db.tx(async () => {
    await db.run(
      "insert into queue (tenant_id, type, args, target_task_id, collapse, mints, at) values (1, 'task.complete', '{\"task_id\":1}', 1, 1, 0, 0)"
    );

    die();
  });
}

await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
await append(db, { tenantId: 1, type: 'task.update', args: { task_id: 1, title: 'Book the big hall' } });

if (stage === 'before-claim') {
  die();
}

const claimed = await claim(db, { tenantId: 1 });

// The parent reads this to prove the key it finds in the file is the key this
// process was about to send under.
process.stdout.write(`${JSON.stringify({ key: claimed?.key, commands: claimed?.commands })}\n`);

if (stage === 'mid-drain') {
  // Exactly where a phone is most likely to die: the batch is claimed and
  // keyed, the request is out, and no answer has arrived.
  die();
}

die();
