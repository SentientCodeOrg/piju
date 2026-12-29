/**
 * Home's block under the masthead: today's top priority and what this week is
 * for (dev-docs/2026-10-19-home-week-and-day-focus.md). Tier A, data and
 * callbacks only — the web container posts, the devices queue a command.
 *
 * `DayPriorityRow` draws the priority row alone (Plan uses it); `HomeIntentions`
 * draws it plus the week rows.
 *
 * ⚠️ THE TICK AND THE SENTENCE ARE SIBLING PRESS TARGETS. A default-role RNW
 * `Pressable` can render a `<button>`, a checkbox inside a button is invalid
 * nesting, and Enter would fire both. The priority row is a plain `View`; the
 * flag, the tick and the sentence's own `Pressable` sit side by side.
 *
 * ⚠️ BOTH ROWS ARE CALLBACKS, NEVER DOCUMENT LISTENERS: an RNW `Pressable`
 * stops the click and Enter/Space before any listener on `document` hears them.
 * The tick carries `data-complete` as `HomeTaskRow`'s does, so the web's own
 * completion door can find the task; the id is the only thing of the task that
 * crosses into this file.
 *
 * ⚠️ AN ACCESSIBLE NAME IS A HIDDEN PREFIX PLUS THE VISIBLE TEXT, never an
 * `accessibilityLabel` — the Plan line's rule (`PlanHeadHost.tsx`). No Escape
 * to cancel: RNW `TextInput` drops a pass-through `onKeyDown`, so Close is the
 * way out. At `max` characters the field stops taking input, with no counter.
 *
 * ⚠️ EVERY `Text` NAMES `tokens['font-sans']` AND PINS ITS `lineHeight` IN PX,
 * or it draws in the system face and rows come out 10-14% short.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Button } from '../../system/Button';
import { Field } from '../../system/Field';

export interface DayFocusData {
  today: {
    title: string | null;
    task: { id: number; done: boolean; canTick: boolean } | null;
  };
  week: { titles: string[] };
}

export interface DayFocusWords {
  priorityLabel: string;
  priorityEmpty: string;
  placeholder: string;
  unlink: string;
  save: string;
  close: string;
  markComplete: string;
  weekLabel: string;
  weekEmpty: string;
}

export interface DayPriorityRowProps {
  data: DayFocusData | null;
  words: DayFocusWords;
  /** The field's cap, the server's `PRIORITY_MAX`. */
  max: number;
  /** `false` draws no press and no tick. */
  editable: boolean;
  icon: (glyph: string) => React.ReactNode;
  /** `true` when the stored sentence points at a task, whether or not the task is on screen. Default: `data.today.task !== null`. */
  linked?: boolean;
  /** Resolves `null` when the save landed or was queued, and the error sentence otherwise. */
  onSavePriority: (title: string, unlink: boolean) => Promise<string | null>;
  onTick?: (done: boolean) => void;
  testID?: string;
}

export interface HomeIntentionsProps extends DayPriorityRowProps {
  onOpenWeek: () => void;
}

const srOnly = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' } as const;

