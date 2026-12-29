/**
 * The notes list header: a search field, a Filter button (folder / editor /
 * label pickers and the pinned-only / shared-only toggles in one panel) and a
 * Sort button (a menu). Below it, only while something narrows the list, a row
 * of removable chips and "Clear all". Desktop and web both mount it.
 *
 * ⚠️ EVERY CHOICE IS A `Pressable href`, WITH NO `onPress`. `Pressable.onPress`
 * takes no event, so it cannot run the container's navigation guard, and an
 * `onPress` that also navigates fires ALONGSIDE the anchor's own click — a
 * ⌘-click that opens a new tab AND moves the one behind it. Each screen binds
 * one capture-phase listener on its root that turns a plain click on these
 * hrefs into its own navigation (web: an Inertia visit; desktop: `#sort-*`,
 * `#pinned-only`…). Option, toggle, chip ✕ and Clear all are all written the
 * same way so that one listener catches every one of them.
 *
 * ⚠️ OPENING A PANEL IS NOT NAVIGATION, SO IT IS A CALLBACK. Which panel is
 * open (`'filter'` or `'sort'`) is the CONTAINER's state — outside-click needs
 * `document`, which stays in Tier B. Which picker is expanded INSIDE the
 * filter panel is presentation, so it is local.
 *
 * ⚠️ THE ORDER OF EACH PICKER'S OPTIONS IS THE SERVER'S — drawn as handed,
 * never sorted or prepended to here.
 *
 * ⚠️ STACKING: every react-native-web View is its own stacking context. The
 * panels hang from `bar`, which is raised over the chip row (its later
 * sibling); the root is raised over whatever the host draws after it (the
 * list rows). A host must not put this inside a scroller — see
 * `docs/handbook/frontend/popovers.md`.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { fieldFocus } from '@piju/ui/focusRing';
import { useReducedMotion } from '@piju/ui/reducedMotion';
import { useTokens } from '@piju/ui/tokens';

/** `'filter'` is the filter panel, `'sort'` the sort menu. The other three stay for hosts' types; nothing here sends them. */
export type NotesPickerKey = 'filter' | 'folder' | 'editor' | 'label' | 'sort';

export interface NotesPickerOption {
  href: string;
  label: string;
  glyph: string | null;
  /** Already-validated hex, or `null` — the same contract `LabelChip` takes, never re-checked here. */
  color: string | null;
  current: boolean;
}

export interface NotesPicker {
  on: boolean;
  glyph: string;
  tooltip: string;
  current: string;
  title: string;
  options: NotesPickerOption[];
  /**
   * The href that drops THIS narrowing alone — its chip's ✕. Absent: the
   * option drawn with the "any" glyph (`fas fa-asterisk`, the server's and the
   * desktop's own sentinel) is used; with neither, the chip has no ✕.
   */
  clearHref?: string | null;
}

export interface NotesToolbarSearch {
  action: string;
  value: string;
  hidden: { name: string; value: string }[];
  placeholder: string;
  label: string;
}

export interface NotesToolbarPickers {
  folder: NotesPicker | null;
  editor: NotesPicker | null;
  label: NotesPicker | null;
  sort: NotesPicker;
}

export interface NotesToolbarLabels {
  folder: string;
  editor: string;
  label: string;
  sort: string;
  /** The Filter button's name. Falls back to `folder`. */
  filter?: string;
  /** "Clear all" under the chips. Falls back to `clearLabel`. */
  clearAll?: string;
  /** The search field's ✕. Falls back to `clearLabel`. */
  searchClear?: string;
  /** A chip's ✕. Falls back to `clearLabel`. */
  removeFilter?: string;
}

type Toggle = { on: boolean; href: string; label: string };

