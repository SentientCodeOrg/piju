/**
 * The three Home extras the web has and the phone lacked: the stale review ("Still relevant?"),
 * the Today glance line and the getting-started checklist. Each is its own component so Home
 * reads nothing (and the Today lens costs nothing) until the reader is actually looking at it.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { DayHead } from '@piju/ui/components/app/home/DayHead';
import { StaleReview, type StaleWhen } from '@piju/ui/components/app/home/StaleReview';
import { GettingStarted, type GettingStartedShape } from '@piju/ui/components/app/home/GettingStarted';
import { hhmm } from '@piju/ui/components/app/mine/agendaCalc';
import { homeLabels } from '@piju/ui/home-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { completeTask, deleteTask, scheduleTask, setDayPriority, setTaskFlags } from '@piju/core/actions/write';
import { readMark, writeMark } from '@piju/core/store/store';
import { planScreen } from '@piju/core/view/plan';
import { todayGlance, type GlanceRow } from '@piju/core/view/todayGlance';
import { MILESTONE, type Card } from '@piju/core/view/cards';
import type { DayFocus } from '@piju/core/view/dayFocus';
import { addDays, daysBetween } from '@piju/core/when/day';
import { dayShortcuts } from '@piju/core/when/pick';
import { deletePreview } from '@piju/core/view/drawer';
import { clockLabel, clockTime, durationLabel } from '@piju/core/when/format';
import { minutesOf } from '@piju/core/when/time';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { post, read } from '@piju/core/wire/online';

import { completedTaskNews, toggleCard, useDone } from '../parts';
import { confirmDelete } from '../TaskActions';
import { openHref } from '../openHref';
import { Glyph, ICON } from '../icons';
import { deviceRandomBytes } from '../platform';
import { pinWords } from '../pinning';
import { useApp, useView } from '../state';
import { colour, space } from '../theme';
import { useNowMinute } from '../useNowMinute';
import { useCalendarEvents } from './calendarEvents';

/** The reader's stale tasks, one at a time, over a snapshot taken when the review opened. */
export function StaleReviewHost({ cards, onClose }: { cards: Card[]; onClose: () => void }): React.ReactElement {
  const app = useApp();
  const sayDone = useDone();
  const words = homeLabels(app.locale);
  const undo = taskDetailLabels(app.locale).undo;
  // ⚠️ A SNAPSHOT: every write below re-queries Home, and the live list would shrink under the index.
  const [snapshot] = useState(cards);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const items = snapshot.map((card) => ({
    id: card.id, title: card.title, where: card.spaceName ?? null,
    meta: words.daysLate(Math.max(1, daysBetween(card.dueDate as string, app.today))),
    due: card.dueDate, time: card.dueTime,
  }));

  // ⚠️ ACTS ON snapshot[index], NEVER ON THE ID IT IS HANDED: two workspaces can both hold a task 6.
  const run = async (write: (card: Card) => Promise<void>): Promise<void> => {
    const card = snapshot[index];

    if (!card || busy) return;

    setBusy(true);
    try {
      await write(card);
      app.touch();
      setIndex((was) => was + 1);
    } catch {
      // The outbox keeps what was queued; a refused read is retried by the next press.
    } finally {
      setBusy(false);
    }
  };

  const reschedule = (when: StaleWhen): Promise<void> => run(async (card) => {
    // ⚠️ SOMEDAY PARKS THE TASK AND KEEPS ITS DATE (owner decision), as the web's review does.
    if (when === 'someday') {
      await setTaskFlags(app.db, card.tenantId, card.id, { parked: true });
      sayDone({
        tenantId: card.tenantId, id: card.id,
        note: pinWords(app.locale).someday,
        action: {
          label: undo,
          run: () => {
            void (async () => {
              await setTaskFlags(app.db, card.tenantId, card.id, { parked: false });
              app.touch();
            })();
          },
        },
      });
      return;
    }

    // ⚠️ "NEXT WEEK" IS WhenSheet's: `dayShortcuts()`' own `next-week`, a week past the reader's week start.
    const due = when === 'tomorrow' ? addDays(app.today, 1) : dayShortcuts(app.today, app.first).find((one) => one.key === 'next-week')?.day ?? null;

    await scheduleTask(app.db, card.tenantId, card.id, { due_date: due });
    sayDone({
      tenantId: card.tenantId, id: card.id,
      note: mobileLabels(app.locale).dueChanged,
      action: {
        label: undo,
        run: () => {
          // The time goes back too: clearing a date cleared the time with it.
          void (async () => {
            await scheduleTask(app.db, card.tenantId, card.id, { due_date: card.dueDate, ...(card.dueDate && card.dueTime ? { due_time: card.dueTime } : {}) });
            app.touch();
          })();
        },
      },
    });
  });

  return (
    <StaleReview
      items={items} index={index} labels={words.review} busy={busy}
      onReschedule={(_id, when) => void reschedule(when)}
      onDone={() => void run(async (card) => {
        await completeTask(app.db, card.tenantId, card.id);
        sayDone(await completedTaskNews(app, card));
      })}
      // ⚠️ THE PHONE'S OWN DELETE, not a second one: the same confirm (bin note, sub-tasks question) as the task menu.
      onDrop={() => {
        const card = snapshot[index];

        if (!card || busy) return;

        void deletePreview(app.db, card.tenantId, card.id).then((known) => confirmDelete(taskDetailLabels(app.locale), known, (subtasks) => {
          void run(async (target) => { await deleteTask(app.db, target.tenantId, target.id, undefined, subtasks); });
        }));
      }}
      onSkip={() => setIndex((was) => was + 1)}
      onClose={onClose}
      testID="home-stale-review"
    />
  );
}

