/**
 * Focus, pushed over the tabs — the phone's own `/focus`.
 *
 * ⚠️ HOSTS `@piju/ui`'s `FocusView` (Tier A) OVER `@piju/core/view/focus`'s
 * `focusScreen()`, the same split every other screen keeps: the view knows
 * only props and callbacks, this file knows the store, the queue and the
 * timer. See `dev-docs/2026-09-23-mobile-focus.md`.
 *
 * ⚠️ `writes`/`openHref` ARE INERT (`''`) — the web's four endpoints do not
 * exist here, because every write goes through `@piju/core/actions/write`
 * straight into the local queue. `onOpen` opens the task drawer instead of a
 * Blade destination, through `onOpenDrawer`.
 *
 * ⚠️ `skipped` AND `doneSteps`/`busySteps` ARE THIS SCREEN'S OWN STATE, NOT THE
 * STORE'S (D5, D26). `focusScreen()` only ever returns OPEN steps, so
 * re-reading it on every tick would drop a step the reader just ticked; the
 * skip list is scoped to one visit of this screen, `FocusPick.php`'s own
 * `skipParam()` rule ported to screen state instead of a query string.
 *
 * ⚠️ `asked` SURVIVES DONE AND NOT NOW, AND IS DROPPED BY SHOW ME ANOTHER
 * (D5). It starts from the `task` prop — set when this screen was opened on a
 * named task (an entry point, or "Open in focus") — and is cleared only by
 * "Show me another"; Done and Not now leave it exactly where it was, so a
 * completed named task falls back through `askedIsDone` rather than silently
 * showing a different one.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useBreakpoint } from '@piju/ui';
import { ArrowLeft, ArrowRight, ArrowSquareOut, ArrowsClockwise, Check, CheckCircle, CheckSquare, Clock as ClockGlyph, Coffee, Play, Square } from 'phosphor-react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FocusView, focusPeek, type FocusStep, type FocusTask } from '@piju/ui/components/app/FocusView';
import { useFocusController } from '@piju/ui/components/app/focus/useFocusController';
import { readFocusRun } from '@piju/core/store/store';
import { dayLabel } from '@piju/core/when/format';
import { focusLabels } from '@piju/ui/focus-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

import { SharedTokens } from '../SharedTokens';
import { AppBar, useDone } from '../parts';
import { Prose } from '../Prose';
import { Glyph, ICON } from '../icons';
import { useMaterial } from '../surface';
import { FocusTimerGlass } from '../FocusTimerGlass';
import { useFocusDeck } from '../FocusDeck';
import { useFocusSparks } from '../FocusSparks';
import { colour, space, themed } from '../theme';
import { useApp } from '../state';
import { LensNote, useWorkspaceLens } from '../workspaceLens';
import { deviceRandomBytes } from '../platform';
import { knock } from '../haptics';
import { useFocusTimer } from '../focus-timer';
import { ensureFocusPermission, setFocusScreenMounted } from '../push';
import { cancelFocus, scheduleFocus, syncFocusNotifications } from '../focus-notify';

/**
 * `icon(glyph)` — `FocusView`/`StepList`'s own Font Awesome class strings,
 * turned into the one Phosphor glyph each one draws elsewhere in this app.
 *
 * ponytail: a five-way switch rather than a shared FA→Phosphor table, because
 * nothing else on the phone hosts an `icon(glyph: string)` Tier A view yet —
 * grow this into `icons.tsx` once a second one does.
 */
function glyphFor(name: string): React.ReactNode {
  switch (name) {
    case 'fas fa-mug-hot': return <Coffee size={28} color={colour.faint} />;
    case 'fas fa-play': return <Play size={14} weight="fill" color={colour.ink} />;
    case 'fas fa-check': return <Check size={14} weight="bold" color={colour.onAccent} />;
    case 'far fa-clock': return <ClockGlyph size={16} color={colour.ink} />;
    case 'fas fa-arrow-left': return <ArrowLeft size={18} color={colour.ink} />;
    case 'fas fa-arrow-right': return <ArrowRight size={18} color={colour.ink} />;
    case 'fas fa-rotate': return <ArrowsClockwise size={14} color={colour.ink} />;
    case 'fas fa-square-check': return <CheckSquare size={14} weight="fill" color={colour.forest} />;
    case 'far fa-square': return <Square size={14} color={colour.faint} />;
    // The footer's tiles (FocusView's phone footer): Open, and Done before a run.
    case 'fas fa-arrow-up-right-from-square': return <ArrowSquareOut size={16} color={colour.ink} />;
    case 'far fa-circle-check': return <CheckCircle size={16} weight="fill" color={colour.accent} />;
    default: return null;
  }
}

