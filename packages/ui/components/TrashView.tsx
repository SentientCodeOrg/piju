/**
 * The bin's body: the search field, the empty states, the row list, the bulk
 * bar.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives only and reads colours from
 * `useTokens()` — no class names, no cascade, no raw HTML. The app bar, the
 * transport (`fetch`, `router.reload`, the CSRF token) and the confirm/flash
 * mechanics stay in the container, `resources/js/web/screens/Trash.tsx` — see
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 for the container/view
 * rule this component is the first proof of.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND EVERY ICON ARRIVES AS A NODE, exactly
 * as `TrashRow` already requires of its callers. There is no translator import
 * here and there must never be one.
 *
 * ⚠️ `selected` IS A PROP, NOT LOCAL STATE, AND THAT IS DELIBERATE. The
 * container clears it on more than one outcome of an act — a success (the list
 * is about to be re-read and the old ids may not name anything any more), AND
 * a write the offline outbox merely queued (nothing refetched, but the reader
 * has moved on) — while a refusal leaves it alone so the reader can try again.
 * That distinction is knowledge about an async outcome, which belongs to
 * whatever ran the request, not to this component.
 *
 * ⚠️ `bulkBar: 'none'` OPTS OUT OF DRAWING THE BAR HERE AT ALL — for a host
 * that cannot leave it inline in the scrolling list (the phone's `BinScreen`,
 * see `TrashBulkBar`'s own docblock for why). On web and desktop the bar sits
 * before the list, where it can stay visible as rows scroll beneath it.
 */

import React, { useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useBreakpoint } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { TrashBulkBar } from './TrashBulkBar';
import { TrashRow } from './TrashRow';
import { useTokens } from '@piju/ui/tokens';

export interface TrashViewItem {
  id: number;
  title: string;
  spaceName: string;
  subtasks?: string;
  /** Notes only; see `TrashRow`. */
  kindLabel?: string;
  kindIcon?: React.ReactNode;
  deletedBy?: string;
  remaining: string;
  urgent?: boolean;
  actionable: boolean;
  selectLabel: string;
  restoreIcon: React.ReactNode;
  purgeIcon: React.ReactNode;
}

export type TrashKindFilter = 'all' | 'task' | 'note';

export interface TrashViewProps {
  /** Optional All / Tasks / Notes segmented control; the host filters `items` and scopes its acts. */
  kindFilter?: {
    value: TrashKindFilter;
    onChange: (next: TrashKindFilter) => void;
    labels: Record<TrashKindFilter, string>;
  };

  items: TrashViewItem[];
  term: string | null;
  maxSearch: number;
  selected: ReadonlySet<number>;

  onToggle: (id: number) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onSearch: (term: string) => void;
  onClearSearch: () => void;
  onRestore: (id: number) => void;
  onPurge: (id: number) => void;
  onBulkRestore: (ids: number[]) => void;
  onBulkPurge: (ids: number[]) => void;

  searchPlaceholder: string;
  searchLabel: string;
  dismissLabel: string;
  dismissIcon: React.ReactNode;

  emptyMessage: string;
  emptyHint: string;
  emptyIcon: React.ReactNode;
  /** Only needed when `term` is not null — a search that found nothing. */
  noResultsMessage?: string;
  noResultsIcon: React.ReactNode;

  noRepeatNote: string;
  noRepeatIcon: React.ReactNode;

  restoreLabel: string;
  purgeLabel: string;
  selectAllLabel: string;
  selectedWord: string;
  clearSelectionLabel: string;

  /** Default `'inline'` — web and desktop draw the bar above the list. `'none'` for a host that draws `TrashBulkBar` itself. */
  bulkBar?: 'inline' | 'none';
}

