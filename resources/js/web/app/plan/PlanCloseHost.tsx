/**
 * PlanCloseHost — Tier B web container for "Close the day", the shutdown
 * ritual's drawer.
 *
 * Ported from `resources/js/app/plan-close.js` — see that file's own
 * docblock for the feature's whole shape: nothing autoplays, the three verbs
 * are three different kinds of act, and a row that has been answered stays
 * and says what was decided.
 *
 * Owns:
 * - The open store (`planCloseStore.ts`) — `openPlanClose(day)` is the door
 *   the page's own head button (batch 13c2) calls.
 * - `GET /plan/close/facts`, asked on every open, never cached.
 * - `POST /plan/close` (close, or land a corrected note on a day already
 *   closed), `POST /items/{task}/complete` (Done), `POST /plan/close/tomorrow`
 *   (Tomorrow) — "Let go" writes nothing at all. Every call through
 *   `resources/js/web/write.ts`'s `post()`/`read()`, never a bare `fetch()`.
 * - The still-running clock's Stop/Discard, through `props.runParts` — the
 *   SAME Tier B run infrastructure `AgendaHost.tsx`/`Home.tsx` already use,
 *   never a re-implementation of `POST /timer/stop`/`POST /timer/discard`
 *   here. This drawer draws only the server's own sentence
 *   (`facts.run`, "A clock is still running on X") and the two buttons;
 *   `RunHost` (mounted once, by `screens/App/Plan.tsx`) supplies the write,
 *   the idempotency guard and the banked-minutes arithmetic. See this
 *   file's own `RunWatcher` for why a stop/discard re-asks the whole
 *   reckoning.
 *
 *   ⚠️ FIX BATCH E: this file used to mount its OWN `RunHost` here, seeded
 *   from `/plan/close/facts`'s own `run` field — a SECOND copy of the one
 *   fact `PlanHeadHost.tsx`'s presence line and `ClockHost.tsx`'s block
 *   chips each held a third of, `RunHost.tsx`'s own docblock's exact "free
 *   to disagree with itself" warning. Stopping the clock from in here left
 *   the head's presence line ticking, and a press on ITS ⏹ then asked the
 *   server to stop a run this drawer's own copy had already closed —
 *   `run_stop_gone`. `screens/App/Plan.tsx` now mounts the ONE `RunHost` for
 *   the whole page and hands this drawer the SAME `parts`; the facts
 *   endpoint's own `run` field is read only for its SENTENCE now
 *   (`facts.run`, "A clock is still running on X" — a string, never a
 *   second `OpenRun`).
 * - The confetti — the guarded dynamic import, exactly as
 *   `web/screens/App/Focus.tsx` does it, fired only on the press that
 *   actually closes the day (never on a note landed on an already-closed
 *   one).
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  PlanCloseModal,
  type PlanCloseLabels,
  type PlanCloseRowVM,
  type PlanCloseVerb,
} from '@piju/ui/components/app/plan/PlanCloseModal';
import {
  clockOf,
  factsFrom,
  streakKey,
  verbsOf,
  type PlanCloseFacts,
  type PlanCloseRow,
  type PlanCloseWireBody,
} from '@piju/ui/components/app/plan/PlanCloseFacts';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';
import { cheer, loadCheer } from '../../cheer/load';
import { OVERLAY_ATTR, releaseInert, sweepInert } from '../../chrome/overlayInert';
import { flash } from '../../seams';
import { t } from '../../t';
import { post, read } from '../../write';
import type { RunHostParts } from '../run/RunHost';
import { closePlanClose, readPlanCloseOpen, usePlanCloseOpen } from './usePlanCloseOpen';

function newToken(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  return 'plan-close-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 12);
}

/**
 * A plain child component (never a bare render-prop callback) so its
 * `useEffect` is its own, not spliced into `RunHost`'s hook list — watches
 * `run` for the transition RunHost's own `settle(null)` makes on a
 * successful stop/discard, and asks the whole reckoning again: stopping a
 * clock writes a `task_time_entries` row, which is exactly what the day's
 * "Logged" total and every row's own logged sentence are counted from.
 */
