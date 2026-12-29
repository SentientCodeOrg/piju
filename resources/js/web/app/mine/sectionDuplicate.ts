/**
 * The write side of "Duplicate section" — the Tier B half of
 * `resources/js/ui/app/mine/MineSectionDuplicate.tsx`, and the port of
 * `list-sections.js:1852-1880`'s own `duplicatePayload()` plus the
 * `duplicateWhere()` it is built on (`:104-136`).
 *
 * ⚠️ THE BODY IS THE ENDPOINT'S, NOT THE DIALOG'S.
 * `App\Http\Requests\DuplicateSectionRequest` validates exactly six names —
 * `name`, `target_space_id`, `new_space_name`, `copy_tasks`, `details` and
 * `shift_to` — plus one `details.<key>` rule per entry of
 * `App\Services\SectionDuplicator::DETAILS`. An unvalidated key never reaches
 * `validated()` at all, so sending anything else is not an error, it is
 * silence; and a key the server reads and the client never sends is a copy
 * that quietly arrives without it. This module is the one place the
 * translation happens.
 *
 * ⚠️ ONE OF `target_space_id` / `new_space_name` CARRIES A VALUE, NEVER BOTH —
 * `duplicateWhere()`'s own rule. `SpaceSettingsController::duplicateSection()`
 * PREFERS the name when both arrive, so a stale picker value left beside a
 * typed name would quietly ignore the picker. (The request deliberately does
 * NOT refuse the pair — its own docblock: a "one or the other" rule pair would
 * turn a client that sends both into a 422 the reader cannot act on.)
 *
 * ⚠️ `'new'` IS NOT AN ID AND MUST NEVER BECOME ONE. `Number('new')` is `NaN`,
 * which `JSON.stringify` writes as `null`, which the endpoint reads as "no
 * target" — meaning THIS board. The copy would land back where it started with
 * the reader's new board never made.
 *
 * ⚠️ AND A VALUE THAT IS NO ID AT ALL IS `null`, NEVER `0`. `Number('')` is
 * `0`, which passes the `nullable|integer` rule and reaches
 * `findSpaceOr404(0)` as a 404 the reader cannot act on. `null` is the answer
 * the endpoint already understands.
 *
 * ⚠️ `shift_to` IS `null`, NOT `''`. The rule is `date_format:Y-m-d`, which an
 * empty string fails — and "keep the dates they have" is the ABSENCE of an
 * answer, not a badly formatted one.
 *
 * ⚠️ WHAT THIS MODULE DOES **NOT** DO: navigate, redraw or flash.
 * `list-sections.js:1930-1975` does all three off one answer — reload the list
 * when the copy landed on the board being read, follow a board that did not
 * exist a moment ago, otherwise say "Saved" — and every one of those is a
 * decision about a page this file does not own (the board is still Blade).
 * {@link duplicateSection} reports the three facts those branches are chosen
 * from and stops there, so the flip wires them without re-deriving them.
 */

import { t } from '../../t';
import { post } from '../../write';
import type {
  MineSectionDuplicateAnswers,
  MineSectionDuplicateDetailKey,
} from '@piju/ui/components/app/mine/MineSectionDuplicate';
import { MINE_SECTION_DUPLICATE_NEW } from '@piju/ui/components/app/mine/MineSectionDuplicate';

/** Exactly what `POST /sections/{section}/duplicate` reads, and nothing it ignores. */
export interface MineSectionDuplicateBody {
  name: string;
  target_space_id: number | null;
  new_space_name: string | null;
  copy_tasks: boolean;
  details: Record<MineSectionDuplicateDetailKey, boolean>;
  shift_to: string | null;
}

/**
 * Where the copy goes, as the endpoint wants it —
 * `list-sections.js:128-136`'s own `duplicateWhere()`, ported unchanged. Pure,
 * and exported for the same reason vanilla put it on
 * `window.TasksListSections`: it is the one rule both the payload and the
 * dialog's own "is this a new board" question are derived from, and two
 * spellings of it drift.
 */
