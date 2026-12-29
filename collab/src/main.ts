/**
 * `node collab/dist/collab.js` — the supervisor program (plan §5.7). Every setting is a
 * `COLLAB_*` environment variable; the three secrets/origins are required.
 */
import { laravel } from './laravel';
import { createCollab } from './server';

const env = process.env;
const ticketSecret = env.COLLAB_TICKET_SECRET ?? '';
const internalSecret = env.COLLAB_INTERNAL_SECRET ?? '';
const origins = new Set((env.COLLAB_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean));

if (!ticketSecret || !internalSecret || origins.size === 0) {
  console.error('collab: COLLAB_TICKET_SECRET, COLLAB_INTERNAL_SECRET and COLLAB_ALLOWED_ORIGINS are required');
  process.exit(1);
}

const { server, rooms } = createCollab({
  port: Number(env.COLLAB_PORT || 13720),
  // 0.0.0.0 inside the container: Traefik is another container.
  address: env.COLLAB_ADDRESS || '127.0.0.1',
  ticketSecret,
  internalSecret,
  origins,
  internal: laravel(env.COLLAB_LARAVEL_URL || 'http://127.0.0.1', internalSecret),
  maxBytes: Number(env.COLLAB_MAX_BYTES || 100_000),
  maxStateBytes: Number(env.COLLAB_MAX_STATE_BYTES || 4 * 1024 * 1024),
  // Unset: four and sixteen times the room's ceiling (server.ts).
  maxUserStateBytes: Number(env.COLLAB_MAX_USER_STATE_BYTES) || undefined,
  maxTotalStateBytes: Number(env.COLLAB_MAX_TOTAL_STATE_BYTES) || undefined,
  giveUpMs: Number(env.COLLAB_GIVE_UP_SECONDS || 3600) * 1000,
  maxConnectionsPerUser: Number(env.COLLAB_MAX_CONNECTIONS_PER_USER || 20),
});

await server.listen();
console.log(JSON.stringify({ t: new Date().toISOString(), type: 'listening', port: server.address.port }));
setInterval(() => console.log(`${new Date().toISOString()} rooms=${rooms.size}`), 60_000).unref();

// SIGTERM: close every connection and await each room's last store (retries included),
// bounded under supervisor's stopwaitsecs (30).
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    setTimeout(() => process.exit(1), 25_000).unref();
    void server.destroy().then(() => process.exit(0));
  });
}
