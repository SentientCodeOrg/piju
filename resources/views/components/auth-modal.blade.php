{{--
    Interim login modal — the overlay a signed-out admin gets instead of a
    redirect that would cost them the page they were on.

    Rendered on every authenticated staff layout (the same set that carries the
    bug-report widget, pinned by tests/Feature/User/AuthModalInEveryLayoutTest).
    Inert until resources/js/auth-modal.js opens it, which happens when a
    same-origin request comes back 401 or 419.

    ⚠️ HAND-ROLLED, NOT uk-modal. UIkit controls `display` on its own
    components, and a rule of ours on the same element leaves the thing drawn
    open with UIkit's open/close inert — the trap AGENTS.md spells out. This
    overlay owns its own display, and `[hidden]` beats it because uikit.min.css
    already ships `[hidden]{display:none!important}` (the rule below is for the
    layouts that might one day not load UIkit).

    ⚠️ THE IFRAME HAS NO src UNTIL IT IS OPENED. Setting it here would fetch the
    login page as a subresource of every admin page view — an extra request, an
    extra session write, and the staff marker cookie re-issued on every page.

    ⚠️ NO `sandbox` ON THE IFRAME. Without allow-same-origin the frame gets an
    opaque origin: no session cookie, no WebAuthn, and no origin to check a
    postMessage against. With it, it grants nothing anyway — the frame is our
    own page on our own origin.

    The interim login URL is printed here, which under ADMIN_LOGIN_PATH means
    the slug appears in the source of every admin page. That is a disclosure to
    signed-in staff only (this whole partial is inside @auth) and staff
    necessarily know the slug already. Fetching it at modal-open time instead
    cannot work: by then the session is gone and the endpoint would 401.
--}}
@auth
@once
<style>
    .auth-modal {
        position: fixed;
        inset: 0;
        z-index: 1500;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: color-mix(in srgb, var(--shade-deep) 72%, transparent);
    }

    /* Belt and braces: uikit.min.css already forces this with !important. */
    .auth-modal[hidden] { display: none; }

    .auth-modal__dialog {
        width: 100%;
        max-width: 440px;
        max-height: calc(100vh - 32px);
        display: flex;
        flex-direction: column;
        background: var(--surface);
        border-radius: 12px;
        box-shadow: 0 24px 64px color-mix(in srgb, var(--shade-deep) 35%, transparent);
        overflow: hidden;
    }

    .auth-modal__dialog:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

    .auth-modal__header { padding: 20px 24px 12px; }

    .auth-modal__title {
        margin: 0 0 6px;
        font-size: 1.0625rem;
        font-weight: 600;
        color: var(--ink);
    }

    .auth-modal__intro {
        margin: 0;
        font-size: 0.8125rem;
        line-height: 1.5;
        color: var(--muted);
    }

    .auth-modal__frame {
        flex: 1 1 auto;
        width: 100%;
        min-height: 460px;
        border: 0;
        display: block;
    }

    .auth-modal__actions {
        display: flex;
        gap: 16px;
        align-items: center;
        justify-content: center;
        padding: 12px 24px 18px;
        border-top: 1px solid var(--line);
    }

    .auth-modal__action {
        background: none;
        border: 0;
        padding: 0;
        font: inherit;
        font-size: 0.8125rem;
        color: var(--ink-soft);
        text-decoration: underline;
        cursor: pointer;
    }

    .auth-modal__action:hover { color: var(--ink); }

    @media (max-width: 520px) {
        .auth-modal__dialog { max-width: none; height: 100%; max-height: none; border-radius: 0; }
    }
</style>
@endonce

<div class="auth-modal"
     id="auth-modal"
     hidden
     role="dialog"
     aria-modal="true"
     aria-labelledby="auth-modal-title"
     {{-- `lang` comes from the page the modal is covering. The frame is a fresh
          UNAUTHENTICATED request: its session is exactly the one that just
          lapsed, so locale detection falls back to APP_LOCALE and an English
          admin on an Italian instance would get an Italian login card inside an
          English page. I18n reads $_GET['lang'] first, ahead of everything. --}}
     data-interim-url="{{ route('login', ['interim' => 1, 'lang' => app()->getLocale()]) }}"
     data-admin-id="{{ (int) Auth::id() }}"
     data-other-admin-message="{{ __('auth.interim_other_admin') }}">
    {{-- tabindex="-1" so auth-modal.js can move focus in here when the overlay
         goes up. A dialog that says aria-modal and then leaves focus on the
         page behind is lying to the readers who cannot see it is covered. --}}
    <div class="auth-modal__dialog" tabindex="-1">
        <div class="auth-modal__header">
            <h2 class="auth-modal__title" id="auth-modal-title">{{ __('auth.interim_modal_title') }}</h2>
            <p class="auth-modal__intro">{{ __('auth.interim_modal_intro') }}</p>
        </div>

        <iframe class="auth-modal__frame"
                id="auth-modal-frame"
                title="{{ __('auth.interim_modal_title') }}"
                allow="publickey-credentials-get"
                referrerpolicy="same-origin"></iframe>

        {{-- The two ways out. The overlay deliberately does NOT close on a
             backdrop click or Escape: a dismissed modal leaves a page that
             looks alive and fails every action. It must not be a trap either,
             hence these. --}}
        <div class="auth-modal__actions">
            <button type="button" class="auth-modal__action" id="auth-modal-reload">{{ __('auth.interim_reload') }}</button>
            <a class="auth-modal__action" href="{{ route('login') }}">{{ __('auth.interim_go_to_login') }}</a>
        </div>
    </div>
</div>

{{-- The interceptor first, and no `defer` on either: these hook fetch/XHR, and
     a deferred hook would miss any request an inline script fires before
     DOMContentLoaded. The interceptor is usually already loaded from the head
     (partials/csrf) and install() is idempotent per window — the second tag is
     for the standalone documents that carry no CSRF token, the newsletter email
     editor above all. auth-modal.js looks up the modal element at call time, so
     running here, right after the markup, needs nothing else to have happened. --}}
@vite('resources/js/pages/head-transport.js')
@vite('resources/js/pages/components-auth-modal.js')
@endauth