export function DayPriorityRow(props: DayPriorityRowProps): React.ReactElement | null {
  const tokens = useTokens();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, words } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 },
    flag: { fontFamily: tokens['font-sans'], width: 20, fontSize: 15, lineHeight: 24, textAlign: 'center', color: tokens.muted },
    flagSet: { color: tokens.gold },
    tick: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    box: {
      width: 18, height: 18, borderRadius: 6, borderWidth: 1.5, borderStyle: 'solid', borderColor: tokens['line-strong'],
      alignItems: 'center', justifyContent: 'center',
    },
    boxDone: { borderColor: tokens.forest, backgroundColor: tokens.forest },
    boxGlyph: { fontFamily: tokens['font-sans'], fontSize: 10, lineHeight: 12, color: tokens['on-accent'] },
    said: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
    saidText: { fontFamily: tokens['font-sans'], fontSize: 16, lineHeight: 24, color: tokens.ink },
    saidEmpty: { color: tokens.muted },
    srOnly,
    edit: { gap: 10, paddingVertical: 4 },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
    unlink: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
    unlinkText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, fontWeight: 600, color: tokens.muted },
  });

  if (data === null) {
    return null;
  }

  const { title, task } = data.today;
  const linked = props.linked ?? task !== null;
  const open = (): void => {
    setDraft(title ?? '');
    setError(null);
    setEditing(true);
  };
  const save = async (unlink: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const said = await props.onSavePriority(draft, unlink);
    setBusy(false);

    if (said === null) {
      setEditing(false);
    } else {
      setError(said);
    }
  };

  if (editing) {
    return (
      <View style={styles.edit} dataSet={{ priorityRow: '' }} testID={part('priority')}>
        <Field
          label={words.priorityLabel}
          defaultValue={draft}
          placeholder={words.placeholder}
          maxLength={props.max}
          autoFocus
          error={error ?? undefined}
          onChangeText={setDraft}
          onSubmitEditing={() => void save(false)}
          testID={part('priority-field')}
        />
        <View style={styles.buttons}>
          <Button label={words.save} onPress={() => void save(false)} disabled={busy} testID={part('priority-save')} />
          <Button label={words.close} tone="ghost" onPress={() => setEditing(false)} testID={part('priority-close')} />
          {linked && (
            <Pressable style={styles.unlink} onPress={() => void save(true)} disabled={busy} testID={part('priority-unlink')}>
              <Text style={styles.unlinkText}>{words.unlink}</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  const set = title !== null && title !== '';
  const sentence = (
    <>
      <Text style={styles.srOnly}>{words.priorityLabel}</Text>
      <Text style={set ? styles.saidText : [styles.saidText, styles.saidEmpty]}>{set ? title : words.priorityEmpty}</Text>
    </>
  );

  return (
    <View style={styles.row} dataSet={{ priorityRow: '' }} testID={part('priority')}>
      <Text style={set ? [styles.flag, styles.flagSet] : styles.flag} aria-hidden>{props.icon('fas fa-flag')}</Text>
      {props.editable && task !== null && task.canTick && (
        <Pressable
          style={styles.tick}
          role="checkbox"
          accessibilityState={{ checked: task.done }}
          accessibilityLabel={words.markComplete}
          title={words.markComplete}
          dataSet={{ priorityTick: '', complete: String(task.id) }}
          onPress={() => props.onTick?.(!task.done)}
          testID={part('priority-tick')}
        >
          <View style={task.done ? [styles.box, styles.boxDone] : styles.box}>
            {task.done && <Text style={styles.boxGlyph}>{props.icon('fas fa-check')}</Text>}
          </View>
        </Pressable>
      )}
      {props.editable ? (
        <Pressable style={styles.said} onPress={open} testID={part('priority-said')}>{sentence}</Pressable>
      ) : (
        <View style={styles.said} testID={part('priority-said')}>{sentence}</View>
      )}
    </View>
  );
}

export function HomeIntentions(props: HomeIntentionsProps): React.ReactElement | null {
  const tokens = useTokens();
  const { data, words } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    block: { gap: 4 },
    week: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 44, gap: 8, paddingVertical: 11 },
    bookmark: { fontFamily: tokens['font-sans'], width: 20, fontSize: 13, lineHeight: 21, textAlign: 'center', color: tokens.muted },
    lines: { flex: 1, minWidth: 0 },
    line: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens['ink-soft'] },
    empty: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens.muted },
    srOnly,
  });

  if (data === null) {
    return null;
  }

  const titles = data.week.titles;
  const body = (
    <>
      <Text style={styles.bookmark} aria-hidden>{props.icon('fas fa-bookmark')}</Text>
      <View style={styles.lines}>
        <Text style={styles.srOnly}>{words.weekLabel}</Text>
        {titles.length === 0
          ? <Text style={styles.empty}>{words.weekEmpty}</Text>
          : titles.map((one, index) => <Text key={index} style={styles.line} numberOfLines={1}>{one}</Text>)}
      </View>
    </>
  );

  return (
    <View style={styles.block} testID={props.testID}>
      <DayPriorityRow {...props} testID={props.testID} />
      {props.editable ? (
        <Pressable style={styles.week} onPress={props.onOpenWeek} dataSet={{ weekRow: '' }} testID={part('week')}>{body}</Pressable>
      ) : (
        <View style={styles.week} dataSet={{ weekRow: '' }} testID={part('week')}>{body}</View>
      )}
    </View>
  );
}
