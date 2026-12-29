/**
 * One place where this application's outbound requests are intercepted.
 *
 * Three transports carry every request an admin page makes — fetch,
 * XMLHttpRequest, and jQuery's $.ajax (which the DataTables bundle brings and
 * nothing else should) — and three cross-cutting concerns need a word with
 * them: csrf-setup.js attaches the CSRF token on the way out, auth-modal.js
 * watches for the 401 that means the session has lapsed on the way back, and
 * offline-outbox.js catches the write that never left the machine at all.
 *
 * ⚠️ THIS EXISTS SO THERE IS ONE PATCH LAYER, NOT TWO. Both of those files
 * used to monkey-patch all three transports themselves, each with its own copy
 * of the same-origin rule, and the order they applied in depended on where
 * their <script> tags happened to sit. A third concern would have made it
 * three. Register a hook here instead of reaching for window.fetch.
 *
 * Registration:
 *
 *     SentientTransport.onRequest(window, function (req) {
 *         if (!req.sameOrigin) return;
 *         if (!req.hasHeader('X-CSRF-TOKEN')) req.setHeader('X-CSRF-TOKEN', token);
 *     });
 *
 *     SentientTransport.onResponse(window, function (res) {
 *         if (res.sameOrigin && res.status === 401) { ... }
 *     });
 *
 *     SentientTransport.onNetworkError(window, function (fail) {
 *         if (!fail.sameOrigin || !fail.mutating) return;   // undefined → rethrow
 *         return new Response('{"queued":true}', { status: 202 });
 *     });
 *
 * State lives on the global rather than in this module's scope, so install()
 * is idempotent per window — two <script> tags reference this file (the CSRF
 * partial in the head, the auth-modal partial at the foot of the body) and a
 * page carrying both must end up with exactly one set of patches — and so a
 * test can hand it a fresh fake window without inheriting another test's hooks.
 */
