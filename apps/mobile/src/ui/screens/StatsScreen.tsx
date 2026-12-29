/**
 * Stats — the opt-in tab hosting the web's own `StatsView`, with `GoalsView`
 * beneath it (D16 of dev-docs/2026-09-23-mobile-web-parity.md).
 *
 * ⚠️ ONLINE-ONLY, ON PURPOSE. Stats is a report over the whole history, so a
 * device copy would be a second report engine; the two reads are the web
 * screens' own props from `/api/v1/stats` and `/api/v1/account/goals`, every
 * sentence already translated. With no connection the screen says so and
 * draws nothing stale; it re-reads on each visit and when the connection
 * returns. A failed save keeps the form and says so in the goals note.
 *
 * ⚠️ GOALS ARE EDITED HERE, NEXT TO THE NUMBERS THEY MOVE — two numbers, so a
 * save re-reads both answers rather than predicting either.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import {
  CalendarBlank, ChartBar, ChartLine, CheckCircle, Clock, Columns, Fire, Hourglass, Info, Lock, Medal, Scales, Target,
} from 'phosphor-react-native';

import { StatsView, type StatsProps } from '@piju/ui/components/app/StatsView';
import { GoalsView, type GoalsFormValues, type GoalsLabels } from '@piju/ui/components/settings/GoalsView';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { read, writeGoals } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { SharedTokens } from '../SharedTokens';
import { Muted } from '../parts';
import { RAIL_CLEARANCE } from '../surface';
import { openHref } from '../openHref';
import { deviceRandomBytes } from '../platform';
import { colour, space, themed } from '../theme';
import { useApp } from '../state';

interface Goals {
  today: string;
  week: string;
  chosen: boolean;
  graceOptions: SelectOption[];
  labels: GoalsLabels;
  values: GoalsFormValues;
}

/** `StatsView`'s Font Awesome names, drawn in this app's set — `FocusScreen`'s `glyphFor`. */
const GLYPHS: Record<string, React.ComponentType<{ size: number; color: string }>> = {
  'fas fa-chart-line': ChartLine, 'fas fa-bullseye': Target, 'fas fa-circle-info': Info, 'fas fa-fire': Fire,
  'fas fa-chart-column': ChartBar, 'fas fa-table-columns': Columns, 'fas fa-clock': Clock, 'fas fa-lock': Lock,
  'fas fa-scale-balanced': Scales, 'fas fa-award': Medal, 'fas fa-hourglass-half': Hourglass,
  'fas fa-circle-check': CheckCircle, 'fas fa-calendar-day': CalendarBlank,
};

function glyphFor(name: string): React.ReactNode {
  const Drawn = GLYPHS[name];

  return Drawn ? <Drawn size={14} color={colour.inkSoft} /> : null;
}

export function StatsScreen(): React.ReactElement {
  const app = useApp();
  const transport = app.offline ? null : app.transport;
  const [stats, setStats] = useState<StatsProps | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [values, setValues] = useState<GoalsFormValues | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof GoalsFormValues, string>>>({});
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const scroller = useRef<ScrollView>(null);

  const load = useCallback(() => {
    if (transport === null) return;
    void Promise.all([read<StatsProps>(transport, 'stats'), read<Goals>(transport, 'account/goals')])
      .then(([report, mine]) => {
        setStats(report);
        setGoals(mine);
        setValues(mine.values);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [transport]);

  // Re-read on every visit, and when the connection comes back (`load` is
  // re-made when `transport` does).
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) load();
  }, [focused, load]);

  const write = (body: GoalsFormValues | null): void => {
    if (transport === null) return;
    void writeGoals(transport, body, mintIdempotencyKey(deviceRandomBytes))
      .then((answer) => {
        const fields = answer.errors ?? {};
        setErrors(Object.fromEntries(Object.entries(fields).map(([key, lines]) => [key, lines[0]])));
        setNote(answer.message);
        if (answer.ok) load();
      })
      // A failed save keeps the form and what was typed, and says why.
      .catch(() => setNote(taskDetailLabels(app.locale).needsConnection));
  };

  const live = transport !== null;

  return (
    <SharedTokens>
      <ScrollView ref={scroller} style={styles.screen} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
        {!live || failed ? <Muted style={styles.line}>{taskDetailLabels(app.locale).needsConnection}</Muted> : null}
        {live && stats !== null ? (
          <StatsView
            {...stats}
            icon={glyphFor}
            onEditGoals={() => scroller.current?.scrollToEnd()}
            onOpenPlan={() => openHref(stats.planHref, app.serverUrl)}
            onOpenSpace={(href) => openHref(href, app.serverUrl)}
          />
        ) : null}
        {live && goals !== null && values !== null ? (
          <View style={styles.goals}>
            <GoalsView
              key={JSON.stringify(goals.values)}
              today={goals.today}
              week={goals.week}
              chosen={goals.chosen}
              graceOptions={goals.graceOptions}
              labels={{ ...goals.labels, note: note ?? goals.labels.note }}
              values={values}
              errors={errors}
              onChange={(field, value) => setValues({ ...values, [field]: value })}
              onSave={() => write(values)}
              onReset={() => write(null)}
              testID="stats-goals"
            />
          </View>
        ) : null}
      </ScrollView>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { paddingBottom: RAIL_CLEARANCE, padding: space.lg, gap: space.lg },
  line: { textAlign: 'center' as const },
  goals: { gap: space.md },
}));
