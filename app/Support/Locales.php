<?php

namespace App\Support;

use App\Support\Tenancy\Reporting;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Which languages this application actually carries.
 *
 * ⚠️ THE DIRECTORY IS THE ANSWER, not a config list that can drift from it. A
 * locale is real when `lang/{locale}` exists — the same test `php artisan
 * lang:js` uses to decide which browser bundles to build, so the server, the
 * browser and the picker cannot disagree about which languages there are.
 *
 * ⚠️ AND THE PICKER'S CHOICES ARE THE VALIDATOR'S SET. A screen that offered a
 * language the save then refused, or accepted one the middleware would ignore,
 * is the shape every settings tab in this application avoids by asking one
 * place.
 *
 * ⚠️ AND A WORKSPACE HAS ONE OF ITS OWN. `forWorkspace()` reads the `locale`
 * setting, which is what a person who has chosen nothing falls back to before
 * `config('app.locale')` — the answer the profile tab's blank option has
 * promised in three languages since it was written, with nothing behind it.
 *
 * @package App\Support
 */
final class Locales
{
    /**
     * ⚠️ A LANGUAGE TAG, NOT A PATH SEGMENT. `language_preference` is a
     * varchar(32) a person can set, and it is concatenated onto `lang/` — a
     * separator or a dot in it would be a traversal rather than a language.
     */
    private const TAG = '/^(?:[a-z]{2,3}(?:_[A-Z]{2}|-[A-Z]{2}|-[A-Z][a-z]{3})?|oc-provenc)$/';

    /** The `settings` key one workspace's own language is written under. */
    public const SETTING = 'locale';

    /**
     * The session key a language picked on the way in is kept under.
     *
     * ⚠️ THE SESSION, BECAUSE THERE IS NO ROW TO WRITE TO YET. Somebody on the
     * register form has no `users` row and no workspace, and the language they
     * pick has to survive the POST that fails validation and comes back — so it
     * cannot live in the query string either, which the redisplay would drop.
     *
     * ⚠️ AND IT IS A CHOICE, NOT A DETECTION. `Accept-Language` is never
     * written here: {@see \App\Http\Middleware\SetUserLocale} reads the header
     * fresh on every request, and the difference between the two is what lets
     * registration keep one and ignore the other. See
     * {@see \App\Http\Controllers\Auth\RegisterController}.
     */
    public const SESSION = 'locale';

    /**
     * Every locale directory that exists, sorted.
     *
     * @return string[]
     */
    public static function shipped(): array
    {
        $found = [];

        foreach ((array) glob(base_path('lang/*'), GLOB_ONLYDIR) as $dir) {
            $name = basename((string) $dir);

            if (self::isTag($name)) {
                $found[] = $name;
            }
        }

        sort($found);

        return $found;
    }

    /**
     * @param string $locale
     * @return bool
     */
    public static function isShipped(string $locale): bool
    {
        return self::isTag($locale) && is_dir(base_path('lang/' . $locale));
    }

    /** UI direction is separate from the direction of a person's task or note. */
    public static function direction(?string $locale): string
    {
        return preg_match('/^(ar|he|fa)(?:[-_]|$)/i', $locale ?? '') === 1 ? 'rtl' : 'ltr';
    }

    /**
     * What to call a language, in that language.
     *
     * ⚠️ IN ITS OWN LANGUAGE, DELIBERATELY. Somebody looking for their language
     * in a list is looking for the word they would write, not for this
     * application's translation of it — and if they are on the wrong locale
     * they cannot read the translated name anyway.
     *
     * @param string $locale
     * @return string
     */
    public static function name(string $locale): string
    {
        return [
            'en' => 'English',
            'it' => 'Italiano',
            'es' => 'Español',
            'fr' => 'Français',
            'de' => 'Deutsch',
            'pl' => 'Polski',
            'ro' => 'Română',
            'nl' => 'Nederlands',
            'da' => 'Dansk',
            'el' => 'Ελληνικά',
            'bg' => 'Български',
            'sv' => 'Svenska',
            'nb' => 'Norsk bokmål',
            'fi' => 'Suomi',
            'cs' => 'Čeština',
            'sk' => 'Slovenčina',
            'hu' => 'Magyar',
            'uk' => 'Українська',
            'tr' => 'Türkçe',
            'id' => 'Bahasa Indonesia',
            'ja' => '日本語',
            'ko' => '한국어',
            'zh-Hans' => '简体中文',
            'pt-BR' => 'Português (Brasil)',
            'pt-PT' => 'Português (Portugal)',
            'lb' => 'Lëtzebuergesch',
            'ca' => 'Català',
            'gl' => 'Galego',
            'oc-provenc' => 'Provençau',
            'nap' => 'Napulitano',
            'scn' => 'Sicilianu',
            'sc' => 'Sardu',
        ][$locale] ?? $locale;
    }

