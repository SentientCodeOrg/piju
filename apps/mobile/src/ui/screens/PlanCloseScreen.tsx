/**
 * Close the day — the web's own `PlanCloseModal`, hosted as a screen.
 *
 * ⚠️ `resources/js/web/app/plan/PlanCloseHost.tsx` IS THE REFERENCE, step
 * for step (mobile web-parity F, D22): the same read
 * (`GET /plan/close/facts`), the same three verbs (Done, Tomorrow, Let go),
 * the same close/save write (`POST /plan/close`), the same "Tomorrow" write
 * (`POST /plan/close/tomorrow`), the same streak/closed-at/totals text.
 *
 * ⚠️ "DONE" IS THE ONE QUEUED PIECE. The web completes the row with
 * `POST /items/{id}/complete`; this screen is otherwise online-only on
 * purpose (D22), so it queues `task.complete` instead — the same command
 * every other tick on this phone sends (`completeTask`, `TaskActions.tsx`) —
 * rather than a bespoke online call. The facts row names its workspace;
 * an older server's row is resolved locally only if its id is unambiguous.
 *
 * ⚠️ NO PHONE `RunHost` — STOP/DISCARD ARE POSTED DIRECTLY. The web stops or
 * discards the clock through the page's one shared `RunHost`; there is no
 * equivalent run infrastructure on the phone yet, so this screen posts
 * `POST /timer/stop`/`POST /timer/discard` itself, the same two endpoints
 * `DesktopTaskPanel.tsx`'s `stopTimer()`/its discard confirm post to
 * (`routes/api.php` ~643-646) — a smaller gap than a second `RunHost`.
 * `canStop` comes off `factsFrom()`'s own `runCanStop`, never hard-coded.
 * Stop books the clock's own `proposed_minutes` (falling back to
 * `elapsed_minutes` past the unattended threshold, `TaskTimeService`'s own
 * floor of one minute) against the day being closed, with no note — there is
 * nowhere on this screen to ask for one, unlike the desktop dialog this
 * mirrors. Either write re-reads the facts afterward (`loadFacts()`), the
 * same "ask the whole reckoning again" rule `RunWatcher` states on the web.
 *
 * ⚠️ NO ESCAPE/SCROLL-LOCK/`inert` EFFECTS. Those are `PlanCloseHost.tsx`'s
 * own DOM-portal chrome; a native modal screen gets the same behaviour from
 * the OS (the header's own ✕, the hardware back gesture).
 *
 * ⚠️ THE ROW TITLE OPENS THE TASK THROUGH `onOpenTask`, NOT `href`.
 * `PlanCloseModal`'s row title is a `Pressable` with `href` on the web — a
 * DOM/react-native-web mechanism with no native counterpart — so this screen
 * passes `onOpenRow` instead (Tier A, review finding 7), resolving the row's
 * tenant the same way "Done" does before handing off to `onOpenTask`, which
 * the host wires to Shell's own `openTask`.
 *
 * ⚠️ OFFLINE: disabled with `StatsScreen`'s own offline line, no local
 * fallback, never a queued close.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  PlanCloseModal, type PlanCloseLabels, type PlanCloseRowVM, type PlanCloseVerb,
} from '@piju/ui/components/app/plan/PlanCloseModal';
import {
  clockOf, factsFrom, streakKey, verbsOf,
  type PlanCloseFacts, type PlanCloseRow, type PlanCloseWireBody,
} from '@piju/ui/components/app/plan/PlanCloseFacts';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { completeTask } from '@piju/core/actions/write';
import { OnlineError, post, read } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { SharedTokens } from '../SharedTokens';
import { faGlyph } from '../faGlyph';
import { Glyph, ICON } from '../icons';
import { Button, Muted } from '../parts';
import { deviceRandomBytes } from '../platform';
import { colour, themed } from '../theme';
import { useApp } from '../state';
import { LensNote, useWorkspaceLens } from '../workspaceLens';

/** `TaskDayCloseService::NOTE_MAX` — off the wire on the web; the phone's
 *  facts read carries no cap, so this mirrors the server's own constant.
 *  ponytail: a literal, not the guard (the server truncates regardless) —
 *  drop this the day the facts endpoint starts carrying `caps.dayNote`. */
const NOTE_MAX = 500;

/** What a plan modal's `icon` prop draws: `faGlyph`'s mark, ink-soft, or white on the accent button. */
export function planGlyph(name: string, onAccent = false): React.ReactNode {
  return <Glyph name={faGlyph(name)} size={ICON.inline - 2} color={onAccent ? colour.onAccent : colour.inkSoft} />;
}

/**
 * The foot of a review screen: clear of the home indicator, and of the keyboard
 * while a note is typed (`FormSheet`'s way — a lower field scrolls up into the
 * room the pad leaves).
 */