export interface NotesToolbarProps {
  pickers: NotesToolbarPickers;
  search: NotesToolbarSearch;
  pinnedOnly: Toggle;
  /** `null` draws no control at all — a host with no publication data (the desktop offline) cannot answer it honestly. */
  sharedOnly: Toggle | null;
  /** Clear every narrowing ("Clear all"). `null` draws none. */
  clearHref: string | null;
  labels: NotesToolbarLabels;
  /** `app.notes_clear`. */
  clearLabel: string;
  /** No longer drawn — the panels close by their button, Escape or an outside press. Kept so hosts compile. */
  closePanelLabel?: string;
  icon: (glyph: string) => React.ReactNode;
  openPicker: NotesPickerKey | null;
  onTogglePicker: (key: NotesPickerKey) => void;
  /** Called on every keystroke (live) and again on submit; the host debounces if it needs to. */
  onSearch: (query: string) => void;
  /** The "New folder" toggle after Sort. `NotesView` fills it in; a host never passes it. */
  newFolder?: { label: string; open: boolean; onToggle: () => void } | null;
  /** "Hide the list", last in the row. `NotesView` fills it in; a host never passes it. */
  collapse?: { label: string; onPress: () => void } | null;
  testID?: string;
}

type FilterKey = 'folder' | 'editor' | 'label';
const FILTER_KEYS: FilterKey[] = ['folder', 'editor', 'label'];

/** Only what both platforms' text inputs give: react-native-web bolts `.clear()` onto the element, React Native has its own. */
interface ClearableInput {
  clear?: () => void;
}

interface Focusable {
  focus(): void;
}

/** The ✕ of a chip: the picker's own, else its "any" option's, else none. */
function removeHref(picker: NotesPicker): string | null {
  if (picker.clearHref !== undefined) return picker.clearHref;
  return picker.options.find((option) => option.glyph === 'fas fa-asterisk')?.href ?? null;
}

