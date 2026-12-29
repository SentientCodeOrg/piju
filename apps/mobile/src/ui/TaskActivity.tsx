import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { CommentLine } from '@piju/core/view/drawer';
import { historyFeed, type HistoryChange, type HistoryFilter } from '@piju/core/view/historyFeed';
import { history, post, type TaskTimelineRow } from '@piju/core/wire/online';
import { TransportError } from '@piju/core/wire/transport';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { DetailSectionHeading } from '@piju/ui/components/app/task/DetailSectionHeading';
import { useOlderHistory } from '@piju/ui/components/app/task/useOlderHistory';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { SharedTokens } from './SharedTokens';
import { TaskComments, type CommentEdit } from './TaskComments';
import { faGlyphOrNull } from './faGlyph';
import { Glyph, ICON } from './icons';
import { useApp } from './state';
import { colour, radius, space, text, themed } from './theme';

type Thread = Omit<React.ComponentProps<typeof TaskComments>, 'comments'>;
/** A comment as the feed orders it: by the instant it was written. */
type Said = { line: CommentLine; created_at: string | null };
type Page = { timeline: TaskTimelineRow[]; more: boolean; filter: HistoryFilter | null };

const NONE: TaskTimelineRow[] = [];

/** The last filter heard of this session, so the next task opens on it instead of flashing All. */
let lastFilter: HistoryFilter | null = null;
/** For tests: a fresh session. */
export const forgetActivityFilter = (): void => { lastFilter = null; };

/**
 * The task's Activity: its comments and its changes as one feed, the web's and the desktop's rules
 * (`historyFeed`), drawn natively. The comments are the local store's and always show; the changes
 * are the server's and need a connection, so offline the feed is the comments and one quiet line.
 * `thread` is everything `TaskComments` takes bar the comments, which this splits into blocks.
 */