    /**
     * The language somebody deliberately picked on the way in, if they did.
     *
     * ⚠️ VALIDATED ON THE WAY OUT AS WELL, like every other locale read here.
     * The value is put there by {@see \App\Http\Middleware\SwitchesLanguage},
     * which checks it against `shipped()` first — but a session outlives a
     * deploy that removes a language, and this value is concatenated onto
     * `lang/` and written into a column by two registration paths.
     *
     * @return string|null
     */
    public static function chosen(): ?string
    {
        $value = session(self::SESSION);

        return is_string($value) && self::isShipped($value) ? $value : null;
    }

    /**
     * The workspace's own language, when it has chosen one.
     *
     * ⚠️ THE SETTING KEY IS TENANT-SCOPED, WHICH IS THE WHOLE POINT. It is a
     * `settings` row rather than a `system_settings` one: one workspace hiring
     * in Milan and another in Madrid are two answers, and `SystemSettings` has
     * exactly one.
     *
     * ⚠️ THE ACTIVE WORKSPACE GOES THROUGH `Settings::get()`, and a NAMED one
     * does not. `Settings` reads the workspace the connection is sitting in and
     * memoises it per tenant — which is what this wants on the hot path, since
     * `SetUserLocale` asks on EVERY request for every reader who has not chosen
     * a language, and that is most of them. Asking it twice in one request must
     * not be two round trips.
     *
     * ⚠️ AND A NAMED WORKSPACE CANNOT USE IT, which is why the second branch
     * exists rather than being a tidier version of the first. `Settings::get()`
     * answers for the ACTIVE workspace, and Collaboration › General can be
     * pointed at any workspace the reader administers with `?workspace=` —
     * answering that page from the session would show one workspace's language
     * on another's, and offer Save under it.
     *
     * ⚠️ VALIDATED ON THE WAY OUT AS WELL AS ON THE WAY IN. The row survives a
     * locale being removed from the tree, and the value is concatenated onto
     * `lang/` and onto a Vite entry name by everything downstream — so a
     * language that has stopped shipping degrades to the configured default
     * rather than to a manifest lookup that throws.
     *
     * ⚠️ AND IT ANSWERS FOR THE WORKSPACES THE CALLER IS IN, WHICH IS NOT THE
     * SAME QUESTION AS THE ONE IT IS ASKED. `settings` is RLS-protected and
     * this reads it on the REQUEST connection, under the acting person's
     * `app.tenant_ids` — so naming a workspace the actor is not a member of
     * returns zero rows, and zero rows here is spelled exactly like "this
     * workspace has chosen nothing". No error, no log line: {@see forPerson()}
     * degrades to `config('app.locale')` and the mail goes out in the
     * installation's language while reading as though the fallback worked.
     *
     * Every caller in the product today asks about a workspace the actor is in
     * — the active one ({@see \App\Http\Middleware\SetUserLocale},
     * {@see \App\Http\Controllers\PublicSpaceController}), one they
     * administer ({@see \App\Http\Controllers\Concerns\ManagesWorkspace}),
     * one they are inviting into ({@see \App\Services\InvitationMail}), or
     * their own default ({@see \App\Services\SecurityMail}). This method
     * stays on the request connection FOR them: they are the hot path and the
     * unauthenticated path, and moving them to a `BYPASSRLS` role to serve a
     * superadmin verb none of them is would widen eight correct call sites to
     * fix none of them. A writer who is NOT in the workspace says so out loud
     * and calls {@see forPersonOverReporting()} instead.
     *
     * @param int|null $tenantId The workspace to ask about; null for the active one.
     * @return string|null The tag, or null when it has chosen nothing.
     */
    public static function forWorkspace(?int $tenantId = null): ?string
    {
        $value = $tenantId === null
            ? Settings::get(self::SETTING)
            : self::settingFor($tenantId);

        return is_string($value) && self::isShipped($value) ? $value : null;
    }

