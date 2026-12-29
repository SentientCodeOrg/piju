/** Online day and week bookends, hosted with the same Tier A views as web and mobile. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { PRIORITY_MAX, weekIntentionsOf } from '@piju/core/view/dayFocus';
import { OnlineError, post, read } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { PlanCloseModal, type PlanCloseRowVM, type PlanCloseVerb } from '@piju/ui/components/app/plan/PlanCloseModal';
import { clockOf, factsFrom as closeFactsFrom, streakKey as closeStreakKey, verbsOf, type PlanCloseFacts, type PlanCloseRow, type PlanCloseWireBody } from '@piju/ui/components/app/plan/PlanCloseFacts';
import { PlanWeekOpenModal } from '@piju/ui/components/app/plan/PlanWeekOpenModal';
import { PlanWeekCloseModal } from '@piju/ui/components/app/plan/PlanWeekCloseModal';
import { factsFrom as weekFactsFrom, streakKey as weekStreakKey, type PlanWeekFacts, type PlanWeekWireBody } from '@piju/ui/components/app/plan/PlanWeekFacts';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { desktopLocale } from '../screens/workLabels';

export type PlanReview = { kind: 'day'; day: string } | { kind: 'week-open' | 'week-close'; monday: string };
type TaskRef = { tenantId: number; taskId: number };
const t = planCloseT(desktopLocale());
const icon = (name: string) => <i className={name} aria-hidden="true" />;
const errorText = (error: unknown, fallback: string) => error instanceof OnlineError ? error.message : fallback;

function ReviewLayer({ onClose, children }: { onClose(): void; children: React.ReactNode }) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);
  return createPortal(<div className="desktop-plan-review-overlay" onClick={onClose}>
    <div className="desktop-plan-review" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}>{children}</div>
  </div>, document.body);
}

function DayReview({ day, transport, onClose, onChanged, onOpenTask, onComplete }: {
  day: string; transport: Transport; onClose(): void; onChanged(): void;
  onOpenTask(task: TaskRef): void; onComplete(task: TaskRef): Promise<boolean>;
}) {
  const [facts, setFacts] = useState<PlanCloseFacts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [runBusy, setRunBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});
  const [settled, setSettled] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Record<string, string>>({});
  const seeded = useRef(false);
  const edited = useRef(false);
  const rowKey = (id: number, tenantId: number | null | undefined) => `${tenantId ?? ''}:${id}`;

  const load = () => {
    void read<PlanCloseWireBody>(transport, `plan/close/facts?day=${encodeURIComponent(day)}`).then(body => {
      const next = closeFactsFrom(body);
      if (!next) throw new Error(t('day_close_failed'));
      setFacts(next);
      setError(null);
      if (!seeded.current) { seeded.current = true; if (!edited.current) setNote(next.closed?.note ?? ''); }
    }).catch((reason: unknown) => setError(errorText(reason, t('day_close_failed'))));
  };
  useEffect(load, [transport, day]);

  const runWrite = (path: string, body: Record<string, unknown>) => {
    if (runBusy) return;
    setRunBusy(true); setError(null);
    void post(transport, null, path, body, mintIdempotencyKey()).then(() => {
      setRunBusy(false); load(); onChanged();
    }).catch((reason: unknown) => { setRunBusy(false); setError(errorText(reason, t('save_failed'))); });
  };
  const verb = (taskId: number, what: PlanCloseVerb, tenantId?: number | null) => {
    const key = rowKey(taskId, tenantId);
    setRefused(prev => { const next = { ...prev }; delete next[key]; return next; });
    if (what === 'letgo') { setSettled(prev => ({ ...prev, [key]: t('day_close_said_letgo') })); return; }
    setRowBusy(prev => ({ ...prev, [key]: true }));
    const action = what === 'done'
      ? tenantId ? onComplete({ tenantId, taskId }).then(ok => {
          if (!ok) throw new Error(t('save_failed'));
          onChanged();
          return t('day_close_said_done');
        }) : Promise.reject(new Error(t('day_close_failed')))
      : post(transport, null, 'plan/close/tomorrow', { task_id: taskId, day, client_token: mintIdempotencyKey() }, mintIdempotencyKey())
        .then(body => t('day_close_said_tomorrow', { when: typeof body.said === 'string' ? body.said : '' }));
    void action.then(said => setSettled(prev => ({ ...prev, [key]: said })))
      .catch((reason: unknown) => setRefused(prev => ({ ...prev, [key]: errorText(reason, t('save_failed')) })))
      .finally(() => setRowBusy(prev => ({ ...prev, [key]: false })));
  };
  const vm = (row: PlanCloseRow, verbs: readonly PlanCloseVerb[]): PlanCloseRowVM => {
    const key = rowKey(row.taskId, row.tenantId);
    return { ...row, verbs, busy: rowBusy[key] === true, settled: settled[key] ?? null, refusal: refused[key] ?? null,
      // Native navigation uses the tenant-bearing callback, never a web URL.
      url: '' };
  };
  const close = () => {
    if (busy || !facts) return;
    setBusy(true); setError(null);
    void post(transport, null, 'plan/close', { day, note }, mintIdempotencyKey()).then(body => {
      setFacts(prev => prev ? { ...prev, closed: {
        at: typeof body.close === 'object' && body.close && 'closed_at' in body.close ? clockOf(String(body.close.closed_at)) : null,
        note: typeof body.close === 'object' && body.close && 'note' in body.close ? String(body.close.note) : '',
      }, streak: Math.max(0, Math.round(Number(body.streak)) || 0) } : prev);
      setBusy(false); onChanged();
    }).catch((reason: unknown) => { setBusy(false); setError(errorText(reason, t('save_failed'))); });
  };
  const rawMinutes = Number(facts?.runClock?.['proposed_minutes']) || Number(facts?.runClock?.['elapsed_minutes']) || 1;
  const runMinutes = Math.max(1, Math.round(rawMinutes));
  const startedAt = facts?.runClock?.['started_at'];
  return <ReviewLayer onClose={onClose}>
    {error && <p role="alert" className="desktop-plan-review-error">{error}</p>}
    <PlanCloseModal noteMax={500} streakText={facts ? t(closeStreakKey(facts.streak), { count: facts.streak }) : ''}
      stateText={facts?.closed?.at ? t('day_close_closed_at', { time: facts.closed.at }) : ''}
      totalsText={facts ? [facts.totals.planned, facts.totals.meetings, facts.totals.logged].filter(Boolean).join(' · ') : ''}
      run={facts?.run ? { said: facts.run, canStop: facts.runCanStop, busy: runBusy } : null}
      doneOnPlan={(facts?.done.onPlan ?? []).map(row => vm(row, []))}
      doneOffPlan={(facts?.done.offPlan ?? []).map(row => vm(row, []))}
      unfinished={(facts?.unfinished ?? []).map(row => vm(row, verbsOf(facts?.canComplete ?? false, row.tomorrowOpen)))}
      unreached={(facts?.unreached ?? []).map(row => vm(row, verbsOf(facts?.canComplete ?? false, row.tomorrowOpen)))}
      empty={facts?.empty ?? false} noteValue={note} factsReady={facts !== null}
      goLabel={facts?.closed ? t('day_close_save') : t('day_close_words_confirm')} busy={busy}
      labels={{ title: t('day_close_words_title'), lead: t('day_close_words_lead'), doneTitle: t('day_close_words_done_title'),
        groupPlanned: t('day_close_words_group_planned'), groupOffplan: t('day_close_words_group_offplan'),
        unfinishedTitle: t('day_close_words_unfinished_title'), unreachedTitle: t('day_close_words_unreached_title'),
        empty: t('day_close_words_empty'), noteLabel: t('day_close_words_note_label'), notePlaceholder: t('day_close_words_note_placeholder'),
        dismiss: t('close'), runStop: t('run_stop'), runDiscard: t('run_discard'), verbDone: t('day_close_verb_done'),
        verbTomorrow: t('day_close_verb_tomorrow'), verbLetgo: t('day_close_verb_letgo'), close: t('close') }}
      onChangeNote={value => { edited.current = true; setNote(value); }} onClose={onClose} onGo={close} onVerb={verb}
      onOpenRow={(taskId, tenantId) => { if (tenantId) { onClose(); onOpenTask({ tenantId, taskId }); } }}
      onRunStop={() => runWrite('timer/stop', { minutes: runMinutes, entry_date: day, note: null,
        ...(typeof startedAt === 'string' ? { started_at: startedAt } : {}) })}
      onRunDiscard={() => runWrite('timer/discard', {})} icon={icon} testID="desktop-plan-close" />
  </ReviewLayer>;
}

/**
 * "What this week is for", from the saved `week_intentions` rows and saved through the queue (`week.intentions`): it opens and
 * saves offline, which is why it reads no facts and needs no transport. A refusal keeps the draft on screen.
 */
