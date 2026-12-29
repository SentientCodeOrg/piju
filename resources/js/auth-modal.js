/**
 * Interim login modal.
 *
 * Watches every same-origin request the page makes. When one comes back 401 or
 * 419 the session has lapsed, and instead of letting the caller fail — or
 * letting a navigation carry the admin off to the login page and lose whatever
 * they had open — this raises an overlay containing the real login page in an
 * iframe. The login runs unmodified in there (2FA, passkeys, trusted devices,
 * the rate limiter, the lockout), and its last page posts a message back.
 *
 * The rules worth knowing before changing anything here:
 *
 *  - 401 and 419 open it; 403 does NOT. Authentication middleware in this
 *    application returns 401, authorisation middleware returns 403
 *    (PermissionMiddleware, ModulePermissionMiddleware, SuperadminMiddleware).
 *    Opening a login modal because somebody lacks a permission would be a lie.
 *
 *  - ⚠️ NEVER key on the response URL. Comparing against the login path would
 *    require that path in JavaScript, and with ADMIN_LOGIN_PATH set that puts
 *    the secret slug in a public asset. Status codes only.
 *
 *  - ⚠️ THE TRANSPORTS ARE NOT PATCHED HERE. This registers one response hook
 *    with transport-interceptor.js, which owns the single patch layer and the
 *    single same-origin rule. csrf-setup.js registers a request hook with the
 *    same file; before it existed both files patched fetch, XHR and jQuery
 *    themselves, in whatever order their <script> tags happened to sit in.
 *
 * Exposes shouldOpenForStatus(), messageOutcome(), install() and open() for
 * unit tests; runs the browser installer only outside a CommonJS context.
 */