    /**
     * The language to write to ONE PERSON in, when there is no request to ask.
     *
     * ⚠️ A MAIL CANNOT READ {@see \App\Http\Middleware\SetUserLocale}'S ANSWER,
     * and four of them wrote their own. That middleware is on the `web` group
     * alone — the api group prepends the tenant context and nothing else — so a
     * notice sent from `/api/v1/*` was written in `config('app.locale')` while
     * the same notice from a browser was written in the reader's own. Two
     * languages for one mail, decided by which screen it was sent from.
     *
     * ⚠️ IT IS THE FIRST TWO OF THAT MIDDLEWARE'S FIVE ANSWERS AND NOT THE
     * OTHER THREE, deliberately. A language kept in the session and
     * `Accept-Language` are facts about a browser that is open NOW; this is
     * read in a mail client, later, possibly by somebody who no longer has that
     * browser. The configured default is the floor, as it is there.
     *
     * ⚠️ AND THE WORKSPACE IS NAMED, NOT ACTIVE. `forWorkspace(null)` answers
     * for whatever workspace the connection is sitting in — on the API that is
     * whichever one the caller's `X-Tenant-Id` named — so a mail about the
     * ACCOUNT would be written in a language chosen by the screen the phone
     * happened to be showing. Callers pass the person's DEFAULT workspace
     * ({@see \App\Support\Tenancy\DefaultWorkspace}), which is the only
     * account-level answer there is.
     *
     * @param string|null $preference `users.language_preference`, unvalidated.
     * @param int|null $tenantId The workspace to fall back to; null for the
     *        active one, which is right only when the caller IS a request.
     * @return string A tag this application actually ships.
     */
    public static function forPerson(?string $preference, ?int $tenantId = null): string
    {
        if (is_string($preference) && self::isShipped($preference)) {
            return $preference;
        }

        return self::forWorkspace($tenantId) ?? (string) config('app.locale');
    }

    /**
     * The same answer as {@see forPerson()}, for a writer standing OUTSIDE the
     * workspace being asked about.
     *
     * ⚠️ THE `/system` SHAPE, AND THE REASON IT IS A SEPARATE METHOD RATHER
     * THAN A FLAG. A superadmin clearing somebody's second factor, or a
     * scheduled command with no tenant context at all, is a member of nothing:
     * on the request connection the recipient's workspace language is invisible
     * ({@see forWorkspace()}), the fallback reports "chose nothing", and the
     * notice is written in `config('app.locale')` with nothing anywhere saying
     * so. `pgsql_reporting` is `BYPASSRLS` and read-only, which is what the
     * rest of `/system` already reads with — so the crossing is named at the
     * call site instead of being inherited by every caller of `Locales`.
     *
     * ⚠️ AND THE PERSON'S OWN CHOICE STILL WINS, which is why the preference is
     * tested BEFORE the connection moves: a workspace language is a default,
     * never an override, and somebody who chose Spanish costs no round trip at
     * all here.
     *
     * ⚠️ AND A NULL WORKSPACE FALLS TO THE INSTALLATION, NEVER TO THE ACTIVE
     * ONE, which is the difference that makes this method safe to reach for
     * where {@see forPerson()} is not. `DefaultWorkspace::for()` answers null
     * for anybody who never chose a default — most accounts — and
     * `forWorkspace(null)` would then read whatever workspace the CONNECTION is
     * sitting in, which on a `/system` verb is one of the SUPERADMIN's. A
     * letter about somebody's account in a stranger's workspace language is a
     * worse answer than the configured default, and a stranger's language is
     * not the recipient's to be told in.
     *
     * @param string|null $preference `users.language_preference`, unvalidated.
     * @param int|null $tenantId The recipient's workspace — named, never
     *        active; null when they have none to ask about.
     * @return string A tag this application actually ships.
     */
    public static function forPersonOverReporting(?string $preference, ?int $tenantId): string
    {
        return self::forPeopleOverReporting($tenantId, [0 => $preference])[0];
    }

