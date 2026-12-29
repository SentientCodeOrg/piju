/**
 * `/focus` — the desktop's own Focus, mounted from the web's own Tier A
 * `FocusView` over `useFocusController` (D1 of
 * `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`), the
 * same hook the phone's `FocusScreen.tsx` now hosts. Runs offline, through
 * the queued writers `useFocusController` calls into directly
 * (`write.ts:1095-1296`).
 *
 * ⚠️ SELF-FETCHING, UNLIKE EVERY OTHER DESKTOP SCREEN. `DesktopWork.tsx`
 * ordinarily reads a projection once (`readLocal`) and hands this file plain
 * props; this one is mounted with only `db`/`today`/`revision`/`task`/`lens`
 * and reads `focusScreen()` itself, because that is what the shared hook
 * does for the phone too (D1 says so explicitly) — a second, parallel read
 * path here would fork the very logic this hook exists to keep in one place.
 *
 * ⚠️ NO NOTIFICATIONS, NO KEEP-AWAKE, NO HAPTICS — the phone's own extras,
 * left to `FocusScreen.tsx`. What this file owns instead: the window title's
 * countdown suffix (this step's own ask) and a `flash()` toast in place of
 * `Alert.alert`.
 *
 * ⚠️ THE COUNTDOWN IS ITS OWN SMALL TICKER, NOT A PORT OF THE PHONE'S
 * `useFocusTimer` — that hook is tied to `apps/mobile`'s own `useApp()` and to
 * `expo-notifications`; this ticks `reconcileRun` once a second the same way,
 * with nothing to reconcile INTO but a countdown and a title.
 *
 * ⚠️ THE DESCRIPTION IS THE WEB'S OWN `RenderedProse`, NOT `ProseHtml` —
 * `App/Focus.tsx`'s own choice, for the same reason: a Focus brief's
 * checkboxes must be live controls, not a picture of the Markdown.
 * `focusScreen()`'s task now carries `spaceId` (additive, `focus.ts`) so
 * `useDesktopProse` has a board to key its mentions/wiki-links read on, the
 * same `{tenantId, spaceId}` `DesktopTaskPanel` already reads by.
 *
 * ⚠️ `reconcileRun` also runs from `DesktopWork` itself — once when its db
 * opens and again on the window `focus` event — because this screen's own
 * ticker only reconciles a run while `/focus` is the route on screen. A run
 * that ends while the reader is elsewhere would otherwise sit unreconciled
 * until they happened to come back here.
 */

import { leave, arrive, restore } from '../../../../resources/js/web/cheer/cheer';
import { useFocusSwipe } from '../../../../resources/js/web/app/useFocusSwipe';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Db } from '@piju/core/store/db';
import { readFocusRun } from '@piju/core/store/store';
import { deviceClock } from '@piju/core/when/clock';
import { countdownLabel } from '@piju/core/when';
import { phaseAt } from '@piju/core/when/focusRun';
import { dayLabel } from '@piju/core/when/format';
import { reconcileRun } from '@piju/core/actions/write';
import { t } from '../../../../resources/js/lang/store.js';
import { FocusNavigation } from '@piju/ui/components/app/focus/FocusNavigation';
import { FocusView, type FocusStep, type FocusTask } from '@piju/ui/components/app/FocusView';
import { useFocusController } from '@piju/ui/components/app/focus/useFocusController';
import { focusLabels } from '@piju/ui/focus-labels';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { RenderedProse, type TickAnswer } from '../../../../resources/js/web/app/RenderedProse';
import { flash } from '../chrome/FlashHost';
import { htmlContext, richWords, useDesktopProse } from '../rich/ProseHtml';
import { imageFor, useImageHost } from '../rich/images';
import { desktopLocale } from '../screens/workLabels';
import type { TaskRef } from './shared';
import { toHtml } from '@piju/core/prose/html';

