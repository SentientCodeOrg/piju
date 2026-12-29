/**
 * PlanAtHost — Tier B web container for "Plan at a time…", the planner's
 * keyboard way to set time aside on the day the clock is drawing.
 *
 * Ported from `resources/js/app/plan-at.js` — see that file's own docblock
 * for why the window exists (the other three ways to plan all need a
 * pointer) and why it opens pre-answered from `/plan/slot`.
 *
 * Owns:
 * - The open store (`planAtStore.ts`) — `openPlanAt(request)` is the door a
 *   backlog row's "Plan at a time…" menu item calls, handing over the task
 *   id, title, day, day label and `wantedMinutes` explicitly (see that
 *   file's own docblock on why there is no DOM row here to read them off).
 * - The `/plan/slot` suggestion, asked once per open.
 * - The two fields' local state and their validation
 *   (`../../ui/app/plan/PlanAtFields.ts`'s pure `readFields`).
 * - The write: `POST /blocks`, the SAME endpoint `window.TasksPlanner.book()`
 *   ultimately calls (`planner.js:1538`'s `create()`) — never that seam
 *   itself, which is bound to a DOM backlog row this host does not have.
 *   Every call through `resources/js/web/write.ts`'s `post()`/`read()`,
 *   never a bare `fetch()`.
 *
 * ⚠️ WHAT THIS HOST DOES **NOT** DRAW. The vanilla `create()` also places a
 * chip on the clock, moves the backlog row's own counters and refreshes the
 * head's capacity line — all DOM owned by sibling batches (13c's clock, 13b's
 * backlog, 13c2's head). This host cannot reach any of that, so on a
 * successful book it closes the window and dispatches a plain DOM
 * `CustomEvent('tasks:block-created', { detail: { taskId, blockId, day,
 * start, minutes } })`, the same cross-container pattern
 * `PlanWithAiHost.tsx` already uses for `tasks:task-created`. Whichever
 * component owns the clock/backlog listens for it to refresh itself; see
 * this batch's own report for the exact detail shape.
 *
 * ⚠️ `words` IS A REQUIRED PROP, NEVER `t()`. `plan_at_go` (and "Cancel")
 * cannot change before the server speaks again — AGENTS.md's own rule for a
 * screen's fixed chrome — and neither lives in the `js` lang group `t()`
 * reads; `PlannerController::show()` builds them with `__()`, the same call
 * the Blade partial makes today, and the page (`Plan.tsx`, composed after
 * every batch on this page lands) hands them down. See this batch's own
 * report for the exact shape asked of the controller.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { PlanAtModal, type PlanAtLabels } from '@piju/ui/components/app/plan/PlanAtModal';
import { clockOf, readFields } from '@piju/ui/components/app/plan/PlanAtFields';
import { flash } from '../../seams';
import { t } from '../../t';
import { read } from '../../write';
import { bookBlock } from './planBook';
import { closePlanAt, openPlanAt, readPlanAtOpen, usePlanAtOpen } from './usePlanAtOpen';

/**
 * ⚠️ DECLARED HERE, PROVIDED ELSEWHERE, AND THE SHAPE IS `web/menu/row.ts`'s
 * RATHER THAN THIS FILE'S. Nothing in THIS file assigns `window.TasksPlanAt`
 * — see the note in the component about why the write was removed — and
 * nothing else in the product does either any more: `plan-at.js`, which used
 * to write it, was deleted with the rest of `app-plan.js` at this page's flip
 * (`1bffc8a2`). `web/menu/row.ts` is the one thing that READS it,
 * and `web/app/plan/usePlanRowMenuSeams.ts` is now the one thing that writes
 * it, with the row-Element signature that caller has always used.
 *
 * The type stays written the way the CALLER uses it, which is what made the
 * old write's mismatch visible rather than typed into agreement with a
 * function that never matched it. The test beside this file still asserts
 * that THIS host writes nothing; the bridge's own test asserts the shape.
 */
declare global {
  interface Window {
    TasksPlanAt?: {
      open?: (row: Element) => void;
      close?: () => void;
    };
  }
}

interface SlotResponse {
  success?: boolean;
  day?: string;
  start?: number;
  minutes?: number;
  error?: string;
}

/** `?workspace=` off the address bar — see `planCloseStore.ts`'s own note on why this is read at call time and not off a shared module (13e's "two copies" sweep item; this is one of them). */
function workspaceQuery(): string {
  const workspace = new URLSearchParams(window.location.search).get('workspace');

  return workspace ? `&workspace=${encodeURIComponent(workspace)}` : '';
}

/**
 * The window's own fixed chrome — `app.plan_at_go` and "Cancel", neither
 * reachable through `t()` (see this file's own top docblock). Built by
 * `PlannerController::show()` with `__()` and handed down by `Plan.tsx`.
 */