function RunWatcher(props: { run: OpenRun | null; onSettled: () => void }): null {
  const previous = useRef(props.run);
  const onSettledRef = useRef(props.onSettled);

  onSettledRef.current = props.onSettled;

  useEffect(() => {
    if (previous.current !== null && props.run === null) {
      onSettledRef.current();
    }

    previous.current = props.run;
  }, [props.run]);

  return null;
}

interface FactsResponse {
  success?: boolean;
  day?: string;
  error?: string;
}

interface CloseResponse {
  close?: { closed_at?: string; note?: string };
  streak?: number;
}

interface TomorrowResponse {
  said?: string;
}

function toVM(
  row: PlanCloseRow,
  verbs: readonly PlanCloseVerb[],
  busy: Record<number, boolean>,
  settled: Record<number, string>,
  refusal: Record<number, string>,
): PlanCloseRowVM {
  return {
    taskId: row.taskId,
    title: row.title,
    url: row.url,
    said: row.said,
    verbs,
    settled: settled[row.taskId] ?? null,
    refusal: refusal[row.taskId] ?? null,
    busy: busy[row.taskId] === true,
  };
}

/**
 * The drawer's own fixed chrome — none of it reachable through `t()`. Every
 * one of these sentences is static (the same words whatever day is being
 * closed) and none of them ride in `GET /plan/close/facts`'s own JSON —
 * `ReadsDayCloseFacts::dayCloseFacts()` carries only the variable ROW data
 * (titles, sentences, totals), never a section heading or the note's own
 * label, exactly as the Blade partial bakes these into static markup and
 * only reveals or hides them from the fetch. So all eleven belong on
 * `PlannerController::show()`'s props, built with `__()`, never on the
 * facts endpoint. `Plan.tsx` hands them down once composed.
 */
export interface PlanCloseWords {
  title: string;
  lead: string;
  doneTitle: string;
  groupPlanned: string;
  groupOffPlan: string;
  unfinishedTitle: string;
  unreachedTitle: string;
  noteLabel: string;
  notePlaceholder: string;
  confirm: string;
  empty: string;
}

export interface PlanCloseHostProps {
  words: PlanCloseWords;
  /** `TaskDayCloseService::NOTE_MAX`, off the wire — never a literal. */
  noteMax: number;
  /**
   * The one run on the page — `screens/App/Plan.tsx`'s own single `RunHost`
   * mount, wrapping the whole page tree. This drawer used to mount its own
   * `RunHost`, seeded from `/plan/close/facts`'s own `run` field on every
   * open — a second copy of the fact `PlanHeadHost.tsx`'s presence line and
   * `ClockHost.tsx`'s block chips each held their own third of. This drawer
   * draws no presence line (`RunPresence.tsx`'s own component is never
   * rendered here — `PlanCloseModal`'s `run` prop is a different shape, the
   * drawer's own sentence plus `canStop`), so nothing here reads
   * `runParts.presence`; only `run`/`stop`/`discard`.
   */
  runParts: RunHostParts;
}

