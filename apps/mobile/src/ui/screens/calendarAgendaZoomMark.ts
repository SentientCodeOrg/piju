/**
 * Where the phone's agenda pinch-zoom remembers its own hour height —
 * per device, never synced, exactly `marks`' own contract (`packages/core/store/schema.ts`'s
 * own `V17`: "a table rather than a column on `identity`, because the next
 * screen that wants one should not be a migration").
 *
 * ⚠️ REUSES `marks` RATHER THAN ADDING A TABLE. `readMark`/`writeMark`
 * (`packages/core/store/store.ts`) already give this device a durable,
 * portable, no-migration-needed `name -> text` slot; `at` is a generic string
 * column despite its name (built for "seen up to here" timestamps), and a
 * stringified pixel height fits it exactly as well. A dedicated
 * `calendar_prefs` table would answer the same question with a schema bump
 * this feature does not need.
 *
 * ⚠️ NO NATIVE MODULE HERE — `platform.ts`'s own rule ("the only file under
 * `src/ui/` that names a native module"). This takes a `Db` the caller
 * already holds (`useApp().db`), so it runs on plain Node exactly like every
 * other store helper.
 */

import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';

/**
 * The pinch-zoom ladder's two ends, in pixels — the default is 48 (the
 * Calendar's own long-standing `hourHeightPx`). `MIN` (32px, 2/3 of the
 * default) is where an hour is still tall enough to read a title against;
 * `MAX` (96px, 2x) matches the web's own top zoom rung in the same
 * neighbourhood (`useMineAgendaZoom.ts`'s own ladder tops out at 1.8x of a
 * 96px desktop hour). Both are a judgement call, not a measured constraint —
 * ponytail: revisit if a reader ever asks for more room at either end.
 */
export const AGENDA_HOUR_HEIGHT_DEFAULT = 48;
export const AGENDA_HOUR_HEIGHT_MIN = 32;
export const AGENDA_HOUR_HEIGHT_MAX = 96;

export const CALENDAR_AGENDA_ZOOM_MARK = 'calendar_agenda_hour_height_px';

/** The stored hour height, or `null` if this device has never pinched the agenda (or the stored value is not a finite number). */
export async function readAgendaHourHeight(db: Db): Promise<number | null> {
  const raw = await readMark(db, CALENDAR_AGENDA_ZOOM_MARK);

  if (raw === null) return null;

  const value = Number(raw);

  return Number.isFinite(value) ? value : null;
}

export async function writeAgendaHourHeight(db: Db, hourHeightPx: number): Promise<void> {
  await writeMark(db, CALENDAR_AGENDA_ZOOM_MARK, String(Math.round(hourHeightPx)));
}