/** "Next: Standup in 45 m · 2 h free after 14:00 · 3 h planned", or null when there is nothing to say. */
export function glanceLine(rows: GlanceRow[], now: number, hours: { start: string; end: string }, clock: '24h' | '12h', words: ReturnType<typeof mobileLabels>): string | null {
  const glance = todayGlance(rows, now, hours);
  // One pass, so a value that itself holds ":time" is never substituted again.
  const fill = (line: string, values: Record<string, string>) => line.replace(/:([a-z]+)/g, (whole, name: string) => values[name] ?? whole);
  const parts = [
    glance.next === null ? null
      : glance.next.running ? fill(words.glanceNow, { title: glance.next.title })
        : fill(words.glanceNext, { title: glance.next.title, time: durationLabel(glance.next.inMinutes) }),
    glance.freeMinutes > 0 && glance.freeFrom !== null ? fill(words.glanceFree, { free: durationLabel(glance.freeMinutes), from: clockLabel(glance.freeFrom, clock) }) : null,
    glance.plannedMinutes > 0 ? fill(words.glancePlanned, { planned: durationLabel(glance.plannedMinutes) }) : null,
  ].filter((part): part is string => part !== null);

  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * The day sheet's masthead: the date, the headline sentence and the glance as its ONE subline. The glance is
 * "Next: Standup in 45 m · 2 h free after 14:00 · 3 h planned" and never a count the headline already says; with
 * nothing next, free or planned there is no subline at all. Its own component so the plan read (and the minute
 * tick) re-render this block alone, not the whole page.
 */
export function HomeDayHead({ cards, lens, phoneEvents, date, headline }: {
  cards: Card[] | null; lens: number | null; phoneEvents: Parameters<typeof useCalendarEvents>[0]; date: string; headline: string;
}): React.ReactElement {
  const app = useApp();
  const now = useNowMinute(app.today, app.today);
  const events = useCalendarEvents(phoneEvents, app.today, app.today);
  // Read once the day's cards are there: until then there is no glance to draw, so the first render does not pay for it.
  // ponytail: planScreen reads backlog+week too; a blocks-only read if Home feels slow
  const loaded = cards !== null;
  const plan = useView((held) => (loaded ? planScreen(held.db, held.today, held.today, { lens }).catch(() => null) : Promise.resolve(null)), [lens, loaded]);
  let line: string | null = null;

  if (cards !== null && plan !== null) {
    const rows: GlanceRow[] = [
      ...cards.flatMap((card) => (clockTime(card.dueTime) === null ? [] : [{ type: 'task', time: clockTime(card.dueTime) as string, minutes: card.durationMinutes ?? 0, title: card.title, done: card.done }])),
      ...plan.blocks.map((block) => ({ type: 'time_block', time: hhmm(block.start), minutes: block.minutes, title: block.title ?? block.taskTitle ?? '', done: block.done })),
      ...events.chipsFor(app.today).flatMap(({ chip }) => (chip.due === app.today && minutesOf(chip.time) !== null
        ? [{ type: 'meeting', time: chip.time as string, minutes: chip.minutes ?? 60, title: chip.title, done: false }] : [])),
    ];

    line = glanceLine(rows, now, { start: hhmm(plan.window.start), end: hhmm(plan.window.end) }, app.clockFormat, mobileLabels(app.locale));
  }

  return <DayHead date={date} headline={headline} subline={line} testID="home-day-head" />;
}

/** Local mark: the server has answered "no checklist" once (dismissed, done or too old) — never ask again. */
export const CHECKLIST_MARK = 'home_checklist_gone';

/** The getting-started checklist, online only. */
export function HomeChecklist({ lens, onOpenCapture, onSeeAllDue, onOpenPlan, onOpenSpaces }: {
  lens: number | null; onOpenCapture: () => void; onSeeAllDue?: () => void; onOpenPlan?: () => void; onOpenSpaces?: () => void;
}): React.ReactElement | null {
  const app = useApp();
  const [data, setData] = useState<GettingStartedShape | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const transport = app.transport;

    if (!transport) return undefined;

    let live = true;

    void (async () => {
      if (await readMark(app.db, CHECKLIST_MARK) !== null) return;

      const body = await read<{ gettingStarted?: GettingStartedShape | null }>(transport, `home/extras${lens === null ? '' : `?workspace=${lens}`}`);

      if (!live) return;

      // ⚠️ ONLY AN EXPLICIT null IS "NO CHECKLIST": a string body or a missing key says nothing, so it marks nothing.
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return;

      if (body.gettingStarted === null) {
        setData(null);
        await writeMark(app.db, CHECKLIST_MARK, app.today);
      } else if (body.gettingStarted) setData(body.gettingStarted);
    })().catch(() => undefined);

    return () => { live = false; };
    // Once per mount and lens — NOT per revision: every write and every sync bumps it. Home mounts this only while online, so coming back online is a fresh mount.
  }, [app.transport, app.db, lens]);

  if (hidden || data === null) return null;

  // ⚠️ Task and Due share the server's href (`/mine`), so each step's href is its KEY here — and
  // only the invite, which opens the web, keeps the real address.
  const shaped: GettingStartedShape = { ...data, steps: data.steps.map((step) => (step.key === 'invite' ? step : { ...step, href: step.key })) };
  const open = (href: string) => {
    if (href === 'task') onOpenCapture();
    else if (href === 'due') onSeeAllDue?.();
    else if (href === 'plan') onOpenPlan?.();
    else if (href === 'space') onOpenSpaces?.();
    else openHref(href, app.serverUrl, app.db);
  };
  const dismiss = () => {
    setHidden(true);
    void writeMark(app.db, CHECKLIST_MARK, app.today).catch(() => undefined);
    if (app.transport) void post(app.transport, null, 'home/checklist', {}, mintIdempotencyKey(deviceRandomBytes)).catch(() => undefined);
  };

  return (
    <View style={{ marginHorizontal: space.lg, marginBottom: space.md }}>
      <GettingStarted
        data={shaped} onDismiss={dismiss} onOpen={open}
        icon={(glyph) => (glyph === 'fas fa-xmark' ? <Glyph name="close" size={ICON.tiny} color={colour.faint} /> : null)}
        testID="home-getting-started"
      />
    </View>
  );
}

