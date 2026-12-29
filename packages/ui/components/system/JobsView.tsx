/**
 * System › Jobs: whether the background half of the product is running.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and the `/system` vocabulary
 * (`resources/js/ui/system/`, imported through its own `index.ts`) only — no
 * class names, no DOM, no translator, no formatted number or date built here.
 * `resources/js/web/screens/System/Jobs.tsx` is the container: it owns
 * Inertia, the two POST verbs and the three heading icons, and hands this
 * component finished sentences and callbacks. See `../TrashView.tsx` for the
 * container/view split this follows.
 *
 * ⚠️ FIVE HEADINGS. `jobs.blade.php` drew four — the queue, push, the
 * schedule and the failed-jobs table below it — and server rendering is the
 * fifth, added when the sign-in host started depending on a Node process no
 * other signal on this box watches (see
 * `App\Services\System\SsrHealth`).
 *
 * ⚠️ THE PUSH CARD IS NOT `StatCard`. `StatCard` is a label and a value;
 * `jobs.blade.php`'s own `.tasks-usage-card` for a platform carries a THIRD
 * line — the device count — so this file draws that one card shape itself
 * rather than stretching the shared component's contract for one screen.
 *
 * ⚠️ RETRY ASKS NOTHING; FORGET ASKS FIRST. `system_jobs_gone` — Blade's own
 * plain `<form>` submit — draws with `TextLink`, the inline link-styled
 * control; `Forget it` is the destructive one and opens a `ConfirmPanel`
 * under its own row, exactly as the trash button does on the spaces screen —
 * see `SpacesView.tsx`'s own docblock for why that state lives here and not
 * in the container.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { Button, Chip, ConfirmPanel, Heading, Hint, Pager, StatCard, StatGrid, SystemTable, TextLink } from './index';
import type { SystemColumn, SystemRow } from './index';
import { useTokens } from '@piju/ui/tokens';

export interface JobsQueue {
  pending: string;
  reserved: string;
  delayed: string;
  /** A formatted date, or the "nothing waiting" sentence. */
  oldest: string;
}

export interface JobsPushPlatform {
  label: string;
  /** "Sending" or "Logging only" — already chosen from `configured`. */
  state: string;
  /** The handset-count sentence, plural rule already applied. */
  devices: string;
}

export interface JobsPush {
  platforms: JobsPushPlatform[];
  /** The unreachable-handsets or nothing-configured sentence, or null. */
  hint: string | null;
}

export interface JobsSsr {
  /** "Answering" / "Not answering" / "Switched off" / "Not asked", already chosen. */
  renderer: string;
  /** "Built" or "Missing", already chosen. */
  bundle: string;
  /** What is wrong and what it costs a reader, or null when nothing is. */
  hint: string | null;
}

export interface JobsTaskRow {
  name: string;
  /** Only present when it differs from `name` — see the Blade page's own `@if`. */
  command: string | null;
  expression: string;
  /** A formatted date, or the "never" sentence. */
  last: string;
  /** 0–2 of: never / late, failing-since — in that order. */
  chips: string[];
  outcome: string | null;
  /** The exception CLASS, never its message. */
  lastError: string | null;
  /** A formatted "1.5s", or '—' when nothing has run yet. */
  took: string;
  runs: string;
}

export interface JobsFailedRow {
  uuid: string;
  job: string;
  queue: string;
  failedAt: string;
  /** One line of the trace — never the trace itself. */
  why: string;
  forgetBody: string;
  forgetNote: string;
}

/** The three facts `App\Services\System\Pager::props()` hands the widget. */
export interface JobsPagerProps {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface JobsLabels {
  queueHeading: string;
  pending: string;
  reserved: string;
  delayed: string;
  oldest: string;
  pushHeading: string;
  ssrHeading: string;
  ssrRenderer: string;
  ssrBundle: string;
  scheduleHeading: string;
  colTask: string;
  colWhen: string;
  colLast: string;
  colOutcome: string;
  colTook: string;
  colRuns: string;
  noTasks: string;
  failedHeading: string;
  colJob: string;
  colQueue: string;
  colFailedAt: string;
  colWhy: string;
  retry: string;
  forget: string;
  noFailures: string;
  cancel: string;
  pagerPrevious: string;
  pagerNext: string;
}

export interface JobsViewProps {
  queue: JobsQueue;
  queueHint: string | null;
  batchesHint: string | null;
  push: JobsPush;
  ssr: JobsSsr;
  scheduleNote: string;
  tasks: JobsTaskRow[];
  failed: JobsFailedRow[];
  pager: JobsPagerProps;
  labels: JobsLabels;

