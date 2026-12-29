# This product is not a module called Tasks

It was one, in Sentient OS, and the port carried that word into every namespace
it had. Here there is **exactly one module**, so a segment naming it
distinguishes it from nothing. The prefix is **`app`**:

| surface | was | is |
|---|---|---|
| views | `resources/views/tasks/` · `view('tasks.plan')` | `resources/views/app/` · `view('app.plan')` |
| route names | `route('tasks.plan')` | `route('app.plan')` |
| translations | `lang/{locale}/tasks.php` · `__('tasks.save_failed')` | `lang/{locale}/app.php` · `__('app.save_failed')` |
| browser modules | `resources/js/tasks/` | `resources/js/app/` |
| page entries | `resources/js/pages/tasks-space-1.js` | `resources/js/pages/app-space-1.js` |
| stylesheets | `resources/css/tasks.css`, `tasks-drawer.css` | `resources/css/app.css`, `app-drawer.css` |
| route file | `routes/tasks.php` | `routes/app.php` |

> ⚠️ **`tasks.` MEANT FOUR THINGS AND STILL MEANS TWO.** A blind rename of the
> prefix is what a sweep here wants to be and must never be: of the 4,230
> occurrences, 350 were view names, 344 route names and 2,928 translation keys —
> and the rest were **`config/tasks.php` keys** and **SQL column references**,
> which are not renamed and cannot be. `'tasks.id'`, `'tasks.title'`,
> `'tasks.space_id'` and their kind are `tasks`-the-TABLE, and
> `config('tasks.purge_retention_days')` is `config/tasks.php`, which stays
> `tasks` because Laravel already owns `config/app.php`. Match on the CALLING
> HELPER — `__()`, `view()`, `@include`, `route()`, `->name()` — never on the
> prefix alone.
>
> Four shapes escape a helper-anchored regex, and each one was found by a red
> test rather than by reading: **`config(['tasks.x' => …])`** (the array form —
> the guard that spots `config('tasks.x')` does not see it), **built keys**
> (`__('tasks.' . $key)`, `` `__('tasks.${key}')` ``), **escaped literals inside
> regexes** in `tests/js` and `tests/Unit` (`/__\('tasks\.assignee'\)/`), and
> **numeric dot-paths** (`assertJsonPath('tasks.0.title')`), which address the
> `tasks` array in a JSON body and are not a prefix at all.

**What deliberately still says `tasks`, and why:**

- **`config/tasks.php`** — `config('app.*')` is Laravel's own namespace, so this
  one cannot move. It is the only file left whose name is the old word.
- **The `tasks` TABLE**, its columns, and `'tasks'` as the AI module id and the
  search-result key. A task is the product's domain noun; that is not the module
  name and never was.
- **`api/v1/tasks/*`** — a REST resource named after the entity it returns.
- **`tests/Tasks/`, `tests/Unit/Tasks/`, `tests/js/tasks-*.test.mjs`** — test
  file names, which name nothing the application resolves.
- **`.tasks-*` CSS classes (1,583) and `tasks-*` element ids (502)**, and the
  `Tasks*` browser globals (`TasksTimeline`, `TasksTrash`, `TasksTeamAdmin`,
  …). A design-token namespace and a set of JS globals, both
  reachable from 82+ files and neither resolved by name from PHP.
- **`Tasks*` PHP classes** (`TasksNavigation`, `TasksSettingsIndex`, …).
- **`dev-docs/` and `tools/`** — the design record and the Sentient OS mover,
  which describe a move that landed the views at `resources/views/tasks/`.
  Rewriting either would falsify a history rather than update a path.

> **THE URL PREFIX WAS ALREADY GONE before this rename.** My tasks is at `/`,
> and comments in `routes/app.php` that still say `/tasks/{space}` are stale
> from that earlier move, not from this one. The space went to `/{space}` then
> and to `/spaces/{space}` afterwards — see
> [a space's address](../routing/space-addresses.md).

## `agenda` vs `schedule`

> **`agenda` in code is the DAY GRID; "Agenda" on screen is the list, whose code name is
> `schedule`** — and `schedule` also names the date picker (`ScheduleChrome`, `SchedulePicker`,
> the `schedule` prop at `MineScreen.php:362`). Grep before naming a new `schedule*` symbol.

On screen the hour grid is "Day". In code every name containing `agenda` stays: `DayAgenda`,
`MultiDayAgenda`, `AgendaHost`, the `agenda`/`daysAgenda` props, `agendaDrag`, `MineAgenda*`,
`open_in_agenda`, the Home stock key `agenda`. The list is `CalendarWindow::MODE_SCHEDULE`
(`cal=schedule`), `scheduleByDate`, `calendar_schedule*`.