export function NotesToolbar(props: NotesToolbarProps): React.ReactElement {
  const tokens = useTokens();
  const t = props.testID ?? 'notes-toolbar';
  const { pickers, search, pinnedOnly, sharedOnly, clearHref, labels, icon, openPicker } = props;
  const ring = fieldFocus(tokens);

  const [expanded, setExpanded] = useState<FilterKey | null>(null);
  const [draft, setDraft] = useState(search.value);
  const [focused, setFocused] = useState(false);
  const calm = useReducedMotion();
  const input = useRef<ClearableInput | null>(null);
  // The value the box last took from `search.value` — what the reader has
  // left alone if the box still says it — and the field's mount, bumped to
  // seed a new value into a field nobody is in (`TextInput` is uncontrolled).
  const synced = useRef(search.value);
  const [mount, setMount] = useState(0);
  const filterBtn = useRef<Focusable | null>(null);
  const sortBtn = useRef<Focusable | null>(null);

  // ⚠️ NEVER REMOUNTED UNDER THE CARET: a key change drops focus. A new
  // `search.value` (Clear all, Back, an answer) replaces the box only when the
  // reader is not in it, or has not typed since the box last took the
  // server's word — an answer to an older keystroke never wipes newer ones.
  // ponytail: a NON-empty value is not seeded into a focused idle box (Back with the caret in it) — a remount would take the caret.
  useEffect(() => {
    if ((!focused || draft === synced.current) && search.value !== draft) {
      if (search.value === '') {
        input.current?.clear?.();
        setDraft('');
      } else if (!focused) {
        setDraft(search.value);
        setMount((n) => n + 1);
      }
    }
    synced.current = search.value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.value]);

  // Closing the panel collapses whichever picker was open inside it.
  useEffect(() => {
    if (openPicker !== 'filter') setExpanded(null);
  }, [openPicker]);

  const filters = FILTER_KEYS.flatMap((key) => (pickers[key] === null ? [] : [{ key, picker: pickers[key] as NotesPicker }]));
  const chips: Array<{ key: string; glyph: string; label: string; href: string | null }> = [
    ...filters.filter((row) => row.picker.on).map((row) => ({ key: row.key, glyph: row.picker.glyph, label: row.picker.current, href: removeHref(row.picker) })),
    ...(pinnedOnly.on ? [{ key: 'pinned', glyph: 'fas fa-thumbtack', label: pinnedOnly.label, href: pinnedOnly.href }] : []),
    ...(sharedOnly?.on === true ? [{ key: 'shared', glyph: 'fas fa-globe', label: sharedOnly.label, href: sharedOnly.href }] : []),
  ];
  const count = chips.length;
  const toggles = [
    { key: 'pinned-only', glyph: 'fas fa-thumbtack', toggle: pinnedOnly as Toggle | null },
    { key: 'shared-only', glyph: 'fas fa-globe', toggle: sharedOnly },
  ];
  const filterLabel = labels.filter ?? labels.folder;

  const escape = (event: { key: string }): void => {
    if (event.key !== 'Escape' || (openPicker !== 'filter' && openPicker !== 'sort')) return;
    props.onTogglePicker(openPicker);
    (openPicker === 'filter' ? filterBtn : sortBtn).current?.focus();
  };

  const styles = StyleSheet.create({
    root: {
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 10,
      zIndex: 2,
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      zIndex: 2,
    },
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: 200,
      opacity: 1,
      overflow: 'hidden',
      paddingTop: 6,
      paddingRight: 6,
      marginTop: -6,
      marginRight: -6,
      transitionProperty: 'max-width, opacity, margin-left',
      transitionDuration: calm ? '0ms' : '180ms',
      transitionTimingFunction: 'cubic-bezier(0.4, 0.0, 0.2, 1)',
    },
    toolsFolded: {
      maxWidth: 0,
      opacity: 0,
      // Swallows the bar's own gap, so the field reaches the edge.
      marginLeft: -6,
    },
    searchBox: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 32,
      paddingLeft: 9,
      paddingRight: 4,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    searchBoxFocused: ring.on,
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    searchField: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      alignSelf: 'stretch',
      borderWidth: 0,
      backgroundColor: 'transparent',
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.1,
      ...ring.off,
    },
    smallBtn: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    iconBtn: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      borderWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    iconBtnOn: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    hovered: {
      backgroundColor: tokens['surface-2'],
    },
    btnGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
    },
    btnGlyphOn: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.accent,
    },
    badge: {
      position: 'absolute',
      top: -6,
      right: -6,
      minWidth: 16,
      height: 16,
      paddingHorizontal: 4,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.accent,
    },
    badgeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 16,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    // Hung from `bar`'s right edge, not from its button: a 300px card under
    // the Filter button would spill out of a 340px list pane on the left.
    panel: {
      position: 'absolute',
      top: 38,
      right: 0,
      width: 300,
      maxWidth: '100%',
      padding: 6,
      gap: 2,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.14,
      shadowRadius: 24,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 8,
      borderRadius: 8,
    },
    rowOn: {
      backgroundColor: tokens['accent-tint'],
    },
    rowGlyph: {
      width: 16,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    rowTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.ink,
    },
    rowValue: {
      flex: 1,
      minWidth: 0,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    rowValueOn: {
      color: tokens.accent,
      fontWeight: 600,
    },
    rowLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.ink,
    },
    options: {
      maxHeight: 240,
      marginLeft: 16,
    },
    dot: {
      width: 9.6,
      height: 9.6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: tokens.line,
    },
    rule: {
      height: 1,
      marginVertical: 4,
      backgroundColor: tokens.line,
    },
    track: {
      width: 28,
      height: 16,
      padding: 2,
      borderRadius: 999,
      backgroundColor: tokens['line-strong'],
    },
    trackOn: {
      alignItems: 'flex-end',
      backgroundColor: tokens.accent,
    },
    knob: {
      width: 12,
      height: 12,
      borderRadius: 999,
      backgroundColor: tokens.surface,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      height: 24,
      paddingLeft: 8,
      paddingRight: 2,
      borderRadius: 999,
      backgroundColor: tokens['accent-tint'],
    },
    chipText: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      fontWeight: 600,
      color: tokens['accent-deep'],
    },
    chipGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      color: tokens['accent-deep'],
    },
    chipRemove: {
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    clearAll: {
      paddingHorizontal: 4,
    },
    clearAllText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      fontWeight: 600,
      color: tokens.muted,
      textDecorationLine: 'underline',
    },
  });

  const optionRows = (key: string, options: NotesPickerOption[], check: boolean) =>
    options.map((option, index) => (
      <Pressable
        key={`${option.href}-${index}`}
        href={option.href}
        accessibilityState={{ selected: option.current }}
        onKeyDown={escape}
        style={({ hovered }) => [styles.row, option.current ? styles.rowOn : hovered ? styles.hovered : null]}
        testID={`${t}-picker-${key}-option-${index}`}
      >
        {option.glyph !== null && <Text style={styles.rowGlyph}>{icon(option.glyph)}</Text>}
        {option.color !== null && <View style={[styles.dot, { backgroundColor: option.color }]} />}
        <Text style={styles.rowLabel}>{option.label}</Text>
        {check && option.current && <Text style={styles.btnGlyphOn}>{icon('fas fa-check')}</Text>}
      </Pressable>
    ));

  const sortOpen = openPicker === 'sort';
  const filterOpen = openPicker === 'filter';

  return (
    <View style={styles.root} testID={t}>
      <View style={styles.bar}>
        <View style={[styles.searchBox, focused && styles.searchBoxFocused]} role="search">
          <Text style={styles.glyph}>{icon('fas fa-magnifying-glass')}</Text>
          <TextInput
            key={mount}
            ref={(instance) => {
              input.current = instance as unknown as ClearableInput | null;
            }}
            defaultValue={draft}
            placeholder={search.placeholder}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={search.label}
            inputMode="search"
            onChangeText={(text) => {
              setDraft(text);
              props.onSearch(text);
            }}
            onSubmitEditing={() => props.onSearch(draft)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={styles.searchField}
            testID={`${t}-search`}
          />
          {draft !== '' && (
            <Pressable
              role="button"
              accessibilityLabel={labels.searchClear ?? props.clearLabel}
              title={labels.searchClear ?? props.clearLabel}
              onPress={() => {
                input.current?.clear?.();
                setDraft('');
                props.onSearch('');
              }}
              style={({ hovered }) => [styles.smallBtn, hovered && styles.hovered]}
              testID={`${t}-search-clear`}
            >
              <Text style={styles.glyph}>{icon('fas fa-xmark')}</Text>
            </Pressable>
          )}
        </View>

        {/* ⚠️ TYPING TAKES THE ROW. While the search field holds focus the
            buttons fold away so the query has the width; blur brings them
            back. Padded by the filter badge's own -6 overhang so the clip
            spares it. */}
        <View style={[styles.tools, focused && styles.toolsFolded]} pointerEvents={focused ? 'none' : 'auto'} testID={`${t}-tools`}>
        <Pressable
          ref={(node) => {
            filterBtn.current = node as unknown as Focusable | null;
          }}
          role="button"
          accessibilityLabel={filterLabel}
          title={filterLabel}
          accessibilityState={{ expanded: filterOpen }}
          onPress={() => props.onTogglePicker('filter')}
          onKeyDown={escape}
          style={({ hovered }) => [styles.iconBtn, hovered && styles.hovered, (count > 0 || filterOpen) && styles.iconBtnOn]}
          testID={`${t}-filter-btn`}
        >
          <Text style={count > 0 ? styles.btnGlyphOn : styles.btnGlyph}>{icon('fas fa-filter')}</Text>
          {count > 0 && (
            <View style={styles.badge} testID={`${t}-filter-badge`}>
              <Text style={styles.badgeText}>{String(count)}</Text>
            </View>
          )}
        </Pressable>

        <Pressable
          ref={(node) => {
            sortBtn.current = node as unknown as Focusable | null;
          }}
          role="button"
          accessibilityLabel={labels.sort}
          title={pickers.sort.tooltip}
          accessibilityState={{ expanded: sortOpen }}
          onPress={() => props.onTogglePicker('sort')}
          onKeyDown={escape}
          style={({ hovered }) => [styles.iconBtn, hovered && styles.hovered, (pickers.sort.on || sortOpen) && styles.iconBtnOn]}
          testID={`${t}-picker-sort-btn`}
        >
          <Text style={pickers.sort.on ? styles.btnGlyphOn : styles.btnGlyph}>{icon(pickers.sort.glyph)}</Text>
        </Pressable>

        {props.newFolder != null && (
          <Pressable
            role="button"
            accessibilityLabel={props.newFolder.label}
            title={props.newFolder.label}
            accessibilityState={{ expanded: props.newFolder.open }}
            onPress={props.newFolder.onToggle}
            style={({ hovered }) => [styles.iconBtn, hovered && styles.hovered, props.newFolder?.open === true && styles.iconBtnOn]}
            testID={`${t}-new-folder-btn`}
          >
            <Text style={props.newFolder.open ? styles.btnGlyphOn : styles.btnGlyph}>{icon('fas fa-folder-plus')}</Text>
          </Pressable>
        )}

        {props.collapse != null && (
          <Pressable
            role="button"
            accessibilityLabel={props.collapse.label}
            title={props.collapse.label}
            onPress={props.collapse.onPress}
            style={({ hovered }) => [styles.iconBtn, hovered && styles.hovered]}
            testID={`${t}-collapse-btn`}
          >
            <Text style={styles.btnGlyph}>{icon('fas fa-chevron-left')}</Text>
          </Pressable>
        )}
        </View>

        {sortOpen && (
          <View style={styles.panel} role="menu" testID={`${t}-picker-sort-panel`}>
            {optionRows('sort', pickers.sort.options, true)}
          </View>
        )}

        {filterOpen && (
          <View style={styles.panel} testID={`${t}-filter-panel`}>
            {filters.map(({ key, picker }) => (
              <View key={key} testID={`${t}-picker-${key}`}>
                <Pressable
                  role="button"
                  accessibilityLabel={labels[key]}
                  title={picker.tooltip}
                  accessibilityState={{ expanded: expanded === key }}
                  onPress={() => setExpanded((was) => (was === key ? null : key))}
                  onKeyDown={escape}
                  style={({ hovered }) => [styles.row, hovered && styles.hovered]}
                  testID={`${t}-picker-${key}-btn`}
                >
                  <Text style={picker.on ? styles.btnGlyphOn : styles.rowGlyph}>{icon(picker.glyph)}</Text>
                  <Text style={styles.rowTitle}>{picker.title}</Text>
                  <Text style={[styles.rowValue, picker.on && styles.rowValueOn]} numberOfLines={1}>
                    {picker.current}
                  </Text>
                  <Text style={styles.glyph}>{icon(expanded === key ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
                </Pressable>
                {expanded === key && (
                  <ScrollView style={styles.options} testID={`${t}-picker-${key}-panel`}>
                    {optionRows(key, picker.options, false)}
                  </ScrollView>
                )}
              </View>
            ))}

            {filters.length > 0 && <View style={styles.rule} />}

            {toggles.map(({ key, glyph, toggle }) =>
              toggle === null ? null : (
                <Pressable
                  key={key}
                  href={toggle.href}
                  accessibilityLabel={toggle.label}
                  accessibilityState={{ selected: toggle.on }}
                  onKeyDown={escape}
                  style={({ hovered }) => [styles.row, hovered && styles.hovered]}
                  testID={`${t}-${key}`}
                >
                  <Text style={toggle.on ? styles.btnGlyphOn : styles.rowGlyph}>{icon(glyph)}</Text>
                  <Text style={styles.rowLabel}>{toggle.label}</Text>
                  <View style={[styles.track, toggle.on && styles.trackOn]}>
                    <View style={styles.knob} />
                  </View>
                </Pressable>
              )
            )}
          </View>
        )}
      </View>

      {count > 0 && (
        <View style={styles.chips} testID={`${t}-chips`}>
          {chips.map((chip) => (
            <View key={chip.key} style={styles.chip} testID={`${t}-chip-${chip.key}`}>
              <Text style={styles.chipGlyph}>{icon(chip.glyph)}</Text>
              <Text style={styles.chipText} numberOfLines={1}>
                {chip.label}
              </Text>
              {chip.href !== null && (
                <Pressable
                  href={chip.href}
                  accessibilityLabel={labels.removeFilter ?? props.clearLabel}
                  title={labels.removeFilter ?? props.clearLabel}
                  style={({ hovered }) => [styles.chipRemove, hovered && styles.hovered]}
                  testID={`${t}-chip-${chip.key}-remove`}
                >
                  <Text style={styles.chipGlyph}>{icon('fas fa-xmark')}</Text>
                </Pressable>
              )}
            </View>
          ))}

          {clearHref !== null && (
            <Pressable href={clearHref} style={styles.clearAll} testID={`${t}-clear`}>
              <Text style={styles.clearAllText}>{labels.clearAll ?? props.clearLabel}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
