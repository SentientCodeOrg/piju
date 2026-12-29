/**
 * PlanWeekHost — Tier B web container for the weekly bookend's two drawers:
 * "This week" (opening) and "Close the week" (closing).
 *
 * Ported from `resources/js/app/plan-week.js` — one file for both, the
 * vanilla module's own reason kept here too: they share the week on screen,
 * the shape of an intention, and the one endpoint (`GET /plan/week/facts`)
 * that answers both; they are also never both the reader's subject at once.
 *
 * Owns:
 * - The open store (`planWeekStore.ts`) — `openPlanWeekOpen(day)` and
 *   `openPlanWeekClose(day, monday?)` are the doors the page's own head
 *   (batch 13c2) calls; `monday` is "Close last week"'s own override.
 * - `GET /plan/week/facts`, asked on every open, never cached.
 * - `POST /plan/week/intentions` (save the five boxes whole),
 *   `POST /plan/week/intentions/held` (tick/untick one), `POST /plan/week/close`
 *   (close, or land a corrected note). Every call through
 *   `resources/js/web/write.ts`'s `post()`/`read()`, never a bare `fetch()`.
 * - The confetti on a first close — the guarded dynamic import, exactly as
 *   `web/screens/App/Focus.tsx` does it.
 *
 * ⚠️ `WEEK_KEY` (`'app.plan.week'`, `resources/js/app/planner.js:75`) IS NOT
 * HERE. It is the fold of the day-pill STRIP in the page head, batch 13e's —
 * this modal neither reads nor writes it.
 *
 * ⚠️ REORDERING IS LOCAL UNTIL Save IS PRESSED, exactly as the vanilla
 * boxes are: `handleMove` swaps two strings in this host's own array; the
 * endpoint replaces the whole list and takes the index, so nothing is saved
 * until `POST /plan/week/intentions` fires.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  PlanWeekCloseModal,
  type PlanWeekCloseIntentionVM,
  type PlanWeekCloseLabels,
} from '@piju/ui/components/app/plan/PlanWeekCloseModal';
import type { PlanCloseRowVM, PlanCloseVerb } from '@piju/ui/components/app/plan/PlanCloseRow';
import type { PlanCloseRow } from '@piju/ui/components/app/plan/PlanCloseFacts';
import { PlanWeekOpenModal, type PlanWeekOpenLabels } from '@piju/ui/components/app/plan/PlanWeekOpenModal';
import { factsFrom, streakKey, type PlanWeekFacts, type PlanWeekWireBody } from '@piju/ui/components/app/plan/PlanWeekFacts';
import { cheer, loadCheer } from '../../cheer/load';
import { OVERLAY_ATTR, releaseInert, sweepInert } from '../../chrome/overlayInert';
import { flash } from '../../seams';
import { t } from '../../t';
import { post, read } from '../../write';
import { closePlanWeek, readPlanWeekOpen, usePlanWeekOpen } from './usePlanWeekOpen';

interface IntentionsResponse {
  intentions?: Array<{ position?: number; title?: string; held?: boolean }>;
}

interface HeldResponse {
  intention?: { held?: boolean };
}

interface CloseResponse {
  closed_said?: string;
  streak?: number;
}

const reviewKey = (taskId: number, tenantId: number | null): string => `${tenantId ?? ''}:${taskId}`;

/** One press of Tomorrow is one retry-safe booking: the server looks the token up. */
function newToken(): string {
  return typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function'
    ? window.crypto.randomUUID()
    : 'plan-week-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 12);
}

/**
 * ⚠️ MEDIUM — `max` IS THE CALLER'S `openWords.label.length`, NEVER A
 * LITERAL HERE. `PlannerController::numbered()` builds `label` (and
 * `moveUp`/`moveDown`) by iterating `TaskWeekCloseService::MAX_INTENTIONS`
 * server-side, so the array this file already receives as a required prop
 * IS the count — a second, local guess of "5" is exactly the trap
 * `PlannerController::numbered()`'s own docblock warns against.
 */