(function (global) {
    var AUTH_STATUSES = { 401: 1, 419: 1 };
    var MESSAGE_SOURCE = 'sentient-auth';
    var RESTORED_EVENT = 'sentient:auth-restored';

    // Where focus was when the overlay went up, so it can be given back. Kept
    // on the window rather than in module scope, for the reason
    // transport-interceptor.js spells out: one product, possibly several
    // windows, and window B must not restore focus to window A's element.
    var FOCUS_KEY = '__sentientAuthFocus';

    /**
     * Is this response the one that means "your session is gone"?
     *
     * A third party's 401 is its own business, and the interceptor has already
     * answered the origin question — including for a URL it could not resolve,
     * which it reports as not ours precisely so this never raises a login box
     * over an admin whose session is in fact fine.
     *
     * @param {number} status
     * @param {boolean} sameOrigin
     * @returns {boolean}
     */
    function shouldOpenForStatus(status, sameOrigin) {
        return !!AUTH_STATUSES[status] && sameOrigin === true;
    }

    /**
     * What a `message` event means for the modal.
     *
     * Both guards are load-bearing. Origin alone would accept a message from
     * any same-origin frame the page happens to embed, and this application
     * embeds form and donation-form previews. Source alone is not a check at
     * all.
     *
     * A different admin means RELOAD, not close: the page was rendered for
     * somebody else, and its permission-gated buttons, module menu and scoped
     * data all belong to them.
     *
     * @param {object} event {origin, source, data}
     * @param {string} expectedOrigin
     * @param {object} frameWindow the iframe's contentWindow
     * @param {number} currentAdminId who the page was rendered for
     * @returns {'ignore'|'close'|'reload'}
     */
    function messageOutcome(event, expectedOrigin, frameWindow, currentAdminId) {
        if (!event || event.origin !== expectedOrigin) return 'ignore';
        if (!frameWindow || event.source !== frameWindow) return 'ignore';

        var data = event.data;
        if (!data || data.source !== MESSAGE_SOURCE || data.ok !== true) return 'ignore';

        var signedIn = parseInt(data.adminId, 10);
        if (!signedIn) return 'ignore';

        return signedIn === parseInt(currentAdminId, 10) ? 'close' : 'reload';
    }

    function modalElement(g) {
        var doc = g && g.document;
        return (doc && doc.getElementById && doc.getElementById('auth-modal')) || null;
    }

    /**
     * Raise the overlay. Idempotent while it is up: a screen that fires six
     * parallel requests on waking produces six 401s and one modal.
     *
     * @param {object} g window
     * @returns {boolean} whether this call is what opened it
     */
    function open(g) {
        g = g || global;
        var modal = modalElement(g);
        if (!modal || !modal.hidden) {
            return false;
        }

        var frame = g.document.getElementById('auth-modal-frame');
        if (frame && !frame.getAttribute('src')) {
            // Set on open, never at render — see the partial. Empty here means
            // either the first lapse or one after a close(), and both want a
            // freshly rendered form. A src that is already set means the modal
            // is being re-raised during a single lapse, and reloading would
            // wipe a half-typed username.
            frame.setAttribute('src', modal.getAttribute('data-interim-url') || '');
        }

        modal.hidden = false;

        // ⚠️ THE DIALOG CLAIMS aria-modal, SO FOCUS HAS TO FOLLOW IT. Without
        // this, focus stays wherever it was on the page behind — which the
        // overlay has just told assistive technology is unavailable, and every
        // action on which now 401s. Escape is deliberately not a way out here,
        // so a keyboard user left behind the overlay has none at all.
        g[FOCUS_KEY] = g.document.activeElement || null;
        var dialog = modal.querySelector('.auth-modal__dialog');
        if (dialog && typeof dialog.focus === 'function') {
            dialog.focus();
        }

        return true;
    }

    /**
     * The focusable things inside the overlay, in document order.
     *
     * The iframe is one of them: tabbing into it hands the browser the login
     * form itself, which is the point of the whole overlay.
     *
     * @param {object} modal
     * @returns {Array} elements
     */
    function focusablesIn(modal) {
        var found = modal.querySelectorAll('iframe, a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
        return Array.prototype.slice.call(found).filter(function (el) {
            return !el.hidden && !el.disabled;
        });
    }

    /**
     * Keep Tab inside the overlay.
     *
     * A dialog that says aria-modal="true" and then lets Tab walk the page
     * behind it is lying to the one group of users that cannot see the overlay
     * is covering everything.
     *
     * @param {object} event keydown
     * @param {object} modal
     * @returns {void}
     */
    function trapTab(event, modal) {
        if (event.key !== 'Tab') return;

        var items = focusablesIn(modal);
        if (!items.length) return;

        var first = items[0];
        var last = items[items.length - 1];
        var active = modal.ownerDocument.activeElement;
        var at = items.indexOf(active);

        // ⚠️ `at === -1` IS THE COMMON CASE, NOT AN EDGE ONE. open() focuses
        // .auth-modal__dialog, which carries tabindex="-1" and is therefore not
        // one of the trapped items — so the very first keystroke after the
        // overlay appears lands here. Testing only for `active === first` let
        // that first Shift+Tab walk straight out onto the page the overlay has
        // just declared unavailable.
        if (event.shiftKey && (at === 0 || at === -1)) {
            event.preventDefault();
            last.focus();
            return;
        }

        if (!event.shiftKey && at === items.length - 1) {
            event.preventDefault();
            first.focus();
        }
    }

    /**
     * Put the overlay away, and drop the frame's document with it.
     *
     * ⚠️ THE src IS CLEARED HERE, NOT LEFT FOR THE NEXT open() TO REUSE. The
     * login form carries a one-shot nonce (generateCsrfToken('login')) stored
     * in the session that rendered it. A session that lapses a second time is a
     * different session, so a form left over from the previous lapse posts a
     * nonce nothing remembers — and the admin is told "Invalid session. Please
     * try again." by the very thing that exists to fix an invalid session.
     *
     * Reloading DURING an open is a different question, and the answer there is
     * no: see open().
     */
    function close(g) {
        var modal = modalElement(g);
        if (!modal) return;

        modal.hidden = true;

        var frame = g.document.getElementById('auth-modal-frame');
        if (frame) {
            frame.removeAttribute('src');
        }

        // Hand focus back to whatever the admin was using before the session
        // lapsed, so the page they get back is the page they left.
        var previous = g[FOCUS_KEY];
        if (previous && typeof previous.focus === 'function' && g.document.contains(previous)) {
            previous.focus();
        }
        g[FOCUS_KEY] = null;
    }

    // The shared interceptor: the module under CommonJS, the global its own
    // <script> tag published in a browser. See transport-interceptor.js.
    function transport(g) {
        return (typeof module !== 'undefined' && module.exports)
            ? require('./transport-interceptor.js')
            : ((g && g.SentientTransport) || null);
    }

    /**
     * Register the response hook that raises the modal.
     *
     * @param {object} g window
     * @returns {void}
     */
    function install(g) {
        g = g || global;

        var interceptor = transport(g);
        if (!interceptor) return; // interceptor script missing → detect nothing

        interceptor.onResponse(g, function (response) {
            if (shouldOpenForStatus(response.status, response.sameOrigin)) {
                open(g);
            }
        });
    }

    /**
     * Listen for the success page, and wire the two escapes.
     *
     * @param {object} g window
     * @returns {void}
     */
    function listen(g) {
        g = g || global;
        var doc = g.document;
        if (!doc || !g.addEventListener) return;

        g.addEventListener('message', function (event) {
            var modal = modalElement(g);
            if (!modal || modal.hidden) return;

            var loginFrame = doc.getElementById('auth-modal-frame');
            var outcome = messageOutcome(
                event,
                g.location && g.location.origin,
                loginFrame && loginFrame.contentWindow,
                modal.getAttribute('data-admin-id')
            );

            if (outcome === 'reload') {
                // Said, then done — not silently. Somebody who has just signed
                // in as a colleague is about to watch the page change under
                // them, and a page that reloads for no visible reason reads as
                // a fault.
                //
                // ⚠️ Not alert(). It blocks the thread the reload has to run
                // on, browsers suppress it in frames and after enough of them,
                // and it would be the only modal dialog in the application that
                // is not part of the application.
                //
                // ⚠️ THE FRAME IS NOT HIDDEN, and the message is additive. A
                // reload is only a request: both builders register a
                // beforeunload handler while dirty, so the browser asks "Leave
                // site?" and the admin may well say no. Hiding the frame and
                // replacing the intro would then leave an overlay with nothing
                // in it and no way back — the one state this modal must never
                // reach, since the page behind it is unusable by definition.
                var intro = modal.querySelector('.auth-modal__intro');
                if (intro) {
                    intro.textContent = modal.getAttribute('data-other-admin-message') || '';
                }
                g.setTimeout(function () { g.location.reload(); }, 1500);
                return;
            }

            if (outcome === 'close') {
                close(g);
                // Paused autosave loops listen for this and pick up where they
                // stopped.
                doc.dispatchEvent(new g.CustomEvent(RESTORED_EVENT));
            }
        });

        doc.addEventListener('keydown', function (event) {
            var modal = modalElement(g);
            if (modal && !modal.hidden) {
                trapTab(event, modal);
            }
        }, true);

        var reload = doc.getElementById('auth-modal-reload');
        if (reload && reload.addEventListener) {
            reload.addEventListener('click', function () { g.location.reload(); });
        }
    }

    var api = {
        shouldOpenForStatus: shouldOpenForStatus,
        messageOutcome: messageOutcome,
        install: install,
        listen: listen,
        trapTab: trapTab,
        open: open,
        close: close,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;      // test / CommonJS context — no install
    } else {
        install(global);
        if (global.document && global.document.readyState === 'loading') {
            global.document.addEventListener('DOMContentLoaded', function () { listen(global); });
        } else {
            listen(global);
        }
    }
})(typeof window !== 'undefined' ? window : this);
