# The collaboration server (`collab/`)

One Node process, `[program:collab]` inside `piju-app`, serves the live-editing
WebSockets (Hocuspocus). Design and why: [the build plan](../../2026-10-05-collaborative-editing-build-plan.md)
§5.4 (the server), §5.7 (ops), §6 (rollout). This page is what you need to run it.

> **NODE NEVER TOUCHES POSTGRES.** It persists through `/api/v1/internal/collab/*`
> (shared secret, refused when Traefik stamped `X-Forwarded-For`), so row-level
> security and `TenantContext` apply exactly as for any request.

## How it is wired

| Piece | Where |
|---|---|
| Source, one bundle | `collab/src/*.ts` → `node collab/build.mjs` → `collab/dist/collab.js` + `collab.js.sha256` (gitignored, built by the hook from the ROOT `node_modules`) |
| Process | `[program:collab]`, `docker/supervisord.conf`; port 13720, **published nowhere** |
| Route in | Traefik router `piju-collab`, `PathPrefix(/collab/)` on the app host, **no buffering** (`docker-compose.prod.yml`); like `piju-reverb`, with its own `.service` label |
| Log | `storage/logs/collab.log` (5 MB x 3), `rooms=` once a minute |
| Config | `COLLAB_*` in `.env`, documented in `.env.example`; Laravel reads `config/collab.php`, Node reads the process environment |
| Check | `php artisan piju:host-check` asks `/collab/health` (below) |

**The hook** builds the bundle every push, after root `npm ci`, the Vite builds and
`config:cache`, and **restarts `collab` only when `collab.js.sha256` changed** (a restart
drops every open room; clients reconnect and merge, but see "reconnecting"). A schema or
`text.ts` change changes the hash, so the server restarts with the clients' new bundle.
The restart is **guarded on "no such process" only**: the deploy before the image rebuild
stays green with a warning; a failed build, a FATAL program or a dead supervisor fails it.

> ⚠️ **EDITING THE HOOK TEMPLATE CHANGES NOTHING UNTIL `install-hooks.sh` RUNS ON THE
> SERVER**, and `docker/supervisord.conf` changes nothing until the image is rebuilt
> ([deployment.md](../../deployment.md)).

> ⚠️ **A KEY ADDED TO `.env` AFTER THE CONTAINER STARTED REACHES LARAVEL BUT NOT NODE.**
> `env_file` is read at container creation. Node without its secrets exits 1 and goes
> FATAL (closed, never open); Laravel without them refuses tickets. Set them BEFORE the
> recreate below.

## Laravel → Node: `POST /collab/flush`

The one call the other way. Before a path reads a live doc and then ends or copies it (bin, convert, merge,
duplicate, template…), and before a `fork` description save decides it is a conflict, `CollabDocs::flush()`
posts `{doc, id}` to `http://127.0.0.1:{COLLAB_PORT}/collab/flush`
with `X-Collab-Secret`. Node answers what a store would send (`{}`: no room, or nothing unstored); Laravel stores
it **in-process** through `CollabDocs::store()` and posts the answer back (`{…, epoch, stored}`), which the room
takes as its own store. A path that **may end** the doc (bin, to-note, to-space, merge, transfer, space bin) sends
`end: true`: Node first **freezes** the room (below) so nothing is typed after the read, but does not close it.
The action calls `CollabDocs::end($kind, $ids)` for the docs it **really** ended, which posts `{doc, id, close: true}`
**after the outermost commit** (`DB::afterCommit`); Node then closes those rooms `gone`. A sub-task promoted out of the
bin, or an action refused or rolled back after its flush, gets no close: its editors thaw after 10 s, nothing lost.
Copies (duplicate, template) and the fork saves (description and note) keep the room. A flush that stored makes the
request's `space.changed` an ordinary one (no `live_doc`), so bound peers re-ask for what else the request wrote.
Node remembers what it offered: a 409 or poll carrying exactly that text is adopted as stored, never folded twice.
Node refuses anything not from loopback, anything with a forwarded header (Traefik routes
`/collab/` here too) and a wrong secret. **Node never calls Laravel during it**, so a single-worker
`php artisan serve` cannot deadlock. Never inside a DB transaction (it skips); Node down or slow (2 s) is logged
(`collab flush:` / `collab close:` in `laravel.log`), the loop stops at the first failure, and the action carries on. The model handed in is re-read after, whoever
stored: the room's own last-disconnect store (immediate in Hocuspocus 4, not debounced) can land while Laravel asks.