function boxesFromLines(lines: PlanWeekFacts['lines'], max: number): string[] {
  const values: string[] = [];

  for (let n = 1; n <= max; n += 1) {
    const found = lines.find((line) => line.position === n);

    values.push(found ? found.title : '');
  }

  return values;
}

/**
 * The opening drawer's own fixed chrome — none of it reachable through
 * `t()` (see `PlanCloseHost.tsx`'s own note on the same rule, repeated here
 * for the week). `label`/`moveUp`/`moveDown` each carry a `:n` — the
 * controller pre-renders the five finished sentences (`__('app.week_open_label',
 * ['n' => $n])` for `$n` 1..5) rather than sending a template this file
 * would have no `__()` to fill in.
 */
export interface PlanWeekOpenWords {
  title: string;
  lead: string;
  /** Five finished sentences, index 0 for line 1. */
  label: readonly string[];
  /** Five finished sentences, index 0 for line 1. */
  moveUp: readonly string[];
  /** Five finished sentences, index 0 for line 1. */
  moveDown: readonly string[];
  placeholder: string;
  /** `__('Save')` — Laravel's own literal-string translation. */
  save: string;
}

/** The closing drawer's own fixed chrome — same rule, same reason. */
export interface PlanWeekCloseWords {
  title: string;
  lead: string;
  intentionsTitle: string;
  daysTitle: string;
  noteLabel: string;
  notePlaceholder: string;
  confirm: string;
  empty: string;
}

export interface PlanWeekHostProps {
  openWords: PlanWeekOpenWords;
  closeWords: PlanWeekCloseWords;
  /** `TaskWeekCloseService::TITLE_MAX`, off the wire — never a literal. */
  titleMax: number;
  /** `TaskWeekCloseService::NOTE_MAX`, off the wire — never a literal. */
  noteMax: number;
  /**
   * Called after every confirmed save of the opening drawer, an all-blank one
   * included, so the page can re-ask for what the week line and Home's rows say.
   * The nudge event below still follows what was saved; this follows that it was.
   */
  onSaved?: () => void;
}

