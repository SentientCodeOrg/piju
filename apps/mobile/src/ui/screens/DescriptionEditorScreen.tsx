/**
 * The description, full page (Asana's shape): Cancel and Save on a head of its
 * own, a banner when others can edit the task too, the web editor filling the
 * page (`RichEditorView` bare) and a native bar above the keyboard.
 *
 * ⚠️ ONLY SAVE SAVES. No autosave, no draft: Cancel, Android's back and any
 * other removal ask "Discard changes?" when the text moved, and close at once
 * when it did not. A refused save stays on the page, text and error shown.
 * In a live room the room stores as one types (M4, M9 of `dev-docs/2026-10-06-phone-live-editing-plan.md`): Save
 * leaves it, and Cancel asks only after a local edit; its Discard undoes this reader's own edits.
 *
 * ⚠️ SAVE SENDS THE BASELINE AS `base` — the box's spelling of the stored text
 * when it opened — so a colleague's edit that landed meanwhile is a 409 in the
 * tray, never overwritten (the plan's phase 3 lesson).
 *
 * Params `{ tenantId, id, clientToken }`, by value; the task is read from the
 * local store, following a local id to its real one by `clientToken`.
 *
 * ⚠️ AN EDITOR'S PAGE. The drawer opens it only for a reader who may edit
 * (`canEdit !== false`); opened anyway, it closes itself before a box is drawn.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, usePreventRemove, useRoute, type NavigationAction } from '@react-navigation/native';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { drawer } from '@piju/core/view/drawer';
import { createTask, editTask } from '@piju/core/actions/write';
import { realIdFor, storedMe, storedPeople } from '@piju/core/store/store';
import { writeFreshTask } from '@piju/core/store/freshNote';
import { useApp, useView, type App } from '../state';
import { colour, radius, space, text, textFactor, themed } from '../theme';
import { attach } from '../attach';
import { deviceRandomBytes } from '../platform';
import { strings } from '../strings';
import { RichEditorView, belowFloor, type RichEditorHandle } from '../editor/RichEditorView';
import { EditorToolbar } from '../editor/EditorToolbar';
import { useRoomDraft } from '../editor/useRoomDraft';
import { useTaskPresence } from '../live/useTaskPresence';
import type { Command } from '../editor/bridge';

export interface DescriptionEditorParams {
  tenantId: number;
  id: number;
  clientToken?: string | null;
}

/**
 * Whether others can edit this task: one of the boards it is on is not the
 * reader's personal one, and somebody else is in the workspace — or it is
 * assigned to somebody else, which is exact. Never on a task only on the
 * reader's personal board.
 *
 * ⚠️ ponytail: the store holds no per-board members, only the workspace's
 * people (whole set), `is_personal_mine` (NULL reads as shared) and
 * `visibility`; a `team`/`tenant` board with anybody else in the workspace is
 * exact, a `private` one the reader alone belongs to still shows the banner.
 * Exact once the sync carries board membership.
 */
async function read(app: App, { tenantId, id, clientToken }: DescriptionEditorParams) {
  const first = await drawer(app.db, tenantId, id, app.today);
  const real = first === null && id < 0 && clientToken ? await realIdFor(app.db, tenantId, clientToken) : null;
  const task = real === null ? first : await drawer(app.db, tenantId, real, app.today);

  if (task === null) return null;
  const boardIds = [...new Set([task.card.spaceId, ...(task.links ?? []).map((one) => one.spaceId)])];
  const [people, boardPeople, me, boards] = await Promise.all([
    storedPeople(app.db, tenantId),
    // ⚠️ THE TASK'S HOME BOARD ONLY — @-mention OFFERS are narrowed to who can
    // see it (`TaskService::assign`'s `canView`); `people` above stays whole
    // for the `shared` check and for naming an existing off-board mention.
    storedPeople(app.db, tenantId, task.card.spaceId),
    storedMe(app.db),
    app.db.all<{ is_personal_mine: number | null }>(
      `select is_personal_mine from spaces where tenant_id = ? and id in (${boardIds.map(() => '?').join(', ')})`,
      [tenantId, ...boardIds]
    ),
  ]);
  const assignedToOther = task.card.assignedTo != null && task.card.assignedTo !== me?.id;
  const shared = boards.some((one) => one.is_personal_mine !== 1) && (assignedToOther || people.some((one) => one.id !== me?.id));
  const onBoardIds = new Set(boardPeople.map((one) => one.id));
  const mentionPeople = people.map((one) => ({ ...one, onBoard: onBoardIds.has(one.id) }));

  return { task, taskId: real ?? id, people: mentionPeople, shared };
}

