/**
 * The weekly bookend — the web's own `PlanWeekOpenModal`/`PlanWeekCloseModal`,
 * hosted as a screen. One file for both, `PlanWeekHost.tsx`'s own reason:
 * they share the week on screen, the shape of an intention, and the one
 * endpoint that answers both (mobile web-parity F, D22).
 *
 * ⚠️ `resources/js/web/app/plan/PlanWeekHost.tsx` IS THE REFERENCE: the same
 * read (`GET /plan/week/facts`), the same three writes
 * (`POST /plan/week/intentions`, `.../intentions/held`, `.../close`), the
 * same reorder-until-Save-is-pressed rule (`handleMove` swaps two local
 * strings; nothing is saved until Save), the same streak/closed/totals text.
 *
 * ⚠️ NO "FOCUS FOLLOWS THE SENTENCE" `requestAnimationFrame`/`querySelector`
 * DANCE. `PlanWeekHost.tsx`'s `handleMove` re-focuses the DOM node a move
 * landed on; there is no DOM here, so this screen swaps the two values and
 * stops — the row order itself is the confirmation, and `movedSaid` still
 * drives an accessibility announcement through the same prop.
 *
 * ⚠️ NO ESCAPE/SCROLL-LOCK/`inert`. Native-modal equivalent of
 * `PlanCloseScreen.tsx`'s own note.
 *
 * ⚠️ OFFLINE: the close is disabled with `StatsScreen`'s own offline line, no
 * local fallback, never a queued close. The OPEN editor reads the saved
 * `week_intentions` rows and saves through the queue (`setWeekIntentions`), so
 * it works with no connection and reads no facts (day-focus plan, P4).
 *
 * ⚠️ THE MONDAY IS A ROUTE PARAM, NEVER COMPUTED HERE (review finding 8).
 * `MoreScreen.tsx` reads `GET /plan/facts?day=`'s own `bookend.monday`/
 * `bookend.lastMonday` — the server's own Monday, `PlannerController::
 * weekBookend()` — and hands it in; `app.today` is only a safety fallback
 * for a caller that names none.
 *
 * ⚠️ THE MONDAY IS FIXED AT MOUNT, AND NEITHER IT NOR AN EDITED LINE/NOTE IS
 * EVER OVERWRITTEN BY A LATER READ (review finding 9) — see
 * `PlanCloseScreen.tsx`'s own note on the identical rule.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { PlanWeekOpenModal, type PlanWeekOpenLabels } from '@piju/ui/components/app/plan/PlanWeekOpenModal';
import {
  PlanWeekCloseModal, type PlanWeekCloseIntentionVM, type PlanWeekCloseLabels,
} from '@piju/ui/components/app/plan/PlanWeekCloseModal';
import type { PlanCloseRowVM, PlanCloseVerb } from '@piju/ui/components/app/plan/PlanCloseRow';
import type { PlanCloseRow } from '@piju/ui/components/app/plan/PlanCloseFacts';
import { factsFrom, streakKey, type PlanWeekFacts, type PlanWeekLine, type PlanWeekWireBody } from '@piju/ui/components/app/plan/PlanWeekFacts';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { OnlineError, post, read } from '@piju/core/wire/online';
import { completeTask, setTaskFlags, setWeekIntentions } from '@piju/core/actions/write';
import { weekIntentionsOf } from '@piju/core/view/dayFocus';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { SharedTokens } from '../SharedTokens';
import { Muted, useNotice } from '../parts';
import { deviceRandomBytes } from '../platform';
import { colour, themed } from '../theme';
import { useApp } from '../state';
import { FootPad, planGlyph, Unavailable } from './PlanCloseScreen';

/** `TaskWeekCloseService::TITLE_MAX`/`NOTE_MAX` — see `PlanCloseScreen.tsx`'s
 *  own note on why these are literals here rather than off the wire. */
const TITLE_MAX = 160;
const NOTE_MAX = 500;
/** `TaskWeekCloseService::MAX_INTENTIONS`. */
const MAX_INTENTIONS = 5;