(function (global) {
    var STATE_KEY = '__sentientTransport';
    var READ_METHODS = { GET: 1, HEAD: 1, OPTIONS: 1 };

    /**
     * Does this request go to the page's own origin?
     *
     * ⚠️ AN UNRESOLVABLE TARGET IS NOT OURS. Callers use this to decide
     * whether to attach a secret (csrf-setup) or to blame our own session
     * (auth-modal), and both are wrong to do for a URL that cannot be
     * attributed. A same-origin request whose URL new URL() rejects is not a
     * shape this application produces.
     *
     * @param {string} targetUrl Absolute or relative.
     * @param {string} pageOrigin
     * @returns {boolean}
     */
    function sameOrigin(targetUrl, pageOrigin) {
        try {
            return new URL(String(targetUrl || ''), pageOrigin).origin === pageOrigin;
        } catch (e) {
            return false;
        }
    }

    /**
     * Is this a verb that changes something?
     *
     * @param {string} method
     * @returns {boolean}
     */
    function isMutating(method) {
        return !!method && !READ_METHODS[String(method).toUpperCase()];
    }

    /**
     * Run hooks until one offers a value, and answer with it.
     *
     * ⚠️ THE ONE HOOK KIND THAT MAY CHANGE THE OUTCOME, and the reason it is a
     * separate runner rather than a flag on runHooks(): request and response
     * hooks are OBSERVERS whose return value is deliberately ignored, so a hook
     * that happens to `return` something must not start steering the call it
     * was only watching.
     *
     * ⚠️ FIRST ANSWER WINS AND THE REST ARE NOT RUN. Two substitutes for one
     * failed request is two answers to a caller that can hold one, and the
     * later hook would silently never fire — a registration order bug that
     * shows up as a write vanishing.
     *
     * @param {object} g window
     * @param {Array<Function>} hooks
     * @param {object} context
     * @returns {*} the first defined answer, or undefined if nobody offered one
     */
    function firstAnswer(g, hooks, context) {
        for (var i = 0; i < hooks.length; i++) {
            try {
                var answer = hooks[i](context);

                if (answer !== undefined && answer !== null) {
                    return answer;
                }
            } catch (e) {
                // As runHooks: a hook that throws must not take the call with
                // it. Here that means falling through to the next hook and, if
                // nobody answers, to the original rejection — which is exactly
                // what would have happened without this file.
                if (g && g.console && g.console.error) {
                    g.console.error('transport failure hook failed', e);
                }
            }
        }

        return undefined;
    }

    function runHooks(g, hooks, context) {
        for (var i = 0; i < hooks.length; i++) {
            try {
                hooks[i](context);
            } catch (e) {
                // A hook that throws must not take the request with it: these
                // are observers of somebody else's call, and the call is the
                // one thing on this path that has to survive.
                //
                // ⚠️ g.console, not the module scope's. Under CommonJS the
                // IIFE's `global` is module.exports, so a `global.console`
                // guard skips — and the one place this code deliberately
                // swallows an error would be the one place it cannot say so.
                if (g && g.console && g.console.error) {
                    g.console.error('transport hook failed', e);
                }
            }
        }
    }

    /**
     * Find a header key already present, whatever case it was written in.
     *
     * HTTP header names are case-insensitive and the XHR path lowercases
     * everything it records; an exact-key lookup on a plain object would answer
     * the same question differently depending on which transport asked, and the
     * consequence is a SECOND copy of a header — which XHR joins into
     * "token, token", failing the comparison outright.
     *
     * @param {object} bag
     * @param {string} name
     * @returns {string|null} the key as stored, or null
     */
    function headerKey(bag, name) {
        var wanted = String(name).toLowerCase();
        for (var key in bag) {
            if (Object.prototype.hasOwnProperty.call(bag, key) && String(key).toLowerCase() === wanted) {
                return key;
            }
        }
        return null;
    }

    /**
     * Patch this window's transports, once.
     *
     * @param {object} g window
     * @returns {object} the state record, holding the hook registries
     */
    function install(g) {
        g = g || global;

        var state = g[STATE_KEY];

        if (!state) {
            state = {
                requestHooks: [],
                responseHooks: [],
                failureHooks: [],
                origin: (g.location && g.location.origin) || '',
                patched: {}
            };
            g[STATE_KEY] = state;
        }

        // ⚠️ A REGISTRY ADDED AFTER THE FACT, ON A RECORD THAT MAY PREDATE IT.
        // install() is called from two <script> tags and the second call reuses
        // the first's record — during a deploy the head can be the old file and
        // the foot the new one, and a `state.failureHooks.push` on a record
        // built without the key throws where a missing feature should merely do
        // nothing.
        if (!state.failureHooks) {
            state.failureHooks = [];
        }

        // ⚠️ PER TRANSPORT, NOT PER WINDOW. This file is loaded twice — from the
        // CSRF partial in the <head> and from the auth-modal partial at the foot
        // of the body — and jQuery arrives between the two. A guard that
        // returned early on the second call left patchJQuery unreachable
        // forever: too early the first time, short-circuited the second. Each
        // transport is patched the first time it EXISTS.
        if (!state.patched.fetch && typeof g.fetch === 'function') {
            state.patched.fetch = true;
            patchFetch(g, state);
        }
        if (!state.patched.xhr && typeof g.XMLHttpRequest === 'function') {
            state.patched.xhr = true;
            patchXhr(g, state);
        }
        if (!state.patched.jquery && g.jQuery) {
            state.patched.jquery = true;
            patchJQuery(g, state);
        }

        return state;
    }

    function patchFetch(g, state) {
        var origFetch = g.fetch;

        g.fetch = function (input, init) {
            init = init || {};

            var method = init.method || (typeof input === 'object' && input && input.method) || 'GET';
            var url = (typeof input === 'string')
                ? input
                : (input && (input.url || input.href)) || '';
            // Resolved once. It cannot change between the request hooks and the
            // response hooks, and each call is a new URL().
            var isOurs = sameOrigin(url, state.origin);

            // Headers are materialised only when a hook actually reads or
            // writes one, and handed back to the caller only when one was
            // WRITTEN. A hook that merely asks whether a header is present must
            // not rewrite init.headers from the caller's own object.
            //
            // ⚠️ g.Headers, not the ambient one: install(g) accepts any window,
            // which is the whole reason state lives on g.
            var headers = null;
            var headersDirty = false;
            function ensureHeaders() {
                if (headers === null && typeof g.Headers === 'function') {
                    headers = new g.Headers(init.headers || (typeof input === 'object' && input && input.headers) || {});
                }
                return headers;
            }

            runHooks(g, state.requestHooks, {
                method: method,
                url: url,
                mutating: isMutating(method),
                sameOrigin: isOurs,
                hasHeader: function (name) {
                    var bag = ensureHeaders();
                    return !!bag && bag.has(name);
                },
                setHeader: function (name, value) {
                    var bag = ensureHeaders();
                    if (!bag) return;
                    bag.set(name, value);
                    headersDirty = true;
                }
            });

            if (headersDirty) {
                init.headers = headers;
            }

            // ⚠️ TWO-ARGUMENT `then`, NOT `.then().catch()`. A `.catch` chained
            // after the success handler also catches whatever the SUCCESS
            // handler threw — so a response hook blowing up would be reported
            // to the failure hooks as a network error, and the outbox would
            // queue a write the server had already accepted. This handler can
            // only ever see origFetch's own rejection.
            return origFetch.call(this, input, init).then(function (response) {
                runHooks(g, state.responseHooks, {
                    status: response ? response.status : 0,
                    url: url,
                    sameOrigin: isOurs
                });
                return response;
            }, function (error) {
                // ⚠️ A REJECTION HERE IS "IT NEVER LEFT", NOT "IT FAILED".
                // fetch rejects for a dead network, a refused connection, DNS,
                // CORS and an abort — never for an HTTP status, however bad.
                // That is the whole distinction the outbox rests on: a 500 is
                // the server's answer and must not be replayed, a rejection is
                // no answer at all and may be.
                //
                // ⚠️ AND NOTHING IS SUBSTITUTED UNLESS A HOOK ASKS. With no
                // failure hook registered — every page outside the outbox's
                // allowlist, and every page during the deploy window where this
                // file is new and offline-outbox.js is not yet loaded — the
                // original error is rethrown and callers fail exactly as they
                // did before this branch existed.
                var substitute = firstAnswer(g, state.failureHooks, {
                    method: method,
                    url: url,
                    mutating: isMutating(method),
                    sameOrigin: isOurs,
                    init: init,
                    error: error
                });

                if (substitute !== undefined) {
                    return substitute;
                }

                throw error;
            });
        };
    }

    function patchXhr(g, state) {
        var proto = g.XMLHttpRequest.prototype;
        var origOpen = proto.open;
        var origSetRequestHeader = proto.setRequestHeader;
        var origSend = proto.send;

        proto.open = function (method, url) {
            this.__transportMethod = method;
            this.__transportUrl = url;
            // Resolved once per open(), shared by send() and loadend().
            this.__transportSameOrigin = sameOrigin(url, state.origin);
            // Headers the CALLER set, tracked so a hook can avoid adding a
            // second copy: XHR joins duplicates into "value, value", which
            // fails a token comparison outright.
            this.__transportHeaders = {};

            var xhr = this;
            if (typeof xhr.addEventListener === 'function' && !xhr.__transportWatched) {
                xhr.__transportWatched = true;
                // loadend, not load: it fires for an abort and an error too,
                // and those have no status worth reading either way.
                xhr.addEventListener('loadend', function () {
                    runHooks(g, state.responseHooks, {
                        status: xhr.status,
                        url: xhr.__transportUrl,
                        sameOrigin: xhr.__transportSameOrigin
                    });
                });
            }

            return origOpen.apply(this, arguments);
        };

        proto.setRequestHeader = function (name) {
            this.__transportHeaders = this.__transportHeaders || {};
            this.__transportHeaders[String(name).toLowerCase()] = true;
            return origSetRequestHeader.apply(this, arguments);
        };

        proto.send = function () {
            var xhr = this;
            var method = xhr.__transportMethod;
            var url = xhr.__transportUrl;

            runHooks(g, state.requestHooks, {
                method: method,
                url: url,
                mutating: isMutating(method),
                sameOrigin: xhr.__transportSameOrigin,
                hasHeader: function (name) {
                    return !!(xhr.__transportHeaders || {})[String(name).toLowerCase()];
                },
                setHeader: function (name, value) {
                    try {
                        xhr.setRequestHeader(name, value);
                    } catch (e) { /* headers already sent */ }
                }
            });

            return origSend.apply(this, arguments);
        };
    }

    function patchJQuery(g, state) {
        if (typeof g.jQuery.ajaxPrefilter === 'function') {
            g.jQuery.ajaxPrefilter(function (options) {
                var method = options.type || options.method || 'GET';
                var url = options.url || (g.location && g.location.href) || '';
                var isOurs = sameOrigin(url, state.origin);

                // Materialised on first use, like the fetch path: a caller that
                // passed no headers gets none back unless a hook writes one.
                function bag() {
                    options.headers = options.headers || {};
                    return options.headers;
                }

                runHooks(g, state.requestHooks, {
                    method: method,
                    url: url,
                    mutating: isMutating(method),
                    sameOrigin: isOurs,
                    // Case-insensitively, as the XHR path answers it: header
                    // names are case-insensitive and a miss here means a
                    // SECOND copy of the header.
                    hasHeader: function (name) { return headerKey(bag(), name) !== null; },
                    setHeader: function (name, value) {
                        var existing = headerKey(bag(), name);
                        options.headers[existing || name] = value;
                    }
                });
            });
        }

        // The DataTables transport IS an XMLHttpRequest, so the patch above
        // already sees its responses; this is the belt to that pair of braces
        // and costs nothing on the pages that never load jQuery.
        var doc = g.jQuery(g.document);
        if (doc && typeof doc.ajaxError === 'function') {
            doc.ajaxError(function (event, xhr, settings) {
                var url = (settings && settings.url) || '';
                runHooks(g, state.responseHooks, {
                    status: xhr ? xhr.status : 0,
                    url: url,
                    sameOrigin: sameOrigin(url, state.origin)
                });
            });
        }
    }

    /**
     * Register a hook that runs before a request goes out.
     *
     * @param {object} g window
     * @param {Function} fn
     * @returns {void}
     */
    function onRequest(g, fn) {
        install(g).requestHooks.push(fn);
    }

    /**
     * Register a hook that runs when a response lands.
     *
     * @param {object} g window
     * @param {Function} fn
     * @returns {void}
     */
    function onResponse(g, fn) {
        install(g).responseHooks.push(fn);
    }

    /**
     * Register a hook that runs when a request never reached the server.
     *
     * ⚠️ FETCH ONLY, AND THAT IS NOT AN OVERSIGHT. XHR's `error` event and
     * jQuery's failure path can both be observed, but neither can be ANSWERED:
     * there is no way to hand an XMLHttpRequest a response it did not receive,
     * so a hook there could queue the write and still leave its caller in the
     * failure branch — the write saved and the screen saying it was lost. The
     * one consumer (offline-outbox.js) covers a product whose 88 writes are all
     * `fetch`; a caller on another transport keeps today's behaviour, which is
     * to fail, honestly.
     *
     * Returning a Response (or a promise of one) makes the caller's fetch
     * RESOLVE with it. Returning undefined or null passes: the original
     * rejection is rethrown, first answer wins, and hooks after it do not run.
     *
     * @param {object} g window
     * @param {Function} fn
     * @returns {void}
     */
    function onNetworkError(g, fn) {
        install(g).failureHooks.push(fn);
    }

    var api = {
        install: install,
        onRequest: onRequest,
        onResponse: onResponse,
        onNetworkError: onNetworkError,
        sameOrigin: sameOrigin,
        isMutating: isMutating
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;      // test / CommonJS context — no install
    } else {
        global.SentientTransport = api;
        install(global);
    }
})(typeof window !== 'undefined' ? window : this);
