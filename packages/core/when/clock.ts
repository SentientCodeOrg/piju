/**
 * What day it is, for this reader.
 *
 * ⚠️ THE ONE PLACE IN THE CLIENT THAT ASKS. Everything else in `src/when/` is
 * pure arithmetic over `Y-m-d` and `H:i`, which is what makes it testable
 * without freezing a clock; the zone is decided here, once, at the edge. The
 * server keeps exactly this split — `App\Contracts\HostClock` answers "whose
 * day is it" and nothing downstream re-derives it from `config('app.timezone')`.
 *
 * ⚠️ AND THE DEVICE'S OWN ZONE IS THE ANSWER, NOT THE SERVER'S. A phone is the
 * device most likely to be somewhere else, and the whole point of a date-only
 * column is that "today" means the reader's today. The web reads
 * `users.timezone`; a phone that has been on a plane knows better than the
 * profile does, and there is no signal to ask with anyway.
 */

import { DAY_PATTERN, dayFrom } from './day';

/** Now, as an instant. Injected so a test can hold it still. */
export type Now = () => Date;

export interface Clock {
  /** `Y-m-d` in the reader's own zone. */
  today(): string;
  /** `H:i` in the reader's own zone. */
  time(): string;
  /** The zone this clock answers in, for anything that has to say so. */
  zone: string;
}

/**
 * The device's clock.
 *
 * ⚠️ `en-CA` IS NOT A LOCALE CHOICE, IT IS A FORMAT. `Intl` has no "give me
 * ISO" option and every other locale reorders or renames the parts; en-CA
 * renders `2026-09-05` for every zone, which is the string this product stores.
 * Formatting for the READER is `format.ts`'s job and uses their real locale.
 *
 * ⚠️ AND IT FALLS BACK RATHER THAN THROWING. Hermes ships Intl, but a build
 * without it would take the whole app down on the first screen for want of a
 * date — so a missing `Intl` gives the device's local calendar date, which is
 * the same answer for every reader whose zone is the device's zone, which is
 * all of them.
 */
export function deviceClock(zone?: string, now: Now = () => new Date()): Clock {
  const named = zone ?? guessZone();

  return {
    zone: named,
    today: () => partsIn(named, now()).day,
    time: () => partsIn(named, now()).time,
  };
}

/** A clock that never moves — what every test and every fixture uses. */
export function fixedClock(day: string, time = '09:00', zone = 'UTC'): Clock {
  if (!DAY_PATTERN.test(day)) {
    throw new Error(`fixedClock wants a Y-m-d day, got ${JSON.stringify(day)}.`);
  }

  return { zone, today: () => day, time: () => time };
}

function guessZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** One formatter per zone: building one is the cost, and a calendar sweep asks thousands of times. */
const formats = new Map<string, Intl.DateTimeFormat>();

/** An instant's `Y-m-d` and `H:i` in a zone — {@link deviceClock}'s own reading, for a caller holding an instant rather than now. */
export function partsIn(zone: string, at: Date): { day: string; time: string } {
  try {
    let format = formats.get(zone);

    if (format === undefined) {
      format = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
      formats.set(zone, format);
    }

    const parts = format.formatToParts(at);

    const of = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
    const day = `${of('year')}-${of('month')}-${of('day')}`;

    if (!DAY_PATTERN.test(day)) {
      throw new Error('Intl answered a shape this cannot read.');
    }

    return { day, time: `${of('hour')}:${of('minute')}` };
  } catch {
    return {
      day: dayFrom(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000),
      time: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`,
    };
  }
}