/** `PlanWeekHost.tsx`'s own `boxesFromLines` — repeated here (10 lines,
 *  Tier A pure): `words.label.length`'s count, never a local literal. */
function boxesFromLines(lines: readonly PlanWeekLine[], max: number): string[] {
  const values: string[] = [];

  for (let n = 1; n <= max; n += 1) {
    const found = lines.find((line) => line.position === n);

    values.push(found ? found.title : '');
  }

  return values;
}

export function PlanWeekScreen({ which, monday, onClose, onOpenTask }: {
  which: 'open' | 'close';
  monday?: string;
  onClose: () => void;
  /** Opens a review row's task, `PlanCloseScreen`'s own `onOpenTask`. Without it the title is not a link. */
  onOpenTask?: (task: { tenantId: number; id: number }) => void;
}): React.ReactElement {
  const app = useApp();
  const t = useMemo(() => planCloseT(app.locale), [app.locale]);
  const detail = taskDetailLabels(app.locale);
  const notice = useNotice();
  const transport = app.offline ? null : app.transport;
  // ⚠️ FIXED AT MOUNT (review finding 9) — see `PlanCloseScreen.tsx`'s own
  // note on the same rule: `app.today` moving at midnight, or `transport`
  // flipping across a blip of `app.offline`, is never a reason to re-read
  // this week out from under an edited line or note.
  const [fixedMonday] = useState(() => monday ?? app.today);

  const [facts, setFacts] = useState<PlanWeekFacts | null>(null);
  const [lineValues, setLineValues] = useState<string[]>(() => new Array(MAX_INTENTIONS).fill(''));
  const [noteValue, setNoteValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [heldBusy, setHeldBusy] = useState<Record<number, boolean>>({});
  const [heldRefusal, setHeldRefusal] = useState<Record<number, string>>({});
  const [movedSaid, setMovedSaid] = useState('');
  const [failed, setFailed] = useState(false);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const [goError, setGoError] = useState<string | null>(null);
  // The review step's rows, by `tenant:task`.
  const [reviewBusy, setReviewBusy] = useState<Record<string, boolean>>({});
  const [reviewSettled, setReviewSettled] = useState<Record<string, string>>({});
  const [reviewRefusal, setReviewRefusal] = useState<Record<string, string>>({});
  // Bumped only by a move, never by typing — `PlanWeekOpenModal.tsx`'s own
  // `fieldVersion` docblock: `Field` is uncontrolled, so a swap needs a fresh
  // `key` to force the remount that re-applies `defaultValue`.
  const [fieldVersion, setFieldVersion] = useState(0);
  // Only the FIRST successful read seeds the lines/note — a later one (a
  // reconnect after a blip) never stomps what the reader has typed or moved
  // (finding 9).
  const seededRef = useRef(false);
  const editedRef = useRef(false);
  // The open editor's own read: the saved rows, again after every pull (`revision`) until a line is typed or moved. A failed read leaves empty boxes to write over, not a dead Save.
  const [localReady, setLocalReady] = useState(false);
  const online = transport !== null;
  const { syncNow } = app;
  const pulled = useRef(false);
  useEffect(() => {
    // Online, the local rows may predate a newer edit from the web: pull once, and the revision it bumps re-reads them.
    if (which !== 'open' || !online || pulled.current) return;

    pulled.current = true;
    syncNow().catch(() => undefined);
  }, [which, online, syncNow]);
  useEffect(() => {
    if (which !== 'open') return undefined;

    let alive = true;

    weekIntentionsOf(app.db, fixedMonday)
      .then((rows) => { if (alive && !editedRef.current) setLineValues(rows); })
      .catch(() => undefined)
      .finally(() => { if (alive) setLocalReady(true); });

    return () => { alive = false; };
  }, [which, app.db, fixedMonday, app.revision]);

  const loadFacts = useCallback(() => {
    if (transport === null || which === 'open') return;

    read<PlanWeekWireBody>(transport, `plan/week/facts?monday=${encodeURIComponent(fixedMonday)}`)
      .then((body) => {
        const read_ = factsFrom(body);

        if (read_ === null) {
          setFailed(true);
          setFailedMessage(t('week_close_failed'));

          return;
        }

        setFacts(read_);
        setFailed(false);
        setFailedMessage(null);

        if (!seededRef.current) {
          seededRef.current = true;
          if (!editedRef.current) {
            setLineValues(boxesFromLines(read_.lines, MAX_INTENTIONS));
            setNoteValue(read_.note);
          }
        }
      })
      // A refused read gets the server's own word, or `week_close_failed` —
      // never the offline line, reserved for actually being offline
      // (finding 10). `PlanWeekHost.tsx` uses this one key for both `which`.
      .catch((error: unknown) => {
        setFailed(true);
        setFailedMessage(error instanceof OnlineError ? error.message : t('week_close_failed'));
      });
  }, [transport, which, fixedMonday, t]);

  useEffect(() => {
    loadFacts();
  }, [loadFacts]);

  function handleChangeLine(index: number, next: string): void {
    editedRef.current = true;
    setLineValues((prev) => { const copy = [...prev]; copy[index] = next; return copy; });
  }

  function handleMove(index: number, direction: 'up' | 'down'): void {
    const to = index + (direction === 'up' ? -1 : 1);

    if (to < 0 || to >= MAX_INTENTIONS) return;

    editedRef.current = true;
    setLineValues((prev) => {
      const copy = [...prev];
      const carried = copy[index];

      copy[index] = copy[to];
      copy[to] = carried;

      return copy;
    });

    setFieldVersion((v) => v + 1);
    setMovedSaid(t('week_open_moved', { n: String(to + 1) }));
  }

  function handleSaveOpen(): void {
    // Before the read answers the boxes are blank: a save would delete every stored line but the typed one.
    if (busy || !localReady) return;

    setBusy(true);
    setGoError(null);

    setWeekIntentions(app.db, fixedMonday, lineValues)
      .then(() => {
        setBusy(false);
        app.touch();
        // `PlanWeekHost.tsx`'s own `flash(t('week_open_saved'), 'success')`
        // before it closes (finding 10) — this screen has no toast of its
        // own, so it reaches for Shell's shared one (`useNotice()`, the same
        // "said and gone" port `BinScreen.tsx`/`BoardScreen.tsx` already use).
        notice(t('week_open_saved'));
        onClose();
      })
      .catch(() => {
        setBusy(false);
        setGoError(t('save_failed'));
      });
  }

  function handleToggleHeld(position: number, held: boolean): void {
    if (facts === null || transport === null) {
      setHeldRefusal((prev) => ({ ...prev, [position]: detail.needsConnection }));

      return;
    }

    setHeldBusy((prev) => ({ ...prev, [position]: true }));
    setHeldRefusal((prev) => { const next = { ...prev }; delete next[position]; return next; });

    post(transport, null, 'plan/week/intentions/held', { monday: facts.monday, position, held }, mintIdempotencyKey(deviceRandomBytes))
      .then((body) => {
        setHeldBusy((prev) => ({ ...prev, [position]: false }));

        const intention = body.intention as { held?: unknown } | undefined;
        const landed = intention?.held === true;

        setFacts((prev) => prev === null ? prev : { ...prev, lines: prev.lines.map((line) => line.position === position ? { ...line, held: landed } : line) });
      })
      .catch((error: unknown) => {
        setHeldBusy((prev) => ({ ...prev, [position]: false }));
        setHeldRefusal((prev) => ({ ...prev, [position]: error instanceof OnlineError ? error.message : t('save_failed') }));
      });
  }

  /**
   * The review step's verbs. Done, Snooze and Someday go through the local
   * store and its queue (`completeTask`, `setTaskFlags`) like every other
   * write on the phone; Tomorrow books a block, which only the server can do.
   */
  function handleReviewVerb(taskId: number, verb: PlanCloseVerb, tenantId?: number | null): void {
    const review = facts?.review;
    const key = `${tenantId ?? ''}:${taskId}`;

    if (!review) return;

    setReviewRefusal((prev) => { const next = { ...prev }; delete next[key]; return next; });

    if (verb === 'letgo') {
      setReviewSettled((prev) => ({ ...prev, [key]: t('day_close_said_letgo') }));

      return;
    }

    setReviewBusy((prev) => ({ ...prev, [key]: true }));

    const ask = (): Promise<string> => {
      if (verb === 'tomorrow') {
        if (transport === null) return Promise.reject(new Error(detail.needsConnection));

        return post(transport, null, 'plan/close/tomorrow', { task_id: taskId, client_token: mintIdempotencyKey(deviceRandomBytes) }, mintIdempotencyKey(deviceRandomBytes))
          .then((body) => t('day_close_said_tomorrow', { when: typeof body.said === 'string' ? body.said : '' }));
      }

      if (!tenantId) return Promise.reject(new Error(t('save_failed')));

      if (verb === 'done') return completeTask(app.db, tenantId, taskId).then(() => t('day_close_said_done'));

      return (verb === 'snooze'
        ? setTaskFlags(app.db, tenantId, taskId, { snoozed_until: review.snoozeUntil })
        : setTaskFlags(app.db, tenantId, taskId, { parked: true })
      ).then(() => (verb === 'snooze' ? review.snoozeSaid : review.somedayLabel));
    };

    ask()
      .then((said) => {
        app.touch();
        setReviewBusy((prev) => ({ ...prev, [key]: false }));
        setReviewSettled((prev) => ({ ...prev, [key]: said }));
      })
      .catch((error: unknown) => {
        setReviewBusy((prev) => ({ ...prev, [key]: false }));
        setReviewRefusal((prev) => ({ ...prev, [key]: error instanceof OnlineError || error instanceof Error ? error.message : t('save_failed') }));
      });
  }

  function handleGoClose(): void {
    if (busy || facts === null || transport === null) return;

    setBusy(true);
    setGoError(null);

    post(transport, null, 'plan/week/close', { monday: facts.monday, note: noteValue }, mintIdempotencyKey(deviceRandomBytes))
      .then((body) => {
        setBusy(false);

        setFacts((prev) => prev === null ? prev : {
          ...prev,
          closed: true,
          closedSaid: typeof body.closed_said === 'string' ? body.closed_said : '',
          streak: Math.max(0, Math.round(Number(body.streak)) || 0),
        });
      })
      .catch((error: unknown) => {
        setBusy(false);
        setGoError(error instanceof OnlineError ? error.message : t('save_failed'));
      });
  }

  const live = transport !== null;
  // The open editor needs no connection; the close needs the facts.
  const usable = which === 'open' || (live && !failed);
  const openLabels: PlanWeekOpenLabels = useMemo(() => ({
    title: t('week_open_words_title'), lead: t('week_open_words_lead'), placeholder: t('week_open_words_placeholder'),
    lineLabel: (n) => t('week_open_words_label', { n: String(n) }),
    moveUp: (n) => t('week_open_words_move_up', { n: String(n) }),
    moveDown: (n) => t('week_open_words_move_down', { n: String(n) }),
    save: t('week_open_words_save'), close: t('close'),
  }), [app.locale]);

  const closeLabels: PlanWeekCloseLabels = useMemo(() => ({
    title: t('week_close_words_title'), lead: t('week_close_words_lead'),
    intentionsTitle: t('week_close_words_intentions_title'), daysTitle: t('week_close_words_days_title'),
    empty: t('week_close_words_empty'), noteLabel: t('week_close_words_note_label'), notePlaceholder: t('week_close_words_note_placeholder'),
    dismiss: t('close'), held: t('week_close_held'), dayClosed: t('week_close_day_closed'), close: t('close'),
  }), [app.locale]);

  const intentions: PlanWeekCloseIntentionVM[] = (facts?.lines ?? []).map((line) => ({
    position: line.position, title: line.title, held: line.held,
    refusal: heldRefusal[line.position] ?? null, busy: heldBusy[line.position] === true,
  }));

  const review = facts?.review ?? null;
  const reviewVm = (row: PlanCloseRow): PlanCloseRowVM => {
    const key = `${row.tenantId ?? ''}:${row.taskId}`;
    const verbs: PlanCloseVerb[] = [
      ...(review?.canComplete ? (['done'] as const) : []),
      ...(row.tomorrowOpen ? (['tomorrow'] as const) : []),
      'snooze', 'someday', 'letgo',
    ];

    return { taskId: row.taskId, tenantId: row.tenantId, title: row.title, url: row.url, said: row.said, verbs,
      settled: reviewSettled[key] ?? null, refusal: reviewRefusal[key] ?? null, busy: reviewBusy[key] === true };
  };

  return (
    <SharedTokens>
      <View style={styles.screen} testID="plan-week-screen">
        {which !== 'open' && !live ? <Unavailable testID="plan-week-unavailable" line={detail.needsConnection} /> : null}
        {live && failed ? (
          <Unavailable testID="plan-week-unavailable" line={failedMessage ?? t('week_close_failed')} onRetry={loadFacts} retry={t('desktop_retry')} />
        ) : null}
        {usable && goError !== null ? (
          <View testID="plan-week-error"><Muted style={styles.line}>{goError}</Muted></View>
        ) : null}
        {usable && which === 'open' ? (
          <PlanWeekOpenModal
            bare
            titleMax={TITLE_MAX}
            values={lineValues}
            busy={busy}
            factsReady={localReady}
            fieldVersion={fieldVersion}
            movedSaid={movedSaid}
            labels={openLabels}
            onChangeLine={handleChangeLine}
            onMove={handleMove}
            onClose={onClose}
            onSave={handleSaveOpen}
            icon={(name) => planGlyph(name, name === 'fas fa-bookmark')}
            testID="plan-week-open"
          />
        ) : null}
        {live && !failed && which === 'close' ? (
          <PlanWeekCloseModal
            bare
            noteMax={NOTE_MAX}
            streakText={facts ? t(streakKey(facts.streak), { count: facts.streak }) : ''}
            stateText={facts?.closedSaid ?? ''}
            totalsText={facts ? facts.totals.join(' · ') : ''}
            goalText={facts?.goal ?? ''}
            intentions={intentions}
            days={facts?.days ?? []}
            review={review ? {
              sections: [
                { key: 'overdue', title: t('week_review_overdue'), rows: review.overdue.map(reviewVm) },
                { key: 'returning', title: t('week_review_returning'), rows: review.returning.map(reviewVm) },
                { key: 'stale', title: t('week_review_stale'), rows: review.stale.map(reviewVm) },
              ].filter((section) => section.rows.length > 0),
              footnote: review.somedaySaid,
              verbLabels: {
                done: t('day_close_verb_done'), tomorrow: t('day_close_verb_tomorrow'), letgo: t('day_close_verb_letgo'),
                snooze: t('week_review_snooze_week'), someday: review.somedayLabel,
              },
              onVerb: handleReviewVerb,
              onOpenRow: onOpenTask ? (taskId, tenantId) => { if (tenantId) onOpenTask({ tenantId, id: taskId }); } : undefined,
            } : null}
            empty={facts?.empty ?? false}
            noteValue={noteValue}
            factsReady={facts !== null}
            goLabel={facts?.closed ? t('week_close_save') : t('week_close_words_confirm')}
            busy={busy}
            labels={closeLabels}
            onChangeNote={(next) => { editedRef.current = true; setNoteValue(next); }}
            onToggleHeld={handleToggleHeld}
            onClose={onClose}
            onGo={handleGoClose}
            icon={(name) => planGlyph(name, name === 'fas fa-moon')}
            testID="plan-week-close"
          />
        ) : null}
        {usable ? <FootPad testID="plan-week-foot" /> : null}
      </View>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  line: { textAlign: 'center', padding: 16 },
}));