  queueIcon: React.ReactNode;
  pushIcon: React.ReactNode;
  ssrIcon: React.ReactNode;
  scheduleIcon: React.ReactNode;
  failedIcon: React.ReactNode;

  onRetry: (uuid: string) => void;
  onForget: (uuid: string) => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function JobsView(props: JobsViewProps): React.ReactElement {
  const tokens = useTokens();
  // At most one failed row's "forget" panel open at a time — see the file's
  // own docblock and `SpacesView.tsx`'s for why this is the view's state.
  const [openForgetId, setOpenForgetId] = useState<string | null>(null);
  const openJob = props.failed.find((job) => job.uuid === openForgetId) ?? null;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    section: {
      gap: 12,
    },
    pushCard: {
      flexDirection: 'column',
      gap: 3,
      paddingBlock: 12,
      paddingInline: 13,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
    },
    pushLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 600,
      letterSpacing: 0.3,
      color: tokens.muted,
    },
    pushValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 22,
      fontWeight: 700,
      color: tokens.ink,
    },
    nameCell: {
      gap: 2,
    },
    nameText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    mutedCell: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    outcomeCell: {
      gap: 4,
      paddingBlock: 2,
    },
    actionsCell: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 12,
    },
  });

  const scheduleColumns: SystemColumn[] = [
    { label: props.labels.colTask, flex: 1.8, minWidth: 170 },
    { label: props.labels.colWhen, flex: 1, minWidth: 110 },
    { label: props.labels.colLast, flex: 1.2, minWidth: 130 },
    { label: props.labels.colOutcome, flex: 1.2, minWidth: 140 },
    { label: props.labels.colTook, align: 'right', width: 80 },
    { label: props.labels.colRuns, align: 'right', width: 70 },
  ];

  const scheduleRows: SystemRow[] = props.tasks.map((task, index) => {
    const nameCell = (
      <View style={styles.nameCell}>
        <Text style={styles.nameText}>{task.name}</Text>
        {task.command !== null && <Text style={styles.mutedCell}>{task.command}</Text>}
      </View>
    );

    const outcomeCell = (
      <View style={styles.outcomeCell}>
        {task.chips.map((chip, chipIndex) => (
          <Chip key={chipIndex} label={chip} />
        ))}
        {task.outcome !== null && <Text style={styles.mutedCell}>{task.outcome}</Text>}
        {task.lastError !== null && <Chip label={task.lastError} />}
      </View>
    );

    return {
      key: `${task.name}-${index}`,
      cells: [
        nameCell,
        <Text style={styles.mutedCell}>{task.expression}</Text>,
        <Text style={styles.mutedCell}>{task.last}</Text>,
        outcomeCell,
        task.took,
        task.runs,
      ],
    };
  });

  const failedColumns: SystemColumn[] = [
    { label: props.labels.colJob, flex: 1.6, minWidth: 160 },
    { label: props.labels.colQueue, flex: 0.8, minWidth: 90 },
    { label: props.labels.colFailedAt, flex: 1, minWidth: 120 },
    { label: props.labels.colWhy, flex: 1.6, minWidth: 160 },
    { label: '', width: 160 },
  ];

  const failedRows: SystemRow[] = props.failed.map((job) => {
    const actionsCell = (
      <View style={styles.actionsCell}>
        <TextLink
          label={props.labels.retry}
          onPress={() => props.onRetry(job.uuid)}
          testID={`system-job-retry-${job.uuid}`}
        />

        <View>
          <Button
            label={props.labels.forget}
            tone="danger"
            onPress={() => setOpenForgetId(job.uuid)}
            testID={`system-job-forget-open-${job.uuid}`}
          />

        </View>
      </View>
    );

    return {
      key: job.uuid,
      testID: `system-job-row-${job.uuid}`,
      cells: [
        job.job,
        <Text style={styles.mutedCell}>{job.queue}</Text>,
        <Text style={styles.mutedCell}>{job.failedAt}</Text>,
        <Text style={styles.mutedCell}>{job.why}</Text>,
        actionsCell,
      ],
    };
  });

  return (
    <View style={styles.root}>
      <View style={styles.section}>
        <Heading label={props.labels.queueHeading} icon={props.queueIcon} />

        <StatGrid>
          <StatCard label={props.labels.pending} value={props.queue.pending} />
          <StatCard label={props.labels.reserved} value={props.queue.reserved} />
          <StatCard label={props.labels.delayed} value={props.queue.delayed} />
          <StatCard label={props.labels.oldest} value={props.queue.oldest} />
        </StatGrid>

        {props.queueHint !== null && <Hint>{props.queueHint}</Hint>}
        {props.batchesHint !== null && <Hint>{props.batchesHint}</Hint>}
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.pushHeading} icon={props.pushIcon} />

        <StatGrid>
          {props.push.platforms.map((platform, index) => (
            <View key={index} style={styles.pushCard} testID={`system-jobs-push-${index}`}>
              <Text style={styles.pushLabel}>{platform.label}</Text>
              <Text style={styles.pushValue}>{platform.state}</Text>
              <Text style={styles.pushLabel}>{platform.devices}</Text>
            </View>
          ))}
        </StatGrid>

        {props.push.hint !== null && <Hint>{props.push.hint}</Hint>}
      </View>

      {/* ⚠️ `StatCard`, NOT THE THREE-LINE PUSH CARD ABOVE. This one is a label
          and a value, which is exactly what StatCard is for; the push card
          draws its own shape only because a platform carries a third line. */}
      <View style={styles.section}>
        <Heading label={props.labels.ssrHeading} icon={props.ssrIcon} />

        <StatGrid>
          <StatCard label={props.labels.ssrRenderer} value={props.ssr.renderer} />
          <StatCard label={props.labels.ssrBundle} value={props.ssr.bundle} />
        </StatGrid>

        {props.ssr.hint !== null && <Hint>{props.ssr.hint}</Hint>}
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.scheduleHeading} icon={props.scheduleIcon} />
        <Hint>{props.scheduleNote}</Hint>

        <SystemTable
          columns={scheduleColumns}
          rows={scheduleRows}
          emptyMessage={props.labels.noTasks}
          accessibilityLabel={props.labels.scheduleHeading}
          testID="system-jobs-schedule"
        />
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.failedHeading} icon={props.failedIcon} />

        <Pager
          showing={props.pager.showing}
          hasPrevious={props.pager.hasPrevious}
          hasNext={props.pager.hasNext}
          previousLabel={props.labels.pagerPrevious}
          nextLabel={props.labels.pagerNext}
          onPrevious={props.onPrevious}
          onNext={props.onNext}
          testID="system-jobs-pager"
        />

        <SystemTable
          columns={failedColumns}
          rows={failedRows}
          emptyMessage={props.labels.noFailures}
          accessibilityLabel={props.labels.failedHeading}
          testID="system-jobs-failed"
        />
        {/* ⚠️ BELOW THE TABLE, NOT IN THE ROW. A panel drawn inside a 140px action cell
            stands 400px tall, overlaps the column beside it and reads as a broken
            row; one panel under the table, for whichever row opened it, is what the
            users list does and what a modal was standing in for. */}
        {openJob !== null && (
          <ConfirmPanel
            open
            title={props.labels.forget}
            body={openJob.forgetBody}
            note={openJob.forgetNote}
            confirmLabel={props.labels.forget}
            cancelLabel={props.labels.cancel}
            danger
            onConfirm={() => {
              setOpenForgetId(null);
              props.onForget(openJob.uuid);
            }}
            onCancel={() => setOpenForgetId(null)}
            testID={`system-job-forget-panel-${openJob.uuid}`}
          />
        )}


        <Pager
          showing={props.pager.showing}
          hasPrevious={props.pager.hasPrevious}
          hasNext={props.pager.hasNext}
          previousLabel={props.labels.pagerPrevious}
          nextLabel={props.labels.pagerNext}
          onPrevious={props.onPrevious}
          onNext={props.onNext}
          testID="system-jobs-pager-foot"
        />
      </View>
    </View>
  );
}