export function DescriptionEditorScreen(): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const params = useRoute().params as DescriptionEditorParams;
  const insets = useSafeAreaInsets();
  const words = richEditorChrome[app.locale] ?? richEditorChrome.en;
  const fresh = useView((held) => read(held, params), [params.tenantId, params.id, params.clientToken]);
  // ⚠️ THE LAST GOOD READ: a pull that deletes the task (or a local id the
  // store can no longer follow) must neither unmount the box nor disable
  // Save — the save then goes to the outbox and the server's refusal to the
  // tray, the text with it.
  const last = useRef(fresh);
  if (fresh) last.current = fresh;
  const loaded = last.current;
  const task = loaded?.task ?? null;

  const editor = useRef<RichEditorHandle>(null);
  const [floor, setFloor] = useState(belowFloor);
  /** The box's spelling of the stored text at open; null until seeded (below the floor: the stored text). */
  const [baseline, setBaseline] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [active, setActive] = useState<readonly Command[]>([]);
  const [saving, setSaving] = useState(false);
  /** In flight, synchronously: a removal during a save is swallowed, never a "discarded" text written anyway. */
  const savingNow = useRef(false);
  const [error, setError] = useState<string | null>(null);
  /** Set once Save has landed or Discard was chosen: the guard lets the removal through. */
  const released = useRef(false);
  /** M4, M9: the live room this box may be bound to, and what Node may lack of it. */
  const room = useRoomDraft();
  /** A local edit while bound: a peer's typing moves the box too, so only this asks before a Cancel (M4). */
  const [edited, setEdited] = useState(false);
  /** The base of the next save once a room has spoken (its last `stored`); null: the baseline, as ever. */
  const from = useRef<string | null>(null);
  /** A room ended with text it never stored, kept as a copy: the next Save forks again (plan §11 P8 S4). */
  const forkOwed = useRef(false);
  /** The box's key: a failed Save after `left` draws it again (the page took it back). */
  const [life, setLife] = useState(0);
  const changed = room.bound ? edited : baseline !== null && markdown !== baseline;
  /** A reader who may not edit, before any box was drawn. Rights lost mid-edit keep the box: the save is the server's to refuse. */
  const refused = task?.canEdit === false && baseline === null;
  // ⚠️ `=== true`, not `!== false`: a reader whose rights are unknown neither sends nor joins. Other editors are who matters here.
  const live = useTaskPresence(task !== null && loaded !== null && task.canEdit === true && !refused ? { spaceId: task.card.spaceId, taskId: loaded.taskId } : null,
    loaded?.people.filter((one) => one.onBoard));
  // The box also posts `input` on blur and after a toolbar command: only a change of words is somebody editing.
  // Bound, a peer's change arrives as `text`, never here: the whisper is this reader's alone (M5).
  const typed = (value: string) => { if (value !== markdown) live.say('editing'); setMarkdown(value); };
  const based = () => from.current ?? baseline ?? '';
  /** A description save on `base`; `fork`: text a room never stored, a comment unless the task already says it. */
  const saveText = (taskId: number, text: string, base: string, fork?: boolean) => (fork
    ? editTask(app.db, params.tenantId, taskId, { description: text.trim() || null }, undefined, { description: base || null }, true)
    : editTask(app.db, params.tenantId, taskId, { description: text.trim() || null }, undefined, { description: base || null }));

  // Below the floor the plain field opens on the stored text, which is its baseline.
  useEffect(() => {
    if (floor && task && !refused && baseline === null) {
      setBaseline(task.description ?? '');
      setMarkdown(task.description ?? '');
    }
  }, [floor, task, baseline, refused]);

  // ⚠️ THE KEYBOARD ONLY ONCE THE SCREEN HAS ARRIVED: a focus asked while it
  // slides in raises none (the second-tap bug). `focus()` before `seeded` is
  // kept and sent on it; the view retries until the keyboard is up.
  const arrived = useRef(false);
  useEffect(() => (navigation as unknown as { addListener(type: 'transitionEnd', fn: (event: { data?: { closing?: boolean } }) => void): () => void })
    .addListener('transitionEnd', (event) => {
      if (event.data?.closing) return;
      arrived.current = true;
      editor.current?.focus();
    }), [navigation]);
  const hasTask = task !== null;
  useEffect(() => { if (arrived.current && hasTask) editor.current?.focus(); }, [hasTask]);

  const discard = (action: NavigationAction) => {
    // A focus still being retried would raise the keyboard under the alert.
    editor.current?.blur();
    const go = () => { released.current = true; navigation.dispatch(action); };
    Alert.alert(words.page.discardTitle, undefined, [
      { text: words.page.keepEditing, style: 'cancel' },
      // ⚠️ BOUND, DISCARD UNDOES THIS READER'S OWN EDITS IN THE ROOM, then leaves (M9). Nothing is saved: a `left.fork`
      // here carries the pre-edit text, which a fork would file as a comment.
      // Either way the draft goes too: a dead page's receipt would save the very edits the reader discarded.
      { text: words.page.discard, style: 'destructive', onPress: () => {
        if (!room.now.current.bound) { room.take(); go(); return; }
        room.now.current.leaving = true;
        void editor.current?.leave(true).then(() => { room.take(); go(); });
      } },
    ]);
  };
  // Cancel, Android's back, a swipe, a replace from outside: all of them — and while a save is in flight, none.
  usePreventRemove(changed || saving, ({ data }) => {
    if (released.current) navigation.dispatch(data.action);
    else if (!savingNow.current) discard(data.action);
  });

  const close = () => { released.current = true; navigation.goBack(); };

  // Opened for a reader who may not edit: gone before a box is drawn.
  useEffect(() => { if (refused) close(); }, [refused]);

  /**
   * The room's answers (M4, M5): `stored` is the base of the next local edit and the local row; a room Node ended
   * (no `leave` of ours) hands the base back to Save, and text it never stored goes as a copy now.
   */
  const onRoom = (on: boolean, stored?: string, keep?: boolean) => {
    room.room(on);
    if (on || stored === undefined) return;
    from.current = stored;
    setBaseline(stored);
    if (!keep || room.now.current.leaving || !loaded) return;
    // The box says the copy: no "Discard?" over it, and only a further change saves — as a copy again.
    setBaseline(markdown);
    forkOwed.current = true;
    void saveText(loaded.taskId, markdown, stored, true).then(() => app.touch());
  };
  const onStored = (stored: string, updatedAt: string | null) => {
    from.current = stored;
    if (loaded) void writeFreshTask(app.db, { tenantId: params.tenantId, id: loaded.taskId, description: stored, updatedAt: updatedAt ?? new Date().toISOString() });
  };
  /** The receipt says Node may lack the draft (M12), or a page that came back asks its first ticket (M11): a based save on its own base. */
  const undelivered = async (): Promise<unknown> => {
    const was = room.take();

    if (was === null || !loaded) return undefined;
    from.current = was.markdown;
    setBaseline(was.markdown);

    return saveText(loaded.taskId, was.markdown, was.base).then(() => app.touch());
  };

  const save = async () => {
    if (savingNow.current || !loaded) return;
    if (baseline === null) { close(); return; }
    savingNow.current = true;
    setSaving(true);
    setError(null);
    // ⚠️ BOUND (M4): `leave`, and the page's `left` says what is news — a copy if Node never acknowledged it, a
    // based save if it left while not synced, nothing otherwise. No answer in time: the unmount's receipt decides (M12).
    if (room.now.current.bound) {
      room.now.current.leaving = true;
      const left = await editor.current?.leave();

      // A `left` answered for the draft: the receipt must not save it again. None: the receipt decides (M12).
      if (left) room.take();
      try {
        if (left?.fork || left?.keep) await saveText(loaded.taskId, left.text, left.stored, left.fork);
        app.touch();
        close();
      } catch {
        room.now.current.leaving = false;
        // The page took its box back at `left`: draw it again on the words to keep, a draft on their base. Save
        // retries them (a copy again if they were one); a box that joins again queues them first (M11).
        if (left?.fork || left?.keep) {
          room.typed(left.text, left.stored);
          from.current = left.stored;
          setBaseline(left.stored);
          if (left.fork) forkOwed.current = true;
          setLife((at) => at + 1);
        }
        setMarkdown(left?.text ?? markdown);
        setError(words.saveFailed);
        savingNow.current = false;
        setSaving(false);
      }
      return;
    }
    const now = (floor ? null : await editor.current?.flush()) ?? markdown;

    if (now === baseline) { savingNow.current = false; setSaving(false); close(); return; }
    try {
      // A page that came back holds its draft until its own room: this save carries it, the receipt must not (M12).
      room.take();
      await saveText(loaded.taskId, now, based(), forkOwed.current);
      app.touch();
      close();
    } catch {
      // ⚠️ A REFUSED SAVE STAYS: the text on screen, the sentence above it.
      setMarkdown(now);
      setError(words.saveFailed);
      savingNow.current = false;
      setSaving(false);
    }
  };

  // ⚠️ ANDROID: a DOM blur alone may leave the IME up.
  const hideKeyboard = () => {
    if (editor.current && !floor) editor.current.blur();
    if (floor || !editor.current || Platform.OS === 'android') Keyboard.dismiss();
  };

  /** The web bar's "sub-task from the selection", as the drawer's inline editor did: the words verbatim, parsed. */
  const subtask = (title: string) => {
    if (!loaded) return;
    void createTask(app.db, params.tenantId, {
      title, spaceId: loaded.task.card.spaceId, parentTaskId: loaded.taskId, parsed: true,
      due_date: null, due_time: null, duration_minutes: null, priority: null,
    }, Date.now(), deviceRandomBytes).then(() => app.touch()).catch(() => setError(strings.subtaskFailed));
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.screen}>
      <View style={[styles.head, { paddingTop: insets.top + space.sm }]}>
        <Pressable testID="description-editor-cancel" accessibilityRole="button" onPress={() => navigation.goBack()} hitSlop={12}>
          <Text style={[text.body, styles.cancel]}>{words.page.cancel}</Text>
        </Pressable>
        <Text style={[text.body, styles.title]} numberOfLines={1}>{words.specs.description.label}</Text>
        <Pressable testID="description-editor-save" accessibilityRole="button" accessibilityState={{ disabled: saving || !loaded }}
          disabled={saving || !loaded} onPress={() => void save()} hitSlop={12}>
          <Text style={[text.body, styles.save]}>{words.page.save}</Text>
        </Pressable>
      </View>
      {loaded?.shared ? (
        <View testID="description-editor-shared" style={styles.banner}>
          <Text style={[text.body, styles.bannerText]}>{words.page.shared}</Text>
        </View>
      ) : null}
      {live.editingLine !== '' ? <Text testID="description-editor-live" style={[text.small, styles.live]}>{live.editingLine}</Text> : null}
      {error !== null ? <Text testID="description-editor-error" style={[text.body, styles.error]}>{error}</Text> : null}
      <View style={styles.body}>
        {task && loaded && !refused && !floor ? (
          <RichEditorView
            key={life}
            ref={editor}
            bare
            kind="description"
            tenantId={params.tenantId}
            spaceId={task.card.spaceId || null}
            stored={task.description ?? ''}
            // Bound, a page that comes back is seeded with the draft on its own base, else the last `stored` (M4).
            baseline={() => (room.now.current.bound ? room.now.current.draft?.base ?? based() : baseline)}
            draft={room.bound ? room.draft?.markdown ?? null : changed ? markdown : null}
            people={loaded.people}
            // The first seed only: a page that comes back keeps the baseline and the text.
            onSeeded={(spelled) => {
              if (baseline === null) { setBaseline(spelled); setMarkdown(spelled); return; }
              // A page that came back: a classic Save before its own room is based on the draft's base (M4).
              const was = room.reseeded();

              if (was) from.current = was.base;
            }}
            onInput={(text, sent) => {
              typed(text);
              if (sent === undefined) return;
              room.typed(text, based());
              setEdited(true);
            }}
            onCommit={setMarkdown}
            onFocus={() => {}}
            onBlur={() => {}}
            onFloor={() => setFloor(true)}
            onActive={setActive}
            onSubtask={subtask}
            // ⚠️ AN UPLOAD ATTACHES AT ONCE, as the web's description does
            // (the owner's call): Discard drops the reference in the text,
            // never the file on the task.
            onUpload={async (file) => { const one = await attach(app, params.tenantId, loaded.taskId, file); app.touch(); return one; }}
            say={setError}
            room={loaded.taskId > 0 ? { doc: 'task', id: loaded.taskId, undelivered } : undefined}
            onRoom={onRoom}
            onStored={onStored}
            onAcked={room.acked}
            onText={setMarkdown}
          />
        ) : task && !refused && floor && baseline !== null ? (
          <TextInput testID="description-editor-plain" multiline autoFocus value={markdown} onChangeText={typed}
            placeholder={words.specs.description.placeholder} placeholderTextColor={colour.faint}
            style={[text.body, styles.plain]} textAlignVertical="top" />
        ) : null}
      </View>
      {task && !refused && !floor ? (
        <EditorToolbar labels={words.labels} hideKeyboardLabel={words.page.hideKeyboard} active={active}
          onCommand={(what) => editor.current?.command(what)} onHideKeyboard={hideKeyboard} />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.md },
  cancel: { color: colour.accentDeep },
  title: { flex: 1, textAlign: 'center', fontWeight: '600' },
  save: { color: colour.accentDeep, fontWeight: '700' },
  banner: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colour.surface2 },
  bannerText: { color: colour.inkSoft, fontSize: 13 * textFactor(), lineHeight: 18 * textFactor() },
  live: { color: colour.faint, fontStyle: 'italic', marginHorizontal: space.lg, marginBottom: space.sm },
  error: { color: colour.brickInk, marginHorizontal: space.lg, marginBottom: space.sm },
  body: { flex: 1 },
  plain: { flex: 1, paddingHorizontal: space.lg, color: colour.ink },
}));
