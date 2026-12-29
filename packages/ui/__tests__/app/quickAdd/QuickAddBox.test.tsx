/**
 * `QuickAddBox` — the box itself: that every word on screen comes from
 * `props.labels` rather than being hardcoded, that a press on a control
 * reaches the right callback, and the five behaviours the batch brief names
 * as mutation targets: a pick pill's `aria-expanded`, the clear button's
 * glyph, the `.tasks-qa-keys` span's presence, the drop overlay gating on
 * `dragging`, and (its sibling, `QuickAddMenu`'s own) `role="listbox"`.
 *
 * ⚠️ THE `keyLabels()` TRICK, THE SAME ONE `SearchOverlay.test.tsx` USES AND
 * NAMES ITS OWN SOURCE FOR: every member of `QuickAddLabels` is handed in
 * carrying its OWN key as its value, so a word on screen that is not one of
 * those keys is a word this file hardcoded rather than read from props.
 *
 * ⚠️ EVERY TEST DRIVES THE REAL `QuickAddBox`, NEVER A HELPER CALLED
 * DIRECTLY — a click lands on the actual `Pressable` the reader would press,
 * through `fireEvent.click`, which is the same path a mouse takes
 * (`packages/ui/primitives.tsx`'s own `Pressable` docblock says so and this
 * suite trusts it rather than re-proving it).
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Platform } from '../../../platform';

import { QuickAddBox, type QuickAddBoxComponentProps } from '../../../components/app/quickAdd/QuickAddBox';
import type { Board, Group, Label, Parsed, Section } from '../../../components/app/quickAdd/quickAddSpec';
import type { QuickAddLabels } from '../../../components/app/quickAdd/quickAddView';

/** Every `QuickAddLabels` member, each carrying its own key as its word. */
function keyLabels(): QuickAddLabels {
  return {
    title: 'title',
    titleMany: 'titleMany',
    removeLine: 'removeLine',
    placeholder: 'placeholder',
    placeholderTasks: 'placeholderTasks',
    filesHint: 'filesHint',
    moreOptions: 'moreOptions',
    attachment: 'attachment',
    clear: 'clear',
    close: 'close',
    notePlaceholder: 'notePlaceholder',
    note: 'note',
    addTask: 'addTask',
    addTasks: 'addTasks',
    submitKeys: 'submitKeys',
    pickDate: 'pickDate',
    pickPriority: 'pickPriority',
    pickLabel: 'pickLabel',
    pickSection: 'pickSection',
    pickBoard: 'pickBoard',
    pickAssignee: 'pickAssignee',
    pickFilter: 'pickFilter',
    boardNoMatch: 'boardNoMatch',
    clearPriority: 'clearPriority',
    noLabels: 'noLabels',
    noSections: 'noSections',
    quickToday: 'quickToday',
    quickTonight: 'quickTonight',
    quickTomorrow: 'quickTomorrow',
    quickInAWeek: 'quickInAWeek',
    previousMonth: 'previousMonth',
    thisMonth: 'thisMonth',
    nextMonth: 'nextMonth',
    dueTime: 'dueTime',
    duration: 'duration',
    repeat: 'repeat',
    clearDate: 'clearDate',
    clearTime: 'clearTime',
    dropLead: 'dropLead',
    dropLimit: 'dropLimit',
    filesNone: 'filesNone',
    saveFailed: 'saveFailed',
    undo: 'undo',
    undone: 'undone',
    undoFailed: 'undoFailed',
    openTask: 'openTask',
    vocabularyFailed: 'vocabularyFailed',
    repeatUnavailable: 'repeatUnavailable',
    boardsFailed: 'boardsFailed',
    useNoteLine: 'useNoteLine',
    noName: 'noName',
    nameInNote: 'nameInNote',
    noWritableSpace: 'noWritableSpace',
    pasteSplit: 'pasteSplit',
    uploading: 'uploading',
    uploadingCount: 'uploadingCount',
    saved: 'saved',
    uploadPartial: 'uploadPartial',
    remove: 'remove',
    createLabel: 'createLabel',
    labels: 'labels',
    sectionDone: 'sectionDone',
    split: 'split',
    splitStopped: 'splitStopped',
    splitDone: 'splitDone',
    assigneeDropped: 'assigneeDropped',
    sectionDropped: 'sectionDropped',
    labelDropped: 'labelDropped',
    repeatDaily: 'repeatDaily',
    repeatWeekly: 'repeatWeekly',
    repeatMonthly: 'repeatMonthly',
    repeatYearly: 'repeatYearly',
    repeatWeekdays: 'repeatWeekdays',
    repeatNone: 'repeatNone',
    priorityUrgent: 'priorityUrgent',
    priorityHigh: 'priorityHigh',
    priorityMedium: 'priorityMedium',
    priorityLow: 'priorityLow',
    durationUnitHour: 'durationUnitHour',
    durationUnitMinute: 'durationUnitMinute',
    suggestionsHeading: 'suggestionsHeading',
    keepText: 'keepText',
    reminderChip: 'reminderChip::when',
  };
}

/** `SearchOverlay.test.tsx`'s own stub, unchanged: a glyph is a marked, empty span. */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const BOARD: Board = { id: 1, name: 'Marketing', spaceId: 1, workspace: '', tenantId: null };
const BOARD_GROUPS: Group<Board>[] = [{ key: '', name: '', boards: [BOARD] }];
const SECTIONS: Section[] = [{ id: 1, name: 'Doing' }];
const AVAILABLE_LABELS: Label[] = [{ id: 1, name: 'urgent', color: '#ff0000' }];

function parsedFrom(overrides: Partial<Parsed> = {}): Parsed {
  return {
    title: 'Buy milk',
    dueDate: null,
    dueTime: null,
    dueDuration: null,
    dueTimeEnd: null,
    dueRangeRefused: false,
    priority: null,
    repeat: null,
    dueDateImplied: false,
    assignee: null,
    board: null,
    section: null,
    labels: [],
    newLabels: [],
    marks: [],
    pending: null,
    ...overrides,
  };
}

function baseProps(overrides: Partial<QuickAddBoxComponentProps> = {}): QuickAddBoxComponentProps {
  return {
    labels: keyLabels(),
    quickWords: {},
    presentation: 'desktop',
    value: '',
    caret: null,
    parsed: null,
    note: '',
    // The three members `quickAddView.ts` gained this round — findings 3 and
    // 7's own props, plus the one `LabelPanel.tsx`/`SectionPanel.tsx` now
    // require to gate their empty state. `null`/`''`/`true` are each the
    // "nothing to say yet" value; individual tests override them.
    lines: null,
    linesEpoch: 0,
    datePillLabel: null,
    keysChord: '',
    // ⚠️ THE CONTAINER'S, NOT THIS BOX'S — `QuickAddBoxProps.repeatText`.
    // Null is the ordinary value: it means "no rule, or one the date panel's
    // own five rows can tick", and only a rule they cannot tick carries the
    // sentence's own words.
    repeatText: null,
    vocabularyKnown: true,
    destination: null,
    destinationIsDefault: false,
    boardGroups: BOARD_GROUPS,
    sections: SECTIONS,
    availableLabels: AVAILABLE_LABELS,
    people: [],
    panel: null,
    when: null,
    month: { year: 2026, month: 9 },
    cells: [],
    options: [],
    activeOption: -1,
    files: [],
    suggestions: [],
    link: null,
    status: null,
    dropped: [],
    sending: false,
    dragging: false,
    onChangeValue: vi.fn(),
    onChangeNote: vi.fn(),
    onChangeLine: vi.fn(),
    onRemoveLine: vi.fn(),
    onOpenPanel: vi.fn(),
    onOpenWhen: vi.fn(),
    onStepMonth: vi.fn(),
    onPickDay: vi.fn(),
    onPickQuickDay: vi.fn(),
    onPickTime: vi.fn(),
    onPickLength: vi.fn(),
    onPickRepeat: vi.fn(),
    onPickPriority: vi.fn(),
    onPickBoard: vi.fn(),
    onPickSection: vi.fn(),
    onToggleLabel: vi.fn(),
    onAcceptOption: vi.fn(),
    onActivateOption: vi.fn(),
    onPickSuggestion: vi.fn(),
    onKeepAsText: vi.fn(),
    onAddFiles: vi.fn(),
    onRemoveFile: vi.fn(),
    onDropLink: vi.fn(),
    onClear: vi.fn(),
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    icon,
    weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    monthLabel: 'September 2026',
    filePicker: <input data-testid="file-picker" type="file" />,
    onOpenFilePicker: vi.fn(),
    onClearDate: vi.fn(),
    onRejectMark: vi.fn(),
    testID: 'quick-add',
    ...overrides,
  };
}