export function TrashView(props: TrashViewProps): React.ReactElement {
  const tokens = useTokens();
  const compact = useBreakpoint() === 'compact';
  // Uncontrolled — see @piju/ui's own TextInput docblock for why.
  const draft = useRef(props.term ?? '');

  const actionable = useMemo(() => props.items.some((item) => item.actionable), [props.items]);
  const selectableIds = useMemo(
    () => props.items.filter((item) => item.actionable).map((item) => item.id),
    [props.items]
  );

  const submitSearch = (): void => props.onSearch(draft.current);

  const styles = StyleSheet.create({
    root: {
      gap: compact ? 12 : 16,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchField: {
      fontFamily: tokens['font-sans'],
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      height: 34,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontSize: 14,
    },
    // `.nl-btn-primary:hover` (`resources/css/dispatch-shell.css:221`) is this
    // button's Blade twin — `background: var(--accent-deep)` is the part
    // that still applies (its own `color: var(--on-accent)` does not change
    // on hover, so there is nothing more `searchButtonText` needs).
    searchButton: {
      height: 34,
      paddingInline: 14,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.accent,
    },
    searchButtonHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    searchButtonText: {
      fontFamily: tokens['font-sans'],
      color: tokens['on-accent'],
      fontSize: 13,
      fontWeight: 600,
    },
    dismiss: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      color: tokens.muted,
    },
    // `.tasks-search-clear:hover` (app.css:9211) — the icon inherits `color`
    // from this `Pressable` exactly as it does at rest (see `dismiss` above),
    // so both properties can move here unchanged.
    dismissHovered: {
      backgroundColor: tokens['surface-2'],
      color: tokens.brick,
    },
    empty: {
      alignItems: 'center',
      gap: 8,
      paddingBlock: 48,
      color: tokens.faint,
    },
    emptyMessage: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontSize: 15,
      fontWeight: 600,
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      color: tokens.muted,
      fontSize: 13,
    },
    note: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      color: tokens.muted,
    },
    noteText: {
      fontFamily: tokens['font-sans'],
      color: tokens.muted,
      fontSize: 12,
    },
    list: {
      gap: 8,
    },
    segments: {
      flexDirection: 'row',
      gap: 6,
    },
    segment: {
      height: 30,
      paddingInline: 12,
      borderRadius: 15,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentOn: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    segmentText: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontSize: 13,
    },
    segmentTextOn: {
      color: tokens['on-accent'],
      fontWeight: 600,
    },
  });

  const showSearch = props.term !== null || props.items.length > 0;

  // `bulkBar: 'none'` (see this file's own docblock) — a host that pins the
  // bar itself outside the list draws `TrashBulkBar` on its own.
  const bulkBar = props.bulkBar !== 'none' && actionable && props.selected.size > 0 && (
    <TrashBulkBar
      count={props.selected.size}
      selectedWord={props.selectedWord}
      selectAllLabel={props.selectAllLabel}
      restoreLabel={props.restoreLabel}
      purgeLabel={props.purgeLabel}
      clearSelectionLabel={props.clearSelectionLabel}
      dismissIcon={props.dismissIcon}
      onSelectAll={props.onSelectAll}
      onClearSelection={props.onClearSelection}
      onBulkRestore={() => props.onBulkRestore([...props.selected])}
      onBulkPurge={() => props.onBulkPurge([...props.selected])}
    />
  );

  return (
    <View style={styles.root}>
      {props.kindFilter && (
        <View style={styles.segments} role="tablist">
          {(['all', 'task', 'note'] as const).map((kind) => {
            const on = props.kindFilter!.value === kind;

            return (
              <Pressable
                key={kind}
                testID={`trash-kind-${kind}`}
                role="tab"
                accessibilityState={{ selected: on }}
                onPress={() => props.kindFilter!.onChange(kind)}
                style={[styles.segment, on && styles.segmentOn]}
              >
                <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{props.kindFilter!.labels[kind]}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {showSearch && (
        <View style={styles.searchRow}>
          <FieldInput
            defaultValue={props.term ?? ''}
            onChangeText={(next) => {
              draft.current = next;
            }}
            onSubmitEditing={submitSearch}
            placeholder={props.searchPlaceholder}
            // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT — see `SettingsRail.tsx`'s
            // search field for the same fix and the same reasoning: derived
            // from `color` (`--ink` here), the platform default draws the
            // invitation as dark as a typed-in value. Blade says `--faint` on
            // every field it draws (`app-drawer.css:3160` and its two
            // neighbours).
            placeholderTextColor={tokens.faint}
            accessibilityLabel={props.searchPlaceholder}
            maxLength={props.maxSearch}
            style={styles.searchField}
          />

          <Pressable
            onPress={submitSearch}
            style={({ hovered }) => [styles.searchButton, hovered && styles.searchButtonHovered]}
            accessibilityLabel={props.searchLabel}
          >
            <Text style={styles.searchButtonText}>{props.searchLabel}</Text>
          </Pressable>

          {props.term !== null && (
            <Pressable
              onPress={props.onClearSearch}
              style={({ hovered }) => [styles.dismiss, hovered && styles.dismissHovered]}
              accessibilityLabel={props.dismissLabel}
              title={props.dismissLabel}
            >
              {props.dismissIcon}
            </Pressable>
          )}
        </View>
      )}

      {props.items.length === 0 ? (
        <View style={styles.empty}>
          {props.term === null ? props.emptyIcon : props.noResultsIcon}
          <Text style={styles.emptyMessage}>
            {props.term === null ? props.emptyMessage : props.noResultsMessage}
          </Text>
          <Text style={styles.emptyHint}>{props.emptyHint}</Text>
        </View>
      ) : (
        <>
          <View style={styles.note}>
            {props.noRepeatIcon}
            <Text style={styles.noteText}>{props.noRepeatNote}</Text>
          </View>

          {bulkBar}

          <ScrollView style={styles.list}>
            {props.items.map((item) => (
              <TrashRow
                key={item.id}
                title={item.title}
                spaceName={item.spaceName}
                subtasks={item.subtasks}
                kindLabel={item.kindLabel}
                kindIcon={item.kindIcon}
                deletedBy={item.deletedBy}
                remaining={item.remaining}
                urgent={item.urgent}
                actionable={item.actionable}
                selected={props.selected.has(item.id)}
                onSelect={() => props.onToggle(item.id)}
                onRestore={() => props.onRestore(item.id)}
                onPurge={() => props.onPurge(item.id)}
                selectLabel={item.selectLabel}
                restoreLabel={props.restoreLabel}
                purgeLabel={props.purgeLabel}
                restoreIcon={item.restoreIcon}
                purgeIcon={item.purgeIcon}
              />
            ))}
          </ScrollView>
        </>
      )}
    </View>
  );
}
