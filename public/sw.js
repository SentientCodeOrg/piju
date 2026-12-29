/**
 * The Tasks module's service worker: the board you already opened, when the
 * network is gone.
 *
 * The offline outbox keeps writes made on a page that is ALREADY OPEN. This is
 * the other half — a reader who closed the laptop on the train and opens it in
 * the tunnel gets the board as they last saw it instead of the browser's error
 * page.
 *
 * ⚠️ THIS IS NOT AN OFFLINE APPLICATION AND MUST NOT GROW INTO ONE. Nothing is
 * pre-fetched, nothing is synchronised, and a page the reader has never visited
 * is not here. What is cached is what they looked at, because they looked at it.
 *
 * ⚠️ SCOPE IS `/`, AND IT USED TO BE `/tasks/`. That narrowing existed because
 * upstream this origin also served a donor portal, public embeds and payment
 * callbacks, and a bug in one of these lines would have been a bug in all of
 * them. This origin serves one application, whose pages are at the root, so a
 * worker claiming anything less would not control the boards it exists to
 * cache. Sign-in is on another host and is not in this scope. Subresources of a
 * controlled page come through here whatever their own path, which is how
 * `/assets/...` and `/build/assets/...` are cached at all.
 *
 * ⚠️ THE ADMIN IS IN THE SCRIPT URL, AND THAT IS LOAD-BEARING. `sw.js?admin=11`
 * and `sw.js?admin=12` are two different scripts to the browser, so signing in
 * as somebody else REPLACES the registration rather than inheriting it — and
 * activate() then deletes every page cache that is not this admin's. Page HTML
 * here is task titles, assignees and note bodies; one person's must never be
 * served to the next person at this keyboard.
 *
 * ⚠️ AND A SERVICE WORKER IS STICKY IN A WAY NOTHING ELSE IN THIS APPLICATION
 * IS. A broken one keeps controlling pages after the deploy that broke it. Two
 * things bound that: the fetch handler answers NOTHING it has not explicitly
 * matched — an unmatched request is not passed through, it is simply not
 * handled, which leaves the browser to do exactly what it would have done
 * without this file — and offline-cache.js unregisters and purges on a server
 * flag, so the rollback is an env var rather than a code deploy.
 *
 * The pure half is exported for the Node tests; nothing below the export runs
 * outside a worker.
 */
