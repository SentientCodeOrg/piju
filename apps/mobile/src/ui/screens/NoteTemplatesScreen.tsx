/**
 * Manage note templates (D3 of dev-docs/2026-10-02-notes-bigger-items.md): the
 * synced list, a rename in the row, delete behind a confirm, and an edit page
 * (name, title, body in the phone's rich editor) a manageable row opens.
 *
 * ⚠️ ONLINE-ONLY WRITES: `POST notes/templates/{id}/update|delete`, then
 * `syncAfter()` brings the new set down — the list is the store's, never edited
 * locally. Offline the actions are drawn disabled with the needs-connection line.
 *
 * Leaving an edited template asks before discarding, including native back and swipe.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { storedWorkspaces } from '@piju/core/store/store';
import { noteTemplates, type NoteTemplate } from '@piju/core/view/notes';
import { post } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { colour, radius, space, text, themed } from '../theme';
import { useApp, useView } from '../state';
import { deviceRandomBytes } from '../platform';
import { useNotice } from '../parts';
import { HoldMenu, MoreMenu } from '../MoreMenu';
import { NATIVE_HOLD } from '../TaskHold';
import type { MenuGroup } from '../sheets/ContextMenu';
import { RichEditorView, belowFloor, type RichEditorHandle } from '../editor/RichEditorView';
import { EditorToolbar } from '../editor/EditorToolbar';
import type { Command } from '../editor/bridge';
import { refusal } from './SpaceCreateScreen';

export function NoteTemplatesScreen(): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const headerHeight = useHeaderHeight();
  const say = useNotice();
  const mine = mobileLabels(app.locale);
  const detail = taskDetailLabels(app.locale);
  const words = richEditorChrome[app.locale] ?? richEditorChrome.en;
  const stored = useView((held) => noteTemplates(held.db), []) ?? [];
  // Posted-OK changes show at once; the store catches up on `syncAfter()` (a re-read without the row makes the set moot).
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [renamed, setRenamed] = useState<Readonly<Record<string, string>>>({});
  const keyOf = (one: NoteTemplate): string => `${one.tenantId}:${one.id}`;
  const templates = stored.filter((one) => !gone.has(keyOf(one))).map((one) => (renamed[keyOf(one)] ? { ...one, name: renamed[keyOf(one)] } : one));
  const workspaces = useView((held) => storedWorkspaces(held.db), []) ?? [];
  const [editing, setEditing] = useState<NoteTemplate | null>(null);
  const [renaming, setRenaming] = useState<{ one: NoteTemplate; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const editor = useRef<RichEditorHandle>(null);
  const [floor, setFloor] = useState(belowFloor);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  /** The box's spelling of the stored body at open: only a body that moved is sent. */
  const [baseline, setBaseline] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [active, setActive] = useState<readonly Command[]>([]);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const released = useRef(false);
  const changed = editing !== null && (name.trim() !== editing.name || title.trim() !== editing.title
    || markdown !== (baseline ?? editing.body));

  const discard = (leave: () => void): void => {
    if (savingNow.current) return;
    if (!changed) { leave(); return; }
    editor.current?.blur();
    Alert.alert(words.page.discardTitle, undefined, [
      { text: words.page.keepEditing, style: 'cancel' },
      { text: words.page.discard, style: 'destructive', onPress: leave },
    ]);
  };
  usePreventRemove(changed || saving, ({ data }) => {
    if (released.current) navigation.dispatch(data.action);
    else discard(() => { released.current = true; navigation.dispatch(data.action); });
  });
  const cancelNow = useRef(() => {});
  cancelNow.current = () => discard(() => setEditing(null));

  const offline = app.offline || !app.transport;

  /** One write, then a pull; resolves whether it landed. The refusal's own sentence goes to `setError`. */
  const write = async (one: NoteTemplate, verb: 'update' | 'delete', body: Record<string, unknown>): Promise<boolean> => {
    if (!app.transport) return false;
    try {
      await post(app.transport, one.tenantId, `notes/templates/${one.id}/${verb}`, body, mintIdempotencyKey(deviceRandomBytes));
    } catch (failure) {
      setError(refusal(failure, detail.needsConnection));

      return false;
    }
    if (verb === 'delete') setGone((held) => new Set(held).add(keyOf(one)));
    else if (typeof body.name === 'string') setRenamed((held) => ({ ...held, [keyOf(one)]: body.name as string }));
    void app.syncAfter().catch(() => undefined);

    return true;
  };

  const open = (one: NoteTemplate): void => {
    released.current = false;
    setError(null); setName(one.name); setTitle(one.title); setMarkdown(one.body); setBaseline(null); setActive([]); setEditing(one);
  };

  const save = async (): Promise<void> => {
    if (!editing || savingNow.current || offline || name.trim() === '') return;
    savingNow.current = true;
    setSaving(true);
    try {
      const now = (floor ? null : await editor.current?.flush()) ?? markdown;
      const sent: Record<string, string> = {};

      if (name.trim() !== editing.name) sent.name = name.trim();
      if (title.trim() !== editing.title) sent.title = title.trim();
      if (now !== (baseline ?? editing.body)) sent.body = now;
      if (Object.keys(sent).length === 0 || await write(editing, 'update', sent)) {
        if (Object.keys(sent).length > 0) say(mine.noteTemplateUpdated);
        setEditing(null);
      }
    } catch (failure) {
      setError(refusal(failure, detail.needsConnection));
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  };

  // The edit page's Cancel, title and Save live in the stack header, not a bar of their own; the list restores the stack's.
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => {
    if (!editing) {
      navigation.setOptions({ title: mine.noteTemplatesTitle, headerLeft: undefined, headerRight: undefined, unstable_headerLeftItems: undefined, unstable_headerRightItems: undefined });

      return;
    }

    const blocked = saving || offline;

    navigation.setOptions({
      title: mine.noteTemplateEdit,
      headerLeft: () => (
        <Pressable testID="note-template-cancel" accessibilityRole="button" onPress={() => cancelNow.current()} hitSlop={12}>
          <Text style={[text.body, styles.cancel]}>{words.page.cancel}</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable testID="note-template-save" accessibilityRole="button" accessibilityState={{ disabled: blocked }}
          disabled={blocked} onPress={() => void saveNow.current()} hitSlop={12}>
          <Text style={[text.body, styles.save, blocked && styles.off]}>{words.page.save}</Text>
        </Pressable>
      ),
      // iOS draws bar items from these, so the text buttons above show only when they are cleared.
      unstable_headerLeftItems: Platform.OS !== 'ios' ? undefined : () => [{ type: 'button' as const, label: words.page.cancel, onPress: () => cancelNow.current() }],
      unstable_headerRightItems: Platform.OS !== 'ios' ? undefined : () => [{ type: 'button' as const, label: words.page.save, variant: 'done' as const, tintColor: colour.accent, disabled: blocked, onPress: () => void saveNow.current() }],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, editing, saving, offline, app.locale]);

  // The floating tab bar covers the editor's toolbar: hidden while this screen is up, back on leaving.
  useEffect(() => {
    const tabs = navigation.getParent();
    const hide = () => tabs?.setOptions({ tabBarStyle: { display: 'none' } });

    hide();
    const unsubBlur = navigation.addListener('blur', () => tabs?.setOptions({ tabBarStyle: undefined }));
    const unsubFocus = navigation.addListener('focus', hide);

    return () => {
      tabs?.setOptions({ tabBarStyle: undefined });
      unsubBlur();
      unsubFocus();
    };
  }, [navigation]);

  const rename = async (): Promise<void> => {
    if (!renaming || renaming.name.trim() === '') return;
    if (renaming.name.trim() === renaming.one.name || await write(renaming.one, 'update', { name: renaming.name.trim() })) setRenaming(null);
  };

  const remove = (one: NoteTemplate): void => {
    Alert.alert(mine.noteTemplateConfirmDelete, undefined, [
      { text: detail.confirmCancel, style: 'cancel' },
      { text: mine.noteTemplateDelete, style: 'destructive', onPress: () => void write(one, 'delete', {}) },
    ]);
  };

  if (editing) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={headerHeight} style={styles.screen}>
        {offline ? <Text style={[text.small, styles.line]}>{detail.needsConnection}</Text> : null}
        {error !== null ? <Text testID="note-template-error" style={[text.body, styles.error]}>{error}</Text> : null}
        <View style={styles.fields}>
          <Text style={text.small}>{mine.noteTemplateName}</Text>
          <TextInput testID="note-template-name" value={name} onChangeText={setName} maxLength={120} style={[text.body, styles.input]} accessibilityLabel={mine.noteTemplateName} />
          <Text style={text.small}>{mine.noteTemplateTitleLabel}</Text>
          <TextInput testID="note-template-title" value={title} onChangeText={(next) => setTitle(next.replace(/\s*\n+\s*/g, ' '))} maxLength={200} style={[text.body, styles.input]} accessibilityLabel={mine.noteTemplateTitleLabel} />
          <Text style={text.small}>{mine.noteTemplateBodyLabel}</Text>
        </View>
        <View style={styles.body}>
          {floor ? (
            <TextInput testID="note-template-body" multiline value={markdown} onChangeText={setMarkdown}
              placeholderTextColor={colour.faint} style={[text.body, styles.plain]} textAlignVertical="top" />
          ) : (
            <RichEditorView
              ref={editor}
              bare
              kind="description"
              tenantId={editing.tenantId}
              spaceId={null}
              stored={editing.body}
              baseline={() => baseline}
              draft={baseline !== null && markdown !== baseline ? markdown : null}
              people={[]}
              onSeeded={(spelled) => { if (baseline === null) { setBaseline(spelled); setMarkdown(spelled); } }}
              onInput={setMarkdown}
              onCommit={setMarkdown}
              onFocus={() => {}}
              onBlur={() => {}}
              onFloor={() => setFloor(true)}
              onActive={setActive}
              say={setError}
            />
          )}
        </View>
        {floor ? null : (
          <EditorToolbar labels={words.labels} hideKeyboardLabel={words.page.hideKeyboard} active={active}
            onCommand={(what) => editor.current?.command(what)}
            onHideKeyboard={() => { editor.current?.blur(); if (Platform.OS === 'android') Keyboard.dismiss(); }} />
        )}
      </KeyboardAvoidingView>
    );
  }

  const several = new Set(templates.map((one) => one.tenantId)).size > 1;
  /** The row's ⋯ and long press: Edit, Rename, Delete — written online only, so offline they are drawn off. */
  const rowMenu = (one: NoteTemplate): MenuGroup[] => {
    const off = { disabled: offline, detail: offline ? detail.needsConnection : undefined };

    return [{
      key: 'template',
      items: [
        { key: 'edit', label: mine.noteTemplateEdit, glyph: 'notes', ...off, onPress: offline ? () => {} : () => open(one) },
        { key: 'rename', label: mine.noteTemplateRename, glyph: 'label', ...off, onPress: offline ? () => {} : () => { setError(null); setRenaming({ one, name: one.name }); } },
        { key: 'delete', label: mine.noteTemplateDelete, glyph: 'bin', danger: true, ...off, onPress: offline ? () => {} : () => remove(one) },
      ],
    }];
  };
  const workspaceOf = (one: NoteTemplate): string => workspaces.find((each) => each.tenantId === one.tenantId)?.name ?? '';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {error !== null ? <Text testID="note-templates-error" style={[text.body, styles.error]}>{error}</Text> : null}
      {offline ? <Text style={[text.small, styles.line]}>{detail.needsConnection}</Text> : null}
      {templates.length === 0 ? <Text testID="note-templates-empty" style={[text.body, styles.line]}>{mine.noteTemplatesEmpty}</Text> : null}
      {templates.map((one) => {
        const key = `${one.tenantId}:${one.id}`;
        const manage = one.canManage;

        const drawn = (
          <View key={key} testID={`note-template-${key}`} style={styles.row}>
            {renaming && `${renaming.one.tenantId}:${renaming.one.id}` === key ? (
              <View style={styles.rename}>
                <TextInput testID="note-template-rename-input" autoFocus value={renaming.name} maxLength={120} accessibilityLabel={mine.noteTemplateName}
                  onChangeText={(next) => setRenaming({ one, name: next })} onSubmitEditing={() => void rename()} style={[text.body, styles.input, styles.grow]} />
                <Pressable testID="note-template-rename-save" accessibilityRole="button" disabled={offline || renaming.name.trim() === ''} onPress={() => void rename()} hitSlop={8}>
                  <Text style={[text.body, styles.save]}>{words.page.save}</Text>
                </Pressable>
                <Pressable testID="note-template-rename-cancel" accessibilityRole="button" onPress={() => setRenaming(null)} hitSlop={8}>
                  <Text style={[text.body, styles.cancel]}>{words.page.cancel}</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <Pressable testID={`note-template-open-${key}`} accessibilityRole={manage ? 'button' : 'text'} disabled={!manage || offline} onPress={() => open(one)} style={styles.grow}>
                  <Text style={text.body} numberOfLines={1}>{one.name}</Text>
                  {several ? <Text style={text.small} numberOfLines={1}>{workspaceOf(one)}</Text> : null}
                </Pressable>
                {manage ? (
                  <MoreMenu groups={rowMenu(one)} accessibilityLabel={detail.moreActions} testID={`note-template-menu-${key}`} />
                ) : null}
              </>
            )}
          </View>
        );

        return NATIVE_HOLD && manage && !renaming ? <HoldMenu key={key} groups={rowMenu(one)}>{drawn}</HoldMenu> : drawn;
      })}
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  list: { padding: space.lg, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  rename: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  line: { color: colour.inkSoft },
  cancel: { color: colour.accentDeep },
  save: { color: colour.accentDeep, fontWeight: '700' },
  off: { opacity: 0.4 },
  error: { color: colour.brickInk, marginHorizontal: space.lg, marginBottom: space.sm },
  fields: { paddingHorizontal: space.lg, gap: space.xs },
  input: { borderWidth: 1, borderColor: colour.line, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, color: colour.ink },
  body: { flex: 1 },
  plain: { flex: 1, paddingHorizontal: space.lg, color: colour.ink },
}));
