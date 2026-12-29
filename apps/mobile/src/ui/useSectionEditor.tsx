/**
 * A list's section tools, one hook for a space and for My tasks (round 3, R5):
 * web's `MineSectionMenu`, in its order — Rename · Add section › Before/After ·
 * Duplicate › Here/Another space/New space (spaces only) · Cards at once ›
 * Sub-tasks › Sections › Hide/Show empty · Move up · Move down · Add task here
 * (spaces) · Delete — as an ActionSheet a long press on a real section's
 * header opens ("No section" and a derived bucket have none, as on the web),
 * and the same rows as its accessibility actions. Every write is a queued core
 * command. A reader who cannot edit keeps Hide/Show empty and Add here.
 *
 * "Sub-tasks › Collapse" and Hide-empty are per device, one mark per board.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, TextInput, View } from 'react-native';

import { openCapture } from './sheets/CaptureSheet';
import { useControlledSheet, useSheet } from './sheets/host';
import { type ActionSheetProps } from './sheets/ActionSheet';
import { type FormSheetProps } from './sheets/FormSheet';
import { type WhenSheetProps } from './sheets/WhenSheet';
import { Glyph, ICON } from './icons';
import { colour, space, text, themed } from './theme';
import { useApp } from './state';
import { readDisplay, readHideEmpty, writeDisplay, writeHideEmpty } from './nav';
import { mineLabels } from '@piju/ui/mine-labels';
import { MINE_WIP_CHOICE_VALUES } from '@piju/ui/components/app/mine/MineSectionMenu';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { boards, canEditBoard } from '@piju/core/view/boards';
import { createSection, deleteSection, duplicateSection, renameSection, reorderSections, setSectionLimit } from '@piju/core/actions/write';
import type { Group, MineSection } from '@piju/core/view/mine';
import type { MenuGroup, MenuItem } from './sheets/ContextMenu';

/** `MINE_SECTION_DUPLICATE_DETAILS`: `SectionDuplicator::DETAILS` in reading order; assignee and followers start off (privacy). */
const DETAILS = [
  ['description', true], ['subtasks', true], ['labels', true], ['fields', true],
  ['assignee', false], ['followers', false], ['attachments', true], ['dependencies', true],
] as const;
type DetailKey = typeof DETAILS[number][0];

/** A board id, or `'new'` — the web dialog's one "To" picker (`MINE_SECTION_DUPLICATE_NEW`). */
type Target = number | 'new';

interface NameForm { id: number | null; name: string; opened: string; anchor?: { id: number; before: boolean } }
interface DupForm {
  section: MineSection; name: string; target: Target; newName: string;
  copyTasks: boolean; details: Record<DetailKey, boolean>; shiftTo: string;
}