/** D20's own keep-awake tag, so this screen's hold never touches anybody else's. */
const KEEP_AWAKE_TAG = 'piju.focus';

/** The duration chips (P7); "Custom" reaches any other whole number. */
const DURATIONS = [15, 25, 45, 60] as const;

export function FocusScreen({ task, onBack, onOpenDrawer }: {
  /** Given, this screen opened on a named task — an entry point, or "Open in focus" (D22). */
  task?: { tenantId: number; id: number };
  onBack: () => void;
  onOpenDrawer: (task: { tenantId: number; id: number }) => void;
}): React.ReactElement {
  const app = useApp();
  const win = useWindowDimensions();
  // The scroll area's own height once laid out; until then the window less the header, so a card is never drawn at "no height".
  const [viewport, setViewport] = useState<number | null>(null);
  const labels = focusLabels(app.locale);
  const sayDone = useDone();
  // Focus is an immersive root route (tab bar hidden, D-series), not a
  // pushed nav-stack screen with its own safe-area header — nothing else
  // keeps the back chevron off the status bar, so this screen does.
  const insets = useSafeAreaInsets();
  // The web's cheer deck move, natively — see `FocusDeck.tsx`.
  // The card's share of the width is FocusView's own rule; the peeking card travels the deck less its peek.
  const deckWidth = win.width - 2 * space.lg;
  const deck = useFocusDeck(deckWidth - focusPeek(useBreakpoint()).peek);
  // Set by `onFailed`, so a swipe knows its move was refused and restores the card.
  const failed = useRef(false);
  // A finished step's sparks and word, from where the finger last came down —
  // the screen is the full-window root, so page points are layer points.
  const sparks = useFocusSparks(labels.focusCheer);
  const touched = useRef({ x: 0, y: 0 });

  // D16: the run ended early because its task was finished elsewhere or went away.
  //
  // ⚠️ D1'S HOOK OWNS asked/skipped, THE ADOPTION REMAP, THE SETTLE-BEFORE-
  // WRITE ORDER AND THE Start/Stop IN-FLIGHT GUARD — see its own docblock.
  // This screen keeps the RN-only halves: the timer's own tick (below), the
  // push/haptic/keep-awake side effects, and the Alert-based failure banner.
  const controller = useFocusController({
    db: app.db,
    today: app.today,
    revision: app.revision,
    task,
    // O14: the device-wide workspace lens narrows the automatic pick only, never a named task.
    lens: useWorkspaceLens(),
    clock: app.clock,
    note: labels.focusTimerNote,
    random: deviceRandomBytes,
    onTouch: app.touch,
    onFailed: () => {
      failed.current = true;
      Alert.alert(labels.focusFailed);
    },
    onStarted: async (shownTask) => {
      // D18: asked here, on the first Start press, never at launch.
      await ensureFocusPermission();
      const run = await readFocusRun(app.db);

      if (run) await scheduleFocus(run, labels, shownTask.title, app.clockFormat);
    },
    // Every settle — Done, Stop, Not now, Show me another — cancels the two
    // banners and the sticky notification along with the run itself (D17's
    // wiring). D16's own settle (a task finished elsewhere) goes through the
    // `useFocusTimer` callback below instead, because it is not this screen
    // pressing a button.
    onSettled: cancelFocus,
    // On the write that landed, never the press — the web's own order.
    onDone: (shownTask) => {
      deck.finish(screen?.more ?? false);
      sayDone(shownTask);
      knock('success');
    },
  });
  const {
    screen, steps: controllerSteps, doneSteps, busySteps, busy, leaving, deferOpen, setDeferOpen,
    endedElsewhere, markEndedElsewhere, focusMinutes, breakMinutes, logTime,
    onStart, onStop, onDone, onDefer, onAnother, hasPrevious, onPrevious, onStep, onTick,
  } = controller;
  const landed = (act: () => Promise<void>) => async (): Promise<boolean> => {
    failed.current = false;
    await act();

    return !failed.current;
  };

  // ⚠️ THE SHARED "RECONCILE THEN SYNC" SEAM (M2). `useFocusTimer` already
  // reconciles every tick and hands back its answer; this is the one place a
  // D16 settle (a task finished elsewhere, or gone) and a D17 phase change are
  // turned into notifications, through the same `syncFocusNotifications` the
  // launch and foreground calls in `state.tsx` share.
  const { running } = useFocusTimer((event, early) => {
    if (event === 'settled' && early) markEndedElsewhere(true);
    void syncFocusNotifications(app.db, Date.now(), event, labels, app.clockFormat);
  });

  // ⚠️ WHILE THIS SCREEN IS ON SCREEN, A FOCUS BANNER STAYS QUIET (D17): the
  // countdown is already drawn. `push.ts` reads this flag from every screen.
  // ⚠️ FOCUSED, NOT MOUNTED (D4): a route covered by another stays mounted.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return;

    setFocusScreenMounted(true);

    return () => setFocusScreenMounted(false);
  }, [focused]);

  const steps: FocusStep[] = controllerSteps.map((step) => ({ ...step, writes: { complete: '', reopen: '' } }));

  const focusTask: FocusTask | null = screen?.task
    ? {
      id: screen.task.id,
      title: screen.task.title,
      space: screen.task.spaceName === null ? null : labels.focusOnSpace.replaceAll(':space', screen.task.spaceName),
      due: {
        label: screen.task.dueDay === null ? labels.focusNoDate : dayLabel(screen.task.dueDay, app.today, app.locale),
        late: screen.task.late,
      },
      openHref: '',
      writes: { complete: '', schedule: '', update: '', time: '' },
    }
    : null;

  const deferChoices = (screen?.deferChoices ?? []).map((choice) => ({
    key: choice.key,
    date: choice.date,
    label: choice.key === 'today' ? labels.focusDeferToday : choice.key === 'tomorrow' ? labels.focusDeferTomorrow : labels.focusDeferNextWeek,
  }));

  const preview = screen?.nextPreview;
  const immersed = running !== null && running.phase === labels.focusTimerFocusPhase;
  const startLabel = labels.focusTimerStart.replaceAll(':minutes', String(focusMinutes));
  // D14: the SwiftUI morph only where Liquid Glass is real; otherwise FocusView's own buttons.
  const glass = useMaterial(false) === 'glass';

  // D20: the screen stays awake only while a focus phase is actually
  // counting down. `activateKeepAwakeAsync`/`deactivateKeepAwake` rather than
  // `useKeepAwake`, because that hook has no conditional form.
  //
  // ⚠️ BOTH SWALLOWED. Android throws with no foreground activity (a
  // backgrounded app still runs this effect's cleanup); `expo-keep-awake`'s
  // own `useKeepAwake` does the same.
  useEffect(() => {
    if (immersed && focused) {
      void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }

    return () => void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  }, [immersed, focused]);

  // The web's `clamp(320px, 100dvh - 240px, 640px)`, in points: the card fits the scroll area under the header and clears the home indicator.
  const cardSize = {
    deckWidth,
    height: Math.min(640, Math.max(320, (viewport ?? win.height - insets.top - 200) - 2 * space.lg - 32 - insets.bottom)),
  };

  return (
    <View style={styles.screen} onTouchStart={(event) => { touched.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }; }}>
      <View style={[styles.back, { paddingTop: insets.top + space.sm }]}>
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel={taskDetailLabels(app.locale).back}>
          <Glyph name="back" size={ICON.rail} color={colour.accentDeep} />
        </Pressable>
      </View>

      <AppBar title={labels.focus} note={labels.focusLead} />
      <LensNote />

      <ScrollView style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets onLayout={(event) => setViewport(event.nativeEvent.layout.height)}>
        <SharedTokens>
          {deck.hold(<FocusView
            task={focusTask}
            steps={steps}
            wrapped={screen?.wrapped ?? false}
            more={screen?.more ?? false}
            askedIsDone={(screen?.askedIsDone ?? false) || endedElsewhere}
            deferChoices={deferChoices}
            timer={{
              minutes: focusMinutes,
              breakMinutes,
              logTime,
              today: app.today,
              startLabel,
            }}
            // Nothing until the first read lands, rather than a frame of "nothing on your plate".
            empty={screen !== null && focusTask === null ? { title: labels.focusNone, hint: labels.focusNoneHint } : null}
            nextTitle={screen?.nextTitle}
            nextPreview={preview ? {
              title: preview.title,
              space: preview.spaceName === null ? null : labels.focusOnSpace.replaceAll(':space', preview.spaceName),
              due: { label: preview.dueDay === null ? labels.focusNoDate : dayLabel(preview.dueDay, app.today, app.locale), late: preview.late },
              steps: preview.steps,
              description: preview.description ? <Prose source={preview.description} /> : null,
            } : null}
            labels={{
              run: { duration: labels.focusRunDuration, hint: labels.focusRunDurationHint, invalid: labels.focusMinutesInvalid, start: labels.focusTimerStart, custom: mobileLabels(app.locale).repeatCustom },
              done: labels.focusDone,
              notNow: labels.focusNotNow,
              notNowHint: labels.focusNotNowHint,
              another: labels.focusAnother,
              // The phone opens the task's drawer, not a page.
              openInPage: labels.focusOpenTask,
              steps: labels.focusSteps,
              descriptionMore: labels.focusDescriptionMore,
              descriptionLess: labels.focusDescriptionLess,
              wrapped: labels.focusWrapped,
              askedDone: labels.focusAskedDone,
              timerStop: labels.focusTimerStop,
              timerFocusPhase: labels.focusTimerFocusPhase,
              timerBreakPhase: labels.focusTimerBreakPhase,
              timerDone: labels.focusTimerDone,
              timerBreakOver: labels.focusTimerBreakOver,
              timerNote: labels.focusTimerNote,
              timerLogFailed: labels.focusTimerLogFailed,
              failed: labels.focusFailed,
            }}
            description={
              screen?.description ? (
                <Prose key={screen.task?.id} source={screen.description} onToggleTask={screen.canTick ? onTick : undefined} />
              ) : null
            }
            immersed={immersed}
            running={running}
            doneSteps={doneSteps}
            busySteps={busySteps}
            busy={busy}
            leaving={leaving}
            deferOpen={deferOpen}
            onDeferToggle={setDeferOpen}
            icon={glyphFor}
            onDone={() => void onDone()}
            onDefer={(date) => void onDefer(date)}
            onAnother={() => deck.leave('next', landed(onAnother))}
            navigationSlot={null}
            durations={DURATIONS}
            onOpen={() => { if (screen?.task) onOpenDrawer({ tenantId: screen.task.tenantId, id: screen.task.id }); }}
            onStep={(id, done) => void landed(() => onStep(id, done))().then((ok) => {
              // Closing one, never reopening one — a correction earns nothing (the web's rule).
              if (ok && !done) sparks.fire(touched.current);
            })}
            onStart={(minutes) => void onStart(minutes)}
            onStop={() => void onStop()}
            // Liquid Glass: the morphing button takes the footer's Start slot with the typed minutes, and stays mounted as the clock.
            startSlot={glass ? ({ minutes, valid }) => (
              <View style={styles.glass}>
                <FocusTimerGlass
                  running={running}
                  immersed={immersed}
                  startLabel={labels.focusTimerStart.replaceAll(':minutes', String(minutes))}
                  stopLabel={labels.focusTimerStop}
                  onStart={() => { if (valid && !busy) void onStart(minutes); }}
                  onStop={() => void onStop()}
                />
              </View>
            ) : undefined}
            deckPiece={deck.piece}
            cardSize={cardSize}
            testID="focus-screen"
          />, {
            empty: focusTask === null,
            enabled: focusTask !== null && !immersed && !busy && !leaving,
            hasPrevious,
            hasNext: screen?.more ?? false,
            previousLabel: labels.focusPrevious,
            nextLabel: labels.focusNext,
            screen,
            onNext: landed(onAnother),
            onPrevious: landed(onPrevious),
          })}
        </SharedTokens>

      </ScrollView>

      {sparks.layer}
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  back: { paddingHorizontal: space.lg, paddingTop: space.sm, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const },
  body: { flex: 1 },
  content: { padding: space.lg },
  // Shrinks too: the glass is as wide as SwiftUI was last told, and must follow the card back down.
  glass: { width: '100%' },
}));
