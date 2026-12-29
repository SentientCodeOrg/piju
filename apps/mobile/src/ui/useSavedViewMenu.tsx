/**
 * The saved-views menu My tasks and a space share — presets, the reader's
 * views (a tick on the one on screen), "Save this view" and "Manage “name” ›"
 * — and the name sheet Save/Rename open. The web's own picker is one
 * component on both surfaces (`SavedViewsPicker`); the phone's is one hook.
 * What differs is passed in: the presets, the writes that know the screen's
 * state, and the two words of the default toggle.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';

import { deleteSavedView, updateSavedView } from '@piju/core/actions/write';
import { readViewState, writeViewState } from '@piju/core/view/mine';
import type { StoredSavedView } from '@piju/core/store/store';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

import { type MenuGroup, type MenuItem } from './sheets/ContextMenu';
import { type FormSheetProps } from './sheets/FormSheet';
import { useControlledSheet } from './sheets/host';
import { useApp } from './state';
import { strings } from './strings';
import { colour, radius, space, text, themed } from './theme';

/**
 * Core's view-state round trip with the PHONE'S `done` reading, as before the
 * web list hid completed tasks by default: only `done=hide` hides, anything
 * else (absent, `show`) reads as `hideDone: false`, and only `true` writes
 * `done=hide`. The phone has its own default (`hideDone: true`) and toggle.
 */
export function readPhoneViewState(state: string, me: number | null): ReturnType<typeof readViewState> {
  const read = readViewState(state, me);

  return { ...read, narrow: { ...read.narrow, hideDone: read.narrow.hideDone === true } };
}

export function writePhoneViewState(...[state, me]: Parameters<typeof writeViewState>): string {
  return writeViewState({ ...state, narrow: { ...state.narrow, hideDone: state.narrow.hideDone === true ? true : null } }, me);
}

/** Layout = the web's own `view`/`mode` columns, restated for the phone. */
export type Layout = 'list' | 'agenda' | 'month' | 'schedule';

/** My tasks' layouts: a space's four and the matrix, which a space has no use for. */
export type MineLayout = Layout | 'matrix';

/** A client that cannot draw a layout falls back and never rewrites it. */
export function layoutFallback(view: string, mode: string | null): Layout {
  if (view === 'board' || view === 'timeline') return 'list';
  if (view !== 'calendar') return 'list'; // (view === 'list')
  if (mode === 'days' || mode === 'day') return 'agenda';
  if (mode === 'schedule') return 'schedule';

  return 'month'; // year|month|week|null (CalendarPreference::FALLBACK_MODE)
}

/** My tasks' {@link layoutFallback}: the matrix is its own layout. */
export function mineLayoutFallback(view: string, mode: string | null): MineLayout {
  return view === 'matrix' ? 'matrix' : layoutFallback(view, mode);
}

/** The inverse, for a fresh save/update FROM the on-screen layout — never ambiguous. */
export function layoutToViewMode(layout: MineLayout): { view: string; mode: string | null } {
  if (layout === 'agenda') return { view: 'calendar', mode: 'day' };
  if (layout === 'month') return { view: 'calendar', mode: 'month' };
  if (layout === 'schedule') return { view: 'calendar', mode: 'schedule' };
  if (layout === 'matrix') return { view: 'matrix', mode: null };

  return { view: 'list', mode: null };
}

type SheetState = { mode: 'create' | 'rename'; name: string; openedName: string; openHere: boolean; id?: number };

export interface SavedViewMenuOptions {
  /** `mine` or `space`, for the default toggle's words and the sheet's testIDs. */
  surface: 'mine' | 'space';
  savedViews: readonly StoredSavedView[] | null | undefined;
  presets: readonly { key: string; label: string; state: string }[];
  /** Everything the screen would save; the menu rebuilds when it changes. */
  stateNow: string;
  /** Anything else the menu's callbacks close over (My tasks' scope, the layout). */
  dep: string;
  /** `TaskSavedViewService::currentIn()`: state, scope and layout all match. */
  isCurrent: (saved: StoredSavedView) => boolean;
  presetOn: (state: string) => boolean;
  applyPreset: (state: string) => void;
  /** Called with the pick; the screen applies it and calls `pin(saved)`. */
  applyView: (saved: StoredSavedView) => void;
  /** The screen's own create — name and default flag in, its state/layout/scope out. */
  create: (name: string, isDefault: boolean) => Promise<unknown>;
  /** Update to what is on screen. */
  update: (saved: StoredSavedView) => void;
  /** The screen is on its fresh-open state (the default view, or plain); the Reset row hides. */
  atDefault: boolean;
  /** Back to the fresh-open state. */
  reset: () => void;
}