    /**
     * {@see forPersonOverReporting()} for everybody in ONE workspace at once.
     *
     * ⚠️ ONE CROSSING FOR THE WHOLE LIST, WHICH IS WHY THE BATCH EXISTS.
     * {@see \App\Support\Tenancy\Reporting::asWorkspace()} moves the default
     * connection and flushes the request's memoised roster on the way in and
     * again on the way out; calling it once per recipient would do that work
     * per admin of a workspace to answer a question that has one answer.
     *
     * ⚠️ AND IT DOES NOT CROSS AT ALL WHEN NOBODY NEEDS IT TO. A list in which
     * everybody has chosen a language never touches the reporting role.
     *
     * ⚠️ THE FLOOR IS `app.fallback_locale`, NOT `app.locale`, WHICH IS THE
     * DIFFERENCE THAT MATTERS MOST HERE. `Application::setLocale()` WRITES
     * `config('app.locale')` — so on any web request that key holds whatever
     * {@see \App\Http\Middleware\SetUserLocale} resolved for the READER, and
     * the reader on a `/system` verb is the superadmin. Floored there, a letter
     * to somebody with no language and no workspace came out in the language of
     * the stranger who pressed the button: an Italian-reading superadmin
     * clearing a passkey wrote Italian to somebody with no connection to it.
     * `app.fallback_locale` is the one key nothing in a request moves.
     * {@see forPerson()} keeps `app.locale` deliberately — its callers are
     * people acting on their own account, where the ambient answer is theirs.
     *
     * @param int|null $tenantId The workspace every one of these people is in;
     *        null when there is none, which falls to the installation's
     *        language and never to the active workspace — see
     *        {@see forPersonOverReporting()}.
     * @param array<int, string|null> $preferences Keyed by whatever the caller
     *        keys people by — usually the user id — holding
     *        `users.language_preference` as it stands, unvalidated.
     * @return array<int, string> The same keys, each holding a tag this
     *         application ships.
     */
    public static function forPeopleOverReporting(?int $tenantId, array $preferences): array
    {
        $own = [];
        $anyMissing = false;

        foreach ($preferences as $key => $preference) {
            $chosen = is_string($preference) && self::isShipped($preference) ? $preference : null;
            $own[$key] = $chosen;
            $anyMissing = $anyMissing || $chosen === null;
        }

        $fallback = null;

        if ($anyMissing && $tenantId !== null) {
            // ⚠️ THE LOOKUP ALONE, NEVER A SEND. The role holds no INSERT, so a
            // notify() inside this closure would fail on the queue write —
            // loudly, but from a place that has nothing to do with languages.
            $fallback = Reporting::asWorkspace(
                $tenantId,
                static fn (): ?string => self::forWorkspace($tenantId)
            );
        }

        $fallback ??= (string) config('app.fallback_locale');

        $answer = [];

        foreach ($own as $key => $chosen) {
            $answer[$key] = $chosen ?? $fallback;
        }

        return $answer;
    }

    /**
     * One named workspace's stored language, straight off the table.
     *
     * ⚠️ THE CATCH IS NARROW, AND IT USED TO BE `Throwable`. A bare catch here
     * turned an RLS refusal — 42501, the one SQLSTATE AGENTS.md tells you to
     * recognise — into "this workspace has chosen nothing", which is a valid
     * answer that no log line contradicts: a broken policy on `settings` would
     * silently put the whole installation back on its default language and look
     * like a feature nobody uses. Only the table being absent is swallowed,
     * which is the boot-order case the catch was added for.
     *
     * @param int $tenantId
     * @return string|null
     */
    private static function settingFor(int $tenantId): ?string
    {
        try {
            $value = DB::table('settings')
                ->where('tenant_id', $tenantId)
                ->where('setting_key', self::SETTING)
                ->value('setting_value');
        } catch (QueryException $e) {
            // 42P01 undefined_table: a migration mid-flight, or an early boot
            // before this table exists. Anything else is a real failure.
            if (($e->errorInfo[0] ?? null) !== '42P01') {
                throw $e;
            }

            return null;
        }

        return is_string($value) ? $value : null;
    }

    /**
     * The `js` group, for a browser page's own `t()` — never the desktop's.
     *
     * ⚠️ EVERY `desktop_*` KEY DROPPED, ON PURPOSE. The `js` group ships on
     * every Inertia page (`MyTasksController`, `SpaceController`,
     * `Concerns\ManagesWorkspace`), and B1
     * (`dev-docs/2026-09-24-desktop-settings-and-language.md`) prefixes every
     * key it adds for `apps/desktop`'s own vocabulary with `desktop_` for
     * exactly this reason: a key only the Tauri app's `t()` ever reads still
     * rode along on a page a browser fetches at 1,000 rows, and
     * `MyTasksScaleTest`'s payload budget caught it. The generated
     * `resources/js/lang/{locale}.js` the desktop bundles is unaffected —
     * `GenerateJsTranslations` reads `lang/{locale}/app.php`'s `js` group
     * directly, never this method.
     *
     * ⚠️ AND EVERY `mobile_*` KEY, for the same reason: the phone reads them
     * from `packages/ui/generated/*.ts` (`scripts/build-shared-ui.php`), never
     * from a browser page, and the mobile UX pass's strings tipped
     * `MyTasksScaleTest`'s 200 kB budget.
     *
     * @return array<string, string>
     */
    public static function forBrowser(): array
    {
        return array_filter(
            (array) __('app.js'),
            static fn (string $key): bool => !str_starts_with($key, 'desktop_') && !str_starts_with($key, 'mobile_'),
            ARRAY_FILTER_USE_KEY
        );
    }

    /**
     * @param string $name
     * @return bool
     */
    private static function isTag(string $name): bool
    {
        return preg_match(self::TAG, $name) === 1;
    }
}