export function PlanWeekHost(props: PlanWeekHostProps): React.ReactElement | null {
  const openState = usePlanWeekOpen();
  const isOpen = openState.open;

  // ⚠️ MEDIUM — `openWords.label` IS THE COUNT, NEVER A LOCAL LITERAL. See
  // `boxesFromLines`'s own docblock above.
  const maxIntentions = props.openWords.label.length;

  const [mounted, setMounted] = useState(false);
  const [facts, setFacts] = useState<PlanWeekFacts | null>(null);
  const [lineValues, setLineValues] = useState<string[]>(() => new Array(maxIntentions).fill(''));
  const [noteValue, setNoteValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [heldBusy, setHeldBusy] = useState<Record<number, boolean>>({});
  const [heldRefusal, setHeldRefusal] = useState<Record<number, string>>({});
  // The review step's rows, by `tenant:task` — the day close's own three maps.
  const [reviewBusy, setReviewBusy] = useState<Record<string, boolean>>({});
  const [reviewSettled, setReviewSettled] = useState<Record<string, string>>({});
  const [reviewRefusal, setReviewRefusal] = useState<Record<string, string>>({});
  // ⚠️ A1 — A MOVE-GENERATION COUNTER, NEVER THE LIVE TEXT. See
  // `PlanWeekOpenModal.tsx`'s own `fieldVersion` docblock: only `handleMove`
  // below advances this, so a line `Field` keyed on it (together with
  // `factsReady`) remounts on a swap but never on a keystroke.
  const [fieldVersion, setFieldVersion] = useState(0);
  // ⚠️ MEDIUM — "FOCUS FOLLOWS THE SENTENCE" 's OWN POLITE ANNOUNCEMENT
  // (`plan-week-open.blade.php:149`, key `week_open_moved`) — '' until a
  // move has actually happened this open.
  const [movedSaid, setMovedSaid] = useState('');

  const backdropRef = useRef<HTMLDivElement>(null);

  const which = openState.open ? openState.which : null;
  const queryMonday = useMemo(() => {
    if (!openState.open) return null;

    return openState.which === 'close' && openState.monday ? openState.monday : openState.day;
  }, [openState]);

  // The confetti's guarded dynamic import — `Focus.tsx`'s own pattern,
  // `PlanCloseHost.tsx`'s own copy repeated here for the week's own close,
  // `.catch(() => {})` and all: see that file for why the guard now lives
  // inside `loadCheer()` and why the rejection is swallowed here.
  useEffect(() => {
    void loadCheer().catch(() => {});
  }, []);

  useEffect(() => {
    if (isOpen) setMounted(true);
    else setMounted(false);
  }, [isOpen]);

  // ⚠️ MEDIUM — ESCAPE CLOSES EITHER DRAWER. See `PlanCloseHost.tsx`'s own
  // copy of this effect, the same reasoning repeated here for the week.
  useEffect(() => {
    if (!isOpen) return;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.stopPropagation();
        handleClose();
      }
    }

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // ⚠️ MEDIUM — SCROLL LOCK AND `inert`. See `PlanCloseHost.tsx`'s own copy.
  useEffect(() => {
    if (!mounted) return;

    const originalOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    const elementsToRestore = sweepInert(backdropRef.current);

    return () => {
      document.body.style.overflow = originalOverflow;
      releaseInert(elementsToRestore);
    };
  }, [mounted]);

  function loadFacts(monday: string): void {
    read(`/plan/week/facts?monday=${encodeURIComponent(monday)}`).then((answer) => {
      // A stale answer — the window closed, or the reader stepped to another
      // day while this was on the wire — is dropped: `plan-week.js`'s own
      // `ask()` compares against the CANVAS, not the payload; this compares
      // against the store's own live query, which is this host's equivalent.
      const now = readPlanWeekOpen();
      const nowMonday = now.open ? (now.which === 'close' && now.monday ? now.monday : now.day) : null;

      if (nowMonday !== monday) return;

      if (answer.kind !== 'ok') {
        // ⚠️ MEDIUM — `answer.error`, NOT `body.error` READ BY HAND. `read()`
        // already walks `write.ts`'s own `error` → first of `errors` →
        // `message` ladder into `answer.error`; reading `body.error` directly
        // (this function's own old shape) skips that fallback and this file's
        // other three handlers (`handleSaveOpen`, `handleToggleHeld`,
        // `handleGoClose`) already use `answer.error`.
        flash((answer.kind === 'refused' ? answer.error : null) ?? t('week_close_failed'), 'danger');

        return;
      }

      const read_ = factsFrom(answer.body as PlanWeekWireBody);

      if (read_ === null) return;

      setFacts(read_);
      setLineValues(boxesFromLines(read_.lines, maxIntentions));
      setNoteValue(read_.note);
      setHeldBusy({});
      setHeldRefusal({});
      setReviewBusy({});
      setReviewSettled({});
      setReviewRefusal({});
      setMovedSaid('');
    });
  }

  useEffect(() => {
    if (!isOpen || queryMonday === null) return;

    setFacts(null);
    loadFacts(queryMonday);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, queryMonday]);

  function handleClose(): void {
    closePlanWeek();
  }

  function handleChangeLine(index: number, next: string): void {
    setLineValues((prev) => {
      const copy = [...prev];

      copy[index] = next;

      return copy;
    });
  }

  function handleMove(index: number, direction: 'up' | 'down'): void {
    const to = index + (direction === 'up' ? -1 : 1);

    if (to < 0 || to >= maxIntentions) return;

    setLineValues((prev) => {
      const copy = [...prev];
      const carried = copy[index];

      copy[index] = copy[to];
      copy[to] = carried;

      return copy;
    });

    // ⚠️ A1 — ONLY A MOVE ADVANCES THIS. See `PlanWeekOpenModal.tsx`'s own
    // `fieldVersion` docblock.
    setFieldVersion((v) => v + 1);

    const targetN = to + 1;

    setMovedSaid(t('week_open_moved', { n: String(targetN) }));

    // ⚠️ MEDIUM — "FOCUS FOLLOWS THE SENTENCE", `plan-week.js:552-608`'s own
    // rule, ported: land on the SAME-direction move button at the row the
    // words just landed on, or on the field itself when that button is now
    // disabled (the row moved to an end). A `requestAnimationFrame` waits
    // for the remount the `fieldVersion` bump above just forced — the DOM
    // node under this testID is a NEW one, not the one under the pointer
    // when this ran.
    requestAnimationFrame(() => {
      const root = backdropRef.current;

      if (!root) return;

      const landed = root.querySelector<HTMLButtonElement>(`[data-testid="plan-week-open-line-${targetN}-${direction}"]`);

      if (landed && !landed.disabled) {
        landed.focus();

        return;
      }

      const field = root.querySelector<HTMLElement>(`[data-testid="plan-week-open-line-${targetN}"]`);

      field?.focus();
    });
  }

  function handleSaveOpen(): void {
    if (busy || facts === null) return;

    setBusy(true);

    post('/plan/week/intentions', { monday: facts.monday, titles: lineValues })
      .then((answer) => {
        setBusy(false);

        if (answer.kind !== 'ok') {
          flash(answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed'), 'danger');

          return;
        }

        const body = answer.body as IntentionsResponse;

        // ⚠️ THE NUDGE DOT ON THE HEAD'S OWN BUTTON IS NOT THIS HOST'S TO
        // CLEAR, SO IT IS ANNOUNCED RATHER THAN REACHED FOR. `plan-week.js`'s
        // `clearOpenNudge()` (`:496-510`) removes `.is-nudged` from
        // `#tasks-plan-openweek-open` and hides the visually-hidden sentence
        // beside it — a class and a sentence on a button this host does not
        // own. `PlanHeadHost.tsx:244` listens for this event and clears its
        // own `bookend.openNudge` with no round trip.
        //
        // ⚠️ ONLY ON A CONFIRMED WRITE. It is below the `answer.kind !== 'ok'`
        // return above, so a refused save leaves the dot exactly where it was —
        // the vanilla's own order, and the half that matters: a dot cleared
        // over a write the server rejected tells the reader the week has
        // intentions when it has not.
        //
        // ⚠️ AND THE LISTENER EXISTED BEFORE THIS LINE DID. The head shipped
        // with the `addEventListener` and nothing in the product dispatched
        // it — a seam correct on both sides that never fired, which passes
        // every test written against either half alone. Two tests in
        // `PlanHeadHost.test.tsx` dispatched it by hand and went green.
        //
        // ⚠️ A3 — GATED ON WHAT WAS SAVED, NOT WHAT WAS PRESSED.
        // `plan-week.js:647-649`'s own guard, verbatim reason: "AND IT
        // FOLLOWS WHAT WAS SAVED, NOT WHAT WAS PRESSED. An all-blank save is
        // how the reader takes their week back." Dispatching unconditionally
        // cleared the head's "week not planned" nudge even when every box
        // came back empty, wrongly and for the rest of the session (the
        // head's own listener sets its override one-way).
        if (Array.isArray(body.intentions) && body.intentions.length > 0) {
          document.dispatchEvent(new CustomEvent('tasks:plan-week-intentions-saved'));
        }

        flash(t('week_open_saved'), 'success');
        closePlanWeek();
        props.onSaved?.();
      })
      .catch(() => {
        setBusy(false);
        flash(t('save_failed'), 'danger');
      });
  }

  function handleToggleHeld(position: number, held: boolean): void {
    if (facts === null) return;

    setHeldBusy((prev) => ({ ...prev, [position]: true }));
    setHeldRefusal((prev) => {
      const next = { ...prev };

      delete next[position];

      return next;
    });

    post('/plan/week/intentions/held', { monday: facts.monday, position, held })
      .then((answer) => {
        setHeldBusy((prev) => ({ ...prev, [position]: false }));

        if (answer.kind !== 'ok') {
          setHeldRefusal((prev) => ({
            ...prev,
            [position]: answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed'),
          }));

          return;
        }

        const body = answer.body as HeldResponse;
        const landed = body.intention?.held === true;

        setFacts((prev) =>
          prev === null
            ? prev
            : { ...prev, lines: prev.lines.map((line) => (line.position === position ? { ...line, held: landed } : line)) },
        );
      })
      .catch(() => {
        setHeldBusy((prev) => ({ ...prev, [position]: false }));
        setHeldRefusal((prev) => ({ ...prev, [position]: t('save_failed') }));
      });
  }

  /**
   * The review step's verbs — the day close's three and the two new ones.
   * Snooze and Someday are the reader's own flags (`task.flags`' web twin),
   * and Someday parks the task and keeps its date.
   */
  function handleReviewVerb(taskId: number, verb: PlanCloseVerb, tenantId?: number | null): void {
    const review = facts?.review;
    const key = reviewKey(taskId, tenantId ?? null);

    if (!review) return;

    setReviewRefusal((prev) => {
      const next = { ...prev };

      delete next[key];

      return next;
    });

    if (verb === 'letgo') {
      setReviewSettled((prev) => ({ ...prev, [key]: t('day_close_said_letgo') }));

      return;
    }

    setReviewBusy((prev) => ({ ...prev, [key]: true }));

    const sentence = (answer: { kind: string; error?: string | null }, said: string): string => {
      if (answer.kind !== 'ok') throw new Error((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'));

      return said;
    };

    const flight: Promise<string> =
      verb === 'done'
        ? post(`/items/${taskId}/complete`, {}).then((answer) => sentence(answer, t('day_close_said_done')))
        : verb === 'tomorrow'
          ? post('/plan/close/tomorrow', { task_id: taskId, client_token: newToken() }).then((answer) => {
              const when = answer.kind === 'ok' ? (answer.body as { said?: string }).said : undefined;

              return sentence(answer, t('day_close_said_tomorrow', { when: typeof when === 'string' ? when : '' }));
            })
          : verb === 'snooze'
            ? post(`/mine/items/${taskId}/flags`, { snoozed_until: review.snoozeUntil }).then((answer) => sentence(answer, review.snoozeSaid))
            : post(`/mine/items/${taskId}/flags`, { parked: true }).then((answer) => sentence(answer, review.somedayLabel));

    flight
      .then((said) => {
        setReviewBusy((prev) => ({ ...prev, [key]: false }));
        setReviewSettled((prev) => ({ ...prev, [key]: said }));
      })
      .catch((error: unknown) => {
        setReviewBusy((prev) => ({ ...prev, [key]: false }));
        setReviewRefusal((prev) => ({ ...prev, [key]: error instanceof Error ? error.message : t('save_failed') }));
      });
  }

  function handleGoClose(): void {
    if (busy || facts === null) return;

    const wasClosed = facts.closed;

    setBusy(true);

    post('/plan/week/close', { monday: facts.monday, note: noteValue })
      .then((answer) => {
        setBusy(false);

        if (answer.kind !== 'ok') {
          flash(answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed'), 'danger');

          return;
        }

        const body = answer.body as CloseResponse;

        setFacts((prev) =>
          prev === null
            ? prev
            : {
                ...prev,
                closed: true,
                closedSaid: typeof body.closed_said === 'string' ? body.closed_said : '',
                streak: Math.max(0, Math.round(Number(body.streak)) || 0),
              },
        );

        if (!wasClosed) {
          const goEl = document.querySelector('[data-testid="plan-week-close-go"]');

          if (goEl) cheer()?.done(goEl);
        }
      })
      .catch(() => {
        setBusy(false);
        flash(t('save_failed'), 'danger');
      });
  }

  if (!mounted || openState.open !== true) return null;

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  let dialog: React.ReactNode = null;

  if (which === 'open') {
    const words = props.openWords;
    const openLabels: PlanWeekOpenLabels = {
      title: words.title,
      lead: words.lead,
      placeholder: words.placeholder,
      // ⚠️ INDEXED, NOT TEMPLATED — `words.label`/`moveUp`/`moveDown` are
      // five ALREADY-FINISHED sentences apiece (`PlanWeekOpenWords`'s own
      // docblock): this file has no `__()` to fill a `:n` placeholder with.
      lineLabel: (n) => words.label[n - 1] ?? '',
      moveUp: (n) => words.moveUp[n - 1] ?? '',
      moveDown: (n) => words.moveDown[n - 1] ?? '',
      save: words.save,
      close: t('close'),
    };

    dialog = (
      <PlanWeekOpenModal
      titleMax={props.titleMax}
        values={lineValues}
        busy={busy}
        factsReady={facts !== null}
        fieldVersion={fieldVersion}
        movedSaid={movedSaid}
        labels={openLabels}
        onChangeLine={handleChangeLine}
        onMove={handleMove}
        onClose={handleClose}
        onSave={handleSaveOpen}
        icon={icon}
        testID="plan-week-open"
      />
    );
  } else if (which === 'close') {
    const words = props.closeWords;
    const closeLabels: PlanWeekCloseLabels = {
      title: words.title,
      lead: words.lead,
      intentionsTitle: words.intentionsTitle,
      daysTitle: words.daysTitle,
      empty: words.empty,
      noteLabel: words.noteLabel,
      notePlaceholder: words.notePlaceholder,
      dismiss: t('close'),
      held: t('week_close_held'),
      dayClosed: t('week_close_day_closed'),
      close: t('close'),
    };

    const intentions: PlanWeekCloseIntentionVM[] = (facts?.lines ?? []).map((line) => ({
      position: line.position,
      title: line.title,
      held: line.held,
      refusal: heldRefusal[line.position] ?? null,
      busy: heldBusy[line.position] === true,
    }));

    const review = facts?.review ?? null;
    const reviewVM = (row: PlanCloseRow): PlanCloseRowVM => {
      const key = reviewKey(row.taskId, row.tenantId);
      const verbs: PlanCloseVerb[] = [
        ...(review?.canComplete ? (['done'] as const) : []),
        ...(row.tomorrowOpen ? (['tomorrow'] as const) : []),
        'snooze', 'someday', 'letgo',
      ];

      return {
        taskId: row.taskId, tenantId: row.tenantId, title: row.title, url: row.url, said: row.said, verbs,
        settled: reviewSettled[key] ?? null, refusal: reviewRefusal[key] ?? null, busy: reviewBusy[key] === true,
      };
    };

    // `week_close_save` is already in the `js` group; `confirm` is the page prop.
    const goLabel = facts?.closed ? t('week_close_save') : props.closeWords.confirm;

    dialog = (
      <PlanWeekCloseModal
      noteMax={props.noteMax}
        streakText={facts ? t(streakKey(facts.streak), { count: facts.streak }) : ''}
        stateText={facts?.closedSaid ?? ''}
        totalsText={facts ? facts.totals.join(' · ') : ''}
        goalText={facts?.goal ?? ''}
        intentions={intentions}
        days={facts?.days ?? []}
        review={review ? {
          sections: [
            { key: 'overdue', title: t('week_review_overdue'), rows: review.overdue.map(reviewVM) },
            { key: 'returning', title: t('week_review_returning'), rows: review.returning.map(reviewVM) },
            { key: 'stale', title: t('week_review_stale'), rows: review.stale.map(reviewVM) },
          ].filter((section) => section.rows.length > 0),
          footnote: review.somedaySaid,
          verbLabels: {
            done: t('day_close_verb_done'), tomorrow: t('day_close_verb_tomorrow'), letgo: t('day_close_verb_letgo'),
            snooze: t('week_review_snooze_week'), someday: review.somedayLabel,
          },
          onVerb: handleReviewVerb,
        } : null}
        empty={facts?.empty ?? false}
        noteValue={noteValue}
        factsReady={facts !== null}
        goLabel={goLabel}
        busy={busy}
        labels={closeLabels}
        onChangeNote={setNoteValue}
        onToggleHeld={handleToggleHeld}
        onClose={handleClose}
        onGo={handleGoClose}
        icon={icon}
        testID="plan-week-close"
      />
    );
  }

  if (dialog === null) return null;

  return createPortal(
    <div
      ref={backdropRef}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
      onClick={(event) => {
        if (event.target === backdropRef.current) handleClose();
      }}
      data-testid="plan-week-backdrop"
      // See `settings/Host.tsx` on why the mark is a fence and not only an
      // `inert` exemption.
      {...{ [OVERLAY_ATTR]: '' }}
    >
      {dialog}
    </div>,
    document.body,
  );
}
