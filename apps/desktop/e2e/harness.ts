import { fork, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { apiFixture } from './api';

/** Disposable process integration, not a packaged Tauri/WebView driver. */
export async function desktopFixture(options: { schemaVersion?: number } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'piju-desktop-e2e-'));
  const api = await apiFixture();
  let child: ChildProcess | null = null;
  let sequence = 0;
  const pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const rejectPending = (error: Error) => { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); } pending.clear(); };
  const app = {
    call(method: string, args: Record<string, unknown> = {}): Promise<any> {
      if (!child?.connected) return Promise.reject(new Error('fixture is not running'));
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`fixture RPC timeout: ${method}`)); }, 15_000);
        pending.set(id, { resolve, reject, timer });
        child!.send({ id, method, args });
      });
    },
    async restart() {
      if (child) throw new Error('kill the old process before restart');
      let stderr = '';
      child = fork(fileURLToPath(new URL('./process.ts', import.meta.url)), [directory, api.url], {
        execArgv: ['--no-warnings', '--import', fileURLToPath(new URL('./register.mjs', import.meta.url))],
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      });
      child.stderr!.on('data', chunk => { stderr += chunk; });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`fixture startup timeout: ${stderr}`)), 15_000);
        child!.on('message', (message: any) => {
          if (message.ready) { clearTimeout(timer); resolve(); return; }
          const item = pending.get(message.id);
          if (!item) return;
          pending.delete(message.id); clearTimeout(item.timer);
          if (message.error) item.reject(new Error(message.error)); else item.resolve(message.result);
        });
        child!.once('error', error => { clearTimeout(timer); reject(error); });
        child!.once('exit', (code, signal) => {
          clearTimeout(timer);
          const error = new Error(`fixture exited ${code ?? signal}: ${stderr}`);
          reject(error); rejectPending(error);
        });
      });
    },
    async kill(requireRunning = true) {
      if (!child) return;
      const running = child;
      if (running.exitCode !== null || running.signalCode !== null) {
        child = null;
        if (requireRunning) throw new Error('fixture exited before the required SIGKILL');
        return;
      }
      await new Promise<void>((resolve, reject) => {
        running.once('exit', (_, signal) => signal === 'SIGKILL' ? resolve() : reject(new Error(`expected SIGKILL; got ${signal}`)));
        if (!running.kill('SIGKILL')) reject(new Error('process could not be killed'));
      });
      child = null;
    },
  };
  const close = async () => { try { await app.kill(false); } finally { await api.close(); await rm(directory, { recursive: true, force: true }); } };
  try {
    if (options.schemaVersion !== undefined && options.schemaVersion > 0) {
      const versions: string[] = [
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v1-v11.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v12.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v13.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v14.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v15.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v16.json', import.meta.url), 'utf8')),
        ...JSON.parse(await readFile(new URL('./fixtures/schema-v17.json', import.meta.url), 'utf8')),
      ];
      const db = new DatabaseSync(join(directory, 'profile.sqlite'));
      try {
        for (const sql of versions.slice(0, options.schemaVersion)) db.exec(sql);
        db.exec(`pragma user_version = ${options.schemaVersion}`);
        db.prepare("insert into queue (tenant_id, type, args, target_task_id, at) values (1, 'task.complete', '{\"task_id\":1}', 1, 0)").run();
      } finally { db.close(); }
    }
    await app.restart();
    return { app, api, close };
  } catch (error) { await close(); throw error; }
}
