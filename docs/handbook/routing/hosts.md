# The two hosts

`releases.piju.app` is a separate static nginx service for desktop downloads
and the updater manifest. It does not enter Laravel or serve app/login pages.
The old `web.piju.app` release paths are retired. Installed 0.1.1 copies need
a manual install of the next release before in-app updates work.

The product is served from two names, and **the split is OFF unless BOTH are
set** — which is what lets local, CI and previews serve everything from one:

```bash
APP_HOST=web.piju.app        # the application; Home is at its root
AUTH_HOST=piju.app           # sign-in, and nothing else
SESSION_DOMAIN=.piju.app     # what makes one session span the two
SESSION_SECURE_COOKIE=true
SANCTUM_STATEFUL_DOMAINS=piju.app,web.piju.app
```

`RouteByHost` runs **before routing** (it answers with a redirect and never needs
a route to have matched — most of what the sign-in host is asked for has no route
there). The sign-in host serves an **allowlist**, `config('piju.auth_paths')`;
everything else goes to the application host. A route added tomorrow is
therefore reachable in one place until somebody deliberately publishes it in the
other.

In production that redirect is never reached: on `piju.app` everything else is
WordPress's — see [WordPress answers the rest of `piju.app`](#wordpress-answers-the-rest-of-pijuapp).

> ⚠️ **NEITHER REDIRECT MAY READ A REQUEST PARAMETER.** Both targets are built
> from config and the request's own path — never `?next=`, `intended`, or the
> Referer. A sign-in page that redirects where the request asks is an open
> redirect, and an open redirect on the host that takes the password is the one
> that gets used. `HostSplitTest` and `SignInTest` both pin this, and both were
> checked by making the code aimable on purpose and watching them go red.
>
> The rule covers `RouteByHost`'s two host redirects and `Hosts::*`. The one
> redirect that does read a parameter is the MCP OAuth consent's
> (`McpAuthorizeController::decide()`), and only to a `redirect_uri` that
> already matched, exactly, a URI the client registered — every refusal before
> that is a page, never a redirect ([MCP OAuth](../../2026-10-03-mcp-oauth.md)).

> ⚠️ **`SESSION_DOMAIN=.piju.app` IS THE COST OF THE SPLIT.** A dot-prefixed
> cookie domain is sent to **every** subdomain of it, including any added later
> for anything else. Never point either host at a name whose siblings are not
> equally trusted.

> ⚠️ **TRUSTED PROXIES ARE WHAT MAKE THE HOST REAL.** `trustProxies(at: '*')` is
> in `bootstrap/app.php`; without it `getHost()` reads the container's own name,
> the split matches neither side, and the middleware is **inert in production
> while passing every test locally**. `*` is safe only because nothing reaches
> the container except through the proxy — if that changes, it becomes a list.

> ⚠️ **THE SERVICE WORKER IS STICKY ACROSS THIS.** It caches pages, and a
> browser that ran the old one keeps serving old HTML after a deploy — which
> reads as "the change didn't ship". It is keyed by admin and unregisters on
> sign-out, but plan for a stale window.

> ⚠️ **AND A GREEN SUITE IS NOT THE SAME AS A WORKING PAGE.** An unauthenticated
> `curl` of both hosts returned 200 through all of this, because
> `composeAppearance()` returns early for `$adminId === 0` — the broken path was
> the one only a signed-in reader reaches. Check a page that needs a session.

## WordPress answers the rest of `piju.app`

Since 2026-10-03 the public site on `piju.app` is WordPress (repository
`piju-wp`, stack `/srv/docker/piju-wp/app`). The
split between it and this application is **one Traefik label in that
repository**, `production/compose.yaml`, and nothing in this one:

```
piju-wp    priority 100   Host(`piju.app`) && !PathRegexp(`^/(login|register|forgot-password|
                          reset-password|api/v1/tokens|api/v1/profile/password|api/v1/profile/email|
                          two-factor-challenge|verify-email|passkey|up|build|assets|
                          favicon\.(ico|svg)|apple-touch-icon\.png|site\.webmanifest)(/|$)`)
piju-auth  (default)      Host(`piju.app`)        ← docker-compose.prod.yml, this repository
```

`piju-wp` outranks `piju-auth`, so WordPress takes every path the expression
does not exclude and this application sees only the excluded ones: the eleven
entries of `config('piju.auth_paths')` and the static files the sign-in pages
load. `/robots.txt` and `/` there are WordPress's. Everything else under
`public/` — `/sw.js`, `/icon-*.png`, the desktop and phone images — answers
*Page not found – PiJu* with a 404, and that is correct: nothing served from
that host asks for them.

> ⚠️ **A PATH ADDED TO `auth_paths`, OR A FILE A SIGN-IN PAGE STARTS LOADING,
> IS A WORDPRESS 404 UNTIL THAT LABEL NAMES IT.** No test here can see it — the
> suite never meets the proxy — and the label is not deployed by a push to
> either repository: `piju-wp`'s hook ships the theme only. Edit
> `production/compose.yaml` there, copy it to the server and
> `docker compose up -d app` in `/srv/docker/piju-wp/app`, which restarts
> WordPress. It is production proxy configuration: ask the owner first.

> ⚠️ **THE SIGN-IN HOST IS NOT INSTALLABLE, AND MUST NOT LINK THE MANIFEST.** A
> manifest's `start_url` and `scope` have to share an origin with the page that
> links it, and this origin's `/` is the marketing site. `inertia-auth.blade.php`
> linked `site.webmanifest` until 2026-10-03, with every icon in it a WordPress
> 404: Chrome drops such entries silently and offers nothing. The app is
> installed from the application host. `/sw.js` stays off the list for the same
> reason — a worker registered on this origin would claim WordPress's pages.

After a deploy, from a checkout at the deployed commit:

```bash
php artisan piju:host-check
```

It asks both hosts from outside: the manifest and each icon it names on the
application host, byte for byte against `public/` (a 200 is not proof — the edge
keeps a file four hours per host); then every file the live sign-in page loads,
and every `auth_paths` entry, on the sign-in host, failing any that WordPress
answered. It tells the two apart by the `Link: …api.w.org` header WordPress
sends, never by status.