/** A run's own countdown and phase word — this file's tiny ticker, not the phone's `useFocusTimer`. */
function useRunClock(db: Db, revision: number): { clock: string; phase: string } | null {
  const labels = focusLabels(desktopLocale());
  const clock = useRef(deviceClock());
  const [running, setRunning] = useState<{ clock: string; phase: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = (): void => {
      void reconcileRun(db, clock.current, Date.now(), labels.focusTimerNote).then(() => readFocusRun(db)).then((run) => {
        if (!alive) return;
        if (run === null) { setRunning(null); return; }
        const phase = phaseAt(run, Date.now());
        if (phase === 'over') { setRunning(null); return; }
        const endsAt = phase === 'focus' ? run.focusEndsAt : run.breakEndsAt;
        setRunning({
          clock: countdownLabel((endsAt - Date.now()) / 1000),
          phase: phase === 'focus' ? labels.focusTimerFocusPhase : labels.focusTimerBreakPhase,
        });
      // A refused read (a closed db mid-teardown) skips this tick; the next
      // one, a second later, tries again rather than an unhandled rejection.
      }).catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => { alive = false; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, revision]);

  return running;
}

/**
 * The countdown in the window title while a run is on screen — this step's
 * own ask. ⚠️ GATED ON `running` ALONE, NOT `immersed` — the web writes it in
 * both phases (`FocusTimer.ts:231`, `paint()`); immersion only hides the
 * *page's* chrome (D9), and a break is exactly the moment a reader has
 * likely switched to another window to check the title for.
 */
function useTitleCountdown(running: { clock: string; phase: string } | null): void {
  const original = useRef<string | null>(null);

  useEffect(() => {
    if (running) {
      if (original.current === null) original.current = document.title;
      document.title = `${running.clock} · ${original.current}`;
    } else if (original.current !== null) {
      document.title = original.current;
      original.current = null;
    }
  }, [running]);

  // Restore on unmount (a route change away from Focus mid-run).
  useEffect(() => () => {
    if (original.current !== null) document.title = original.current;
  }, []);
}

export function Focus({
  db, today, revision, task, lens, lensNote, onOpenTask, onChanged,
}: {
  db: Db;
  today: string;
  revision: number;
  /** The route's own named task — an entry point, or "Open in focus". */
  task?: { tenantId: number; taskId: number };
  /** The rail's workspace lens — narrows the automatic pick only. */
  lens: number | null;
  /** `DesktopWork`'s own ready-built `<LensNote>`, the web's own `Focus.tsx:649`. */
  lensNote?: ReactNode;
  onOpenTask(task: TaskRef): void;
  /** Every write this screen makes — `DesktopWork.tsx:959`'s own nudge: a
   *  local re-read and a wake for sync (`onCommitted`). Without it a Focus
   *  write bumped only this screen's own `localRevision`, never told the
   *  rest of the app (or the sync coordinator) anything had changed. */
  onChanged?(): void;
}) {
  const focusWords = focusLabels(desktopLocale());
  const [localRevision, setLocalRevision] = useState(0);

  const touch = (): void => {
    setLocalRevision((value) => value + 1);
    onChanged?.();
  };

  const controller = useFocusController({
    db, today, revision: revision + localRevision,
    task: task ? { tenantId: task.tenantId, id: task.taskId } : null,
    lens,
    note: focusWords.focusTimerNote,
    onTouch: touch,
    onFailed: () => flash(focusWords.focusFailed, 'danger'),
  });
  const {
    screen, steps: controllerSteps, doneSteps, busySteps, busy, leaving, deferOpen, setDeferOpen,
    endedElsewhere, focusMinutes, breakMinutes, logTime, onStart, onStop, onDone, onDefer, onAnother, onStep, onTick,
  } = controller;

  const surface = useRef<HTMLDivElement>(null);
  const direction = useRef(1);
  const [swapping, setSwapping] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => {
    const card = surface.current?.querySelector('[data-testid="focus-card"]') ?? null;
    restore(card, []);
    if (card) arrive(card, [], direction.current);
  }, [screen?.task?.tenantId, screen?.task?.id]);
  const navigate = async (backwards: boolean) => {
    if (busy || leaving || swapping) return;
    direction.current = backwards ? -1 : 1;
    const card = surface.current?.querySelector('[data-testid="focus-card"]') ?? null;
    const hold = leave(card, [], direction.current);
    setSwapping(true);
    if (hold) await new Promise(resolve => window.setTimeout(resolve, hold));
    if (!mounted.current) return;
    try { await (backwards ? controller.onPrevious() : onAnother()); }
    finally { restore(card, []); setSwapping(false); }
  };

  const running = useRunClock(db, revision + localRevision);
  const immersed = running !== null && running.phase === focusWords.focusTimerFocusPhase;
  useTitleCountdown(running);

  // The web's own `body.tasks-focus-immersed` — `FocusTimer.ts`'s `present()`
  // — the desktop chrome already wears every selector `app.css` keys it to
  // (`.app-sidebar`, `.app-bar`), so no new CSS, only the class itself.
  useEffect(() => {
    document.body.classList.toggle('tasks-focus-immersed', immersed);

    return () => document.body.classList.remove('tasks-focus-immersed');
  }, [immersed]);

  const prose = useDesktopProse(db, screen?.task ? { tenantId: screen.task.tenantId, spaceId: screen.task.spaceId } : null, revision + localRevision);

  const preview = screen?.nextPreview;
  const previewProse = useDesktopProse(db, preview ? { tenantId: preview.tenantId, spaceId: preview.spaceId } : null, revision + localRevision);
  // Phase I: an attachment image in either description draws for real (`rich/images.ts`).
  // By the task's workspace, not its board's prose — that arrives after the first paint.
  const focusTenant = screen?.task?.tenantId;
  const previewTenant = preview?.tenantId;
  const descriptionImages = useImageHost(id => (focusTenant ? imageFor(focusTenant)(id) : undefined));
  const previewImages = useImageHost(id => (previewTenant ? imageFor(previewTenant)(id) : undefined));

  const onDescriptionTick = async (index: number): Promise<TickAnswer> => (
    (await onTick(index)) ? { ok: true } : { ok: false, stale: false, html: null }
  );

  const steps: FocusStep[] = controllerSteps.map((step) => ({ ...step, writes: { complete: '', reopen: '' } }));

  const focusTask: FocusTask | null = screen?.task
    ? {
      id: screen.task.id,
      title: screen.task.title,
      space: screen.task.spaceName === null ? null : focusWords.focusOnSpace.replaceAll(':space', screen.task.spaceName),
      due: {
        label: screen.task.dueDay === null ? focusWords.focusNoDate : dayLabel(screen.task.dueDay, today, desktopLocale()),
        late: screen.task.late,
      },
      openHref: '',
      writes: { complete: '', schedule: '', update: '', time: '' },
    }
    : null;

  const deferChoices = (screen?.deferChoices ?? []).map((choice) => ({
    key: choice.key,
    date: choice.date,
    label: choice.key === 'today' ? focusWords.focusDeferToday : choice.key === 'tomorrow' ? focusWords.focusDeferTomorrow : focusWords.focusDeferNextWeek,
  }));

  const startLabel = focusWords.focusTimerStart.replaceAll(':minutes', String(focusMinutes));
  const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

  const swipe = useFocusSwipe({ enabled: !immersed && !busy && !leaving && !swapping && !deferOpen,
    onNext: screen?.more ? () => void navigate(false) : undefined,
    onPrevious: controller.hasPrevious ? () => void navigate(true) : undefined });

  return (
    <>
      <AppBarPage title={focusWords.focus} heading={null} chips={<span>{focusWords.focusLead}</span>} actions={screen?.task && !immersed ? <FocusNavigation
        previousLabel={focusWords.focusPrevious} nextLabel={t('focus_next')} hasPrevious={controller.hasPrevious}
        hasNext={screen.more} disabled={busy || leaving || swapping} icon={icon}
        onPrevious={() => void navigate(true)} onNext={() => void navigate(false)} /> : null} />
      <div className={'tasks-focus' + (leaving ? ' is-leaving' : '')} data-testid="focus-surface" {...swipe} ref={surface}>
        {lensNote}
        <FocusView
          task={focusTask}
          steps={steps}
          wrapped={screen?.wrapped ?? false}
          more={screen?.more ?? false}
          nextTitle={screen?.nextTitle}
          nextPreview={preview ? {
            title: preview.title,
            space: preview.spaceName === null ? null : focusWords.focusOnSpace.replaceAll(':space', preview.spaceName),
            due: { label: preview.dueDay === null ? focusWords.focusNoDate : dayLabel(preview.dueDay, today, desktopLocale()), late: preview.late },
            steps: preview.steps,
            description: preview.description ? <div inert ref={previewImages} className="tasks-focus-description is-open"><div className="tasks-markdown tasks-focus-description-body" dangerouslySetInnerHTML={{ __html: toHtml(preview.description,
              previewProse ? { ...htmlContext(previewProse), image: 'attachments' }
                : { mention: () => null, unknown: richWords().mentionUnknown, image: 'attachments' }) }} /></div> : null,
          } : null}
          askedIsDone={(screen?.askedIsDone ?? false) || endedElsewhere}
          deferChoices={deferChoices}
          timer={{ minutes: focusMinutes, breakMinutes, logTime, today, startLabel }}
          empty={screen !== null && focusTask === null ? { title: focusWords.focusNone, hint: focusWords.focusNoneHint } : null}
          labels={{
            run: { duration: t('focus_run_duration'), hint: t('focus_run_duration_hint'), invalid: focusWords.focusMinutesInvalid, start: focusWords.focusTimerStart },
            done: focusWords.focusDone,
            notNow: focusWords.focusNotNow,
            notNowHint: focusWords.focusNotNowHint,
            another: focusWords.focusAnother,
            openInPage: focusWords.focusOpenTask,
            steps: focusWords.focusSteps,
            descriptionMore: focusWords.focusDescriptionMore,
            descriptionLess: focusWords.focusDescriptionLess,
            wrapped: focusWords.focusWrapped,
            askedDone: focusWords.focusAskedDone,
            timerStop: focusWords.focusTimerStop,
            timerFocusPhase: focusWords.focusTimerFocusPhase,
            timerBreakPhase: focusWords.focusTimerBreakPhase,
            timerDone: focusWords.focusTimerDone,
            timerBreakOver: focusWords.focusTimerBreakOver,
            timerNote: focusWords.focusTimerNote,
            timerLogFailed: focusWords.focusTimerLogFailed,
            failed: focusWords.focusFailed,
          }}
          description={screen?.description ? (
            <div ref={descriptionImages} style={{ display: 'contents' }}><RenderedProse expanded key={`${screen.task?.tenantId}:${screen.task?.id}`}
              html={toHtml(screen.description, prose
                ? { ...htmlContext(prose), image: 'attachments' }
                : { mention: () => null, unknown: richWords().mentionUnknown, image: 'attachments' })}
              canTick={screen.canTick}
              moreLabel={focusWords.focusDescriptionMore}
              lessLabel={focusWords.focusDescriptionLess}
              onTick={onDescriptionTick}
            /></div>
          ) : null}
          immersed={immersed}
          running={running}
          doneSteps={doneSteps}
          busySteps={busySteps}
          busy={busy}
          leaving={leaving}
          deferOpen={deferOpen}
          onDeferToggle={setDeferOpen}
          icon={icon}
          onDone={() => void onDone()}
          onDefer={(date) => void onDefer(date)}
          onAnother={() => void navigate(false)}
          navigationSlot={null}
          onOpen={() => { if (screen?.task) onOpenTask({ tenantId: screen.task.tenantId, taskId: screen.task.id }); }}
          onStep={(id, done) => void onStep(id, done)}
          onStart={minutes => void onStart(minutes)}
          onStop={() => void onStop()}
          testID="focus-screen"
        />
      </div>
    </>
  );
}
