/**
 * A small "pick one" overlay — Tier B, plain DOM, batch 10d's own.
 *
 * ⚠️ CENTRED, NOT ANCHORED, AND THAT IS A REPORTED SIMPLIFICATION. `TaskDetailView`'s
 * own two popovers (the section picker, the move-to-space picker) anchor under
 * their trigger row because that file measures its own buttons. The four
 * "add" doors it hands the container instead — people, boards, labels,
 * dependencies — carry no element and no coordinates (`DependencyList.tsx`'s
 * own docblock: "an add callback, not a search picker … the container owns
 * whatever picker `onAdd` opens"), so there is nothing here to anchor against.
 * A centred overlay is what every one of the four gets instead of four
 * invented measurements.
 *
 * ⚠️ NO SEARCH DEBOUNCE. Every list this component draws is already small and
 * already fetched whole (assignable people, addable boards, dependency
 * candidates, the board's own labels) — filtering is a client-side `includes()`
 * over a list already in memory, never a second request per keystroke.
 */

import React, { useMemo, useState } from 'react';

export interface AddPickerOption {
  id: number | string;
  label: string;
  hint?: string;
  /**
   * ⚠️ CARRIED, NOT DRAWN — by this component, at least. `TaskSurface` keeps
   * every picker's rows in ONE `pickerOptions` state of this type, and the
   * "add to space" list now needs the teams `TaskController::spaceOptions()`
   * sends per space (`teams: [{id, name}]`, `:2020-2028`) so `TaskDetailView`
   * can group its rows under a heading each. This modal draws a flat list and
   * ignores it; the field is here because the state it rides in is shared.
   */
  teams?: Array<{ id: number; name: string }>;
  /**
   * ⚠️ CARRIED, NOT DRAWN — same as `teams` above. A picker whose rows are
   * PEOPLE (the assignee list, every sub-task row's own) draws a disc per row
   * through `PopoverList`'s `face`; this modal draws a flat list of names and
   * ignores it. Declared here because `TaskSurface` has kept these rows in a
   * state of this type since before that list went inline.
   */
  face?: { initials: string; avatar?: string | null; team?: boolean };
  /**
   * ⚠️ CARRIED THROUGH TO `TaskDetailView` — a company board offered from
   * My tasks posts `/transfer`, not `/spaces`. See that type's own docblock.
   */
  transfer?: boolean;
  workspace?: string | null;
  workspaceId?: number | null;
}

export interface AddPickerProps {
  title: string;
  searchPlaceholder: string;
  cancelLabel: string;
  loading: boolean;
  options: AddPickerOption[];
  onPick: (option: AddPickerOption) => void;
  onClose: () => void;
  testID?: string;
}

export function AddPicker(props: AddPickerProps): React.ReactElement {
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();

    if (needle === '') return props.options;

    return props.options.filter((option) => option.label.toLowerCase().includes(needle));
  }, [props.options, query]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1020,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '10vh',
        backgroundColor: 'rgba(0, 0, 0, 0.35)',
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
      data-testid={props.testID ?? 'add-picker'}
    >
      <div
        style={{
          width: 'min(420px, 90vw)',
          maxHeight: '70vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#fff',
          borderRadius: 12,
          boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e5e5', fontWeight: 700 }}>{props.title}</div>

        <div style={{ padding: '8px 16px' }}>
          <input
            autoFocus
            type="text"
            value={query}
            placeholder={props.searchPlaceholder}
            aria-label={props.searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              height: 34,
              borderRadius: 8,
              border: '1px solid #ccc',
              padding: '0 10px',
              fontSize: '0.8125rem',
            }}
            data-testid={`${props.testID ?? 'add-picker'}-search`}
          />
        </div>

        <div style={{ overflowY: 'auto', padding: '4px 8px 8px' }}>
          {props.loading && <div style={{ padding: 8, fontSize: '0.8125rem', color: '#666' }}>…</div>}

          {!props.loading && shown.length === 0 && (
            <div style={{ padding: 8, fontSize: '0.8125rem', color: '#666' }}>—</div>
          )}

          {!props.loading &&
            shown.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => props.onPick(option)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  fontSize: '0.8125rem',
                }}
                data-testid={`${props.testID ?? 'add-picker'}-option-${option.id}`}
              >
                {option.label}
                {option.hint !== undefined && (
                  <span style={{ color: '#888', marginLeft: 6, fontSize: '0.71875rem' }}>{option.hint}</span>
                )}
              </button>
            ))}
        </div>

        <div style={{ padding: '8px 16px', borderTop: '1px solid #e5e5e5', textAlign: 'right' }}>
          <button
            type="button"
            onClick={props.onClose}
            style={{
              border: '1px solid #ccc',
              borderRadius: 8,
              padding: '6px 12px',
              background: '#fff',
              cursor: 'pointer',
              fontSize: '0.8125rem',
            }}
            data-testid={`${props.testID ?? 'add-picker'}-cancel`}
          >
            {props.cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
