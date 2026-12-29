/**
 * The TS twin of `App\Services\TaskReminder::triggerAt()` and `::identifier()`.
 *
 * The phone schedules a task's reminder locally from data it already holds, so
 * it must arrive at the SAME instant the server armed — and name it with the
 * same tag, so the server can skip a device that already holds it. Parity is
 * proved case by case against `tests/fixtures/task-reminder-cases.json`, which
 * `scripts/build-reminder-fixture.php` writes from the PHP.
 *
 * See dev-docs/2026-09-25-phone-local-reminders.md.
 */

const DEFAULT_ALL_DAY_HOUR = 9;

/**
 * Epoch ms the reminder fires at, or null when there is none to arm.
 *
 * Step one subtracts the offset from the floating `dueDate dueTime` in UTC (no
 * daylight saving in that frame); step two reads the result in the
 * RECIPIENT'S `zone`, resolving a DST gap or overlap exactly as PHP does.
 */
export function triggerAt(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
  offsetMinutes: number | null | undefined,
  allDayHour: number,
  zone: string,
): number | null {
  if (dueDate == null || offsetMinutes == null) {
    return null;
  }

  const day = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(dueDate.trim());

  if (day === null) {
    return null;
  }

  const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
  const probe = new Date(Date.UTC(y, m - 1, d));

  // checkdate(): 2026-02-31 is no day, not the 3rd of March.
  if (m < 1 || m > 12 || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }

  const time = dueTime == null ? null : /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(dueTime.trim());
  const hour = time ? Number(time[1]) : (allDayHour >= 0 && allDayHour <= 23 ? allDayHour : DEFAULT_ALL_DAY_HOUR);
  const minute = time ? Number(time[2]) : 0;

  const wall = Date.UTC(y, m - 1, d, hour, minute) - Math.max(0, offsetMinutes) * 60_000;

  try {
    return instant(wall, zone);
  } catch (error) {
    // An unknown zone (an old Hermes tz table, a hand-edited mark): read the
    // wall clock in UTC rather than drop every reminder.
    if (!(error instanceof RangeError)) throw error;
    if ((globalThis as { __DEV__?: boolean }).__DEV__) console.warn(`[reminder] unknown zone ${zone}, using UTC`);

    return instant(wall, 'UTC');
  }
}

/**
 * The tag a reminder is known by on both sides: `piju.r.<t>.<epoch seconds>`,
 * `<t>` being the phone's own 32-hex `client_token`, else `i<id>`.
 */
export function identifier(clientToken: string | null | undefined, id: number, epochSec: number): string {
  const t = clientToken != null && /^[0-9a-f]{32}$/.test(clientToken) ? clientToken : `i${id}`;

  return `piju.r.${t}.${epochSec}`;
}

/**
 * The floating wall clock `wall` (ms, as if UTC) read in `zone`, the way PHP's
 * timelib does it: sample the offset at the wall clock, then again at the
 * instant that first guess names.
 *
 * - A spring gap resolves forward (Rome 02:30 → 03:30 CEST, New York 02:30 →
 *   03:30 EDT).
 * - An autumn overlap takes whichever reading the second sample lands in —
 *   the later one east of UTC (Rome, Lord Howe), the earlier one west of it
 *   (New York). That asymmetry is PHP's, and the fixture pins it.
 */
function instant(wall: number, zone: string): number {
  const first = offsetAt(wall, zone);
  const sample = wall - first;
  const second = offsetAt(sample, zone);
  const guess = wall - second;

  // The second offset would put the instant BEFORE the period it belongs to:
  // inside a gap sampled from the far side. Keep the first reading.
  if (second !== first && guess < sample && offsetAt(guess, zone) !== second) {
    return sample;
  }

  return guess;
}

const FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The zone's UTC offset at `at`, in ms. */
function offsetAt(at: number, zone: string): number {
  let format = FORMATS.get(zone);

  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    FORMATS.set(zone, format);
  }

  const parts = format.formatToParts(new Date(at));
  const of = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);

  // `% 24`: some engines spell midnight `24` even under h23.
  return Date.UTC(of('year'), of('month') - 1, of('day'), of('hour') % 24, of('minute'), of('second')) - Math.floor(at / 1000) * 1000;
}