export function useFootPad(): number {
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));

  return Math.max(useSafeAreaInsets().bottom, keyboard);
}

/** `useFootPad()` drawn under a review's white footer, so the footer reaches the bottom edge. */
export function FootPad({ testID }: { testID: string }): React.ReactElement {
  return <View style={{ height: useFootPad(), backgroundColor: colour.surface }} testID={testID} />;
}

/** Offline or a refused read: one centred block, with Retry when a second ask could answer. */
export function Unavailable({ line, onRetry, retry, testID }: { line: string; onRetry?: () => void; retry?: string; testID: string }): React.ReactElement {
  return (
    <View style={styles.unavailable} testID={testID}>
      <Glyph name="offline" size={ICON.rail} color={colour.muted} />
      <Muted style={styles.line}>{line}</Muted>
      {onRetry && retry ? <Button label={retry} onPress={onRetry} testID={`${testID}-retry`} /> : null}
    </View>
  );
}

function toVM(
  row: PlanCloseRow,
  verbs: readonly PlanCloseVerb[],
  busy: Record<string, boolean>,
  settled: Record<string, string>,
  refusal: Record<string, string>,
): PlanCloseRowVM {
  const key = `${row.tenantId ?? ''}:${row.taskId}`;
  return {
    taskId: row.taskId, tenantId: row.tenantId, title: row.title, url: row.url, said: row.said, verbs,
    settled: settled[key] ?? null, refusal: refusal[key] ?? null, busy: busy[key] === true,
  };
}

