<?php

/**
 * Base form request.
 *
 * Every request class in this application extends this rather than Laravel's
 * FormRequest directly, for two reasons that are specific to this codebase.
 *
 * @package App\Http\Requests
 */

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest as LaravelFormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;

abstract class FormRequest extends LaravelFormRequest
{
    /**
     * Whether a validation failure should answer with JSON.
     *
     * Laravel decides this from the request: JSON when `expectsJson()`, a
     * redirect back with an error bag otherwise. That rule is wrong here.
     * Of ~770 fetch() calls in resources/js, only about 130 send
     * `Accept: application/json` and about 150 send `X-Requested-With`, yet
     * nearly all of them post to an endpoint that answers with JSON and parse
     * the reply as JSON. Under Laravel's rule those requests get a 302, fetch
     * follows it, and the caller tries to JSON.parse an HTML page.
     *
     * So the endpoint declares it, rather than the request guessing. Default
     * true because the overwhelming majority of writes here are AJAX; a
     * request class serving a classic browser form sets it false and gets the
     * framework's redirect-back behaviour.
     *
     * @var bool
     */
    protected bool $respondsWithJson = true;

    /**
     * Authorization is handled by route middleware, not here.
     *
     * The application has no policies and no Gate definitions: access is
     * decided by the `auth`, `module:`, `permission:` and `superadmin`
     * middlewares on the route. Returning false here by default — Laravel's
     * behaviour — would 403 every request that reached a form request, which
     * is why this returns true.
     *
     * A subclass MAY override this for a check that genuinely belongs to the
     * payload rather than the route (for example "this id belongs to the
     * signed-in donor"), but a route-level rule belongs on the route.
     *
     * @return bool
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Render a failed validation in the envelope the front end already reads.
     *
     * The application answers AJAX writes with `{success: false, error: "…"}`
     * — 1489 occurrences of that shape across the controllers — and the
     * JavaScript reads `.success` and `.error`. Laravel's own 422 body is
     * `{message, errors}`, which none of that JavaScript understands. Emitting
     * both keeps every existing caller working and gives per-field errors to
     * anything that wants them.
     *
     * @param Validator $validator
     * @return void
     *
     * @throws HttpResponseException
     */
    protected function failedValidation(Validator $validator): void
    {
        if (! $this->wantsJsonFailure()) {
            parent::failedValidation($validator);

            return;
        }

        $errors = $validator->errors();

        throw new HttpResponseException(response()->json([
            'success' => false,
            // The first message, because that is what a single-line toast
            // shows. `errors` carries the rest.
            'error'   => $errors->first(),
            'message' => $errors->first(),
            'errors'  => $errors->toArray(),
        ], 422));
    }

    /**
     * Whether this failure should be JSON.
     *
     * The declaration wins, but a request that has *asked* for JSON gets JSON
     * either way — a request class marked as serving a browser form can still
     * be called by fetch(), and answering that with a redirect would be the
     * bug this class exists to avoid.
     *
     * ⚠️ INERTIA IS CHECKED FIRST AND WINS OVER EVERYTHING BELOW IT, INCLUDING
     * `$respondsWithJson = true`. Every Inertia post is an XHR — Inertia's
     * client always sends `X-Requested-With: XMLHttpRequest` — so `ajax()` is
     * true on it regardless of what the request class declares, and this
     * method used to answer such a failure with the JSON envelope below.
     * Inertia never reads that envelope: its contract is Laravel's own
     * default, a redirect back with the error bag in the session, which
     * Inertia's middleware shares as the `errors` prop and a screen's
     * `useForm()` reads. Answering JSON instead is what made Inertia's client
     * show its "All Inertia requests must receive a valid Inertia response"
     * modal rather than the field error. The `X-Inertia` header is the one
     * reliable tell that the caller is Inertia and not one of this
     * application's own `fetch()` callers, so it is read before any other
     * rule.
     *
     * @return bool
     */
    protected function wantsJsonFailure(): bool
    {
        if ($this->hasHeader('X-Inertia')) {
            return false;
        }

        return $this->respondsWithJson
            || $this->expectsJson()
            || $this->ajax()
            || $this->isJson();
    }
}