export function PlanCloseHost(props: PlanCloseHostProps): React.ReactElement | null {
  const openState = usePlanCloseOpen();
  const isOpen = openState.open;

  const [mounted, setMounted] = useState(false);
  const [facts, setFacts] = useState<PlanCloseFacts | null>(null);
  const [noteValue, setNoteValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<Record<number, boolean>>({});
  const [rowSettled, setRowSettled] = useState<Record<number, string>>({});
  const [rowRefusal, setRowRefusal] = useState<Record<number, string>>({});

  const backdropRef = useRef<HTMLDivElement>(null);

  // The one run on the page — see this file's own `PlanCloseHostProps
  // .runParts` docblock.
  const parts = props.runParts;

  // The confetti's guarded dynamic import — `Focus.tsx`'s own pattern,
  // repeated here rather than shared. `loadCheer()` now carries the "has it
  // landed yet" guard all three hosts used to write out for themselves.
  useEffect(() => {
    // ⚠️ `.catch(() => {})` IS DELIBERATE: a blocked or 404'd chunk (a deploy
    // mid-session) must leave the drawer closing a day with no confetti,
    // never an unhandled rejection inside a React effect.
    void loadCheer().catch(() => {});
  }, []);

  useEffect(() => {
    if (isOpen) setMounted(true);
    else setMounted(false);
  }, [isOpen]);

  // ⚠️ MEDIUM — ESCAPE CLOSES THE DRAWER. `PlanAtHost.tsx:327` already does
  // this in three lines for its own window; this drawer and the week one
  // (`PlanWeekHost.tsx`) had zero handlers. Capture phase, like
  // `PlanWithAiHost.tsx`'s own listener, so a field's own keydown handling
  // does not swallow it first.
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

  // ⚠️ MEDIUM — SCROLL LOCK AND `inert`, THE SAME PAIR `PlanWithAiHost.tsx`
  // ALREADY APPLIES for its own modal. Without it the page behind the
  // drawer keeps scrolling and stays reachable by keyboard/screen-reader
  // navigation while the drawer is the only thing meant to be open.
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

  function loadFacts(day: string): void {
    read(`/plan/close/facts?day=${encodeURIComponent(day)}`).then((answer) => {
      // A stale answer — the window closed, or moved to another day — is
      // dropped, `plan-close.js`'s own `ask()` rule. The store's own getter,
      // never the hook's render-time snapshot: this runs inside a `.then()`,
      // possibly long after the render that scheduled it.
      const now = readPlanCloseOpen();

      if (!now.open || now.day !== day) return;

      if (answer.kind !== 'ok') {
        const body = answer.kind === 'refused' ? (answer.body as FactsResponse) : {};

        flash((body.error as string | undefined) ?? t('day_close_failed'), 'danger');

        return;
      }

      const read_ = factsFrom(answer.body as PlanCloseWireBody);

      if (read_ === null || read_.day !== day) return;

      setFacts(read_);
      setNoteValue(read_.closed ? read_.closed.note : '');
      setRowBusy({});
      setRowSettled({});
      setRowRefusal({});
    });
  }

  useEffect(() => {
    if (!isOpen || openState.open !== true) return;

    setFacts(null);
    loadFacts(openState.day);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, openState.open === true ? openState.day : null]);

  function handleClose(): void {
    closePlanClose();
  }

  function handleGo(): void {
    if (busy || facts === null) return;

    const wasClosed = facts.closed !== null;

    setBusy(true);

    post('/plan/close', { day: facts.day, note: noteValue })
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
                closed: {
                  at: typeof body.close?.closed_at === 'string' ? clockOf(body.close.closed_at) : null,
                  note: typeof body.close?.note === 'string' ? body.close.note : '',
                },
                streak: Math.max(0, Math.round(Number(body.streak)) || 0),
              },
        );

        if (!wasClosed) {
          const goEl = document.querySelector('[data-testid="plan-close-go"]');

          if (goEl) cheer()?.done(goEl);
        }
      })
      .catch(() => {
        setBusy(false);
        flash(t('save_failed'), 'danger');
      });
  }

  function handleVerb(taskId: number, verb: PlanCloseVerb): void {
    if (facts === null) return;

    // ⚠️ MEDIUM — "LET GO" CLEARS A PRIOR REFUSAL TOO, exactly like the
    // other two verbs below it. `plan-close.js:782-797`'s `settle()` funnels
    // every verb through `refuse(node, null)` first; without this a row
    // refused on "Tomorrow" and then answered with "Let go" rendered BOTH
    // sentences, the settled one and the stale refusal.
    if (verb === 'letgo') {
      setRowRefusal((prev) => {
        const next = { ...prev };

        delete next[taskId];

        return next;
      });
      setRowSettled((prev) => ({ ...prev, [taskId]: t('day_close_said_letgo') }));

      return;
    }

    setRowBusy((prev) => ({ ...prev, [taskId]: true }));
    setRowRefusal((prev) => {
      const next = { ...prev };

      delete next[taskId];

      return next;
    });

    const flight =
      verb === 'done'
        ? post(`/items/${taskId}/complete`, {}).then((answer) => {
            if (answer.kind !== 'ok') throw refusalOf(answer);

            return t('day_close_said_done');
          })
        : post('/plan/close/tomorrow', {
            task_id: taskId,
            day: facts.day,
            client_token: newToken(),
          }).then((answer) => {
            if (answer.kind !== 'ok') throw refusalOf(answer);

            const body = answer.body as TomorrowResponse;

            return t('day_close_said_tomorrow', { when: typeof body.said === 'string' ? body.said : '' });
          });

    flight
      .then((sentence) => {
        setRowBusy((prev) => ({ ...prev, [taskId]: false }));
        setRowSettled((prev) => ({ ...prev, [taskId]: sentence }));
      })
      .catch((error: unknown) => {
        setRowBusy((prev) => ({ ...prev, [taskId]: false }));
        setRowRefusal((prev) => ({ ...prev, [taskId]: error instanceof Error ? error.message : t('save_failed') }));
      });
  }

  function refusalOf(answer: { kind: string; error?: string | null }): Error {
    return new Error((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'));
  }

  if (!mounted || openState.open !== true) return null;

  const labels: PlanCloseLabels = {
    title: props.words.title,
    lead: props.words.lead,
    doneTitle: props.words.doneTitle,
    groupPlanned: props.words.groupPlanned,
    groupOffplan: props.words.groupOffPlan,
    unfinishedTitle: props.words.unfinishedTitle,
    unreachedTitle: props.words.unreachedTitle,
    empty: props.words.empty,
    noteLabel: props.words.noteLabel,
    notePlaceholder: props.words.notePlaceholder,
    dismiss: t('close'),
    runStop: t('run_stop'),
    runDiscard: t('run_discard'),
    verbDone: t('day_close_verb_done'),
    verbTomorrow: t('day_close_verb_tomorrow'),
    verbLetgo: t('day_close_verb_letgo'),
    close: t('close'),
  };

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  // `day_close_save` is already in the `js` group; `confirm` is the page prop.
  const goLabel = facts?.closed ? t('day_close_save') : props.words.confirm;

  const body = (
        <>
          <RunWatcher
            run={parts.run}
            onSettled={() => {
              if (facts) loadFacts(facts.day);
            }}
          />
          <PlanCloseModal
            streakText={facts ? t(streakKey(facts.streak), { count: facts.streak }) : ''}
            stateText={facts?.closed?.at ? t('day_close_closed_at', { time: facts.closed.at }) : ''}
            totalsText={facts ? [facts.totals.planned, facts.totals.meetings, facts.totals.logged].filter((s) => s !== '').join(' · ') : ''}
            run={
              parts.run
                ? { said: facts?.run ?? '', canStop: parts.run.canStop, busy: false }
                : null
            }
            doneOnPlan={(facts?.done.onPlan ?? []).map((r) => toVM(r, [], rowBusy, rowSettled, rowRefusal))}
            doneOffPlan={(facts?.done.offPlan ?? []).map((r) => toVM(r, [], rowBusy, rowSettled, rowRefusal))}
            unfinished={(facts?.unfinished ?? []).map((r) =>
              toVM(r, verbsOf(facts?.canComplete ?? false, r.tomorrowOpen), rowBusy, rowSettled, rowRefusal),
            )}
            unreached={(facts?.unreached ?? []).map((r) =>
              toVM(r, verbsOf(facts?.canComplete ?? false, r.tomorrowOpen), rowBusy, rowSettled, rowRefusal),
            )}
            empty={facts?.empty ?? false}
            noteValue={noteValue}
            factsReady={facts !== null}
            goLabel={goLabel}
            busy={busy}
            labels={labels}
            onChangeNote={setNoteValue}
            onClose={handleClose}
            onGo={handleGo}
            onVerb={handleVerb}
            onRunStop={() => parts.stop(null)}
            onRunDiscard={() => parts.discard()}
            icon={icon}
            noteMax={props.noteMax}
      testID="plan-close"
          />
        </>
  );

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
      data-testid="plan-close-backdrop"
      // See `settings/Host.tsx` on why the mark is a fence and not only an
      // `inert` exemption.
      {...{ [OVERLAY_ATTR]: '' }}
    >
      {body}
    </div>,
    document.body,
  );
}
