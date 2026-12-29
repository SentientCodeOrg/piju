/**
 * The browser's own time zone, read once for a hidden field a guest screen's
 * `useForm` carries — the React replacement for
 * `resources/js/pages/auth-timezone.js`, which filled a hidden input twice
 * (on load, and again on submit) to beat `type="module"`'s defer.
 *
 * ⚠️ THERE IS NO SEPARATE SCRIPT HERE TO RACE. `auth-timezone.js` had to
 * re-read the zone at submit time because the field it filled was static
 * markup a `<script type="module">` reached only after a deferred parse — a
 * window in which somebody could submit before it ran. A screen that reads
 * this from an effect and puts the result straight into `useForm`'s own data
 * has no such window: the value submitted is whatever the browser answers at
 * the moment `useForm` posts, not a snapshot taken earlier.
 *
 * See `App\Support\BrowserTimezone` for how the server treats the result: an
 * unverified string from an anonymous browser, checked for shape and
 * discarded when it fails.
 */
export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}