/** The menu's groups, the name sheet's wiring, and the view Manage acts on. */
export function useSavedViewMenu(o: SavedViewMenuOptions): {
  groups: MenuGroup[];
  /** The view Manage acts on: the last one picked. */
  pin: (saved: StoredSavedView | null) => void;
  pinned: StoredSavedView | null;
  /** Opens the name sheet for a new view of what is on screen (Display's "Save this view"). */
  saveNew: () => void;
} {
  const app = useApp();
  const mine = mineLabels(app.locale);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const saveNew = () => setSheet({ mode: 'create', name: '', openedName: '', openHere: false });
  const [pinnedRaw, pin] = useState<StoredSavedView | null>(null);
  // Refreshed against the live list by id: a rename elsewhere would leave a stale copy.
  const pinned = pinnedRaw ? (o.savedViews?.find((one) => one.id === pinnedRaw.id) ?? pinnedRaw) : null;
  const words = o.surface === 'mine'
    ? { on: mine.savedView.openMineHere, off: mine.savedView.stopMineHere }
    : { on: mine.savedView.setDefault, off: mine.savedView.unsetDefault };

  const nameCollides = (name: string, excludeId?: number): boolean => {
    const folded = name.trim().toLowerCase();

    return (o.savedViews ?? []).some((one) => !one.shared && one.id !== excludeId && one.name.trim().toLowerCase() === folded);
  };

  // ⚠️ `pinned`'s own FIELDS, never the object: `find` returns a fresh
  // reference every render, and a rebuilt menu refires the header effect on
  // every scroll frame.
  const groups = useMemo<MenuGroup[]>(() => {
    const saved = o.savedViews ?? [];
    const manage: MenuItem[] = pinned && !pinned.shared ? [{
      key: 'manage',
      label: mobileLabels(app.locale).manageView.replace(':name', pinned.name),
      onPress: () => {},
      submenu: [
        { key: 'rename', label: mine.savedView.rename, onPress: () => setSheet({ mode: 'rename', name: pinned.name, openedName: pinned.name, openHere: false, id: pinned.id }) },
        // Update repoints whichever view is open (`TaskSavedViewService.php:392-393`), not only a byte-for-byte match.
        ...(o.isCurrent(pinned) ? [] : [{ key: 'update', label: mine.savedView.update, onPress: () => o.update(pinned) }]),
        {
          key: 'toggle-default',
          label: pinned.isDefault ? words.off : words.on,
          onPress: () => { void updateSavedView(app.db, pinned.id, { isDefault: !pinned.isDefault }).then(() => app.touch()); },
        },
        // Cancel / Delete, and the write only runs from the destructive button.
        {
          key: 'delete', label: mine.savedView.delete, danger: true,
          onPress: () => Alert.alert(mine.savedView.delete, undefined, [
            { text: taskDetailLabels(app.locale).confirmCancel, style: 'cancel' },
            {
              text: mine.savedView.delete, style: 'destructive',
              onPress: () => {
                void deleteSavedView(app.db, pinned.id).then(() => {
                  app.touch();
                  pin((was) => (was?.id === pinned.id ? null : was));
                });
              },
            },
          ]),
        },
      ],
    }] : [];

    return [
      { key: 'presets', items: [...(o.atDefault ? [] : [{ key: 'reset', label: mobileLabels(app.locale).resetView, onPress: o.reset }]), ...o.presets.map((one) => ({ key: one.key, label: one.label, on: o.presetOn(one.state), onPress: () => o.applyPreset(one.state) }))] },
      ...(saved.length > 0 ? [{
        key: 'saved',
        title: mine.toolbar.savedViews,
        items: saved.map((one) => ({
          key: String(one.id), label: one.name, detail: one.isDefault ? '★' : undefined, on: o.isCurrent(one), onPress: () => o.applyView(one),
        })),
      }] : []),
      {
        key: 'actions',
        items: [
          // Nothing to save while the screen is exactly a preset or a saved view.
          ...(o.presets.some((one) => o.presetOn(one.state)) || saved.some(o.isCurrent) ? [] : [
            { key: 'save', label: mine.savedView.saveThis, onPress: saveNew },
          ]),
          ...manage,
        ],
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.savedViews, o.stateNow, o.dep, o.atDefault, pinned?.id, pinned?.name, pinned?.isDefault, pinned?.shared, app.locale]);

  async function onApplySheet(): Promise<boolean> {
    if (!sheet) return false;

    const name = sheet.name.trim();

    if (name === '' || nameCollides(name, sheet.mode === 'rename' ? sheet.id : undefined)) return false;

    if (sheet.mode === 'create') {
      await o.create(name, sheet.openHere);
    } else if (sheet.id !== undefined) {
      await updateSavedView(app.db, sheet.id, { name });
    }

    app.touch();
    setSheet(null);

    return true;
  }

  const taken = sheet !== null && sheet.name.trim() !== '' && nameCollides(sheet.name, sheet.mode === 'rename' ? sheet.id : undefined);
  const discardWords = richEditorChrome[app.locale]?.page ?? richEditorChrome.en.page;
  const form: FormSheetProps = {
    title: sheet?.mode === 'rename' ? mine.savedView.rename : mine.savedView.saveThis,
    cancelLabel: taskDetailLabels(app.locale).confirmCancel,
    applyLabel: strings.save,
    canApply: sheet !== null && sheet.name.trim() !== '' && !taken,
    // Against what the sheet OPENED with, so an unchanged Rename dismisses without a discard prompt.
    dirty: sheet !== null && sheet.name.trim() !== sheet.openedName,
    discard: { title: discardWords.discardTitle, keep: discardWords.keepEditing, go: discardWords.discard },
    form: (
      <View>
        <TextInput
          value={sheet?.name ?? ''}
          onChangeText={(next) => setSheet((was) => (was === null ? was : { ...was, name: next }))}
          placeholder={mine.savedView.nameHint}
          style={styles.input}
          autoFocus
          testID="mine-saved-view-name"
        />
        {taken ? (
          <Text style={[text.small, styles.error]} testID="mine-saved-view-name-taken">{mine.savedView.nameTaken(sheet!.name.trim())}</Text>
        ) : null}
        {sheet?.mode === 'create' ? (
          <Pressable
            onPress={() => setSheet((was) => (was === null ? was : { ...was, openHere: !was.openHere }))}
            style={styles.toggleRow}
            accessibilityRole="switch"
            accessibilityState={{ checked: sheet.openHere }}
            testID="mine-saved-view-open-here"
          >
            <Text style={text.body}>{words.on}</Text>
            <View style={[styles.toggle, sheet.openHere ? styles.toggleOn : null]}>
              <View style={[styles.thumb, sheet.openHere ? styles.thumbOn : null]} />
            </View>
          </Pressable>
        ) : null}
      </View>
    ),
    closed: sheet === null,
    onApply: onApplySheet,
    onClose: () => setSheet(null),
    testID: 'mine-saved-view-sheet',
  };
  const openSheet = useControlledSheet<FormSheetProps>('formSheet', form);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (sheet === null) {
      wasOpen.current = false;
    } else if (!wasOpen.current) {
      if (openSheet()) wasOpen.current = true; else setSheet(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, openSheet]);

  return { groups, pin, pinned, saveNew };
}

const styles = themed(() => ({
  input: { borderWidth: 1, borderColor: colour.line, borderRadius: radius.md, padding: space.md, ...text.body },
  error: { color: colour.brickInk, paddingTop: space.xs },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.lg },
  toggle: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: colour.line, padding: 2, justifyContent: 'center' },
  toggleOn: { backgroundColor: colour.accentDeep },
  thumb: { width: 22, height: 22, borderRadius: radius.pill, backgroundColor: colour.paper },
  thumbOn: { marginLeft: 18 },
}));