export function useSectionEditor({ tenantId, spaceId, sections, canEdit, inSpace, foldAll, testIDPrefix }: {
  tenantId: number;
  spaceId: number;
  /** The target board's real sections, in order. */
  sections: readonly MineSection[];
  canEdit: boolean;
  /** A space: Duplicate and Add task here are offered (`/mine` has neither). */
  inSpace: boolean;
  /** Fold or open every header this screen draws. */
  foldAll: (open: boolean) => void;
  testIDPrefix: string;
}) {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const menu = mineLabels(app.locale).sections;
  const chrome = (richEditorChrome[app.locale] ?? richEditorChrome.en).page;
  const openActions = useSheet<ActionSheetProps>('actionSheet');
  const openSub = useSheet<ActionSheetProps>('actionSheet');
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const ids = sections.map((one) => one.id);
  const markKey = `${tenantId}:${spaceId}`;
  const kidsMark = `subtasks_folded:${markKey}`;

  const [hideEmpty, setHideEmpty] = useState(false);
  const [foldedKids, setFoldedKids] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let alive = true;

    void readHideEmpty(app.db, markKey).then((on) => { if (alive) setHideEmpty(on); });
    void readDisplay(app.db, kidsMark).then((held) => {
      if (alive) setFoldedKids(new Set(Array.isArray(held?.keys) ? held.keys.filter((one): one is string => typeof one === 'string') : []));
    });

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markKey]);

  // `MineScreen::duplicateDestinations()`: this workspace's boards the reader may write, this one included.
  const [destinations, setDestinations] = useState<{ id: number; name: string }[]>([]);

  useEffect(() => {
    let alive = true;

    if (inSpace) {
      void (async () => {
        const all = (await boards(app.db)).workspaces.filter((one) => one.tenantId === tenantId).flatMap((one) => one.boards);
        const writable = await Promise.all(all.map(async (one) => (await canEditBoard(app.db, one.tenantId, one.spaceId) ? one : null)));

        if (alive) setDestinations(writable.filter((one) => one !== null).map((one) => ({ id: one.spaceId, name: one.name })));
      })();
    }

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inSpace, tenantId, app.revision]);
  const otherSpace = destinations.find((one) => one.id !== spaceId);

  const toggleHideEmpty = () => setHideEmpty((was) => { void writeHideEmpty(app.db, markKey, !was); return !was; });
  const write = (job: Promise<unknown>): void => { void job.then(() => app.touch()); };

  // ── the name form: Add section (trailing, before, after) and Rename ──
  const [nameForm, setNameForm] = useState<NameForm | null>(null);
  const lastName = useRef(nameForm);
  if (nameForm !== null) lastName.current = nameForm;
  const shownName = nameForm ?? lastName.current;
  const dirty = nameForm !== null && nameForm.name !== nameForm.opened;

  const saveName = async (): Promise<boolean> => {
    if (nameForm === null || nameForm.name.trim() === '') return false;

    try {
      if (nameForm.id !== null) {
        await renameSection(app.db, tenantId, nameForm.id, nameForm.name);
      } else {
        const made = await createSection(app.db, tenantId, spaceId, nameForm.name);
        const at = nameForm.anchor ? ids.indexOf(nameForm.anchor.id) : -1;

        // The create lands last; a before/after then states the whole order, the new one named by its `-seq`.
        if (made.mintedLocalId !== null && at >= 0) {
          const next = [...ids];

          next.splice(nameForm.anchor!.before ? at : at + 1, 0, made.mintedLocalId);
          await reorderSections(app.db, tenantId, spaceId, next);
        }
      }
      app.touch();

      return true;
    } catch {
      return false;
    }
  };

  const openName = useControlledSheet<FormSheetProps>('formSheet', {
    title: shownName?.id == null ? words.addSection : words.renameSection,
    cancelLabel: menu.cancel,
    applyLabel: shownName?.id == null ? menu.add : words.rename,
    canApply: dirty && nameForm!.name.trim() !== '',
    dirty,
    discard: { title: chrome.discardTitle, keep: chrome.keepEditing, go: chrome.discard },
    form: (
      <TextInput
        value={shownName?.name ?? ''}
        onChangeText={(name) => setNameForm((was) => (was === null ? was : { ...was, name }))}
        accessibilityLabel={menu.nameLabel}
        placeholder={menu.nameLabel}
        placeholderTextColor={colour.faint}
        autoFocus
        returnKeyType="done"
        style={[text.body, styles.field]}
      />
    ),
    closed: nameForm === null,
    onApply: saveName,
    onClose: () => setNameForm(null),
    testID: 'section-sheet',
  });
  const nameOpen = useRef(false);

  useEffect(() => {
    if (nameForm === null) {
      nameOpen.current = false;
    } else if (!nameOpen.current) {
      // Refused while the last sheet is still animating out (`host.ts`): drop the tap, the next one opens.
      if (openName()) nameOpen.current = true; else setNameForm(null);
    }
  }, [nameForm, openName]);

  // ── the duplicate form ──
  const dup = menu.duplicate;
  const [dupForm, setDupForm] = useState<DupForm | null>(null);
  const lastDup = useRef(dupForm);
  if (dupForm !== null) lastDup.current = dupForm;
  const shownDup = dupForm ?? lastDup.current;
  const patchDup = (patch: Partial<DupForm>) => setDupForm((was) => (was === null ? was : { ...was, ...patch }));
  const dupReady = dupForm !== null && dupForm.name.trim() !== '' && (dupForm.target !== 'new' || dupForm.newName.trim() !== '');

  const saveDup = async (): Promise<boolean> => {
    if (dupForm === null || !dupReady) return false;

    try {
      // `DuplicateSectionRequest`'s six names; one of target/new carries a value, `shift_to` null when unset.
      await duplicateSection(app.db, tenantId, dupForm.section.id, {
        name: dupForm.name.trim(),
        target_space_id: dupForm.target !== 'new' && dupForm.target !== spaceId ? dupForm.target : null,
        new_space_name: dupForm.target === 'new' ? dupForm.newName.trim() : null,
        copy_tasks: dupForm.copyTasks,
        details: dupForm.details,
        shift_to: dupForm.copyTasks && dupForm.shiftTo !== '' ? dupForm.shiftTo : null,
      });
      app.touch();

      return true;
    } catch {
      return false;
    }
  };

  const openDup = useControlledSheet<FormSheetProps>('formSheet', {
    title: dup.title,
    cancelLabel: menu.cancel,
    applyLabel: dup.go,
    canApply: dupReady,
    dirty: dupForm !== null,
    discard: { title: chrome.discardTitle, keep: chrome.keepEditing, go: chrome.discard },
    form: shownDup === null ? <View /> : (
      <View style={styles.dup}>
        {/* `MineSectionDuplicate`'s "To": every writable board, this one included, then a new space. */}
        <View>
          <Text style={text.label}>{dup.to}</Text>
          {[...destinations.map((one) => ({ value: one.id as Target, name: one.name })), { value: 'new' as Target, name: dup.newSpace }].map((one) => (
            <Pressable key={one.value} onPress={() => patchDup({ target: one.value })} style={styles.pick} accessibilityRole="radio"
              accessibilityState={{ selected: shownDup.target === one.value }} testID={`duplicate-target-${one.value}`}>
              <Text style={[text.body, shownDup.target === one.value ? styles.picked : null]}>{one.name}</Text>
            </Pressable>
          ))}
        </View>
        {shownDup.target === 'new' ? (
          <>
            <TextInput value={shownDup.newName} onChangeText={(newName) => patchDup({ newName })} accessibilityLabel={dup.newSpaceName}
              placeholder={dup.newSpaceName} placeholderTextColor={colour.faint} maxLength={160} style={[text.body, styles.field]} testID="duplicate-new-space" />
            <Text style={text.small}>{dup.newSpaceHint}</Text>
          </>
        ) : null}
        <TextInput value={shownDup.name} onChangeText={(name) => patchDup({ name })} accessibilityLabel={dup.name}
          placeholder={dup.name} placeholderTextColor={colour.faint} maxLength={120} style={[text.body, styles.field]} testID="duplicate-name" />
        <View style={styles.switch}>
          <Text style={[text.body, styles.grow]}>{dup.tasks}</Text>
          <Switch value={shownDup.copyTasks} onValueChange={(copyTasks) => patchDup({ copyTasks })} accessibilityLabel={dup.tasks} testID="duplicate-copy-tasks" />
        </View>
        {shownDup.copyTasks ? (
          <>
            {DETAILS.map(([key]) => (
              <View key={key} style={styles.switch}>
                <Text style={[text.body, styles.grow]}>{dup.detail[key]}</Text>
                <Switch value={shownDup.details[key]} onValueChange={(on) => patchDup({ details: { ...shownDup.details, [key]: on } })}
                  accessibilityLabel={dup.detail[key]} testID={`duplicate-detail-${key}`} />
              </View>
            ))}
            {/* The day the earliest date moves to — the When sheet, a day only. */}
            <Pressable onPress={pickShift} style={styles.switch} accessibilityRole="button" accessibilityLabel={dup.shiftTo} testID="duplicate-shift">
              <Text style={[text.body, styles.grow]}>{dup.shiftTo}</Text>
              <Text style={[text.body, shownDup.shiftTo === '' ? styles.faint : null]}>{shownDup.shiftTo || '—'}</Text>
            </Pressable>
            <Text style={text.small}>{dup.shiftHint}</Text>
          </>
        ) : null}
        {shownDup.target !== 'new' && shownDup.target !== spaceId ? <Text style={text.small} testID="duplicate-note-across">{dup.acrossBoards}</Text> : null}
        {shownDup.target === 'new' ? <Text style={text.small} testID="duplicate-note-new">{dup.intoNewSpace}</Text> : null}
        <Text style={text.small} testID="duplicate-note-never">{dup.never}</Text>
      </View>
    ),
    closed: dupForm === null,
    onApply: saveDup,
    onClose: () => setDupForm(null),
    testID: 'duplicate-sheet',
  });
  const dupOpen = useRef(false);

  useEffect(() => {
    if (dupForm === null) {
      dupOpen.current = false;
    } else if (!dupOpen.current) {
      if (openDup()) dupOpen.current = true; else setDupForm(null);
    }
  }, [dupForm, openDup]);

  /** `openingTarget()`: here, another space, or a new one — then changeable in the form. */
  const startDup = (section: MineSection, target: Target): void => {
    setDupForm({
      section, name: dup.of.replace(':name', section.name), target, newName: section.name,
      copyTasks: true, details: Object.fromEntries(DETAILS.map(([key, on]) => [key, on])) as Record<DetailKey, boolean>, shiftTo: '',
    });
  };

  // ⚠️ `dupForm`'s own shift day, read at the press: the sheet's `onSet` patches only what it names.
  function pickShift(): void {
    const shiftTo = dupForm?.shiftTo || null;
    openWhen({
      today: app.today,
      dateOnly: true,
      value: { due_date: shiftTo, due_time: null, duration_minutes: null },
      onSet: (schedule) => { if (schedule.due_date !== undefined) patchDup({ shiftTo: schedule.due_date ?? '' }); },
      onClose: () => {},
    });
  }

  // ── the rows ──
  // `subs`: the rows a row opens — a second sheet here, a native submenu in the long-press menu (`holdGroups`).
  type Row = { key: string; label: string; run: () => void; subs?: Row[] };
  const sub = (key: string, title: string, actions: Row[]): Row => ({ key, label: title, subs: actions, run: () => { openSub({ title, actions, onClose: () => {} }); } });

  const rowsFor = (group: Group): Row[] => {
    const section = sections.find((one) => group.key === `section:${one.tenantId}:${one.id}`);

    // A real section only — the web's ⋯ is `$isRealSection`.
    if (!section) return [];

    const at = ids.indexOf(section.id);
    const fold = (run: (open: boolean) => void): Row[] => [
      { key: 'expand', label: menu.menu.expandAll, run: () => run(true) },
      { key: 'collapse', label: menu.menu.collapseAll, run: () => run(false) },
    ];
    const kids = (open: boolean) => setFoldedKids((was) => {
      const next = new Set(was);

      if (open) next.delete(group.key); else next.add(group.key);
      void writeDisplay(app.db, kidsMark, { keys: [...next] });

      return next;
    });
    const editing = canEdit;

    return [
      ...(editing ? [
        { key: 'rename', label: words.renameSection, run: () => setNameForm({ id: section.id, name: section.name, opened: section.name }) },
        sub('addsection', menu.menu.addSection, [
          { key: 'before', label: menu.menu.addBefore, run: () => setNameForm({ id: null, name: '', opened: '', anchor: { id: section.id, before: true } }) },
          { key: 'after', label: menu.menu.addAfter, run: () => setNameForm({ id: null, name: '', opened: '', anchor: { id: section.id, before: false } }) },
        ]),
        ...(inSpace ? [sub('duplicate', menu.menu.duplicateSection, [
          { key: 'here', label: menu.menu.duplicateHere, run: () => startDup(section, spaceId) },
          // Only where there is another space to name — `MineSectionMenu`'s `hasOtherSpace`.
          ...(otherSpace ? [{ key: 'space', label: menu.menu.duplicateToSpace, run: () => startDup(section, otherSpace.id) }] : []),
          { key: 'new', label: menu.menu.duplicateToNew, run: () => startDup(section, 'new') },
        ])] : []),
        sub('wip', menu.menu.wip, [
          { key: 'wip:none', label: menu.wipNone, run: () => write(setSectionLimit(app.db, tenantId, section.id, null)) },
          ...MINE_WIP_CHOICE_VALUES.map((count) => ({ key: `wip:${count}`, label: menu.wipN(count), run: () => write(setSectionLimit(app.db, tenantId, section.id, count)) })),
        ]),
        sub('subtasks', menu.menu.subtasks, fold(kids)),
        sub('sections', menu.menu.sections, fold(foldAll)),
      ] : []),
      { key: 'hide', label: hideEmpty ? menu.menu.showEmptySections : menu.menu.hideEmptySections, run: toggleHideEmpty },
      ...(editing ? [
        ...(at > 0 ? [{ key: 'up', label: words.moveUp, run: () => { const next = [...ids]; [next[at], next[at - 1]] = [next[at - 1], next[at]]; write(reorderSections(app.db, tenantId, spaceId, next)); } }] : []),
        ...(at >= 0 && at < ids.length - 1 ? [{ key: 'down', label: words.moveDown, run: () => { const next = [...ids]; [next[at], next[at + 1]] = [next[at + 1], next[at]]; write(reorderSections(app.db, tenantId, spaceId, next)); } }] : []),
      ] : []),
      ...(inSpace ? [{ key: 'add', label: mineLabels(app.locale).addTaskHere, run: () => openCapture({ spaceId, sectionId: section.id }) }] : []),
      ...(editing ? [{ key: 'delete', label: words.deleteSection, run: () => Alert.alert(words.deleteSectionConfirm, undefined, [
        { text: menu.cancel, style: 'cancel' as const },
        { text: words.delete, style: 'destructive' as const, onPress: () => write(deleteSection(app.db, tenantId, section.id)) },
      ]) }] : []),
    ];
  };

  return {
    hideEmpty,
    /** Whether a section's sub-tasks are folded away. */
    hideKids: (key: string): boolean => foldedKids.has(key),
    onHold: (group: Group): void => {
      const actions = rowsFor(group);

      if (actions.length > 0) openActions({ title: group.label, actions, onClose: () => {} });
    },
    holdActions: (group: Group) => rowsFor(group).map(({ key, label, run }) => ({ name: key, label, run })),
    /** The same rows for iOS's native long-press menu — a row's `subs` as its submenu, Delete in red. */
    holdGroups: (group: Group): MenuGroup[] => {
      const item = (row: Row): MenuItem => ({ key: row.key, label: row.label, danger: row.key === 'delete', onPress: row.run, submenu: row.subs?.map(item) });

      return [{ key: 'section', items: rowsFor(group).map(item) }];
    },
    /** The trailing "+ Add section" row; null for a reader who cannot edit. */
    addRow: canEdit ? (
      <Pressable onPress={() => setNameForm({ id: null, name: '', opened: '' })} hitSlop={8} style={styles.add}
        accessibilityRole="button" accessibilityLabel={words.addSection} testID={`${testIDPrefix}-add-section`}>
        <Glyph name="add" size={ICON.inline} color={colour.accentDeep} />
        <Text style={[text.body, styles.addWord]}>{words.addSection}</Text>
      </Pressable>
    ) : null,
  };
}

const styles = themed(() => ({
  field: { borderWidth: 1, borderColor: colour.lineStrong, borderRadius: 8, paddingHorizontal: space.md, paddingVertical: space.md, color: colour.ink },
  dup: { gap: space.sm },
  pick: { paddingVertical: space.sm },
  picked: { color: colour.accentDeep },
  faint: { color: colour.faint },
  switch: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  add: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  addWord: { color: colour.accentDeep },
}));
