# Deploying

```bash
git push production main
```

That is the whole deploy. `production` is a bare repo on the production host, reachable
only over Tailscale; the `post-receive` hook checks the tree out, runs
`composer install --no-dev`, `npm ci` and the Vite build, `migrate --force`,
rebuilds the config/route/view caches, restarts the queue and reloads Apache.
The host, the containers, the first-time setup and the Sentient
OS import all live in [deployment.md](../../deployment.md) — read it
before touching anything but the push above.

> ⚠️ **EDITING `scripts/hooks/post-receive.template` CHANGES NOTHING BY
> ITSELF.** The live hook is a plain file at
> `/srv/docker/piju/repo.git/hooks/post-receive` on the server — nothing a
> `git push` ever touches. A template edit only reaches production once
> somebody runs, ON THE SERVER:
> ```bash
> cd /srv/docker/piju/app && bash scripts/install-hooks.sh --dry-run   # see the diff first
> cd /srv/docker/piju/app && bash scripts/install-hooks.sh
> ```
> Skip it and every deploy keeps running the OLD hook, silently — see
> `dev-docs/deployment.md`'s own note on this, measured against a three-week
> drift on the Sentient OS instances.

**The build happens on the server, and a failed build is a broken site.**
`public/build` is gitignored (see [assets](../frontend/assets.md)), every view
calls `@vite`, and `@vite` throws when the manifest names nothing. The hook
builds into `public/build.next` and renames, so the window where the manifest is
missing is one rename rather than the length of a build.

> ⚠️ **CHANGING A VARIABLE ON PRODUCTION IS NOT AN `.env` EDIT, AND IT IS NOT
> AN `.env` EDIT PLUS `config:cache` EITHER.** `docker-compose.prod.yml` names
> `env_file: - .env`, so Compose reads that file ONCE — when the container is
> created — and hands every line to the process as a real environment variable.
> Laravel's dotenv loader is immutable: a name already in the environment WINS
> over the file, so the edited `.env` sitting right there in the bind mount is
> read and discarded. `config:cache` then faithfully compiles the old value and
> reports success, and so does every check that boots the framework. Measured
> 2026-09-15 raising `SESSION_LIFETIME`: three greens, three times 120.
>
> The order that works, and every step is load-bearing:
>
> ```bash
> # 1. the file, so a future container is created from it
> sed -i 's/^SESSION_LIFETIME=.*/SESSION_LIFETIME=43200/' /srv/docker/piju/app/.env
> # 2. the container, so the PROCESS environment stops overriding it
> cd /srv/docker/piju/app && docker compose -f docker-compose.prod.yml up -d app
> # 3. the compiled config, AFTER the recreate — it was rebuilt from the old
> #    environment if you ran it before, and `config:cache` boots the cache it
> #    is replacing, so delete the file rather than trusting the command
> docker exec piju-app rm -f bootstrap/cache/config.php
> docker exec -u www-data piju-app php artisan config:cache
> # 4. OPcache. `opcache.validate_timestamps` is Off in this image
> docker exec piju-app apache2ctl graceful
> ```
>
> Verify from OUTSIDE — the answer the browser gets is the only one that
> counts, and every in-container check passed while the site served 120:
>
> ```bash
> curl -sSI https://web.piju.app/ | grep -i max-age
> ```
>
> A recreate is the whole container: Apache, Reverb, the queue worker, the
> scheduler and the SSR process all go down for a few seconds. `git push
> production main` does NOT recreate anything, so a variable added to `.env` by
> a deploy is inert until somebody does this.

> ⚠️ **THE BARE REPO IS WHAT IS DEPLOYED. Never infer it from a merge, from
> local `main`, or from what you just pushed.**
> ```bash
> git ls-remote production main
> ```
> The two disagree routinely and neither is lying — see the next two rules.

> ⚠️ **PRODUCTION `main` MOVES UNDER YOU.** Several worktrees and sessions push
> to the same bare repo, so a push that was fast-forward when you read the ref
> is rejected `non-fast-forward` a minute later. That rejection means somebody
> deployed while you worked: re-read the ref, rebase onto it, **re-run the tests
> on the new base**, push again. **NEVER `--force`** — it rolls the live site
> back to your older tree, and the hook reports a successful deploy while doing
> it.

> ⚠️ **YOU USUALLY CANNOT MOVE `main`, AND THAT DOES NOT BLOCK A DEPLOY.** `main`
> is checked out in the primary worktree, and git refuses to move a ref checked
> out elsewhere — `git branch -f` says *cannot force update the branch used by
> worktree at ...*, `git checkout` says *already used by worktree at ...*, and
> `git push .` says *refusing to update checked out branch*. So from a worktree
> the deploy is `git push production HEAD:main` and local `main` fast-forwards
> afterwards. Local `main` is BEHIND production until it does; the bare repo
> remains the answer to what is running.

> ⚠️ **BUT `git update-ref` IS NOT ONE OF THOSE COMMANDS, AND IT WILL CORRUPT THE
> PRIMARY CHECKOUT'S INDEX.** It has no worktree protection at all: the CAS form
> moves a branch checked out somewhere else silently, exit 0, no warning. Every
> other command above refuses precisely because — as `git push .` spells out —
> moving the ref "will make the index and work tree inconsistent with what you
> pushed". `update-ref` does it anyway.
>
> The primary worktree's HEAD then jumps while its index and files do not, so the
> whole difference between the two commits surfaces there as STAGED changes: a
> file the new commit added reads `D ` (staged deletion), one it removed reads
> `A `. That tree is nearly always dirty with other sessions' work, so the next
> `git add -A` commits the mistake — deleting the file you just deployed. Measured
> 2026-09-05, deploying `a273024`.
>
> If you move `main` this way anyway, repair the checkout in the same breath,
> path-scoped so nobody else's files are touched:
>
> ```bash
> git -C <primary> restore --source=HEAD --staged --worktree -- <the paths your commit touched>
> git -C <primary> status --porcelain -- <those paths>   # must come back empty
> ```

> ⚠️ **A DEPLOY SHIPS EVERY COMMIT ON THE BRANCH, not the one you are proud of.**
> Read `git log <production ref>..HEAD` before pushing. On a shared `main` that
> routinely includes somebody else's work in flight, tested or not.

After a deploy that touches the sign-in pages, `public/` or `auth_paths`, run
`php artisan piju:host-check` — WordPress shares `piju.app`, and a file it
answers instead of the application is a 404 no test sees
([hosts](../routing/hosts.md#wordpress-answers-the-rest-of-pijuapp)).

Do not merge into the primary worktree while it is dirty or has a suite
running — a `git checkout` under a running phpunit process is how work is lost.
Wait for it, or deploy from the branch as above.
