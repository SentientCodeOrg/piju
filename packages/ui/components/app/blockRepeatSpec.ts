/**
 * What the block-repeat editor is, and the nine words it is drawn with — the
 * Tier A twin of `App\Services\BlockRepeatChrome::labels()` and of
 * `resources/js/app/block-repeat.js`'s own draft shape.
 * `resources/js/ui/app/richEditorSpec.ts` is this file's own template; read
 * its docblock first — this one states only where the reasoning differs.
 *
 * ⚠️ TYPES ONLY, AND THAT IS WHY THEY ARE ALLOWED TO BE TIER A.
 * `resources/js/web/chrome/blockRepeatStore.ts` is Tier B to its bones —
 * `window`, a single-slot pending-question store, a
 * `document.documentElement.lang` read for the weekday discs — and none of
 * that belongs here. What IS portable is the SHAPE of a label bundle and of
 * a draft; a native editor would be handed the same two shapes.
 *
 * ⚠️ AND IT IS HERE BECAUSE `BlockRepeatDialog.tsx` (Tier A) HAS TO NAME THE
 * PROP — `richEditorSpec.ts`'s own reason, restated: a Tier A file may not
 * import from `/web/`, so a shape both the Tier A view and the Tier B store
 * need to agree on cannot live beside the store. It lives here, and both
 * sides import it.
 *
 * ⚠️ NO LABEL IS EVER `t()`d. All nine words below are RESOLVED BY THE
 * SERVER and arrive as props — see `BlockRepeatChrome::labels()`'s own
 * docblock for which four of the nine are ROOT-ONLY and therefore
 * unreachable by `PijuT`, and why the other five take the prop anyway even
 * though a `js`-group copy of each also exists.
 */

/**
 * The nine words, resolved server-side by
 * `App\Services\BlockRepeatChrome::labels()`.
 *
 * ⚠️ ONE BUNDLE, NOT ONE PER SURFACE. The editor opens from three places — a
 * chip on the day agenda, a row on Home's "Today" card, a chip on the
 * planner's clock — and all three draw the identical nine words from the
 * one object a future unit's wiring sends.
 */
export interface BlockRepeatLabels {
  /** `app.repeat` — the frequency field's own label. */
  repeat: string;
  /** `app.repeat_daily` */
  repeatDaily: string;
  /** `app.repeat_weekly` */
  repeatWeekly: string;
  /** `app.repeat_monthly` */
  repeatMonthly: string;
  /** `app.repeat_yearly` */
  repeatYearly: string;
  /** `app.repeat_every` — ROOT-ONLY; unreachable by `PijuT`. The interval field's own label. */
  repeatEvery: string;
  /** `app.repeat_on_days` — ROOT-ONLY; unreachable by `PijuT`. The weekday group's own name. */
  repeatOnDays: string;
  /** `app.repeat_ends_on` — ROOT-ONLY; unreachable by `PijuT`. The date field's own label. */
  repeatEndsOn: string;
  /**
   * `app.repeat_ends_never` — ROOT-ONLY; unreachable by `PijuT`. The date
   * field's "never" hint: an empty date is how "never" is said, and a date
   * control has no way of showing that, so this word is drawn as the field's
   * TOOLTIP. Never as its placeholder — no browser paints one on a date
   * input — and never as its accessible name, which is `repeatEndsOn`. See
   * `BlockRepeatDialog.tsx`'s own `endsOnPicker` docblock for which tier
   * hangs it on the control, and why that is not the one that owns the rest
   * of the field.
   */
  repeatEndsNever: string;
}

/**
 * `RecurrenceRule::FREQUENCIES`, in its order — the server's own vocabulary,
 * leading with daily and weekly because those are the two a plan against the
 * clock is actually made of. The runtime list itself is
 * `blockRepeatStore.ts`'s `FREQUENCIES` (a Tier B export, so a Tier A file
 * cannot hold it as a value) — this is only its type.
 */
export type BlockRepeatFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

/**
 * The draft one open window edits — `block-repeat.js`'s own `draftFrom()`
 * return shape, field for field.
 *
 * ⚠️ `ends_on`, NEVER `endsOn`. It travels unchanged into `payloadOf()`'s
 * output, which is posted to `/repeat` and `/update` with these same four
 * keys — a camelCased field here would be a translation step neither
 * endpoint performs.
 */
export interface BlockRepeatDraft {
  frequency: BlockRepeatFrequency;
  /** Clamped to `1..MAX_INTERVAL` — see `blockRepeatStore.ts`'s `draftFrom()`. */
  interval: number;
  /** A CSV of ISO weekday numbers (`1`-`7`), never an array — see `weekdaysToggle()`. Always `''` off weekly. */
  weekdays: string;
  /** `Y-m-d`, or `''` for "never". */
  ends_on: string;
}

/**
 * What `payloadOf()` posts — the same four keys `BlockRepeatDraft` carries,
 * always all four (an absent `ends_on` would be ambiguous between "leave it"
 * and "clear it" on the whole-rule `/update` write).
 */
export interface BlockRepeatPayload {
  frequency: string;
  interval: number;
  weekdays: string;
  ends_on: string;
}