(function (scope) {
    'use strict';

    // ⚠️ 'v2' BECAUSE THE BOARD'S ADDRESS CHANGED. Pages are keyed by path,
    // so every `/13` entry a browser is holding is now unreachable litter
    // under a key nothing will ask for again; bumping the version is what
    // `staleCaches()` reads to drop the whole cache rather than leak it.
    var VERSION = 'v2';
    var ASSET_CACHE = 'sentient-tasks-assets-' + VERSION;
    var PAGE_PREFIX = 'sentient-tasks-pages-';
    var CACHED_AT = 'X-Sentient-Cached-At';

    // ⚠️ CAPS, BECAUSE NEITHER CACHE HAS A NATURAL END. Every build gives each
    // asset a new name — a content hash from Vite, a `?v=` for the few vendor
    // files still served from public/ — so the asset cache would otherwise keep
    // one copy per deploy forever; a reader who opens forty boards would
    // otherwise have forty of them on disk. The Cache API returns keys in insertion order and
    // a re-put moves an entry to the end, which makes trimming from the front
    // an approximate LRU for free.
    var MAX_ASSETS = 300;
    var MAX_PAGES = 40;

    /**
     * Pages worth having when the network is gone.
     *
     * ⚠️ WHAT A READER LOOKS AT, NOT WHAT THEY OPERATE. The settings screens,
     * the team editor and the Google Calendar connect flow are forms: a stale
     * one shows values that are not the server's and offers a Save that cannot
     * work, which is worse than a page that plainly did not load. The JSON
     * endpoints under `/tasks/items/` are excluded for the mirror of that
     * reason — the drawer would open full of facts nobody can act on.
     *
     * ⚠️ AND NOTHING WITH A QUERY STRING IS THE KEY, so `/tasks/14?view=notes`
     * and `/tasks/14` are one entry. The view a reader left a board in is a
     * server-side preference; caching per query would store the same board
     * four times and still not know which one to answer with.
     */
    var PAGE_PATTERNS = [
        /^\/$/,
        /^\/spaces$/,
        /^\/mine$/,
        /^\/focus$/,
        /^\/stats$/,
        /^\/plan$/,
        /^\/trash$/,
        // ⚠️ THE BOARD, WHICH MOVED FROM `/13` TO `/spaces/13-marketing-site`.
        // The name slug is optional in the pattern because both forms resolve;
        // the old root form is deliberately NOT listed, because every request
        // for it now answers a 301 and `worthCaching()` refuses a redirect.
        /^\/spaces\/\d+(?:-[^\/]*)?$/,
        /^\/t\/\d+$/
    ];

    /**
     * The cache holding one admin's pages.
     *
     * @param {string} admin
     * @returns {string}
     */
    function pageCacheFor(admin) {
        return PAGE_PREFIX + String(admin || 'none') + '-' + VERSION;
    }

    /**
     * Which strategy a request gets, or '' for one this worker does not handle.
     *
     * ⚠️ GET ONLY, AND THAT IS NOT AN OPTIMISATION. A POST answered from a
     * cache is a write that did not happen being reported as one that did. The
     * outbox is the only thing in this application allowed to say that, and it
     * says it about writes it is holding.
     *
     * @param {string} method
     * @param {string} url Absolute.
     * @param {string} origin The worker's own origin.
     * @returns {string} 'asset' | 'page' | ''
     */
    function strategyFor(method, url, origin) {
        if (String(method).toUpperCase() !== 'GET') {
            return '';
        }

        var parsed;

        try {
            parsed = new URL(url);
        } catch (e) {
            return '';
        }

        if (parsed.origin !== origin) {
            return '';
        }

        // ⚠️ ATTACHMENTS ARE NEVER CACHED. They are somebody's uploaded
        // documents, they are large, and a reader who wants one offline can
        // say so by downloading it.
        if (parsed.pathname.indexOf('/tasks/attachments/') === 0) {
            return '';
        }

        // ⚠️ TWO ROOTS, BECAUSE THE BUILD HAS ITS OWN. `/assets/` is what this
        // application ships unbuilt — UIkit, Font Awesome, Tom Select — and
        // `/build/assets/` is everything Vite produces, which since the move is
        // every stylesheet and every script the module wrote. Matching only the
        // first would have left a cached page loading nothing: the HTML answers
        // from cache offline and each of its own subresources goes to a network
        // that is not there. Online, both spellings behave identically, so
        // nothing would have said so.
        if (parsed.pathname.indexOf('/assets/') === 0 || parsed.pathname.indexOf('/build/assets/') === 0) {
            return 'asset';
        }

        for (var i = 0; i < PAGE_PATTERNS.length; i++) {
            if (PAGE_PATTERNS[i].test(parsed.pathname)) {
                return 'page';
            }
        }

        return '';
    }

    /**
     * The key a page is stored under: its path, without the query.
     *
     * @param {string} url
     * @returns {string}
     */
    function pageKeyFor(url) {
        var parsed = new URL(url);

        return parsed.origin + parsed.pathname;
    }

    /**
     * Is this answer one worth keeping?
     *
     * ⚠️ A REDIRECT IS THE CASE THAT MATTERS. A lapsed session answers a page
     * request with a 302 to the login screen, and `fetch` follows it — so the
     * response in hand has status 200 and the login page's body. Caching that
     * would serve the login form as somebody's board, offline, forever.
     * `response.redirected` is the only thing that tells them apart.
     *
     * @param {object} response
     * @param {string} strategy
     * @returns {boolean}
     */
    function worthCaching(response, strategy) {
        if (!response || response.status !== 200 || response.redirected) {
            return false;
        }
        // An opaque cross-origin answer has no status worth reading and no body
        // this worker could check.
        if (response.type === 'opaque' || response.type === 'error') {
            return false;
        }

        var control = String((response.headers && response.headers.get('Cache-Control')) || '');

        if (control.indexOf('no-store') !== -1) {
            return false;
        }

        if (strategy !== 'page') {
            return true;
        }

        // A page cache holding JSON is a page cache that will one day answer a
        // navigation with it.
        return String((response.headers && response.headers.get('Content-Type')) || '')
            .indexOf('text/html') !== -1;
    }

    /**
     * Which entries to delete to bring a cache back under its cap.
     *
     * @param {Array} keys Oldest first, as the Cache API returns them.
     * @param {number} cap
     * @returns {Array} the entries to delete
     */
    function overflow(keys, cap) {
        return keys.length > cap ? keys.slice(0, keys.length - cap) : [];
    }

    /**
     * Caches belonging to nobody who is signed in here now.
     *
     * @param {Array<string>} names
     * @param {string} keepPages
     * @param {string} keepAssets
     * @returns {Array<string>}
     */
    function staleCaches(names, keepPages, keepAssets) {
        return names.filter(function (name) {
            if (name === keepPages || name === keepAssets) {
                return false;
            }

            return name.indexOf(PAGE_PREFIX) === 0 || name.indexOf('sentient-tasks-assets-') === 0;
        });
    }

    var api = {
        VERSION: VERSION,
        ASSET_CACHE: ASSET_CACHE,
        PAGE_PREFIX: PAGE_PREFIX,
        CACHED_AT: CACHED_AT,
        MAX_ASSETS: MAX_ASSETS,
        MAX_PAGES: MAX_PAGES,
        PAGE_PATTERNS: PAGE_PATTERNS,
        pageCacheFor: pageCacheFor,
        strategyFor: strategyFor,
        pageKeyFor: pageKeyFor,
        worthCaching: worthCaching,
        overflow: overflow,
        staleCaches: staleCaches
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;      // test / CommonJS context — nothing installs

        return;
    }

    scope.SentientTasksSW = api;

    // --- the worker proper ---

    var ADMIN = new URL(scope.location.href).searchParams.get('admin') || '';
    var PAGE_CACHE = pageCacheFor(ADMIN);
    var ORIGIN = scope.location.origin;

    /**
     * The page shown when a board was never cached and there is no network.
     *
     * ⚠️ BUILT HERE RATHER THAN FETCHED, because the one moment it is needed is
     * the moment nothing can be fetched. It is deliberately plain: styling it
     * would mean caching a stylesheet for it, and a fallback with a dependency
     * is a fallback that can fail.
     *
     * @returns {Response}
     */
    function offlinePage() {
        var body = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
            + '<meta name="viewport" content="width=device-width,initial-scale=1">'
            + '<title>Offline</title><style>'
            + 'body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;'
            + 'margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
            + 'background:#f4f6fb;color:#334155;padding:1.5rem}'
            + 'main{max-width:26rem}h1{font-size:1.125rem;margin:0 0 .5rem}'
            + 'p{margin:0 0 1rem}a{color:#5461c8}</style></head><body><main>'
            + '<h1>You are offline</h1>'
            + '<p>This page has not been open on this device since the network went away, '
            + 'so there is no copy of it here.</p>'
            + '<p>Pages you have already opened are still available. '
            + '<a href="/">Go to Home</a>.</p>'
            + '</main></body></html>';

        return new Response(body, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }

    /**
     * A copy of a response carrying the moment it was stored.
     *
     * ⚠️ A NEW Response, NOT A MUTATED ONE. `response.headers` is immutable on
     * a response that came off the network, so the header has to go on a copy —
     * and the copy is what is CACHED while the original is what the page gets,
     * because a body may only be read once.
     *
     * @param {Response} response
     * @param {number} at
     * @returns {Promise<Response>}
     */
    function stamped(response, at) {
        return response.blob().then(function (body) {
            var headers = new Headers();

            response.headers.forEach(function (value, name) { headers.set(name, value); });
            headers.set(CACHED_AT, String(at));

            return new Response(body, {
                status: response.status,
                statusText: response.statusText,
                headers: headers
            });
        });
    }

    /**
     * Put a response in a cache and keep that cache under its cap.
     *
     * @param {string} cacheName
     * @param {string} key
     * @param {Response} response
     * @param {number} cap
     * @returns {Promise<void>}
     */
    function keep(cacheName, key, response, cap) {
        return scope.caches.open(cacheName).then(function (cache) {
            return stamped(response, Date.now())
                .then(function (copy) { return cache.put(key, copy); })
                .then(function () { return cache.keys(); })
                .then(function (keys) {
                    return Promise.all(overflow(keys, cap).map(function (old) {
                        return cache.delete(old);
                    }));
                });
        }).catch(function () {
            // A quota refusal, a private-mode store, a cache deleted under us.
            // None of them is a reason to fail the request that is on its way
            // to the reader.
        });
    }

    /**
     * Assets: the copy on disk, or the network, and keep what comes back.
     *
     * ⚠️ CACHE FIRST IS SAFE HERE **ONLY BECAUSE OF `?v=`**. versionedAsset()
     * puts the build's identity in the URL, so a changed file is a changed key
     * and a stale entry is unreachable rather than wrong. Cache-first on an
     * unversioned asset would pin last week's stylesheet until this worker was
     * replaced.
     *
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    function asset(request) {
        return scope.caches.match(request).then(function (hit) {
            if (hit) {
                return hit;
            }

            return fetch(request).then(function (response) {
                if (worthCaching(response, 'asset')) {
                    keep(ASSET_CACHE, request, response.clone(), MAX_ASSETS);
                }

                return response;
            });
        });
    }

    /**
     * Pages: the server, and the copy on disk only when the server is gone.
     *
     * ⚠️ NETWORK FIRST, ALWAYS, and never cache-first however slow. A board is
     * shared work: two people move cards on it, and a reader shown a cached one
     * while online would be looking at somebody else's morning. It is also the
     * only strategy under which `/tasks/mine` still creates the personal space
     * it is documented to create on first use.
     *
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    function page(request) {
        var key = pageKeyFor(request.url);

        return fetch(request).then(function (response) {
            if (worthCaching(response, 'page')) {
                keep(PAGE_CACHE, key, response.clone(), MAX_PAGES);
            }

            return response;
        }).catch(function () {
            return scope.caches.open(PAGE_CACHE)
                .then(function (cache) { return cache.match(key); })
                .then(function (hit) { return hit || offlinePage(); })
                .catch(function () { return offlinePage(); });
        });
    }

    scope.addEventListener('install', function () {
        // ⚠️ NOTHING IS PRE-FETCHED, so there is nothing to wait for — and
        // skipWaiting is safe for the same reason. A worker that cached a
        // manifest of files at install would have to be told about every new
        // one, which is the version of this idea that goes stale silently.
        scope.skipWaiting();
    });

    scope.addEventListener('activate', function (event) {
        event.waitUntil(
            scope.caches.keys()
                .then(function (names) {
                    return Promise.all(
                        staleCaches(names, PAGE_CACHE, ASSET_CACHE).map(function (name) {
                            return scope.caches.delete(name);
                        })
                    );
                })
                // ⚠️ CLAIM, so the page that registered this worker is
                // controlled by it without a reload. Without it the first visit
                // after signing in caches nothing at all, which is the visit a
                // reader is most likely to make before getting on a train.
                .then(function () { return scope.clients.claim(); })
        );
    });

    scope.addEventListener('fetch', function (event) {
        var strategy = strategyFor(event.request.method, event.request.url, ORIGIN);

        // ⚠️ AN INERTIA VISIT IS A DIFFERENT ANSWER AT THE SAME ADDRESS, AND
        // `pageKeyFor` DELIBERATELY DROPS THE QUERY. `/trash` answers a
        // navigation with an HTML document and an Inertia visit — same method,
        // same URL, `X-Inertia: true` — with a JSON page object. One key cannot
        // hold both: the JSON never enters the cache (`worthCaching` requires
        // text/html), but a cached DOCUMENT would happily be handed back to the
        // XHR, and Inertia reads an answer with no `X-Inertia` header as "the
        // server sent you somewhere else" and turns it into a hard navigation.
        // Offline, that is a page reload that cannot succeed.
        //
        // So these are passed straight through: a full load still comes out of
        // the page cache offline, exactly as it does for every Blade page, and
        // an Inertia visit fails honestly instead of being answered wrongly.
        if (event.request.headers && event.request.headers.get('X-Inertia')) {
            return;
        }

        // ⚠️ NOT `event.respondWith(fetch(event.request))`. Leaving the event
        // alone makes the browser do exactly what it would have done with no
        // worker at all; passing it through a fetch() of our own re-issues the
        // request from this scope and quietly changes its referrer, its
        // redirect mode and what a failure looks like to the caller.
        if (!strategy) {
            return;
        }

        event.respondWith(strategy === 'asset' ? asset(event.request) : page(event.request));
    });

    scope.addEventListener('message', function (event) {
        var ask = event.data || {};

        // How old the copy on screen is, asked by the read-only banner. The
        // page cannot read its own response headers, so it asks here.
        if (ask.type === 'cached-at' && event.ports && event.ports[0]) {
            var port = event.ports[0];

            scope.caches.open(PAGE_CACHE)
                .then(function (cache) { return cache.match(pageKeyFor(ask.url)); })
                .then(function (hit) {
                    port.postMessage({ at: hit ? Number(hit.headers.get(CACHED_AT)) || 0 : 0 });
                })
                .catch(function () { port.postMessage({ at: 0 }); });

            return;
        }

        // Signing out. Best effort by construction — the page is navigating
        // away as this runs — and the backstop is activate(), which deletes
        // every cache that is not the newly signed-in admin's.
        if (ask.type === 'purge') {
            event.waitUntil(
                scope.caches.keys().then(function (names) {
                    return Promise.all(names.filter(function (name) {
                        return name.indexOf(PAGE_PREFIX) === 0
                            || name.indexOf('sentient-tasks-assets-') === 0;
                    }).map(function (name) { return scope.caches.delete(name); }));
                })
            );
        }
    });
}(typeof self !== 'undefined' ? self : this));