export interface PlanAtWords {
  /** `app.plan_at_go`. */
  go: string;
  /** `__('Cancel')` — Laravel's own literal-string translation, which `t()` has no door to either. */
  cancel: string;
}

export interface PlanAtHostProps {
  words: PlanAtWords;
}

export function PlanAtHost(props: PlanAtHostProps): React.ReactElement | null {
  const openState = usePlanAtOpen();
  const isOpen = openState.open;

  const [mounted, setMounted] = useState(false);
  const [startValue, setStartValue] = useState('');
  const [minutesValue, setMinutesValue] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  // ⚠️ A1 — FALSE UNTIL `/plan/slot` HAS ANSWERED (either way) FOR THIS
  // OPEN. `PlanAtModal.tsx`'s two `Field`s key off this, never off their
  // own value — see that file's own docblock on `settled`.
  const [settled, setSettled] = useState(false);

  const backdropRef = useRef<HTMLDivElement>(null);

  // ⚠️ THIS HOST DELIBERATELY WRITES NO `window.TasksPlanAt`, AND THE ROW IT
  // COSTS IS THE POINT. It used to: an effect assigned
  // `window.TasksPlanAt.open = openPlanAt`, copying `PlanWithAiHost.tsx`'s
  // own effect as a precedent. Two things were wrong with it.
  //
  // ⚠️ FIRST, THE RULE. `web/seams.ts`'s opening line is "READ, NEVER WRITE":
  // a global written from a React effect fires on mount, on Strict Mode's
  // double mount, and again on every Inertia visit that remounts the tree,
  // while the vanilla module reading it was written for a document that loads
  // once.
  //
  // ⚠️ SECOND, AND WORSE, THE SIGNATURE NEVER MATCHED ITS ONLY CALLER.
  // `web/menu/row.ts` calls `window.TasksPlanAt.open(state.on)` and passes
  // the row ELEMENT — its own comment says why: "THE ROW ELEMENT,
  // NOT THE ID. The window needs the title to say what it is planning and the
  // row's remaining estimate to fill the length in with." `openPlanAt()` takes
  // a `PlanAtOpenRequest` object. So the menu's `at:` gate saw a
  // function, drew the "Plan at…" row, and the row opened a window with every
  // field `undefined`.
  //
  // Without a write here the gate would be false and the row simply not drawn,
  // which is `plan-at.js:26`'s own standing bargain — "a page that never
  // loaded plan-at.js gets a menu one row shorter rather than a row that
  // throws". A row that is absent is honest; a row that opens empty is not.
  //
  // ⚠️ AND THE ROW IS BACK, WRITTEN SOMEWHERE ELSE. The parity gap that
  // left behind is closed by `web/app/plan/usePlanRowMenuSeams.ts`, mounted by
  // `screens/App/Plan.tsx`, which publishes the seam with the row-Element
  // signature its caller has always used. It is not a host's job: the adapter
  // needs the day, the day in words and the estimate/planned maps, and none of
  // those are this window's to know — `ui/app/plan/PlanBacklogRow.tsx` stamps
  // `data-plan-task` and nothing else, so the facts come off the PAGE's props
  // rather than off the row's DOM. React callers still reach this window by
  // importing `openPlanAt`, never through `window`.

  useEffect(() => {
    if (isOpen) setMounted(true);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen || !mounted) return;

    setMounted(false);
  }, [isOpen, mounted]);

  // Reset, and ask `/plan/slot` for a first suggestion — `suggest()`'s own
  // rule: a wanted-minutes floor of `MIN_MINUTES` when the row states none.
  useEffect(() => {
    if (!isOpen || openState.open !== true) return;

    const { day, wantedMinutes, taskId } = openState;

    setStartValue('');
    setMinutesValue(String(wantedMinutes > 0 ? wantedMinutes : 5));
    setSaid(t('plan_at_looking'));
    setBusy(false);
    setSettled(false);

    let active = true;

    read(`/plan/slot?day=${encodeURIComponent(day)}${workspaceQuery()}&minutes=${encodeURIComponent(String(wantedMinutes || 5))}`)
      .then((answer) => {
        if (!active) return;

        // An answer about another day, or one landing after the window was
        // shut, is dropped — `plan-at.js`'s own rule for the same endpoint.
        if (!isPlanAtStillOpen(taskId, day)) return;

        const body = (answer.kind === 'ok' ? answer.body : {}) as SlotResponse;

        if (answer.kind !== 'ok' || body.day !== day) {
          setSaid((body.error as string | undefined) ?? t('plan_at_no_gap'));
          setSettled(true);

          return;
        }

        if (typeof body.start === 'number') setStartValue(clockOf(body.start));
        if (typeof body.minutes === 'number') setMinutesValue(String(body.minutes));

        setSaid(t('plan_at_found'));
        setSettled(true);
      })
      .catch(() => {
        if (active) {
          setSaid(t('plan_at_lead'));
          setSettled(true);
        }
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, openState.open === true ? openState.taskId : null, openState.open === true ? openState.day : null]);

  // ⚠️ THE STORE'S OWN GETTER, NOT THE HOOK'S SNAPSHOT. `usePlanAtOpen()`
  // renders a value taken when this effect was scheduled; a `.then()`
  // running later needs to ask what is true NOW — the window may have been
  // closed, or reopened for a different row, while the fetch was in flight.
  function isPlanAtStillOpen(taskId: number, day: string): boolean {
    const now = readPlanAtOpen();

    return now.open && now.taskId === taskId && now.day === day;
  }

  function refusalFor(error: 'time' | 'step' | 'length' | 'midnight'): string {
    if (error === 'step') return t('ai_plan_err_step');
    if (error === 'midnight') return t('time_block_err_midnight');

    return t('plan_at_err_fields');
  }

  function handleSubmit(): void {
    if (busy || openState.open !== true) return;

    const read_ = readFields(startValue, minutesValue);

    if ('error' in read_) {
      setSaid(refusalFor(read_.error));

      return;
    }

    const { taskId, day } = openState;

    setBusy(true);

    // ⚠️ THROUGH `bookBlock()`, NOT A `post()` OF ITS OWN. This host used to
    // write `/blocks` itself, with its own `tokenFor()` and its own in-flight
    // state, which broke `planBook.ts` in two ways at once.
    //
    // ⚠️ THE IDEMPOTENCY GUARD WAS NOT IN FORCE. `planBook.ts`'s docblock
    // says its one token map and one in-flight set exist so the same task at
    // the same minute, booked through two doors, cannot make two blocks — and
    // with a second private map here that was a guard a reader would trust and
    // not have. The row menu's "Plan the next free slot" is the other door.
    //
    // ⚠️ AND IT ANNOUNCED THE ASKED MINUTES. This dispatched `read_.minutes`,
    // what the field asked for, where `bookBlock()` dispatches the SERVER's
    // placement (`mineAgendaBlockPlacement()`): a retried request is answered
    // with the FIRST attempt's block, at THAT minute and length. `Plan.tsx`'s
    // own `tasks:block-created` listener adds those minutes to the task's
    // standing plan, so on a replay this path counted a length no block has.
    //
    // The clock, the backlog and the head this create also moves belong to
    // sibling hosts — see this file's own top docblock — so announcing it and
    // closing is still the whole of what a successful book does here.
    // `bookBlock()` does the announcing.
    bookBlock({ taskId, day, start: read_.start, wanted: read_.minutes })
      .then((result) => {
        setBusy(false);

        if (result.kind === 'refused') {
          flash(result.error ?? t('save_failed'), 'danger');

          return;
        }

        // ⚠️ `flying` LEAVES THE WINDOW OPEN AND SAYS NOTHING. The same
        // (task, minute) is already on the wire — the other door, or this one
        // mid-answer — and the attempt that IS in flight will announce itself.
        if (result.kind === 'flying') {
          return;
        }

        // ⚠️ `queued` IS AN ACCEPTANCE, NOT A REFUSAL, and this is the exact
        // case `PlanBookResult`'s own `queued` variant was added for: the
        // offline outbox took the write, and the code this replaces drew a red
        // "Could not save" over it because every non-`ok` answer was one
        // branch. There is no block id to draw a chip from yet, so nothing is
        // announced — but the window closes, because the ask landed.
        closePlanAt();
      })
      .catch(() => {
        setBusy(false);
        flash(t('save_failed'), 'danger');
      });
  }

  if (!mounted || openState.open !== true) return null;

  const labels: PlanAtLabels = {
    startLabel: t('ai_plan_start'),
    lengthLabel: t('ai_plan_length'),
    goLabel: props.words.go,
    cancelLabel: props.words.cancel,
    closeLabel: t('close'),
  };

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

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
        if (event.target === backdropRef.current) closePlanAt();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') closePlanAt();
      }}
      data-testid="plan-at-backdrop"
    >
      <PlanAtModal
        title={openState.title}
        dayNote={t('plan_at_day', { day: openState.dayLabel })}
        said={said}
        startValue={startValue}
        minutesValue={minutesValue}
        busy={busy}
        settled={settled}
        labels={labels}
        onChangeStart={setStartValue}
        onChangeMinutes={setMinutesValue}
        onCancel={closePlanAt}
        onClose={closePlanAt}
        onSubmit={handleSubmit}
        icon={icon}
        testID="plan-at"
      />
    </div>,
    document.body,
  );
}