/**
 * ⚠️ A MILESTONE HAS NO TICK ON THIS DEVICE, `TaskRow`'s rule, so a priority
 * linked to one draws none either. Core's `canTick` is the server's (approvals
 * only), which the web and desktop keep; the refusal is the phone's own.
 */
export function phoneDayFocus(focus: DayFocus | null): DayFocus | null {
  return focus?.today.task && focus.card?.type === MILESTONE
    ? { ...focus, today: { ...focus.today, task: { ...focus.today.task, canTick: false } } }
    : focus;
}

/**
 * Today's priority row on Home and Plan: the glyphs, the save and the tick, on this device's own rows, online or not.
 * `linked` is the STORED pointer, so an ordinary sentence edit keeps a link whose task is not on this device.
 */
export function useDayFocusRow(focus: DayFocus | null) {
  const app = useApp();
  const sayDone = useDone();
  const saveFailed = surfaceLabels(app.locale).saveFailed;
  // The card state a tick is already acting on: a double tap, or a tap before the re-read lands, must not complete it twice.
  const ticking = useRef<string | null>(null);

  return {
    // `Glyph` ignores the colour its Tier A wrapper gives, so each class is mapped and coloured here.
    icon: (glyph: string): React.ReactNode => {
      if (glyph === 'fas fa-flag') return <Glyph name="priority" size={ICON.tiny} color={focus?.today.title ? colour.gold : colour.muted} />;
      if (glyph === 'fas fa-check') return <Glyph name="tick" size={ICON.tick} color={colour.onAccent} weight="bold" />;
      if (glyph === 'fas fa-bookmark') return <Glyph name="views" size={ICON.tiny} color={colour.muted} />;

      return null;
    },
    linked: focus?.linked != null,
    onSavePriority: async (title: string, unlink: boolean): Promise<string | null> => {
      const blank = title.trim() === '';

      try {
        await setDayPriority(app.db, app.today, blank ? null : title, unlink || blank ? null : focus?.linked ?? null);
        app.touch();

        return null;
      } catch {
        return saveFailed;
      }
    },
    onTick: () => {
      const card = focus?.card;
      const key = card ? `${card.tenantId}:${card.id}:${card.done}` : null;

      if (!card || ticking.current === key) return;

      ticking.current = key;
      // Held until the re-read changes `done`; only a failed write frees the same state to be tried again.
      toggleCard(app, card, sayDone).catch(() => { ticking.current = null; });
    },
  };
}