function WeekOpenReview({ db, monday, onSave, onClose }: {
  db: Db; monday: string; onSave(titles: string[]): Promise<string | null>; onClose(): void;
}) {
  const [lines, setLines] = useState<string[]>(Array(5).fill(''));
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const [movedSaid, setMovedSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edited = useRef(false);
  useEffect(() => {
    let alive = true;
    void weekIntentionsOf(db, monday).then(rows => {
      if (!alive) return;
      if (!edited.current) setLines(rows);
      setReady(true);
    // A failed local read leaves the empty lines to write over, not a dead Save: the reader can still state the week.
    }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [db, monday]);
  const move = (index: number, direction: 'up' | 'down') => {
    const to = index + (direction === 'up' ? -1 : 1);
    if (to < 0 || to >= lines.length) return;
    edited.current = true;
    setLines(prev => { const next = [...prev]; [next[index], next[to]] = [next[to], next[index]]; return next; });
    setVersion(v => v + 1); setMovedSaid(t('week_open_moved', { n: to + 1 }));
  };
  const save = () => {
    if (busy || !ready) return;
    setBusy(true); setError(null);
    void onSave(lines).then(refused => {
      setBusy(false);
      if (refused === null) onClose(); else setError(refused);
    });
  };
  return <ReviewLayer onClose={onClose}>
    {error && <p role="alert" className="desktop-plan-review-error">{error}</p>}
    <PlanWeekOpenModal titleMax={PRIORITY_MAX} values={lines} busy={busy} factsReady={ready}
      fieldVersion={version} movedSaid={movedSaid} labels={{ title: t('week_open_words_title'), lead: t('week_open_words_lead'),
        placeholder: t('week_open_words_placeholder'), lineLabel: n => t('week_open_words_label', { n }),
        moveUp: n => t('week_open_words_move_up', { n }), moveDown: n => t('week_open_words_move_down', { n }),
        save: t('week_open_words_save'), close: t('close') }}
      onChangeLine={(i, value) => { edited.current = true; setLines(prev => { const next = [...prev]; next[i] = value; return next; }); }}
      onMove={move} onClose={onClose} onSave={save} icon={icon} testID="desktop-plan-week-open" />
  </ReviewLayer>;
}

function WeekReview({ monday, transport, onClose, onChanged, onOpenTask, onComplete, onFlags }: {
  monday: string; transport: Transport; onClose(): void; onChanged(): void;
  onOpenTask(task: TaskRef): void; onComplete(task: TaskRef): Promise<boolean>;
  onFlags(task: TaskRef, flags: { snoozed_until?: string; parked?: boolean }): Promise<boolean>;
}) {
  const [facts, setFacts] = useState<PlanWeekFacts | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [heldBusy, setHeldBusy] = useState<Record<number, boolean>>({});
  const [heldRefusal, setHeldRefusal] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  // The review step's rows, by `tenant:task`.
  const [reviewBusy, setReviewBusy] = useState<Record<string, boolean>>({});
  const [reviewSettled, setReviewSettled] = useState<Record<string, string>>({});
  const [reviewRefused, setReviewRefused] = useState<Record<string, string>>({});
  const seeded = useRef(false);
  const edited = useRef(false);
  useEffect(() => {
    let alive = true;
    void read<PlanWeekWireBody>(transport, `plan/week/facts?monday=${encodeURIComponent(monday)}`).then(body => {
      if (!alive) return;
      const next = weekFactsFrom(body);
      if (!next) throw new Error(t('week_close_failed'));
      setFacts(next); setError(null);
      if (!seeded.current) {
        seeded.current = true;
        if (!edited.current) setNote(next.note);
      }
    }).catch((reason: unknown) => { if (alive) setError(errorText(reason, t('week_close_failed'))); });
    return () => { alive = false; };
  }, [monday, transport]);
  const save = () => {
    if (busy || !facts) return;
    setBusy(true); setError(null);
    void post(transport, null, 'plan/week/close', { monday, note }, mintIdempotencyKey())
      .then(body => {
        setBusy(false); onChanged();
        setFacts(prev => prev ? { ...prev, closed: true,
          closedSaid: typeof body.closed_said === 'string' ? body.closed_said : '',
          streak: Math.max(0, Math.round(Number(body.streak)) || 0) } : prev);
      }).catch((reason: unknown) => { setBusy(false); setError(errorText(reason, t('save_failed'))); });
  };
  const reviewVerb = (taskId: number, what: PlanCloseVerb, tenantId?: number | null) => {
    const review = facts?.review;
    const key = `${tenantId ?? ''}:${taskId}`;
    if (!review) return;
    setReviewRefused(prev => { const next = { ...prev }; delete next[key]; return next; });
    if (what === 'letgo') { setReviewSettled(prev => ({ ...prev, [key]: t('day_close_said_letgo') })); return; }
    if (!tenantId) { setReviewRefused(prev => ({ ...prev, [key]: t('save_failed') })); return; }
    setReviewBusy(prev => ({ ...prev, [key]: true }));
    const action: Promise<string> = what === 'done'
      ? onComplete({ tenantId, taskId }).then(ok => { if (!ok) throw new Error(t('save_failed')); onChanged(); return t('day_close_said_done'); })
      : what === 'tomorrow'
        ? post(transport, null, 'plan/close/tomorrow', { task_id: taskId, client_token: mintIdempotencyKey() }, mintIdempotencyKey())
          .then(body => t('day_close_said_tomorrow', { when: typeof body.said === 'string' ? body.said : '' }))
        // Through the local store and queue, as the row menu does: My tasks and Home hide it at once.
        : onFlags({ tenantId, taskId }, what === 'snooze' ? { snoozed_until: review.snoozeUntil } : { parked: true })
          .then(ok => { if (!ok) throw new Error(t('save_failed')); onChanged(); return what === 'snooze' ? review.snoozeSaid : review.somedayLabel; });
    void action.then(said => setReviewSettled(prev => ({ ...prev, [key]: said })))
      .catch((reason: unknown) => setReviewRefused(prev => ({ ...prev, [key]: errorText(reason, t('save_failed')) })))
      .finally(() => setReviewBusy(prev => ({ ...prev, [key]: false })));
  };
  const reviewVm = (row: PlanCloseRow): PlanCloseRowVM => {
    const key = `${row.tenantId ?? ''}:${row.taskId}`;
    const verbs: PlanCloseVerb[] = [...(facts?.review?.canComplete ? ['done' as const] : []), ...(row.tomorrowOpen ? ['tomorrow' as const] : []), 'snooze', 'someday', 'letgo'];
    return { ...row, verbs, busy: reviewBusy[key] === true, settled: reviewSettled[key] ?? null, refusal: reviewRefused[key] ?? null, url: '' };
  };
  const review = facts?.review ?? null;
  const held = (position: number, value: boolean) => {
    if (heldBusy[position]) return;
    setHeldBusy(prev => ({ ...prev, [position]: true }));
    setHeldRefusal(prev => { const next = { ...prev }; delete next[position]; return next; });
    void post(transport, null, 'plan/week/intentions/held', { monday, position, held: value }, mintIdempotencyKey())
      .then(body => {
        const answer = body.intention as { held?: unknown } | undefined;
        setFacts(prev => prev ? { ...prev, lines: prev.lines.map(row => row.position === position ? { ...row, held: answer?.held === true } : row) } : prev);
        onChanged();
      }).catch((reason: unknown) => setHeldRefusal(prev => ({ ...prev, [position]: errorText(reason, t('save_failed')) })))
      .finally(() => setHeldBusy(prev => ({ ...prev, [position]: false })));
  };
  return <ReviewLayer onClose={onClose}>
    {error && <p role="alert" className="desktop-plan-review-error">{error}</p>}
    <PlanWeekCloseModal noteMax={500} streakText={facts ? t(weekStreakKey(facts.streak), { count: facts.streak }) : ''}
        stateText={facts?.closedSaid ?? ''} totalsText={facts?.totals.join(' · ') ?? ''} goalText={facts?.goal ?? ''}
        intentions={(facts?.lines ?? []).map(row => ({ ...row, busy: heldBusy[row.position] === true, refusal: heldRefusal[row.position] ?? null }))}
        days={facts?.days ?? []} empty={facts?.empty ?? false} noteValue={note} factsReady={facts !== null}
        review={review ? { sections: [
          { key: 'overdue', title: t('week_review_overdue'), rows: review.overdue.map(reviewVm) },
          { key: 'returning', title: t('week_review_returning'), rows: review.returning.map(reviewVm) },
          { key: 'stale', title: t('week_review_stale'), rows: review.stale.map(reviewVm) },
        ].filter(section => section.rows.length > 0), footnote: review.somedaySaid,
          verbLabels: { done: t('day_close_verb_done'), tomorrow: t('day_close_verb_tomorrow'), letgo: t('day_close_verb_letgo'),
            snooze: t('week_review_snooze_week'), someday: review.somedayLabel },
          onVerb: reviewVerb, onOpenRow: (taskId, tenantId) => { if (tenantId) { onClose(); onOpenTask({ tenantId, taskId }); } } } : null}
        goLabel={facts?.closed ? t('week_close_save') : t('week_close_words_confirm')} busy={busy}
        labels={{ title: t('week_close_words_title'), lead: t('week_close_words_lead'),
          intentionsTitle: t('week_close_words_intentions_title'), daysTitle: t('week_close_words_days_title'),
          empty: t('week_close_words_empty'), noteLabel: t('week_close_words_note_label'), notePlaceholder: t('week_close_words_note_placeholder'),
          dismiss: t('close'), held: t('week_close_held'), dayClosed: t('week_close_day_closed'), close: t('close') }}
        onChangeNote={value => { edited.current = true; setNote(value); }} onToggleHeld={held} onClose={onClose} onGo={save}
        icon={icon} testID="desktop-plan-week-close" />
  </ReviewLayer>;
}

export function PlanReviews({ review, db, transport, onClose, onChanged, onSaveIntentions, onOpenTask, onComplete, onFlags }: {
  review: PlanReview; onClose(): void; onChanged(): void;
  /** Week-open only: reads `db` and saves through this (a queued `week.intentions`), so it needs no `transport`. `null` when saved. */
  db?: Db; onSaveIntentions?(monday: string, titles: string[]): Promise<string | null>;
  /** The day close and the week close read facts from the server: online only. */
  transport?: Transport;
  onOpenTask(task: TaskRef): void; onComplete(task: TaskRef): Promise<boolean>;
  onFlags(task: TaskRef, flags: { snoozed_until?: string; parked?: boolean }): Promise<boolean>;
}) {
  if (review.kind === 'week-open') {
    return db && onSaveIntentions
      ? <WeekOpenReview db={db} monday={review.monday} onSave={titles => onSaveIntentions(review.monday, titles)} onClose={onClose} />
      : null;
  }
  if (!transport) return null;
  return review.kind === 'day'
    ? <DayReview day={review.day} transport={transport} onClose={onClose} onChanged={onChanged} onOpenTask={onOpenTask} onComplete={onComplete} />
    : <WeekReview monday={review.monday} transport={transport} onClose={onClose} onChanged={onChanged} onOpenTask={onOpenTask} onComplete={onComplete} onFlags={onFlags} />;
}