describe('QuickAddBox', () => {
  it('opens the plus menu upward, over the plus (owner, Todoist\'s shape)', () => {
    render(<QuickAddBox {...baseProps({ panel: 'more' })} />);

    const menu = screen.getByTestId('quick-add-more-menu');
    const wrap = screen.getByTestId('quick-add-more-wrap');
    expect(wrap.contains(menu)).toBe(true);
    expect(getComputedStyle(menu).position).toBe('absolute');
    expect(getComputedStyle(menu).bottom).toBe('34px');
    expect(getComputedStyle(menu).top).not.toBe('34px');
    expect(getComputedStyle(wrap).zIndex).toBe('10');
  });

  it('keeps Priority in the web\'s plus menu, and adds Repeat; Assignee only with somebody to assign', () => {
    const onOpenPanel = vi.fn();
    const onOpenWhen = vi.fn();
    const { rerender } = render(<QuickAddBox {...baseProps({ panel: 'more', onOpenPanel, onOpenWhen })} />);

    expect(screen.getByTestId('quick-add-more-priority')).toBeTruthy();
    expect(screen.queryByTestId('quick-add-more-assignee')).toBeNull();

    fireEvent.click(screen.getByTestId('quick-add-more-repeat'));
    expect(onOpenPanel).toHaveBeenLastCalledWith('date');
    expect(onOpenWhen).toHaveBeenLastCalledWith('repeat');

    rerender(<QuickAddBox {...baseProps({ panel: 'more', onOpenPanel, onOpenWhen, people: [{ id: 1, name: 'Ada' }] })} />);
    expect(screen.getByTestId('quick-add-more-assignee').textContent).toContain('pickAssignee');
  });

  it('Assignee writes the @ sigil with the caret after it, and focuses the field it lands in', () => {
    const onChangeValue = vi.fn();
    const onOpenPanel = vi.fn();
    const people = [{ id: 1, name: 'Ada' }];
    const { rerender } = render(<QuickAddBox {...baseProps({ panel: 'more', value: 'Buy milk', people, onChangeValue, onOpenPanel })} />);

    fireEvent.click(screen.getByTestId('quick-add-more-assignee'));
    expect(onOpenPanel).toHaveBeenCalledWith(null);
    expect(onChangeValue).toHaveBeenCalledWith('Buy milk @', 10);

    rerender(<QuickAddBox {...baseProps({ panel: null, value: 'Buy milk @', people, onChangeValue, onOpenPanel })} />);
    expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));
  });

  it('drops the plus menu down when there is no room above it, and names it from the plus', async () => {
    const onOpenPanel = vi.fn();
    const { rerender } = render(<QuickAddBox {...baseProps({ onOpenPanel })} />);
    const wrap = screen.getByTestId('quick-add-more-wrap');

    wrap.getBoundingClientRect = () => ({ top: 66, left: 0, width: 30, height: 30 }) as DOMRect;
    fireEvent.click(screen.getByTestId('quick-add-more'));
    expect(onOpenPanel).toHaveBeenCalledWith('more');

    rerender(<QuickAddBox {...baseProps({ onOpenPanel, panel: 'more' })} />);
    const menu = screen.getByTestId('quick-add-more-menu');

    await waitFor(() => expect(getComputedStyle(menu).top).toBe('34px'));
    expect(screen.getByTestId('quick-add-more').getAttribute('aria-controls')).toBe(menu.getAttribute('id'));
    expect(menu.getAttribute('id')).toBeTruthy();
  });

  it('keeps the plus menu rising when the room above holds it', async () => {
    const onOpenPanel = vi.fn();
    const { rerender } = render(<QuickAddBox {...baseProps({ onOpenPanel })} />);

    screen.getByTestId('quick-add-more-wrap').getBoundingClientRect = () => ({ top: 600, left: 0, width: 30, height: 30 }) as DOMRect;
    fireEvent.click(screen.getByTestId('quick-add-more'));
    rerender(<QuickAddBox {...baseProps({ onOpenPanel, panel: 'more' })} />);
    await new Promise((wake) => setTimeout(wake, 5));
    expect(getComputedStyle(screen.getByTestId('quick-add-more-menu')).bottom).toBe('34px');
  });

  it('Assignee on "Buy @" does not write a second sigil, and still focuses the field', () => {
    const onChangeValue = vi.fn();
    const people = [{ id: 1, name: 'Ada' }];

    render(<QuickAddBox {...baseProps({ panel: 'more', value: 'Buy @', people, onChangeValue })} />);
    fireEvent.click(screen.getByTestId('quick-add-more-assignee'));

    expect(onChangeValue).toHaveBeenCalledWith('Buy @', 5);
    expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));
  });

  it('many lines: the plus menu offers no Assignee and no Description', () => {
    render(<QuickAddBox {...baseProps({ panel: 'more', lines: ['a', 'b'], people: [{ id: 1, name: 'Ada' }] })} />);

    expect(screen.queryByTestId('quick-add-more-assignee')).toBeNull();
    expect(screen.queryByTestId('quick-add-more-note')).toBeNull();
    expect(screen.getByTestId('quick-add-more-label')).toBeTruthy();
  });

  describe('the phone (native, presentation mobile)', () => {
    const was = Platform.OS;

    beforeEach(() => { Platform.OS = 'ios'; });
    afterEach(() => { Platform.OS = was; });

    const looks = (): Array<[string, { color?: string; size?: number } | undefined]> => [];

    it('docks an icon bar — due, priority, space, ⋯, then a round send — and no inline foot', () => {
      render(<QuickAddBox {...baseProps({ presentation: 'mobile' })} />);

      const bar = screen.getByTestId('quick-add-bar');
      const ids = [...bar.querySelectorAll('[data-testid]')].map((node) => node.getAttribute('data-testid'))
        .filter((one) => !String(one).startsWith('icon:'));

      expect(ids).toEqual(['quick-add-bar-date', 'quick-add-bar-priority', 'quick-add-bar-board', 'quick-add-more', 'quick-add-go']);
      expect(screen.queryByTestId('quick-add-foot')).toBeNull();
      expect(screen.getByTestId('quick-add-go').getAttribute('aria-label')).toBe('addTask');
      expect(screen.getByTestId('quick-add-bar-date').getAttribute('aria-haspopup')).toBe('true');
    });

    it('lights a bar icon once its value is set, and draws the value as a chip under the title', () => {
      const seen = looks();
      const spy = (glyph: string, look?: { color?: string; size?: number }) => {
        seen.push([glyph, look]);

        return icon(glyph);
      };

      render(<QuickAddBox {...baseProps({ presentation: 'mobile', icon: spy, parsed: parsedFrom({ priority: 'high' }) })} />);

      const flag = seen.filter(([glyph, look]) => glyph === 'fas fa-flag' && look?.size === 22).at(-1)?.[1]?.color;
      const due = seen.filter(([glyph, look]) => glyph === 'fas fa-calendar-day' && look?.size === 22).at(-1)?.[1]?.color;

      expect(flag).toBeDefined();
      expect(flag).not.toBe(due);
      expect(screen.getByTestId('quick-add-chip-priority').textContent).toContain('priorityHigh');
      expect(screen.queryByTestId('quick-add-chip-date')).toBeNull();
    });

    it('a chip opens its own panel, over the bar and in flow', () => {
      const onOpenPanel = vi.fn();
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', onOpenPanel, datePillLabel: 'Tomorrow' })} />);

      fireEvent.click(screen.getByTestId('quick-add-chip-date'));
      expect(onOpenPanel).toHaveBeenCalledWith('date');

      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', onOpenPanel, datePillLabel: 'Tomorrow', panel: 'date' })} />);
      const panel = screen.getByTestId('quick-add-panel-date');
      const bar = screen.getByTestId('quick-add-bar');

      expect(bar.contains(panel)).toBe(false);
      expect(panel.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByTestId('quick-add-bar-date').getAttribute('aria-controls')).toBe(panel.getAttribute('id'));
    });

    it('takes the keyboard back when a panel shuts', () => {
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: 'board' })} />);

      screen.getByTestId('quick-add-input').blur();
      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: null })} />);
      expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));
    });

    it('the ⋯ card leaves Priority to the bar', () => {
      render(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: 'more' })} />);

      expect(screen.queryByTestId('quick-add-more-priority')).toBeNull();
      expect(screen.getByTestId('quick-add-more-note')).toBeTruthy();
      expect(screen.getByTestId('quick-add-more-section')).toBeTruthy();
      expect(screen.getByTestId('quick-add-more-repeat')).toBeTruthy();
    });

    it('draws a chip only for a SET value: the default space says nothing, another one does', () => {
      const home = { ...BOARD, name: 'Gala board' };
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', destination: home, destinationIsDefault: true })} />);

      expect(screen.queryByTestId('quick-add-chips')).toBeNull();

      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', destination: home, destinationIsDefault: true, parsed: parsedFrom({ priority: 'high' }) })} />);
      expect(screen.getByTestId('quick-add-chip-priority')).toBeTruthy();
      expect(screen.queryByTestId('quick-add-chip-board')).toBeNull();

      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', destination: home, destinationIsDefault: false })} />);
      expect(screen.getByTestId('quick-add-chip-board').textContent).toContain('Gala board');
    });

    it('draws a typed token once: its ✕ chip, not a second pill', () => {
      const value = 'Buy milk tomorrow !2';
      const parsed = parsedFrom({
        priority: 'high',
        dueDate: '2026-10-15',
        marks: [
          { kind: 'date', start: 9, end: 17, value: '2026-10-15', key: '9:tomorrow' },
          { kind: 'priority', start: 18, end: 20, value: 'high', key: '18:!2' },
        ],
      });
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', value, parsed, datePillLabel: 'Tomorrow' })} />);

      expect(screen.getByTestId('quick-add-mark-0').textContent).toContain('tomorrow');
      expect(screen.getByTestId('quick-add-mark-1').textContent).toContain('!2');
      expect(screen.queryByTestId('quick-add-chips')).toBeNull();

      // Picked rather than typed: no mark, so the pill says it.
      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', value: 'Buy milk', parsed: parsedFrom({ priority: 'high' }) })} />);
      expect(screen.getByTestId('quick-add-chip-priority')).toBeTruthy();
    });

    it('names each bar control with its value: "pickDate: Tomorrow"', () => {
      render(<QuickAddBox {...baseProps({ presentation: 'mobile', datePillLabel: 'Tomorrow' })} />);

      expect(screen.getByTestId('quick-add-bar-date').getAttribute('aria-label')).toBe('pickDate: Tomorrow');
      expect(screen.getByTestId('quick-add-bar-board').getAttribute('aria-label')).toBe('pickBoard');
    });

    it('Due asks the host for its own sheet when the host offers one', () => {
      const onOpenDue = vi.fn();
      const onOpenPanel = vi.fn();

      render(<QuickAddBox {...baseProps({ presentation: 'mobile', onOpenDue, onOpenPanel })} />);
      fireEvent.click(screen.getByTestId('quick-add-bar-date'));

      expect(onOpenDue).toHaveBeenCalledTimes(1);
      expect(onOpenPanel).not.toHaveBeenCalled();
    });

    it('hands the ⋯ and Priority slots to a host that draws native menus', () => {
      const onPickPriority = vi.fn();
      const seen: Array<{ name: string; items: Array<{ name: string; onPress: () => void }> }> = [];
      const barMenu = (menu: { name: string; items: Array<{ name: string; onPress: () => void }> }) => {
        seen.push(menu);

        return <span data-testid={`native-${menu.name}`} />;
      };

      render(<QuickAddBox {...baseProps({ presentation: 'mobile', barMenu, onPickPriority })} />);

      expect(screen.getByTestId('native-priority')).toBeTruthy();
      expect(screen.getByTestId('native-more')).toBeTruthy();
      expect(screen.queryByTestId('quick-add-bar-priority')).toBeNull();

      const priority = seen.filter((one) => one.name === 'priority').at(-1)!;

      expect(priority.items.map((item) => item.name)).toEqual(['urgent', 'high', 'medium', 'low', 'none']);
      priority.items[0].onPress();
      expect(onPickPriority).toHaveBeenLastCalledWith('urgent');
      priority.items[4].onPress();
      expect(onPickPriority).toHaveBeenLastCalledWith(null);
      expect(seen.filter((one) => one.name === 'more').at(-1)!.items.map((item) => item.name)).not.toContain('priority');
    });

    it('⋯ → Description puts the keys in the NOTE, not back in the title', () => {
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: 'more' })} />);

      fireEvent.click(screen.getByTestId('quick-add-more-note'));
      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: null })} />);

      expect(document.activeElement).toBe(screen.getByTestId('quick-add-note'));
    });

    it('⋯ → Attachment raises no keyboard under the file picker', () => {
      const onOpenFilePicker = vi.fn();
      const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: 'more', onOpenFilePicker })} />);

      screen.getByTestId('quick-add-input').blur();
      fireEvent.click(screen.getByTestId('quick-add-more-attachment'));
      rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', panel: null, onOpenFilePicker })} />);

      expect(onOpenFilePicker).toHaveBeenCalledTimes(1);
      expect(document.activeElement).not.toBe(screen.getByTestId('quick-add-input'));
    });

    it('the round send submits, and names the count for a many-line paste', () => {
      const onSubmit = vi.fn();

      render(<QuickAddBox {...baseProps({ presentation: 'mobile', onSubmit, lines: ['a', 'b'] })} />);

      fireEvent.click(screen.getByTestId('quick-add-go'));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('quick-add-go').getAttribute('aria-label')).toBe('addTasks');
    });
  });

  it('puts the plus menu and the space picker on the picker row, space after due', () => {
    render(<QuickAddBox {...baseProps()} />);

    const row = screen.getByTestId('quick-add-metadata');
    const ids = [...row.querySelectorAll('[data-testid]')].map((node) => node.getAttribute('data-testid'));

    expect(screen.getByTestId('quick-add-foot').contains(screen.getByTestId('quick-add-more-wrap'))).toBe(true);
    expect(ids.indexOf('quick-add-more-wrap')).toBeGreaterThan(-1);
    expect(ids.indexOf('quick-add-more-wrap')).toBeLessThan(ids.indexOf('quick-add-pick-date'));
    expect(ids.indexOf('quick-add-pick-date')).toBeLessThan(ids.indexOf('quick-add-destination'));
    expect(getComputedStyle(screen.getByTestId('quick-add-destination')).marginLeft).not.toBe('auto');
  });

  it('picks a random first half for the placeholder on each mount', () => {
    const random = vi.spyOn(Math, 'random');
    const labels = {
      ...keyLabels(),
      placeholder: 'tomorrow 10:30-11:00 @who /space #label >Section',
      placeholderTasks: 'Call the dentist|Schedule a meeting|Repair the car',
    };

    random.mockReturnValue(0);
    const first = render(<QuickAddBox {...baseProps({ labels })} />);
    expect(screen.getByPlaceholderText('Call the dentist tomorrow 10:30-11:00 @who /space #label >Section')).toBeTruthy();
    first.unmount();

    random.mockReturnValue(0.9);
    render(<QuickAddBox {...baseProps({ labels })} />);
    expect(screen.getByPlaceholderText('Repair the car tomorrow 10:30-11:00 @who /space #label >Section')).toBeTruthy();
    random.mockRestore();
  });

  it('keeps secondary task actions behind the plus menu', () => {
    const onOpenPanel = vi.fn();
    const onOpenFilePicker = vi.fn();

    const { rerender } = render(<QuickAddBox {...baseProps({ onOpenPanel, onOpenFilePicker })} />);

    expect(screen.queryByTestId('quick-add-pick-priority')).toBeNull();
    expect(screen.queryByLabelText('note')).toBeNull();

    fireEvent.click(screen.getByTestId('quick-add-more'));
    rerender(<QuickAddBox {...baseProps({ panel: 'more', onOpenPanel, onOpenFilePicker })} />);

    expect(screen.getByTestId('quick-add-more-menu')).toBeTruthy();
    fireEvent.click(screen.getByTestId('quick-add-more-priority'));
    expect(onOpenPanel).toHaveBeenCalledWith('priority');

    rerender(<QuickAddBox {...baseProps({ panel: 'more', onOpenPanel, onOpenFilePicker })} />);
    fireEvent.click(screen.getByTestId('quick-add-more-attachment'));
    expect(onOpenFilePicker).toHaveBeenCalledTimes(1);
  });

  it('turns its metadata into a touch-sized grid and pins the action on mobile', () => {
    render(<QuickAddBox {...baseProps({ presentation: 'mobile' })} />);

    const metadata = screen.getByTestId('quick-add-metadata');
    const destination = screen.getByTestId('quick-add-destination');
    const action = screen.getByTestId('quick-add-action');

    expect(getComputedStyle(metadata).flexWrap).toBe('wrap');
    expect(metadata.contains(destination)).toBe(true);
    expect(getComputedStyle(action).width).toBe('100%');
  });

  it('keeps the compact inline composer on desktop', () => {
    render(<QuickAddBox {...baseProps({ presentation: 'desktop' })} />);

    expect(getComputedStyle(screen.getByTestId('quick-add-action')).width).not.toBe('100%');
  });

  it('hides the submit keyboard shortcut on mobile', () => {
    render(<QuickAddBox {...baseProps({ presentation: 'mobile', keysChord: '⌘↵' })} />);

    expect(screen.queryByTestId('quick-add-keys')).toBeNull();
  });

  // Finding 2 (P3fix): a token write bumps `sentenceResetToken` and remounts
  // the title field — `autoFocus={mobile}` unconditionally stole focus back
  // on EVERY one, breaking arrow-key nav in the panel that write came from.
  it('focuses the title field on its own first mount, on mobile', () => {
    render(<QuickAddBox {...baseProps({ presentation: 'mobile' })} />);

    expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));
  });

  it('does not steal focus back on a token write that did not come from a focused field', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', value: '' })} />);

    screen.getByTestId('quick-add-input').blur();
    expect(document.activeElement).not.toBe(screen.getByTestId('quick-add-input'));

    // A picker choice writes a token into the sentence from OUTSIDE the
    // field — same shape as `box.ts`'s `writeToken`: a new `value` prop.
    rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', value: 'Buy milk /Errands' })} />);

    expect(document.activeElement).not.toBe(screen.getByTestId('quick-add-input'));
  });

  it('keeps focus on the remounted field when the write replaced one that was focused', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ presentation: 'mobile', value: '' })} />);

    expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));

    rerender(<QuickAddBox {...baseProps({ presentation: 'mobile', value: 'Buy milk /Errands' })} />);

    expect(document.activeElement).toBe(screen.getByTestId('quick-add-input'));
  });

  it('draws every word from props.labels, not from a hardcoded string', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy milk', panel: 'more' })} />);

    // The head.
    expect(screen.getByLabelText('title')).toBeTruthy();
    expect(screen.getByPlaceholderText('placeholderTasks placeholder')).toBeTruthy();
    expect(screen.getByLabelText('moreOptions')).toBeTruthy();
    expect(screen.getByLabelText('clear')).toBeTruthy();
    expect(screen.getByLabelText('close')).toBeTruthy();

    expect(screen.getByTestId('quick-add-more-attachment').textContent).toContain('attachment');
    fireEvent.click(screen.getByTestId('quick-add-more-note'));
    expect(screen.getByLabelText('note')).toBeTruthy();
    expect(screen.getByPlaceholderText('notePlaceholder')).toBeTruthy();

    // The foot stays limited to date and destination.
    expect((screen.getByTestId('quick-add-pick-date')).textContent).toContain('pickDate');
    expect((screen.getByTestId('quick-add-pick-board')).textContent).toContain('pickBoard');
    expect((screen.getByTestId('quick-add-go')).textContent).toContain('addTask');
  });

  it('reads the pill from the parse, not the invitation, once the sentence says something', () => {
    render(
      <QuickAddBox
        {...baseProps({
          value: 'Buy milk !1',
          parsed: parsedFrom({ priority: 'urgent' }),
        })}
      />
    );

    // `priorityUrgent`, from `labels`, not `pickPriority`'s own invitation.
    expect((screen.getByTestId('quick-add-pick-priority')).textContent).toContain('priorityUrgent');
  });

  // ── mutation 1: aria-expanded on the pick pill ──────────────────────────
  it('marks the open pill aria-expanded, and only the open one', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ panel: 'priority' })} />);

    expect(screen.getByTestId('quick-add-pick-priority').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('quick-add-pick-date').getAttribute('aria-expanded')).toBe('false');

    rerender(<QuickAddBox {...baseProps({ panel: null })} />);

    expect(screen.getByTestId('quick-add-pick-date').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens a pill on press, and closes it on a second press of the same one', () => {
    const onOpenPanel = vi.fn();
    const { rerender } = render(<QuickAddBox {...baseProps({ panel: null, onOpenPanel })} />);

    fireEvent.click(screen.getByTestId('quick-add-more'));
    expect(onOpenPanel).toHaveBeenCalledWith('more');

    rerender(<QuickAddBox {...baseProps({ panel: 'more', onOpenPanel })} />);
    fireEvent.click(screen.getByTestId('quick-add-more-priority'));
    expect(onOpenPanel).toHaveBeenCalledWith('priority');
  });

  // ── mutation 2: the clear button's own glyph ────────────────────────────
  it('draws the clear button with fa-delete-left, never fa-xmark', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy milk' })} />);

    const clearButton = screen.getByLabelText('clear');

    expect(within(clearButton).getByTestId('icon:fas fa-delete-left')).toBeTruthy();
    expect(within(clearButton).queryByTestId('icon:fas fa-xmark')).toBeNull();
  });

  it('hides the clear button on an empty sentence, and a press on it clears the box', () => {
    const onClear = vi.fn();
    const { rerender } = render(<QuickAddBox {...baseProps({ value: '', onClear })} />);

    expect(screen.queryByLabelText('clear')).toBeNull();

    rerender(<QuickAddBox {...baseProps({ value: 'Buy milk', onClear })} />);
    fireEvent.click(screen.getByLabelText('clear'));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  // ── mutation 3: the `.tasks-qa-keys` span ───────────────────────────────
  it('always renders the keys span beside the submit label, even empty', () => {
    render(<QuickAddBox {...baseProps()} />);

    const keys = screen.getByTestId('quick-add-keys');

    expect(keys).toBeTruthy();
    expect(keys.textContent).toContain('');
  });

  // ── mutation 4: the drop overlay gates on `dragging` ────────────────────
  it('draws the drop overlay only while dragging, never at rest', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ dragging: false })} />);

    expect(screen.queryByTestId('quick-add-drop')).toBeNull();

    rerender(<QuickAddBox {...baseProps({ dragging: true })} />);
    expect(screen.getByTestId('quick-add-drop')).toBeTruthy();
    expect((screen.getByTestId('quick-add-drop')).textContent).toContain('dropLead');
    expect((screen.getByTestId('quick-add-drop')).textContent).toContain('dropLimit');
  });

  // ── the submit button: muted, never dead (gap 6) ────────────────────────
  it('still fires onSubmit on an empty sentence — muted is not disabled', () => {
    const onSubmit = vi.fn();
    render(<QuickAddBox {...baseProps({ value: '', parsed: null, onSubmit })} />);

    fireEvent.click(screen.getByTestId('quick-add-go'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  // ── typing, and the caret the container fills in ─────────────────────────
  it('reports a typed sentence with a null caret — @piju/ui gives this file no selection to read', () => {
    const onChangeValue = vi.fn();
    render(<QuickAddBox {...baseProps({ value: '', onChangeValue })} />);

    fireEvent.change(screen.getByLabelText('title'), { target: { value: 'Buy milk' } });
    expect(onChangeValue).toHaveBeenCalledWith('Buy milk', null);
  });

  /**
   * ⚠️ THE GESTURE THAT UN-MATCHES A TOKEN, WHICH SHIPPED DEAD. The store has
   * always held `rejected` and threaded it into every `parse()` call; nothing
   * could ask it to. `onRejectMark` is the ask, and the offset is the caret a
   * press LEAVES BEHIND rather than a hit test on the mark — the mirror is
   * `pointerEvents="none"` and sits behind the field, so no press ever lands
   * on a coloured span.
   */
  it('reports the caret a press in the sentence left behind, for onRejectMark', () => {
    const onRejectMark = vi.fn();

    render(<QuickAddBox {...baseProps({ value: 'Books tomorrow', onRejectMark })} />);

    const field = screen.getByLabelText('title') as HTMLInputElement;

    field.setSelectionRange(9, 9);
    fireEvent.click(field);

    expect(onRejectMark).toHaveBeenCalledWith(9);
  });

  it('stays silent when the press ended a drag across a range, not a caret', () => {
    const onRejectMark = vi.fn();

    render(<QuickAddBox {...baseProps({ value: 'Books tomorrow', onRejectMark })} />);

    const field = screen.getByLabelText('title') as HTMLInputElement;

    field.setSelectionRange(6, 14);
    fireEvent.click(field);

    expect(onRejectMark).not.toHaveBeenCalled();
  });

  // ── the ✕ on every parse mark ────────────────────────────────────────────
  it('draws a chip per parse mark, sigil tokens included, and its ✕ keeps that token as text by key', () => {
    const onKeepAsText = vi.fn();
    const value = 'Buy milk tomorrow #health 25m';
    const parsed = parsedFrom({
      marks: [
        { kind: 'date', start: 9, end: 17, value: '2026-10-13', key: '9:tomorrow' },
        { kind: 'label', start: 18, end: 25, value: { id: 1, name: 'health' }, key: '18:#health' },
        { kind: 'duration', start: 26, end: 29, value: 25, key: '26:25m' },
      ],
    });

    render(<QuickAddBox {...baseProps({ value, parsed, onKeepAsText })} />);

    expect(screen.getByTestId('quick-add-mark-0').textContent).toContain('tomorrow');
    expect(screen.getByTestId('quick-add-mark-1').textContent).toContain('#health');
    expect(screen.getByTestId('quick-add-mark-2').textContent).toContain('25m');

    fireEvent.click(screen.getByTestId('quick-add-mark-keep-1'));
    expect(onKeepAsText).toHaveBeenCalledWith('18:#health');
    expect(screen.getByTestId('quick-add-mark-keep-0').getAttribute('aria-label')).toBe('keepText: tomorrow');
  });

  it('spells a reminder out through its own label, offset or clock', () => {
    const parsed = parsedFrom({
      marks: [
        { kind: 'reminder', start: 0, end: 5, value: 10, key: '0:a' },
        { kind: 'reminder', start: 6, end: 11, value: '09:00', key: '6:b' },
      ],
    });

    render(<QuickAddBox {...baseProps({ value: 'remind remind', parsed })} />);

    expect(screen.getByTestId('quick-add-mark-0').textContent).toContain('reminderChip:10durationUnitMinute');
    expect(screen.getByTestId('quick-add-mark-1').textContent).toContain('reminderChip:09:00');
  });

  it('draws no chip row without marks', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy milk', parsed: parsedFrom() })} />);

    expect(screen.queryByTestId('quick-add-marks')).toBeNull();
  });

  // ── suggestions from the reader's own finished tasks ─────────────────────
  it('lists the suggestions under a heading and reports the one picked', () => {
    const onPickSuggestion = vi.fn();
    const suggestions = [
      { title: 'Call the dentist', spaceId: 1, priority: 'high', labelNames: ['health'] },
      { title: 'Call the plumber', spaceId: 1, priority: null, labelNames: [] },
    ];

    render(<QuickAddBox {...baseProps({ value: 'call', parsed: parsedFrom({ title: 'call' }), suggestions, onPickSuggestion })} />);

    expect(screen.getByTestId('quick-add-suggestions').textContent).toContain('suggestionsHeading');
    expect(screen.getByTestId('quick-add-suggestion-0').textContent).toContain('#health');

    fireEvent.click(screen.getByTestId('quick-add-suggestion-1'));
    expect(onPickSuggestion).toHaveBeenCalledWith(1);
  });

  it('hides the suggestions while a sigil menu has rows', () => {
    const suggestions = [{ title: 'Call the dentist', spaceId: 1, priority: null, labelNames: [] }];
    const options = [{ kind: 'label', name: 'health', hint: '', item: null }];

    render(<QuickAddBox {...baseProps({ value: 'call #h', suggestions, options })} />);

    expect(screen.queryByTestId('quick-add-suggestions')).toBeNull();
  });

  // ── the file picker the view may not draw ────────────────────────────────
  it('draws the container\'s own file picker in the slot, and the plus menu asks for it', () => {
    const onOpenFilePicker = vi.fn();

    render(<QuickAddBox {...baseProps({ panel: 'more', onOpenFilePicker })} />);

    expect(screen.getByTestId('file-picker')).toBeTruthy();
    fireEvent.click(screen.getByTestId('quick-add-more-attachment'));
    expect(onOpenFilePicker).toHaveBeenCalledTimes(1);
  });

  // ── the destination panel sees the WHOLE list ────────────────────────────
  /**
   * ⚠️ `BOARD_FILTER_FROM` (8) IS COUNTED OVER WHAT THIS BOX HANDS DOWN, so a
   * box that pre-filtered made the filter field vanish under the reader's own
   * hand the moment their typing narrowed the list below eight. The box owns
   * the TERM; the panel owns applying it.
   */
  it('hands the destination panel every board, never the ones a typed term leaves', () => {
    const groups: Group<Board>[] = [{
      key: '',
      name: '',
      boards: Array.from({ length: 9 }, (unused, index) => ({
        id: index + 1,
        name: index === 0 ? 'Marketing' : `Space ${index + 1}`,
        spaceId: index + 1,
        workspace: '',
        tenantId: null,
      })),
    }];

    render(<QuickAddBox {...baseProps({ panel: 'board', boardGroups: groups })} />);

    const filter = screen.getByLabelText('pickFilter') as HTMLInputElement;

    expect(filter).toBeTruthy();

    // One board matches; the field that did the narrowing must still be there.
    fireEvent.change(filter, { target: { value: 'Marketing' } });

    expect(screen.getByTestId('quick-add-panel-board-body-rows').children).toHaveLength(1);
    expect(screen.getByLabelText('pickFilter')).toBeTruthy();
  });

  // ── round 4b-ii — finding 1: which of the two nested boxes scrolls ───────
  /**
   * ⚠️ TWO SCROLL BOXES ARE NESTED HERE AND ONLY THE INNER ONE MAY MOVE.
   * `styles.panel` — the wrapper this box draws around all five picks — caps
   * the height and carries `overflowY: 'auto'`, which is what makes the other
   * four panels reachable. `BoardPanel.tsx` puts its filter field OUTSIDE its
   * own `ScrollView` so the field cannot scroll away from its rows; that only
   * holds while the wrapper's cap squeezes the panel's root instead of
   * scrolling it, which is `BoardPanel.tsx`'s `styles.root` — `flexShrink: 1,
   * minHeight: 0` — and nothing else.
   *
   * ⚠️ jsdom LAYS NOTHING OUT, so nothing below watches a box scroll. What
   * was watched is a real Chrome, 2026-09-18, against this exact composition:
   * intact, the wrapper's `scrollHeight` equals its `clientHeight` (468/468 at
   * 16 boards) and its `scrollTop` never leaves 0 while the inner scroller
   * runs 576 over 418 and the field's top holds at 180.3px. With the panel
   * root's two properties removed it inverts — the WRAPPER scrolls 1025px at
   * 40 boards, the inner scroller never moves, and the field rides out of the
   * panel to -844.8px. All 64 tests across these two suites passed in that
   * state, which is what the three below are for: they name the pair of facts
   * that decides it, on this side of the composition.
   */
  describe('the destination panel is composed to scroll from the inside', () => {
    const sixteen = (): Group<Board>[] => [{
      key: '',
      name: '',
      boards: Array.from({ length: 16 }, (unused, index) => ({
        id: index + 1,
        name: `Board ${index + 1}`,
        spaceId: index + 1,
        workspace: '',
        tenantId: null,
      })),
    }];

    const open = () => render(<QuickAddBox {...baseProps({ panel: 'board', boardGroups: sixteen() })} />);

    it('caps the panel wrapper and lets it clip, for all five picks', () => {
      open();

      const wrapper = getComputedStyle(screen.getByTestId('quick-add-panel-board'));

      expect(wrapper.maxHeight).toBe('470px');
      expect(wrapper.overflowY).toBe('auto');
    });

    /**
     * ⚠️ THE ONE FACT THAT DECIDES WHICH BOX SCROLLS. A root the cap cannot
     * squeeze does not overflow the wrapper — `overflowY: 'auto'` above means
     * the wrapper simply becomes the scroller instead, taking the filter field
     * with it and leaving the inner `ScrollView` a box that never moves.
     */
    it('hands the destination panel a root that cap can squeeze', () => {
      open();

      const root = getComputedStyle(screen.getByTestId('quick-add-panel-board-body'));

      expect(root.flexShrink).toBe('1');
      expect(root.minHeight).toBe('0px');
    });

    /**
     * ⚠️ COMPOSED, NOT ALONE. `BoardPanel.test.tsx` pins the same containment
     * on the component in isolation; this one pins that the box still composes
     * it that way — a wrapper that grew a box of its own around the panel, or
     * a later draft that moved the field up here, would pass every test there.
     */
    it('keeps the filter field outside the box that scrolls', () => {
      open();

      const scroller = screen.getByTestId('quick-add-panel-board-body-scroll');
      const field = screen.getByTestId('quick-add-panel-board-body-filter');

      expect(scroller.contains(field)).toBe(false);
      expect(screen.getByTestId('quick-add-panel-board').contains(field)).toBe(true);
      expect(scroller.contains(screen.getByTestId('quick-add-panel-board-body-rows'))).toBe(true);
    });
  });

  // ── the status line's Open-task control is a real link ───────────────────
  /**
   * ⚠️ `box.ts:2168` DRAWS AN `<a href>` HERE, AND THE REASON IS MIDDLE-CLICK.
   * This is the only way back to the task just filed — the space behind the
   * box is deliberately not repainted — so a `{label, onPress}` that could not
   * be opened in a new tab would be a behaviour dropped, not ported.
   */
  it('draws the Open-task control as a real link that also answers a plain press', () => {
    const onOpen = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          status: {
            text: 'saved',
            tone: 'done',
            undo: null,
            open: { label: 'openTask', href: '/items/12/open', onPress: onOpen },
          },
        })}
      />
    );

    const open = screen.getByTestId('quick-add-status-open');

    expect(open.tagName).toBe('A');
    expect(open.getAttribute('href')).toBe('/items/12/open');

    // A plain press opens it IN PLACE — the anchor's own navigation is
    // prevented, which is what `@piju/ui`'s `TextProps.href` promises.
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });

    open.dispatchEvent(plain);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(plain.defaultPrevented).toBe(true);

    // ⌘-click is the reader asking for a new tab, and it is left alone.
    const held = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });

    open.dispatchEvent(held);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(held.defaultPrevented).toBe(false);
  });

  /**
   * ⚠️ OPEN, THEN ` · `, THEN UNDO — `announceSaved` at `box.ts:2054-2057`.
   * Both controls land on one line and the order is which one is under the
   * reader's hand.
   */
  it('draws the two controls in the reference order, separated the way it separates them', () => {
    render(
      <QuickAddBox
        {...baseProps({
          status: {
            text: 'saved',
            tone: 'done',
            undo: { label: 'undo', onPress: vi.fn() },
            open: { label: 'openTask', href: '/items/12/open', onPress: vi.fn() },
          },
        })}
      />
    );

    expect(screen.getByTestId('quick-add-status').textContent).toBe('saved openTask · undo');
  });

  /**
   * Multi-line paste: N title rows, opt-out CTA first so it is not buried.
   */
  it('leads a paste-many offer with Add as description, then the explanation', () => {
    const onKeep = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          lines: ['First', 'Second', 'Third'],
          value: 'First',
          status: {
            text: 'pasteSplit',
            tone: 'quiet',
            undo: { label: 'Add as description instead', onPress: onKeep },
            open: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('quick-add-status').textContent).toBe(
      'Add as description instead · pasteSplit'
    );
    expect(screen.getByTestId('quick-add-lines')).toBeTruthy();
    expect(within(screen.getByTestId('quick-add-line-0')).getByDisplayValue('First')).toBeTruthy();
    expect(within(screen.getByTestId('quick-add-line-1')).getByDisplayValue('Second')).toBeTruthy();
    expect(within(screen.getByTestId('quick-add-line-2')).getByDisplayValue('Third')).toBeTruthy();

    fireEvent.click(screen.getByTestId('quick-add-status-undo'));

    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it('caps the paste-many list at five rows and scrolls the rest', () => {
    const lines = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];

    render(
      <QuickAddBox
        {...baseProps({
          lines,
          value: 'One',
          parsed: parsedFrom({ title: 'One' }),
          status: {
            text: 'pasteSplit',
            tone: 'quiet',
            undo: { label: 'Add as description instead', onPress: vi.fn() },
            open: null,
          },
        })}
      />
    );

    const scroll = screen.getByTestId('quick-add-lines');

    expect(scroll.style.maxHeight).toBe('180px');
    expect(screen.getByTestId('quick-add-line-6')).toBeTruthy();
  });

  it('labels Add with the task count and edits rows below the first', () => {
    const onChangeLine = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          labels: { ...keyLabels(), addTasks: 'Add :count tasks', titleMany: 'Add multiple tasks' },
          lines: ['First', 'Second', 'Third'],
          value: 'First',
          parsed: parsedFrom({ title: 'First' }),
          onChangeLine,
          status: {
            text: 'pasteSplit',
            tone: 'quiet',
            undo: { label: 'Add as description instead', onPress: vi.fn() },
            open: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('quick-add-many-title').textContent).toBe('Add multiple tasks');
    expect(screen.getByTestId('quick-add-go').textContent).toContain('Add 3 tasks');

    fireEvent.change(within(screen.getByTestId('quick-add-line-1')).getByRole('textbox'), {
      target: { value: 'Second edited' },
    });

    expect(onChangeLine).toHaveBeenCalledWith(1, 'Second edited');
  });

  it('removes one paste row without clearing the rest', () => {
    const onRemoveLine = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          lines: ['First', 'Second', 'Third'],
          value: 'First',
          parsed: parsedFrom({ title: 'First' }),
          onRemoveLine,
          status: {
            text: 'pasteSplit',
            tone: 'quiet',
            undo: { label: 'Add as description instead', onPress: vi.fn() },
            open: null,
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('quick-add-line-remove-1'));

    expect(onRemoveLine).toHaveBeenCalledWith(1);
    expect(screen.getByTestId('quick-add-clear')).toBeTruthy();
  });

  // ── the length words come off the bundle, never out of this file ─────────
  it('spells a length with the two words on the bundle, not a hardcoded h/m', () => {
    render(
      <QuickAddBox
        {...baseProps({
          panel: 'date',
          value: 'Call 10:00-11:30',
          parsed: parsedFrom({ dueDate: '2026-09-18', dueTime: '10:00', dueDuration: 90 }),
        })}
      />
    );

    // `durationLabel(90, units)` — one hour and a half, in the bundle's words.
    expect(screen.getByTestId('date-panel-row-length-value').textContent)
      .toBe('1durationUnitHour 30durationUnitMinute');
  });

  it('passes timeFormat straight through to the date panel\'s Time row — plan D9/D10', () => {
    render(
      <QuickAddBox
        {...baseProps({
          panel: 'date',
          value: 'Call 10:00-11:30',
          parsed: parsedFrom({ dueDate: '2026-09-18', dueTime: '10:00', dueDuration: 90 }),
          timeFormat: '12h',
        })}
      />
    );

    expect(screen.getByTestId('date-panel-row-time-value').textContent).toBe('10:00 AM');
  });

  it('re-seeds the sentence field when a picker rewrites it externally, not on every keystroke', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ value: 'Buy milk' })} />);

    const field = screen.getByLabelText('title') as HTMLInputElement;

    expect(field.value).toBe('Buy milk');

    // A picker (not typing) rewrote the sentence — the field must pick it up.
    rerender(<QuickAddBox {...baseProps({ value: 'Buy milk !1' })} />);
    expect((screen.getByLabelText('title') as HTMLInputElement).value).toBe('Buy milk !1');
  });

  // ── files ────────────────────────────────────────────────────────────────
  it('draws a chip per held file and removes one on its own press', () => {
    const onRemoveFile = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          files: [{ key: 'f1', name: 'report.pdf', size: 1024 }],
          onRemoveFile,
        })}
      />
    );

    expect((screen.getByTestId('quick-add-files')).textContent).toContain('report.pdf');
    fireEvent.click(screen.getByTestId('quick-add-file-remove-f1'));
    expect(onRemoveFile).toHaveBeenCalledWith('f1');
  });

  // ── status ───────────────────────────────────────────────────────────────
  it('draws the status line and its undo control, and a press reaches the undo callback', () => {
    const onUndo = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          status: { text: 'saved', tone: 'done', undo: { label: 'undo', onPress: onUndo }, open: null },
        })}
      />
    );

    const status = screen.getByTestId('quick-add-status');

    expect(status.textContent).toContain('saved');
    expect(status.textContent).toContain('undo');
    fireEvent.click(screen.getByText('undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  // ── close ────────────────────────────────────────────────────────────────
  it('the close button reaches onClose', () => {
    const onClose = vi.fn();

    render(<QuickAddBox {...baseProps({ onClose })} />);
    fireEvent.click(screen.getByLabelText('close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // ── composition: the menu is the real QuickAddMenu, not reimplemented ───
  it('composes the real sigil menu, wiring its accept callback through', () => {
    const onAcceptOption = vi.fn();

    render(
      <QuickAddBox
        {...baseProps({
          options: [{ kind: 'label', name: 'urgent', hint: '', item: null }],
          activeOption: 0,
          onAcceptOption,
        })}
      />
    );

    const menu = screen.getByTestId('quick-add-menu');

    expect(menu.getAttribute('role')).toBe('listbox');
    // ⚠️ POINTER-DOWN, NOT CLICK — the row's own contract. See
    // `QuickAddMenu.test.tsx`, which is where that half is pinned.
    fireEvent.mouseDown(within(menu).getByText('urgent'));
    expect(onAcceptOption).toHaveBeenCalledWith(0);
  });

  // ── composition: a real panel opens and reaches its own callback ────────
  it('composes the real PriorityPanel behind its pill, and a pick reaches onPickPriority', () => {
    const onPickPriority = vi.fn();

    render(<QuickAddBox {...baseProps({ panel: 'priority', onPickPriority })} />);

    const panel = screen.getByTestId('quick-add-panel-priority');

    expect(panel.textContent).toContain('priorityUrgent');
    fireEvent.click(within(panel).getByText('priorityUrgent'));
    expect(onPickPriority).toHaveBeenCalledWith('urgent');
  });

  // ── round 4b-ii — finding 1(a): the mark's own padding ──────────────────
  it('draws a mark with zero horizontal padding, matching the Blade\'s padding: 0', () => {
    render(
      <QuickAddBox
        {...baseProps({
          value: 'Buy milk tomorrow',
          parsed: parsedFrom({ marks: [{ kind: 'date', start: 9, end: 17, value: null, key: 'm1' }] }),
        })}
      />
    );

    const mark = within(screen.getByTestId('quick-add-mirror')).getByText('tomorrow');

    // Real pixel alignment is proved in a real browser (align-fixture,
    // per this round's brief) — this pins the STYLE the drift came from,
    // so a regression back to `paddingHorizontal: 1` fails here first.
    expect(mark.style.paddingLeft).not.toBe('1px');
    expect(mark.style.paddingRight).not.toBe('1px');
  });

  // ── round 4b-ii — finding 1(b): whitespace is not collapsed in the mirror ─
  it('preserves a run of two spaces in the mirror as U+00A0, not a single collapsed space', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy  milk' })} />);

    expect(screen.getByTestId('quick-add-mirror').textContent).toBe('Buy  milk');
  });

  // ── round 4b-ii — finding 1(c): the mirror follows the field's scroll ────
  /**
   * ⚠️ jsdom LAYS NOTHING OUT, so `scrollLeft` never MOVES here — it is a
   * plain settable number and no typing produces one. What these pin is the
   * wiring end to end: that the box listens to the field it draws behind, and
   * that what comes out is a transform on the mirror's own text of exactly
   * minus that many pixels. How far a real Chrome scrolls a real sentence, and
   * that the marks then land on their words, is measured in a browser
   * (`scratchpad/fixlast/`, per this round's brief) — that half cannot be
   * faked here and is not attempted.
   */
  it('shifts the mirror s text by the field s own scroll offset', () => {
    render(<QuickAddBox {...baseProps({ value: 'A sentence much longer than the field it is typed into' })} />);

    const field = screen.getByTestId('quick-add-input') as HTMLInputElement;
    const mirror = screen.getByTestId('quick-add-mirror');

    expect(mirror.style.transform).toBe('');

    field.scrollLeft = 344;
    fireEvent.scroll(field);

    expect(mirror.style.transform).toBe('translateX(-344px)');
  });

  it('follows the field back to zero when the sentence stops scrolling', () => {
    render(<QuickAddBox {...baseProps({ value: 'A sentence much longer than the field it is typed into' })} />);

    const field = screen.getByTestId('quick-add-input') as HTMLInputElement;

    field.scrollLeft = 344;
    fireEvent.scroll(field);
    field.scrollLeft = 0;
    fireEvent.scroll(field);

    expect(screen.getByTestId('quick-add-mirror').style.transform).toBe('');
  });

  /**
   * ⚠️ A REPLACED SENTENCE REMOUNTS THE FIELD AND FIRES NO `scroll`. The new
   * element starts at zero on its own, so nothing would ever tell the mirror
   * to come back — it would stay shifted under a sentence that no longer
   * scrolls, which is the same defect one draft to the left.
   */
  it('un-shifts the mirror when the sentence is replaced from outside', () => {
    const view = render(<QuickAddBox {...baseProps({ value: 'A long typed sentence that scrolls' })} />);

    const field = screen.getByTestId('quick-add-input') as HTMLInputElement;

    field.scrollLeft = 200;
    fireEvent.scroll(field);
    expect(screen.getByTestId('quick-add-mirror').style.transform).toBe('translateX(-200px)');

    view.rerender(<QuickAddBox {...baseProps({ value: 'Short' })} />);

    expect(screen.getByTestId('quick-add-mirror').style.transform).toBe('');
  });

  /**
   * ⚠️ THE CLIP BOX IS WHAT MAKES THE SHIFT SAFE. The mirror's text is now as
   * wide as the SENTENCE rather than as wide as the field, and it carries
   * coloured backgrounds — so without a box that hides what hangs off either
   * end, a scrolled mirror paints its marks over the sigil and out of the
   * dialog. `overflow: hidden` is the Blade's own `.tasks-qa-mirror` rule.
   */
  it('keeps the shifted mirror inside a clip box, so no mark paints outside the field', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy milk tomorrow' })} />);

    const clip = screen.getByTestId('quick-add-mirror-clip');

    // ⚠️ READ AS THE TWO AXES, NOT THE SHORTHAND. react-native-web expands
    // `overflow: 'hidden'` into `overflow-x`/`overflow-y` before it reaches
    // the element, and jsdom does not re-derive the shorthand from them — so
    // `computed.overflow` is the empty string here however hidden the box is.
    const clipped = getComputedStyle(clip);

    expect(clipped.overflowX).toBe('hidden');
    expect(clipped.overflowY).toBe('hidden');
    expect(getComputedStyle(screen.getByTestId('quick-add-mirror')).flexShrink).toBe('0');
  });

  /**
   * ⚠️ ADVERSARIAL REVIEW, "LARGER" TEXT SIZE — a fixed `height: 28` on the
   * field clipped `FIELD_METRICS.lineHeight` (28px → 35px at 125% root
   * font-size) and left the overlay and the input disagreeing about where
   * the text sat. The field now has no height of its own: `mirrorClip`, the
   * one child left in normal flow, sets it from its own line box, and the
   * input — still absolutely stretched to the field's box — always ends up
   * the same height as the overlay it draws marks on top of, at any size.
   */
  it('gives the field no fixed height, so the overlay and the input always share their box', () => {
    render(<QuickAddBox {...baseProps({ value: 'Buy milk tomorrow' })} />);

    const field = getComputedStyle(screen.getByTestId('quick-add-field'));

    // `'auto'` is react-native-web's own View reset, not a fixed pixel value
    // — the field takes its height from its content again.
    expect(field.height).toBe('auto');

    // `quick-add-mirror` (`styles.mirrorText`) is the Text whose line box
    // now sets the field's height; `quick-add-input` is `styles.fieldLayer`
    // + `styles.inputLayer`. Both spread the same `FIELD_METRICS` object, so
    // the two must read identically or the box that sizes the field and the
    // box drawn on top of it have drifted.
    const mirror = getComputedStyle(screen.getByTestId('quick-add-mirror'));
    const input = getComputedStyle(screen.getByTestId('quick-add-input'));

    expect(input.fontSize).toBe(mirror.fontSize);
    expect(input.lineHeight).toBe(mirror.lineHeight);
  });

  // ── round 4b-ii — finding 8: the sentence field is a combobox ────────────
  /**
   * ⚠️ WITHOUT THESE THE SIGIL MENU DOES NOT EXIST FOR A SCREEN READER. It
   * works with the keyboard, it draws, it accepts — and nothing announces it,
   * because a bare `<input>` beside a list is two unrelated things.
   * `quick-add.blade.php:72-73` is the shape being matched.
   */
  it('draws the sentence field as a combobox that completes from a list', () => {
    render(<QuickAddBox {...baseProps()} />);

    const field = screen.getByTestId('quick-add-input');

    expect(field.getAttribute('role')).toBe('combobox');
    expect(field.getAttribute('aria-autocomplete')).toBe('list');
  });

  it('says expanded only while the menu has rows, as drawMenu() does', () => {
    const view = render(<QuickAddBox {...baseProps({ options: [] })} />);

    expect(screen.getByTestId('quick-add-input').getAttribute('aria-expanded')).toBe('false');

    view.rerender(
      <QuickAddBox
        {...baseProps({
          options: [{ kind: 'assignee', name: 'Mario', hint: 'mario', item: { id: 1, name: 'Mario', username: 'mario' } }],
          activeOption: 0,
        })}
      />
    );

    expect(screen.getByTestId('quick-add-input').getAttribute('aria-expanded')).toBe('true');
  });

  /**
   * ⚠️ THE TWO IDS ARE WRITTEN IN DIFFERENT FILES AND NOTHING ELSE COMPARES
   * THEM. `QuickAddBox` spells `aria-controls` and `QuickAddMenu` spells its
   * own root's `id`; an `aria-controls` pointing at nothing is silent — the
   * reader is told a menu exists and given no way to reach it. This renders
   * both and reads the two strings off the real elements.
   */
  it('points aria-controls at the menu the box actually renders', () => {
    render(
      <QuickAddBox
        {...baseProps({
          options: [{ kind: 'assignee', name: 'Mario', hint: 'mario', item: { id: 1, name: 'Mario', username: 'mario' } }],
          activeOption: 0,
        })}
      />
    );

    const controls = screen.getByTestId('quick-add-input').getAttribute('aria-controls');
    const menu = screen.getByTestId('quick-add-menu');

    expect(controls).not.toBeNull();
    expect(menu.getAttribute('id')).toBe(controls);
  });

  // ── round 4b-ii — finding 6: the repeat row's words come from the container ─
  /**
   * ⚠️ THE BOX HOLDS `value` AND `parsed.marks` AND MUST STILL NOT SLICE THEM.
   * An earlier draft computed this here for every rule with a repeat mark,
   * which hands a reader their own words back where `box.ts:3372` shows the
   * translated label. `QuickAddBoxProps.repeatText` arrives already decided;
   * this pins that the box passes it through rather than recomputing one.
   */
  it('hands the date panel the container s repeatText, not a slice of its own', () => {
    render(
      <QuickAddBox
        {...baseProps({
          panel: 'date',
          value: 'Report each 2 weeks',
          repeatText: 'each 2 weeks',
          parsed: parsedFrom({
            repeat: { frequency: 'weekly', interval: 2, weekdays: [] },
            marks: [{ kind: 'repeat', start: 7, end: 19, value: null, key: 'm1' }],
          }),
        })}
      />
    );

    expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('each 2 weeks');
  });

  it('draws the translated label for a preset rule even though the sentence says "each week"', () => {
    render(
      <QuickAddBox
        {...baseProps({
          panel: 'date',
          value: 'Report each week',
          repeatText: null,
          parsed: parsedFrom({
            repeat: { frequency: 'weekly', interval: 1, weekdays: [] },
            marks: [{ kind: 'repeat', start: 7, end: 16, value: null, key: 'm1' }],
          }),
        })}
      />
    );

    expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('repeatWeekly');
  });

  /**
   * ⚠️ THIS IS THE ONE THAT CATCHES THE BOX DERIVING IT. Both props above are
   * consistent with a box that sliced the sentence for itself, because the
   * panel's own preset guard hides the difference — so neither of them would
   * go red if this file went back to computing `repeatText` from `value` and
   * `parsed.marks`, which is what an earlier draft did. `null` beside a
   * sentence that HAS a repeat mark is the case where the two answers differ:
   * null is the container saying "not mine to say", and a box that derived
   * its own would say the sentence's words over the top of it.
   *
   * The pairing is deliberately artificial — the store never sends null for a
   * rule the rows cannot tick — and that is the point: what is being pinned is
   * that this file PASSES the prop, not that it can reconstruct one.
   */
  it('passes repeatText straight through, and says nothing extra when it is null', () => {
    render(
      <QuickAddBox
        {...baseProps({
          panel: 'date',
          value: 'Report each 2 weeks',
          repeatText: null,
          parsed: parsedFrom({
            repeat: { frequency: 'weekly', interval: 2, weekdays: [] },
            marks: [{ kind: 'repeat', start: 7, end: 19, value: null, key: 'm1' }],
          }),
        })}
      />
    );

    const said = screen.getByTestId('date-panel-row-repeat-value').textContent;

    expect(said).toBe('repeatWeekly');
    expect(said).not.toContain('each');
  });

  // ── round 4b-ii — finding 3: the submit chord ────────────────────────────
  it('draws the submit chord from props.keysChord, not an empty span', () => {
    render(<QuickAddBox {...baseProps({ keysChord: '⌘↵' })} />);

    expect(screen.getByTestId('quick-add-keys').textContent).toBe('⌘↵');
  });

  // ── round 4b-ii — finding 4: the clear button's gate ─────────────────────
  it('offers the clear button for a note-only box, with no typed sentence at all', () => {
    render(<QuickAddBox {...baseProps({ value: '', note: 'A description', files: [] })} />);

    expect(screen.queryByLabelText('clear')).not.toBeNull();
  });

  it('offers the clear button for a files-only box, with no sentence and no note', () => {
    render(
      <QuickAddBox
        {...baseProps({ value: '', note: '', files: [{ key: 'f1', name: 'a.pdf', size: 10 }] })}
      />
    );

    expect(screen.queryByLabelText('clear')).not.toBeNull();
  });

  it('still hides the clear button when the sentence, the note and the files are all empty', () => {
    render(<QuickAddBox {...baseProps({ value: '', note: '', files: [] })} />);

    expect(screen.queryByLabelText('clear')).toBeNull();
  });

  // ── round 4b-ii — finding 5: the open pill wears state ───────────────────
  it('gives the open plus trigger a background distinct from the closed one', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ panel: null })} />);
    const closed = screen.getByTestId('quick-add-more').style.backgroundColor;

    rerender(<QuickAddBox {...baseProps({ panel: 'more' })} />);
    expect(screen.getByTestId('quick-add-more').style.backgroundColor).not.toBe(closed);
  });

  // ── round 4b-ii — finding 6: the note grows, and folds back ──────────────
  it('floors the note at the collapsed height when blurred and empty, at NOTE_MIN once focused or holding text', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ note: '', panel: 'more' })} />);
    fireEvent.click(screen.getByTestId('quick-add-more-note'));
    const note = screen.getByLabelText('note') as HTMLTextAreaElement;

    // ⋯ → Description focuses it; blurred, it folds to one line.
    fireEvent.blur(note);
    expect(note.style.minHeight).toBe('21px');
    expect(note.style.maxHeight).toBe('176px');

    fireEvent.focus(note);
    expect(screen.getByLabelText('note').style.minHeight).toBe('63px');

    fireEvent.blur(note);
    expect(screen.getByLabelText('note').style.minHeight).toBe('21px');

    rerender(<QuickAddBox {...baseProps({ note: 'Some text' })} />);
    expect(screen.getByLabelText('note').style.minHeight).toBe('63px');
  });

  // ── round 4b-ii — finding 7: the date pill's finished word ───────────────
  it('reads the date pill from props.datePillLabel, never the raw ISO date', () => {
    render(
      <QuickAddBox
        {...baseProps({
          value: 'Buy milk tomorrow',
          parsed: parsedFrom({ dueDate: '2026-09-18' }),
          datePillLabel: 'Tomorrow',
        })}
      />
    );

    const pill = screen.getByTestId('quick-add-pick-date');

    expect(pill.textContent).toContain('Tomorrow');
    expect(pill.textContent).not.toContain('2026-09-18');
  });

  // ── round 4b-ii — finding 8: the live region is permanent, only hidden ──
  it('keeps the status live region mounted with nothing to say, hiding it instead of unmounting it', () => {
    const { rerender } = render(<QuickAddBox {...baseProps({ status: null })} />);

    const hidden = screen.getByTestId('quick-add-status');

    expect(hidden.getAttribute('role')).toBe('status');
    expect(hidden.style.display).toBe('none');

    rerender(
      <QuickAddBox
        {...baseProps({ status: { text: 'Added to Marketing.', tone: 'done', undo: null, open: null } })}
      />
    );

    const shown = screen.getByTestId('quick-add-status');

    expect(shown.style.display).not.toBe('none');
    expect(shown.textContent).toContain('Added to Marketing.');
  });

  // ── the vocabulary-known gate the label/section panels now require ──────
  it('shows "no labels yet" only once vocabularyKnown is true, never while it is still in flight', () => {
    const { rerender } = render(
      <QuickAddBox {...baseProps({ panel: 'label', vocabularyKnown: false, availableLabels: [] })} />
    );

    expect(screen.getByTestId('quick-add-panel-label').textContent).not.toContain('noLabels');

    rerender(<QuickAddBox {...baseProps({ panel: 'label', vocabularyKnown: true, availableLabels: [] })} />);

    expect(screen.getByTestId('quick-add-panel-label').textContent).toContain('noLabels');
  });

  // ── the destination filter clears on every open, per box.ts's showPanel() ─
  it('clears the destination filter term every time the panel opens, not just the first', () => {
    const groups: Group<Board>[] = [{
      key: '',
      name: '',
      boards: Array.from({ length: 9 }, (unused, index) => ({
        id: index + 1,
        name: index === 0 ? 'Marketing' : `Space ${index + 1}`,
        spaceId: index + 1,
        workspace: '',
        tenantId: null,
      })),
    }];

    const { rerender } = render(<QuickAddBox {...baseProps({ panel: 'board', boardGroups: groups })} />);

    fireEvent.change(screen.getByLabelText('pickFilter'), { target: { value: 'Marketing' } });
    expect(screen.getByTestId('quick-add-panel-board-body-rows').children).toHaveLength(1);

    // Close, then reopen — the panel unmounts and remounts either way.
    rerender(<QuickAddBox {...baseProps({ panel: null, boardGroups: groups })} />);
    rerender(<QuickAddBox {...baseProps({ panel: 'board', boardGroups: groups })} />);

    expect((screen.getByLabelText('pickFilter') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('quick-add-panel-board-body-rows').children).toHaveLength(9);
  });

  // ── an open panel scrolls rather than silently overflowing ──────────────
  it('makes an open panel scroll (overflowY: auto) instead of clipping nothing', () => {
    render(<QuickAddBox {...baseProps({ panel: 'priority' })} />);

    expect(screen.getByTestId('quick-add-panel-priority').style.overflowY).toBe('auto');
  });

  // ── the date panel keeps the Blade's own 300px, not the generic bounds ──
  it('gives the date panel its own 300px width', () => {
    render(<QuickAddBox {...baseProps({ panel: 'date' })} />);

    expect(screen.getByTestId('quick-add-panel-date').style.width).toBe('300px');
  });

  /**
   * ⚠️ WITHOUT A `testID`, WHICH IS HOW THE HOST RENDERS IT.
   *
   * Every other case in this file passes one, and that is exactly how the
   * defect survived: the ARIA ids were derived from `testID`, so on a real
   * page both the `id` and the `aria-controls` naming it resolved to
   * `undefined`. They agreed with each other, the case comparing them passed,
   * and no screen reader was told the completion menu or any of the five
   * panels existed. An image diff of the rendered box is what found it.
   */
  describe('the ARIA relationships do not depend on a test hook', () => {
    const noHook = (): QuickAddBoxComponentProps => {
      const props = baseProps();
      delete (props as { testID?: string }).testID;

      return props;
    };

    it('names the menu root from the sentence field, with a real id', () => {
      render(
        <QuickAddBox
          {...noHook()}
          value="Buy milk @"
          options={[{ kind: 'person', name: 'Mario', hint: '@mario', item: null }]}
        />,
      );

      const field = screen.getByRole('combobox');
      const controls = field.getAttribute('aria-controls');

      expect(controls).toBeTruthy();
      expect(document.getElementById(controls as string)).not.toBeNull();
    });

    it('names each panel from its own pill, with a real id', () => {
      render(<QuickAddBox {...noHook()} panel="priority" />);

      for (const pill of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-haspopup') === 'true')) {
        const controls = pill.getAttribute('aria-controls');

        expect(controls).toBeTruthy();
        expect(controls).not.toContain('undefined');
      }

      const open = screen
        .getAllByRole('button')
        .find((b) => b.getAttribute('aria-expanded') === 'true') as HTMLElement;

      expect(document.getElementById(open.getAttribute('aria-controls') as string)).not.toBeNull();
    });
  });
});
