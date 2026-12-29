# `app.timezone` is the STORAGE zone, and moving it corrupts writes

Three questions, three answers, and Sentient OS answered all three with one
value because every reader was in one office:

| Question | Key | Value |
|---|---|---|
| What zone is a timestamp **written** in? | `app.timezone` | **UTC — do not move it** |
| Whose day is it, for somebody who has not said? | `piju.timezone` (`PIJU_TIMEZONE`) | `Europe/Rome` in production |
| Whose day is it, for **this** person? | `users.timezone` | set on the profile |

> ⚠️ **NEVER SET `APP_TIMEZONE` TO FIX A DISPLAYED HOUR.** Laravel hands it to
> `date_default_timezone_set()`, so it is the zone Eloquent writes timestamps
> in — and the `pgsql` connection sets no `timezone`, so Postgres reads those
> naked `'Y-m-d H:i:s'` strings in `Etc/UTC`. The two agree only while
> `app.timezone` is UTC. Moving it corrects the screen and silently shifts every
> row written afterwards.

> **MANDATORY**: anything needing to know what time it is for a person asks
> `App\Contracts\HostClock`, never `config('app.timezone')`. No person in
> scope is the finding, not the exception — pass one in. Ten ported call sites
> read the instance's zone; the three that stored wall clock (Google events,
> subscribed calendars, the outbound ICS feed) each drew hours one to two hours
> off, and each looked correct in Sentient OS.

See [time zones](../../2026-09-02-pijuapp-time-zones.md).