export function TaskActivity({ tenantId, taskId, comments, thread }: {
  tenantId: number;
  taskId: number;
  comments: CommentLine[];
  thread: Thread;
}): React.ReactElement | null {
  const app = useApp();
  const labels = taskDetailLabels(app.locale);
  const earlier = surfaceLabels(app.locale).homeShowMore;
  const transport = app.offline ? null : app.transport ?? null;
  const readable = transport !== null && taskId > 0;
  const [read, setRead] = useState<Page | null>(null);
  // Why the last read failed: no answer (a connection) or an answer that refused it.
  const [readFailed, setReadFailed] = useState<'network' | 'refused' | null>(null);
  // The one open comment edit, held here so it follows the comment across regroupings.
  const [editing, setEditing] = useState<CommentEdit | null>(null);
  const drawn = useRef(false);
  const [choice, setChoice] = useState<HistoryFilter | null>(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // Every change id of a run when it was opened: it stays open while ANY of them is here, so rows
  // joining it from an older page do not fold it again.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [loadFailed, setLoadFailed] = useState(false);

  // The newest page, on open and again whenever something was written (`revision`). The last
  // answer stays on screen while the next is on its way.
  useEffect(() => {
    if (!readable) return undefined;

    let live = true;

    void history(transport, tenantId, taskId).then(
      (body) => {
        if (!live) return;

        const saved = body.history_filter === 'comments' || body.history_filter === 'all' ? body.history_filter : null;

        if (saved !== null) lastFilter = saved;

        setRead({ timeline: Array.isArray(body.timeline) ? body.timeline : NONE, more: body.timeline_more === true, filter: saved });
        setReadFailed(null);
      },
      (error) => { if (live) setReadFailed(error instanceof TransportError ? 'network' : 'refused'); },
    );

    return () => { live = false; };
  }, [transport, readable, tenantId, taskId, app.revision]);

  // Offline the last read stays on screen, with the quiet line; only a new task starts empty.
  const page = read;
  const filter = choice ?? page?.filter ?? lastFilter ?? 'all';

  const older = useOlderHistory({
    taskId,
    timeline: page?.timeline ?? NONE,
    more: page?.more ?? false,
    fetchPage: !readable || page === null
      ? undefined
      : (before, beforeAt) => history(transport, tenantId, taskId, before, beforeAt).then(
        (next) => ({ timeline: Array.isArray(next.timeline) ? next.timeline : NONE, timeline_more: next.timeline_more === true }),
        () => null,
      ),
    onFailed: () => setLoadFailed(true),
  });

  const said = useMemo<Said[]>(() => comments.map((line) => ({ line, created_at: line.at ?? null })), [comments]);
  const feed = historyFeed<Said, TaskTimelineRow>({
    comments: said,
    timeline: older.timeline,
    filter,
    newestFirst,
    showAll,
    capped: older.more && older.loadOlder !== undefined,
  });

  // An edit whose comment is gone from the feed (deleted, its id changed, folded away) is dropped,
  // or it would keep every other comment from being edited.
  const stillThere = editing === null || feed.entries.some((entry) => entry.kind === 'comment' && entry.comment.line.id === editing.commentId);

  useEffect(() => { if (!stillThere) setEditing(null); }, [stillThere]);

  // The reader's own setting, not a write to this task: sent when online, no word on a refusal,
  // and the choice stays on screen either way.
  const choose = (next: HistoryFilter): void => {
    setChoice(next);
    lastFilter = next;

    if (transport !== null) void post(transport, null, 'account/task-history', { filter: next }, mintIdempotencyKey()).catch(() => undefined);
  };

  const sortWord = newestFirst ? labels.newestFirst : labels.oldestFirst;

  const segment = (key: HistoryFilter, label: string): React.ReactElement => {
    const on = filter === key;

    return (
      <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => choose(key)}
        style={[styles.segment, on ? styles.segmentOn : null]} testID={`task-activity-filter-${key}`}>
        <Text style={[text.chip, styles.segmentText, on ? { color: colour.onAccent } : null]} numberOfLines={1}>{label}</Text>
      </Pressable>
    );
  };

  const button = (key: string, label: string, onPress: () => void, busy = false): React.ReactElement => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={onPress}
      style={[styles.button, busy ? styles.busy : null]} testID={key}>
      <Text style={[text.small, styles.buttonText]}>{label}</Text>
    </Pressable>
  );

  const changeRow = ({ row, id }: HistoryChange<TaskTimelineRow>): React.ReactElement => {
    const glyph = faGlyphOrNull(row.icon);
    const when = row.label ? row.label : row.at;

    return (
      <View key={id} style={styles.change} testID={`task-activity-change-${id}`}>
        <View style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {glyph !== null ? <Glyph name={glyph} size={ICON.tiny} color={colour.faint} /> : <View style={styles.dot} />}
        </View>
        <View style={styles.changeBody}>
          <Text style={[text.small, styles.changeText]}>{row.text}</Text>
          <Text style={[text.small, styles.meta]}>{when ? `${row.actor} · ${when}` : row.actor}</Text>
        </View>
      </View>
    );
  };

  const cap = older.loadOlder === undefined ? null : button('task-activity-load-older', labels.loadOlder, () => {
    // The rows fetched are older than every one drawn: show them, not "Show N more", and open
    // the run at the cut, which they join.
    setShowAll(true);
    setLoadFailed(false);

    const atCut = feed.entries[feed.capAt];

    if (atCut !== undefined && atCut.kind === 'run') setOpened((was) => new Set([...was, ...atCut.changes.map((change) => change.id)]));

    older.loadOlder?.();
  }, older.loading);

  // Adjacent comments share one thread and adjacent changes one block; the gap sits between blocks.
  const blocks: React.ReactElement[] = [];
  let lines: CommentLine[] = [];
  let changes: React.ReactElement[] = [];
  const flush = (): void => {
    // One list per comment, keyed by its id: its open edit box is never remounted by a regrouping.
    lines.forEach((line) => blocks.push(<TaskComments key={`comment-${line.id}`} {...thread} comments={[line]} editing={editing} setEditing={setEditing} />));
    if (changes.length > 0) blocks.push(<View key={`changes-${blocks.length}`}>{changes}</View>);
    lines = [];
    changes = [];
  };

  feed.entries.forEach((entry, at) => {
    if (at === feed.capAt && !newestFirst && cap !== null) {
      flush();
      blocks.push(cap);
    }

    if (entry.kind === 'comment') {
      if (changes.length > 0) flush();
      lines.push(entry.comment.line);
    } else {
      if (lines.length > 0) flush();

      if (entry.kind === 'change') {
        changes.push(changeRow(entry.change));
      } else if (entry.changes.some((change) => opened.has(change.id))) {
        changes.push(...entry.changes.map(changeRow));
      } else {
        // The hidden changes sit where they happened: before the latest when reading oldest
        // first, after it otherwise.
        const more = button(
          `task-activity-run-${entry.run}-more`,
          labels.moreChanges(entry.changes.length - entry.shown.length),
          () => setOpened((was) => new Set([...was, ...entry.changes.map((change) => change.id)])),
        );
        const shown = entry.shown.map(changeRow);

        changes.push(...(newestFirst ? [...shown, more] : [more, ...shown]));
      }
    }

    if (at === feed.capAt && newestFirst && cap !== null) {
      flush();
      blocks.push(cap);
    }
  });

  flush();

  // The oldest end: what stands for the history nobody drew.
  const oldest: React.ReactElement[] = [];

  if (feed.hidden > 0) oldest.push(button('task-activity-earlier', earlier(feed.hidden), () => setShowAll(true)));

  if (filter === 'all' && taskId > 0 && (transport === null || readFailed === 'network')) {
    oldest.push(<Text key="offline" style={[text.small, styles.meta]} testID="task-activity-offline">{labels.needsConnection}</Text>);
  } else if (filter === 'all' && readFailed === 'refused') {
    oldest.push(<Text key="refused" style={[text.small, styles.failed]} testID="task-activity-read-failed">{labels.activityLoadFailed}</Text>);
  } else if (filter === 'all' && page !== null && older.timeline.length === 0 && comments.length === 0) {
    oldest.push(<Text key="empty" style={[text.small, styles.meta]} testID="task-activity-empty">{labels.noActivity}</Text>);
  }

  // Nothing to read and no way to read it: no section, until it has drawn once for this task.
  if (!drawn.current && comments.length === 0 && !readable && page === null) return null;

  drawn.current = true;

  return (
    <View style={styles.root} testID="task-activity">
      <SharedTokens><DetailSectionHeading label={labels.activity} count={comments.length > 0 ? String(comments.length) : ''} /></SharedTokens>

      <View style={styles.tools}>
        <View style={styles.segments} accessibilityRole="tablist">
          {segment('all', labels.allActivity)}
          {segment('comments', labels.comments)}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={labels.sortOrder(sortWord)} onPress={() => setNewestFirst((was) => !was)}
          style={styles.sort} testID="task-activity-sort">
          <Text style={[text.small, styles.sortText]}>{sortWord}</Text>
        </Pressable>
      </View>

      <View style={styles.feed} testID="task-activity-feed">
        {filter === 'comments' && comments.length === 0 ? <TaskComments {...thread} comments={[]} /> : null}
        {!newestFirst ? oldest : null}
        {blocks}
        {newestFirst ? oldest : null}
        {loadFailed ? <Text style={[text.small, styles.failed]} testID="task-activity-load-failed">{labels.activityLoadFailed}</Text> : null}
      </View>
    </View>
  );
}

const styles = themed(() => ({
  root: { gap: space.md, paddingTop: space.lg },
  // Wraps, so a long word in a narrow language or a large text size drops the sort to its own line.
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  segments: { flexDirection: 'row', gap: space.sm, flexShrink: 1, minWidth: 0 },
  segment: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center', flexShrink: 1, minWidth: 0,
    paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colour.lineStrong,
  },
  segmentOn: { backgroundColor: colour.ink, borderColor: colour.ink },
  segmentText: { flexShrink: 1, minWidth: 0 },
  sort: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm },
  sortText: { color: colour.faint, fontWeight: '700' },
  feed: { gap: space.md },
  change: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colour.line },
  mark: { width: 16, minHeight: 17, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colour.faint },
  // ⚠️ `minWidth: 0` — a Text in a wrapping row otherwise shrinks to one word under Yoga.
  changeBody: { flex: 1, minWidth: 0 },
  changeText: { color: colour.inkSoft, flexShrink: 1, minWidth: 0 },
  meta: { color: colour.faint, flexShrink: 1, minWidth: 0 },
  button: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingVertical: space.xs },
  buttonText: { fontWeight: '700' },
  busy: { opacity: 0.5 },
  failed: { color: colour.brick },
}));