## `piju:host-check` and `/collab/health`

`piju:host-check` asks `https://web.piju.app/collab/health` and wants `200 ok`. Until the
owner flips stage 2 nothing answers it (the application's own 404), which is a **warning**
and leaves the exit code green. After the recreate, `--require-collab` turns the same
answer into a failure. Run it from a checkout at the deployed commit.

## Turning it off, and what each way costs

- **Normal: `php artisan piju:editor --collab=off`.** Drains every room on its next head
  poll (<= 5 s), forking nothing: Node **freezes** the room (`{t:'freeze'}`: each editor goes
  read-only and answers `{t:'frozen'}` behind its last update; Node waits for every answer,
  1 s at most), stores the doc, broadcasts `{sha, markdown}` and closes the room `off`;
  clients remount in non-collab mode from that markdown. A key pressed in the frozen moment is
  refused, not lost. A client older than the freeze is waited for 1 s and may still fork its
  last words; a box frozen with no close after it is editable again after 10 s.
  **Prefer this, and wait a minute.**
- **Engine: `--engine=rich`** (collab off first); an open Inertia tab takes it on its next
  visit (version stamp), desktop on the next launch of each window.
- **Emergency: `docker exec piju-app supervisorctl stop collab`.** Bound boxes show
  offline; on close each saves with `fork`, so nothing is lost but every co-editor's text
  becomes a **copy** (plan §5.8: mixed engines on one document do the same).
- **Restart: `supervisorctl restart collab`.** Waits up to 30 s (`stopwaitsecs`) for pending
  stores; a store Laravel fails to answer (5xx, no answer) is retried with backoff for as
  long as anyone is connected, and for `COLLAB_GIVE_UP_SECONDS` (an hour) after the last
  one left; only then are the room's unsaved words dropped (`store_given_up` in `collab.log`).

## Owner-run steps (agents never do these)

Nothing below is performed by a build agent; the recreate briefly takes the app down.

1. **Secrets in the server `.env`** (`/srv/docker/piju/app/.env`), two different values:
   ```bash
   cd /srv/docker/piju/app
   printf 'COLLAB_TICKET_SECRET=%s\nCOLLAB_INTERNAL_SECRET=%s\nCOLLAB_ALLOWED_ORIGINS=%s\n' \
     "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" \
     'https://web.piju.app,tauri://localhost,http://tauri.localhost' >> .env
   sudo chown "$(id -u):33" .env && chmod 640 .env
   ```
   Leave `COLLAB_URL` unset (a ticket then answers `APP_URL`'s host under `/collab/ws`). Never a
   trailing slash: the provider strips it, and `/collab` misses the router (Apache 404, 2026-10-06).
2. **Hook, ON THE SERVER:**
   `cd /srv/docker/piju/app && bash scripts/install-hooks.sh --dry-run && bash scripts/install-hooks.sh`
3. **One push that carries a commit** (writes `collab/dist/collab.js`; the hook warns
   "No collab program in this container"): `git push production main`.
4. **Image rebuild and `piju-app` recreate, at an agreed time** (app down for seconds;
   bakes `[program:collab]`, picks up `COLLAB_*` and the `piju-collab` router):
   `cd /srv/docker/piju/app && docker compose -f docker-compose.prod.yml up -d --build app`
5. **Verify:** `docker exec piju-app supervisorctl status collab` says RUNNING;
   `php artisan piju:host-check --require-collab` is green; then the owner flips stage 2
   (`piju:editor`, plan §6).

If step 4 happens before step 3 the bundle does not exist and `collab` goes FATAL; any
real push repairs it (the hook restarts a FATAL program).