export function mineDuplicateWhere(
  picked: string,
  newSpaceName: string
): { target_space_id: number | null; new_space_name: string | null } {
  if (picked === MINE_SECTION_DUPLICATE_NEW) {
    return { target_space_id: null, new_space_name: newSpaceName };
  }

  const id = Number(picked);

  return { target_space_id: id > 0 ? id : null, new_space_name: null };
}

/** The dialog's answers, in the endpoint's own words. */
export function mineSectionDuplicateBody(answers: MineSectionDuplicateAnswers): MineSectionDuplicateBody {
  const where = mineDuplicateWhere(answers.target, answers.newSpaceName);

  return {
    name: answers.name,
    target_space_id: where.target_space_id,
    new_space_name: where.new_space_name,
    copy_tasks: answers.copyTasks,
    details: answers.details,
    shift_to: answers.shiftTo === '' ? null : answers.shiftTo,
  };
}

/**
 * What the copy did, in the three facts `list-sections.js`'s own `.then()`
 * branches on.
 *
 * ⚠️ `landedHere` IS COMPARED AGAINST THE BOARD BEING READ, NOT AGAINST WHAT
 * WAS ASKED FOR. The server answers with the board the copy actually went to
 * (`SpaceSettingsController::duplicateSection()` reads it off the COPY, since
 * on the new-board path there was nothing to resolve when the request
 * arrived), and that is the only honest source: a section written to ANOTHER
 * board changes nothing on this page.
 *
 * ⚠️ `madeNewSpace` IS READ BEFORE THE REQUEST IS SENT, exactly as vanilla
 * reads it "before the request, because the dialog is reset by the time it
 * answers" — here the dialog may have unmounted instead, which comes to the
 * same thing.
 */
export type MineSectionDuplicateOutcome =
  | {
      ok: true;
      sectionId: number;
      /** The board the copy landed on, or `0` where the answer lost the field. */
      spaceId: number;
      /** The copy is on the page the reader is looking at, so the list must be redrawn. */
      landedHere: boolean;
      /** The reader asked for a board that did not exist — and it now does, with an id worth following. */
      madeNewSpace: boolean;
    }
  | { ok: false; error: string };

function numberFrom(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Post one copy.
 *
 * ⚠️ NO `X-Offline-Queue` HEADER — `list-sections.js` sends it on no call site
 * of its own, and `useMineSections.ts`'s own docblock already states that for
 * the five section endpoints beside this one.
 *
 * @param sectionId The section being copied.
 * @param spaceId The board being READ, for `landedHere`.
 */
export async function duplicateSection(
  sectionId: string | number,
  spaceId: number,
  answers: MineSectionDuplicateAnswers
): Promise<MineSectionDuplicateOutcome> {
  const body = mineSectionDuplicateBody(answers);
  const madeNewSpace = answers.target === MINE_SECTION_DUPLICATE_NEW;

  const result = await post(`/sections/${sectionId}/duplicate`, body as unknown as Record<string, unknown>);

  if (result.kind !== 'ok') {
    // `list-sections.js:1971` — the endpoint's own sentence where there is
    // one, and this feature's own fallback where there is not. NEVER the
    // generic save_failed: a refused copy has its own words.
    return { ok: false, error: (result.kind === 'refused' ? result.error : null) ?? t('duplicate_failed') };
  }

  const landedOn = numberFrom(result.body.space_id);

  return {
    ok: true,
    sectionId: numberFrom(result.body.section_id),
    spaceId: landedOn,
    landedHere: landedOn === spaceId,
    // ⚠️ AND ONLY WITH AN ID TO FOLLOW — `list-sections.js:1955-1962`.
    // `Number(undefined)` is `NaN` and a board path built from it matches no
    // route, so an answer that lost the field would land the reader on a 404
    // after a copy that actually worked.
    madeNewSpace: madeNewSpace && landedOn > 0,
  };
}