export function PlanCloseScreen({ day, onClose, onOpenTask }: {
  day?: string;
  onClose: () => void;
  /** Shell's own `openTask` — matches its `TaskParams` shape, so the host can
   *  pass `openTask` straight through. The tenant is looked up locally first
   *  (`handleVerb`'s own "Done" pattern above), since the facts wire carries
   *  no tenant per row. */
  onOpenTask?: (task: { tenantId: number; id: number }) => void;
}): React.ReactElement {
  const app = useApp();
  // O14: rows narrow to the workspace lens; a row the wire gave no tenant for cannot be told apart, so it stays.
  const lens = useWorkspaceLens();
  const lensed = <R extends { tenantId: number | null }>(rows: readonly R[]): R[] => rows.filter((r) => lens === null || r.tenantId === null || r.tenantId === lens);
  const t = useMemo(() => planCloseT(app.locale), [app.locale]);
  const detail = taskDetailLabels(app.locale);
  const transport = app.offline ? null : app.transport;
  // ⚠️ FIXED AT MOUNT (review finding 9). `app.today` moves at midnight and
  // `transport` flips to `null` and back across a blip of `app.offline` —
  // neither is a reason to re-read this day out from under whatever the
  // reader has typed or answered. A modal screen is opened fresh per day, so
  // one read at mount, kept, is the whole rule.
  const [fixedDay] = useState(() => day ?? app.today);

  const [facts, setFacts] = useState<PlanCloseFacts | null>(null);
  const [noteValue, setNoteValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});
  const [rowSettled, setRowSettled] = useState<Record<string, string>>({});
  const [rowRefusal, setRowRefusal] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const [goError, setGoError] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  // Neither the note nor an already-answered row is ever stomped by a later
  // read (finding 9) — only the FIRST successful read seeds them.
  const seededRef = useRef(false);
  const noteEditedRef = useRef(false);

  // A refused WRITE (Go, Tomorrow, Stop, Discard) gets the server's own word
  // or `save_failed` — `PlanCloseHost.tsx`'s own fallback on every one of its
  // write catches, never the offline line (finding 10).
  function refusalOf(error: unknown): string {
    return error instanceof OnlineError ? error.message : t('save_failed');
  }

  const loadFacts = useCallback(() => {
    if (transport === null) return;

    read<PlanCloseWireBody>(transport, `plan/close/facts?day=${encodeURIComponent(fixedDay)}`)
      .then((body) => {
        const read_ = factsFrom(body);

        if (read_ === null) {
          setFailed(true);
          setFailedMessage(t('day_close_failed'));

          return;
        }

        setFacts(read_);
        setFailed(false);
        setFailedMessage(null);

        if (!seededRef.current) {
          seededRef.current = true;
          if (!noteEditedRef.current) setNoteValue(read_.closed ? read_.closed.note : '');
        }
      })
      // A refused read gets the server's own word, or `day_close_failed` —
      // never the offline line, which is reserved for actually being
      // offline (finding 10).
      .catch((error: unknown) => {
        setFailed(true);
        setFailedMessage(error instanceof OnlineError ? error.message : t('day_close_failed'));
      });
  }, [transport, fixedDay, t]);

  useEffect(() => {
    loadFacts();
  }, [loadFacts]);

  function handleGo(): void {
    if (busy || facts === null || transport === null) return;

    setBusy(true);
    setGoError(null);

    post(transport, null, 'plan/close', { day: facts.day, note: noteValue }, mintIdempotencyKey(deviceRandomBytes))
      .then((body) => {
        setBusy(false);

        const close = body.close as { closed_at?: unknown; note?: unknown } | undefined;

        setFacts((prev) => prev === null ? prev : {
          ...prev,
          closed: {
            at: typeof close?.closed_at === 'string' ? clockOf(close.closed_at) : null,
            note: typeof close?.note === 'string' ? close.note : '',
          },
          streak: Math.max(0, Math.round(Number(body.streak)) || 0),
        });
      })
      .catch((error: unknown) => {
        setBusy(false);
        setGoError(refusalOf(error));
      });
  }

  function handleVerb(taskId: number, verb: PlanCloseVerb, tenantId?: number | null): void {
    if (facts === null) return;
    const key = `${tenantId ?? ''}:${taskId}`;

    if (verb === 'letgo') {
      setRowRefusal((prev) => { const next = { ...prev }; delete next[key]; return next; });
      setRowSettled((prev) => ({ ...prev, [key]: t('day_close_said_letgo') }));

      return;
    }

    setRowBusy((prev) => ({ ...prev, [key]: true }));
    setRowRefusal((prev) => { const next = { ...prev }; delete next[key]; return next; });

    if (verb === 'done') {
      void (tenantId ? Promise.resolve({ tenant_id: tenantId }) : app.db
        .all<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [taskId]).then(rows => rows.length === 1 ? rows[0] : null))
        .then((row) => {
          // Honest refusal: this device is online, the row is simply not in
          // the local store — never the offline line, which is reserved for
          // being truly offline.
          if (!row) throw new Error(t('day_close_failed'));

          return completeTask(app.db, Number(row.tenant_id), taskId);
        })
        .then(() => {
          app.touch();
          setRowBusy((prev) => ({ ...prev, [key]: false }));
          setRowSettled((prev) => ({ ...prev, [key]: t('day_close_said_done') }));
        })
        .catch((error: unknown) => {
          setRowBusy((prev) => ({ ...prev, [key]: false }));
          setRowRefusal((prev) => ({ ...prev, [key]: error instanceof Error ? error.message : t('day_close_failed') }));
        });

      return;
    }

    if (transport === null) {
      setRowBusy((prev) => ({ ...prev, [key]: false }));
      setRowRefusal((prev) => ({ ...prev, [key]: detail.needsConnection }));

      return;
    }

    post(transport, null, 'plan/close/tomorrow', {
      task_id: taskId, day: facts.day, client_token: mintIdempotencyKey(deviceRandomBytes),
    }, mintIdempotencyKey(deviceRandomBytes))
      .then((body) => {
        setRowBusy((prev) => ({ ...prev, [key]: false }));
        setRowSettled((prev) => ({
          ...prev, [key]: t('day_close_said_tomorrow', { when: typeof body.said === 'string' ? body.said : '' }),
        }));
      })
      .catch((error: unknown) => {
        setRowBusy((prev) => ({ ...prev, [key]: false }));
        setRowRefusal((prev) => ({ ...prev, [key]: refusalOf(error) }));
      });
  }

  const handleOpenRow = onOpenTask
    ? (taskId: number, tenantId?: number | null) => {
        void (tenantId ? Promise.resolve({ tenant_id: tenantId }) : app.db
          .all<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [taskId]).then(rows => rows.length === 1 ? rows[0] : null))
          .then((row) => { if (row) onOpenTask({ tenantId: Number(row.tenant_id), id: taskId }); });
      }
    : undefined;

  // The clock's own proposal, floored at one minute — `TaskTimeService::
  // proposedMinutes()`'s own floor — falling back to `elapsed_minutes` past
  // the unattended threshold, where the server answers `proposed_minutes:
  // null` on purpose.
  function runMinutes(runClock: Record<string, unknown> | null): number {
    const proposed = Number(runClock?.['proposed_minutes']);

    if (Number.isFinite(proposed) && proposed > 0) return Math.round(proposed);

    const elapsed = Number(runClock?.['elapsed_minutes']);

    return Number.isFinite(elapsed) && elapsed > 0 ? Math.round(elapsed) : 1;
  }

  function handleRunStop(): void {
    if (runBusy || facts === null || transport === null) return;

    const startedAt = typeof facts.runClock?.['started_at'] === 'string' ? facts.runClock['started_at'] as string : null;

    setRunBusy(true);
    post(transport, null, 'timer/stop', {
      minutes: runMinutes(facts.runClock), entry_date: fixedDay, note: null,
      ...(startedAt !== null ? { started_at: startedAt } : {}),
    }, mintIdempotencyKey(deviceRandomBytes))
      .then(() => { setRunBusy(false); loadFacts(); })
      .catch((error: unknown) => { setRunBusy(false); setGoError(refusalOf(error)); });
  }

  function handleRunDiscard(): void {
    if (runBusy || transport === null) return;

    setRunBusy(true);
    post(transport, null, 'timer/discard', {}, mintIdempotencyKey(deviceRandomBytes))
      .then(() => { setRunBusy(false); loadFacts(); })
      .catch((error: unknown) => { setRunBusy(false); setGoError(refusalOf(error)); });
  }

  const live = transport !== null;
  const labels: PlanCloseLabels = {
    title: t('day_close_words_title'), lead: t('day_close_words_lead'),
    doneTitle: t('day_close_words_done_title'), groupPlanned: t('day_close_words_group_planned'),
    groupOffplan: t('day_close_words_group_offplan'), unfinishedTitle: t('day_close_words_unfinished_title'),
    unreachedTitle: t('day_close_words_unreached_title'), empty: t('day_close_words_empty'),
    noteLabel: t('day_close_words_note_label'), notePlaceholder: t('day_close_words_note_placeholder'),
    dismiss: t('close'), runStop: t('run_stop'), runDiscard: t('run_discard'),
    verbDone: t('day_close_verb_done'), verbTomorrow: t('day_close_verb_tomorrow'), verbLetgo: t('day_close_verb_letgo'),
    close: t('close'),
  };

  // O14, Z12: under a lens the four lists narrow, so the empty line and the totals answer for them too.
  const lists = { doneOnPlan: lensed(facts?.done.onPlan ?? []), doneOffPlan: lensed(facts?.done.offPlan ?? []), unfinished: lensed(facts?.unfinished ?? []), unreached: lensed(facts?.unreached ?? []) };
  const lensEmptied = lens !== null && Object.values(lists).every((rows) => rows.length === 0);

  const goLabel = facts?.closed ? t('day_close_save') : t('day_close_words_confirm');

  return (
    <SharedTokens>
      <View style={styles.screen} testID="plan-close-screen">
        {!live ? <Unavailable testID="plan-close-unavailable" line={detail.needsConnection} /> : null}
        {live && failed ? (
          <Unavailable testID="plan-close-unavailable" line={failedMessage ?? t('day_close_failed')} onRetry={loadFacts} retry={t('desktop_retry')} />
        ) : null}
        {live && !failed ? (
          <>
            <LensNote />
            {goError !== null ? (
              <View testID="plan-close-error"><Muted style={styles.line}>{goError}</Muted></View>
            ) : null}
            <PlanCloseModal
              bare
              streakText={facts ? t(streakKey(facts.streak), { count: facts.streak }) : ''}
              stateText={facts?.closed?.at ? t('day_close_closed_at', { time: facts.closed.at }) : ''}
              totalsText={facts && lens === null ? [facts.totals.planned, facts.totals.meetings, facts.totals.logged].filter((s) => s !== '').join(' · ') : ''}
              run={facts && facts.run !== '' ? { said: facts.run, canStop: facts.runCanStop, busy: runBusy } : null}
              doneOnPlan={lists.doneOnPlan.map((r) => toVM(r, [], rowBusy, rowSettled, rowRefusal))}
              doneOffPlan={lists.doneOffPlan.map((r) => toVM(r, [], rowBusy, rowSettled, rowRefusal))}
              unfinished={lists.unfinished.map((r) => toVM(r, verbsOf(facts?.canComplete ?? false, r.tomorrowOpen), rowBusy, rowSettled, rowRefusal))}
              unreached={lists.unreached.map((r) => toVM(r, verbsOf(facts?.canComplete ?? false, r.tomorrowOpen), rowBusy, rowSettled, rowRefusal))}
              empty={(facts?.empty ?? false) || lensEmptied}
              noteValue={noteValue}
              factsReady={facts !== null}
              goLabel={goLabel}
              busy={busy}
              labels={labels}
              onChangeNote={(next) => { noteEditedRef.current = true; setNoteValue(next); }}
              onClose={onClose}
              onGo={handleGo}
              onVerb={handleVerb}
              onOpenRow={handleOpenRow}
              onRunStop={handleRunStop}
              onRunDiscard={handleRunDiscard}
              icon={(name) => planGlyph(name, name === 'fas fa-moon')}
              noteMax={NOTE_MAX}
              testID="plan-close"
            />
            <FootPad testID="plan-close-foot" />
          </>
        ) : null}
      </View>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  line: { textAlign: 'center', padding: 16 },
}));
