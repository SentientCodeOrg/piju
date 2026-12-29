/**
 * The agenda's quick-create popover — what a press on an empty slot opens
 * beside the slot, replacing the inline minute composer. A task/block switch,
 * the time row with a clickable duration, the name, a description (task mode
 * only) and the footer.
 *
 * ⚠️ THE `+` MENU IS THE QUICK-ADD MODAL'S, NOT A SECOND ONE (`props.fields`). Its
 * entries, words, panels and payload keys are the modal's: `MORE_ACTIONS`
 * (`QuickAddBox.tsx`) minus Description — this card already draws that field —
 * with Priority kept, opening the chip's own list. Section and Label reuse the
 * modal's `SectionPanel`/`LabelPanel`, and Assignee is the same rows over the
 * people (the modal's is the `@` sigil menu). A chosen field is a chip that
 * reopens its list. Task mode only: in block mode the `+` and every chip are
 * dimmed and dead, and the host never sends them.
 *
 * ⚠️ PROPS AND CALLBACKS ONLY. State lives in `useMineAgendaCompose.ts`; where
 * the box sits and how it escapes the scroller is Tier B's
 * (`web/app/mine/QuickCreateAnchor.tsx`). This file draws one card at `width:
 * 380` and calls no translator: every sentence rides in on
 * `QuickCreateVocabulary`.
 *
 * ⚠️ THE NAME IS AN UNCONTROLLED `TextInput`, `key` on `focusToken` to
 * remount-and-refocus. On the web Enter is its own `onKeyDown`, default prevented
 * — `onSubmitEditing` would have react-native-web blur a single-line field and
 * leave the caret on `<body>`. A native TextInput never calls `onKeyDown`, so
 * `onSubmitEditing` is the native path; RNW skips it for a prevented keydown, so
 * one press submits once. Escape and Cmd/Ctrl+Enter are ONE `keydown`
 * listener on the card in the CAPTURE phase, so no control inside (a `+`, a
 * list row) can keep the chord from it; typed through a local handle, never a
 * DOM type by name.
 *
 * ⚠️ THREE GUARDS AGAINST LOSING THE CARET. `mousedown` on anything but a text
 * field is refused at the card; every focusable child reports focus/blur, so a
 * blur onto another child is not leaving; and a list closing hands the caret
 * back to the name, because the control that held it has just unmounted.
 *
 * ⚠️ WHAT CLOSES IT. Escape, Cancel, or leaving it — a blur, an empty Enter —
 * with NOTHING in it. A card with a name, a description, a chosen field or a
 * chosen length stays; only Escape and Cancel close that one.
 *
 * ⚠️ IT STAYS OPEN AFTER A CREATE. `notice` is the host's word for what just
 * happened: a strip at the top (a live region) says what was added and when,
 * with a running count, until the next name is typed; the time row lights up
 * as it walks on. A refusal is the same strip in the danger colour.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from '@piju/ui';
import { LabelPanel } from '@piju/ui/components/app/quickAdd/panels/LabelPanel';
import { SectionPanel } from '@piju/ui/components/app/quickAdd/panels/SectionPanel';
import type { Label, Person, Section } from '@piju/ui/components/app/quickAdd/quickAddSpec';

import { useTokens } from '../../tokens';
import { DURATION_PRESETS, durationLabel, offerFace, parseDuration } from './agendaCalc';
import { isMineComposerSubmittable as isSubmittable } from './MineComposerRow';

export interface QuickCreateVocabulary {
  /** `app.new_task` — the task button, and the name's placeholder in that mode. */
  newTask: string;
  /** `app.time_block` */
  timeBlock: string;
  /** `app.time_block_new` — the name's placeholder in block mode. */
  timeBlockNew: string;
  /** `app.compose_mode` — the switch's accessible name. */
  composeMode: string;
  durationUnitHour: string;
  durationUnitMinute: string;
  /** `app.quick_duration` */
  duration: string;
  /** `app.quick_duration_custom` */
  durationCustom: string;
  /** `app.quick_description_placeholder` */
  descriptionPlaceholder: string;
  /** `app.add_task` */
  addTask: string;
  /** `app.add_block` */
  addBlock: string;
  /** `app.quick_cancel` */
  cancel: string;
  /** `app.priority` */
  priority: string;
  /** `app.quick_priority_none` */
  priorityNone: string;
  priorityUrgent: string;
  priorityHigh: string;
  priorityMedium: string;
  priorityLow: string;
  /** `app.space` */
  space: string;
  /** `app.quick_hint`, with the chord already in it. */
  hint: string;
  /** `app.quick_task_added`, with `:title` in it. */
  taskAdded: string;
  /** `app.quick_block_added` */
  blockAdded: string;
  /** `app.quick_added_count`, with `:count` in it. */
  addedCount: string;
  /** `app.quick_block_ignores` — under the fields a block does not take. */
  blockIgnores: string;
}

/** What the last create said: a task or block taken (`text` its title), or a refusal (`text` its words). */
export interface QuickCreateNotice {
  kind: 'task' | 'block' | 'error';
  text: string;
  /** Minutes into the day of a timed create; absent for a date-only one. */
  start?: number;
  /** How many this card has created so far. */
  count: number;
}

type QuickCreateProps = QuickCreatePopoverProps;

type NodeEvent = { key?: string; isComposing?: boolean; metaKey?: boolean; ctrlKey?: boolean; target?: { tagName?: string }; preventDefault?: () => void; stopPropagation?: () => void };

type NodeHandle = {
  addEventListener?: (type: string, handler: (event: NodeEvent) => void, capture?: boolean) => void;
  removeEventListener?: (type: string, handler: (event: NodeEvent) => void, capture?: boolean) => void;
};

type KeyEvent = { key?: string; shiftKey?: boolean; nativeEvent?: { isComposing?: boolean }; preventDefault: () => void };

/** A place the new task may land. The host lists its default FIRST. */
export interface QuickCreateSpace {
  id: string;
  name: string;
  /** Named only for a reader in more than one workspace. */
  workspace?: string | null;
}

/** The four ranks a task may carry, most urgent first — `TaskRequest`'s own `priority` values. */
const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;

/** The rules the modal's repeat list offers, in its order — `quickAddState`'s `REPEATS`. */
export const QUICK_REPEAT_KINDS = ['daily', 'weekly', 'monthly', 'yearly', 'weekdays'] as const;

/** The words of the `+` menu and what it adds — the quick-add modal's own labels. */
export interface QuickCreateFieldWords {
  /** `js.quick_add_more_options` — the `+` button's accessible name. */
  more: string;
  /** `js.quick_add_attachment` */
  attachment: string;
  /** `js.section` */
  section: string;
  /** `js.repeat` */
  repeat: string;
  /** `js.add_label_short` */
  addLabel: string;
  /** `js.assignee` */
  assignee: string;
  /** `js.quick_add_no_sections` */
  noSections: string;
  /** `js.quick_add_no_labels` */
  noLabels: string;
  /** `js.quick_add_section_done` */
  sectionDone: string;
  /** `js.quick_add_remove`, with `:name` in it. */
  removeFile: string;
  repeatDaily: string;
  repeatWeekly: string;
  repeatMonthly: string;
  repeatYearly: string;
  repeatWeekdays: string;
  repeatNone: string;
}

/** What one chosen field says — the host merges a patch into its draft. */
export interface QuickCreateFieldsPatch {
  sectionId?: string | null;
  labelIds?: string[];
  assigneeId?: string | null;
  /** One of {@link QUICK_REPEAT_KINDS}, or `null` for none. */
  repeat?: string | null;
}

/**
 * The `+` menu's fields. Absent: the popover draws no `+` and keeps only its
 * name, description, priority, space and duration.
 */
export interface QuickCreateFields {
  words: QuickCreateFieldWords;
  /**
   * The chosen space's sections, labels and people (the modal's `GET
   * /{space}/quick-add`). `null` when no space can be named — Section, Label and
   * Assignee are then not offered; `known` is false while the answer is in flight.
   */
  choices: { sections: readonly Section[]; labels: readonly Label[]; people: readonly Person[]; known: boolean } | null;
  sectionId: string | null;
  labelIds: readonly string[];
  assigneeId: string | null;
  repeat: string | null;
  /** Files held for after the create — names only, the host keeps the bytes. */
  files: readonly { key: string; name: string }[];
  /** Offline: the entry is drawn and dead, as an upload has nowhere to go. */
  attachDisabled?: boolean;
  onChange: (patch: QuickCreateFieldsPatch) => void;
  /** The `+` was opened: a host that reads `choices` over a network reads them now, not when the card opens. */
  onOpenMenu?: () => void;
  onRemoveFile?: (key: string) => void;
  /** Absent: the host cannot take a file, so there is no Attachment entry. */
  onOpenFilePicker?: () => void;
  /** The host's real file input — DOM, so Tier B's. */
  filePicker?: React.ReactNode;
}

type OpenList = 'duration' | 'priority' | 'space' | 'more' | 'section' | 'labels' | 'assignee' | 'repeat' | null;

export interface QuickCreatePopoverProps {
  /**
   * Minutes into the day. Both this and `minutes` absent is the TIMELESS shape
   * (a month or week cell): the row reads the day alone and draws no duration.
   */
  start?: number;
  minutes?: number;
  /** `Mon 29 Sep` — resolved by the host, which knows the locale. */
  dayLabel: string;
  timeFormat?: '24h' | '12h';
  title: string;
  description: string;
  busy: boolean;
  focusToken: number;
  mode: 'task' | 'block';
  /** One of `urgent`, `high`, `medium`, `low`; `null` is none. */
  priority: string | null;
  /**
   * Where the task may land, or `null` when the page fixes the space (the chip
   * is then not drawn at all). The host says which — never guessed from a URL.
   */
  spaces: readonly QuickCreateSpace[] | null;
  /** The chosen space's id; `null` is the host's default. */
  spaceId: string | null;
  /** The `+` menu and the fields it adds (task mode only). Absent: none. */
  fields?: QuickCreateFields;
  showModeToggle: boolean;
  /** `app.tasks` — the name field's accessible name. */
  accessibilityLabel: string;
  vocabulary: QuickCreateVocabulary;
  /** A Tier A component knows what an icon is on no platform. */
  icon: (glyph: string) => React.ReactNode;
  onChangeTitle: (next: string) => void;
  onChangeDescription: (next: string) => void;
  onChangeMinutes?: (next: number) => void;
  onChangePriority: (next: string | null) => void;
  onChangeSpace: (next: string) => void;
  onChangeMode: (next: 'task' | 'block') => void;
  /** Enter or the primary button, with a trimmed submittable title. */
  onSubmit: (title: string) => void;
  onClose: () => void;
  /** The last create's outcome; `null`/absent before the first. */
  notice?: QuickCreateNotice | null;
  /** The window's room: taller than this, the body scrolls and the footer stays. */
  maxHeight?: number;
  testID?: string;
}

export function QuickCreatePopover(props: QuickCreatePopoverProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const block = props.mode === 'block';

  const typedRef = useRef(props.title);
  // The name as typed — the host mirrors it, but the button's state must not wait on the host.
  const [typed, setTyped] = useState(props.title);
  const describedRef = useRef(props.description);
  // A length, space or rank chosen by hand: the card holds something even with no name.
  const touchedRef = useRef(false);
  const rootRef = useRef<NodeHandle | null>(null);
  const nameRef = useRef<{ focus?: () => void } | null>(null);
  const [open, setOpen] = useState<OpenList>(null);
  // A space/priority list is drawn in task mode only, so only there can it be the innermost thing open.
  const listOpen = open === 'duration' || (open !== null && !block);
  const toggle = (which: Exclude<OpenList, null>): void => setOpen((was) => (was === which ? null : which));
  // Uncontrolled like the name (`@piju/ui`'s TextInput takes no `value`); the list unmounting clears it.
  const customRef = useRef('');
  const [invalid, setInvalid] = useState(false);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    typedRef.current = props.title;
    describedRef.current = props.description;
    setTyped(props.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.title, props.focusToken]);

  // A remount (a create, a move, a mode press) starts with no list open.
  const tokenRef = useRef(props.focusToken);

  useEffect(() => {
    if (tokenRef.current === props.focusToken) return;

    tokenRef.current = props.focusToken;
    setOpen(null);
  }, [props.focusToken]);

  // ⚠️ THE CARET GOES BACK TO THE NAME WHENEVER A LIST CLOSES. The row or the custom field that held it has
  // just unmounted, and focus on `<body>` is outside the card: Escape and the chord reach nothing (WebKit),
  // or the blur check reads an empty card as left and drops it (Chrome). A layout effect, so the focus lands
  // before the blur check's timer reads where it went.
  const wasOpen = useRef<OpenList>(null);

  useLayoutEffect(() => {
    if (wasOpen.current !== null && wasOpen.current !== open) nameRef.current?.focus?.();

    wasOpen.current = open;
  }, [open]);

  // A create taken: its lists close, the chosen length stays for the next, and the time row lights up once.
  const added = props.notice != null && props.notice.kind !== 'error' ? props.notice.count : null;
  const addedRef = useRef(added);

  useEffect(() => {
    if (added === null || added === addedRef.current) return undefined;

    addedRef.current = added;
    touchedRef.current = false;
    customRef.current = '';
    setInvalid(false);
    setOpen(null);
    setFlashing(true);

    const timer = setTimeout(() => setFlashing(false), 900);

    return () => {
      clearTimeout(timer);
      setFlashing(false);
    };
  }, [added]);

  // The listener is bound once; it reads the latest props and list state here.
  const live = useRef({ props, listOpen });

  live.current = { props, listOpen };

  /** Anything worth keeping in the card: a name, a description, a chosen field, a length picked by hand. */
  function holds(): boolean {
    const now = live.current.props;
    const chosen = now.fields;

    return (
      typedRef.current.trim() !== '' ||
      describedRef.current.trim() !== '' ||
      touchedRef.current ||
      now.priority !== null ||
      (chosen !== undefined && (chosen.sectionId !== null || chosen.labelIds.length > 0 || chosen.assigneeId !== null || chosen.repeat !== null || chosen.files.length > 0))
    );
  }

  /** An assignee is chosen but the space's people have not (yet) answered: the create would name a stranger. */
  function waitingForPeople(now: QuickCreateProps = live.current.props): boolean {
    const chosen = now.fields;

    return now.mode !== 'block' && chosen !== undefined && chosen.assigneeId !== null && chosen.choices != null && !chosen.choices.known;
  }

  function submitTyped(): boolean {
    const title = typedRef.current.trim();

    if (!isSubmittable(title) || waitingForPeople()) return false;

    live.current.props.onSubmit(title);

    return true;
  }

  /** Enter in the name: submit, or close a card with nothing in it. */
  function enter(): void {
    if (!submitTyped() && !holds()) props.onClose();
  }

  const insideRef = useRef(false);
  const mountedRef = useRef(true);
  // The system file dialog takes focus off the card: that is not leaving it. `armed` at the press, `away`
  // once the dialog has taken focus, cleared when focus comes back.
  const pickingRef = useRef<false | 'armed' | 'away'>(false);
  const leaveRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    []
  );

  const guard = {
    onFocus: (): void => {
      insideRef.current = true;

      if (pickingRef.current === 'away') pickingRef.current = false;
    },
    onBlur: (): void => {
      insideRef.current = false;

      // One check per leave: a control's own blur and the card's `focusout` are the same event.
      clearTimeout(leaveRef.current);
      leaveRef.current = setTimeout(() => {
        if (!mountedRef.current || insideRef.current) return;

        if (pickingRef.current !== false) {
          pickingRef.current = 'away';

          return;
        }

        if (!holds()) live.current.props.onClose();
      }, 0);
    },
  };

  useEffect(() => {
    const node = rootRef.current;

    if (node === null) return undefined;

    function onKeyDown(event: NodeEvent): void {
      // An IME's Escape cancels the composition, not the card.
      if (event.isComposing === true) return;

      if (event.key === 'Escape') {
        event.preventDefault?.();
        event.stopPropagation?.();

        if (live.current.listOpen) setOpen(null);
        else live.current.props.onClose();

        return;
      }

      if (event.key === 'Enter' && (event.metaKey === true || event.ctrlKey === true)) {
        event.preventDefault?.();
        // Not on to the control's own Enter handler: that would file a second time, or press the control.
        event.stopPropagation?.();
        submitTyped();
      }
    }

    // A press on anything but a text field must not move focus off the name.
    function refuseFocusMove(event: NodeEvent): void {
      const tag = event.target?.tagName;

      if (tag !== 'INPUT' && tag !== 'TEXTAREA') event.preventDefault?.();
    }

    // The menu's and the pickers' own rows are `@piju/ui` panels that take no `guard`: focus moving into
    // any of them is still inside the card. `focusin`/`focusout` bubble from every descendant.
    const enter = (): void => guard.onFocus();
    const leave = (): void => guard.onBlur();

    // CAPTURE: a pressable inside handles its own Enter; the card must see the chord before it does.
    node.addEventListener?.('keydown', onKeyDown, true);
    node.addEventListener?.('mousedown', refuseFocusMove);
    node.addEventListener?.('focusin', enter);
    node.addEventListener?.('focusout', leave);

    return () => {
      node.removeEventListener?.('keydown', onKeyDown, true);
      node.removeEventListener?.('mousedown', refuseFocusMove);
      node.removeEventListener?.('focusin', enter);
      node.removeEventListener?.('focusout', leave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyCustom(): void {
    const parsed = parseDuration(customRef.current);

    if (parsed === null) {
      setInvalid(true);

      return;
    }

    touchedRef.current = true;
    props.onChangeMinutes?.(parsed);
    customRef.current = '';
    setInvalid(false);
    setOpen(null);
  }

  /** Enter without Shift, and not mid-composition (an IME's Enter picks a character). */
  const isEnter = (event: KeyEvent): boolean => event.key === 'Enter' && event.shiftKey !== true && event.nativeEvent?.isComposing !== true;

  const units = { hour: props.vocabulary.durationUnitHour, minute: props.vocabulary.durationUnitMinute };
  const timed = props.start !== undefined && props.minutes !== undefined;
  const minutes = props.minutes ?? 0;
  const range = timed ? offerFace(props.start ?? 0, minutes, true, props.timeFormat ?? '24h').replace('–', ' – ') : '';
  const chosenSpace = props.spaces?.find((one) => one.id === props.spaceId) ?? props.spaces?.[0] ?? null;
  const priorityLabels: Record<string, string> = {
    urgent: props.vocabulary.priorityUrgent,
    high: props.vocabulary.priorityHigh,
    medium: props.vocabulary.priorityMedium,
    low: props.vocabulary.priorityLow,
  };
  const placeholder = block ? props.vocabulary.timeBlockNew : props.vocabulary.newTask;

  const text = { fontFamily: tokens['font-sans'], fontSize: 12.8, lineHeight: 19.2 } as const;

  const styles = StyleSheet.create({
    card: {
      width: 380,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      shadowColor: tokens['accent-tint'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 1,
      shadowRadius: 24,
    },
    // The body scrolls inside a card the window cannot hold; the footer stays under it.
    body: { flexGrow: 0, flexShrink: 1 },
    bodyContent: { gap: 10, paddingBottom: 10 },
    notice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 8, backgroundColor: tokens['forest-tint'] },
    noticeError: { backgroundColor: tokens['brick-tint'] },
    // Visually hidden, still in the tree: the live region has to exist before it speaks.
    noticeIdle: { position: 'absolute', width: 1, height: 1, padding: 0, overflow: 'hidden', opacity: 0 },
    noticeText: { ...text, flexGrow: 1, flexShrink: 1, fontSize: 12, lineHeight: 18, fontWeight: '600', color: tokens['forest-ink'] },
    noticeTextError: { color: tokens['brick-ink'] },
    count: { ...text, fontSize: 11, lineHeight: 16.5, fontWeight: '700', paddingHorizontal: 6, borderRadius: 999, color: tokens['forest-ink'], backgroundColor: tokens.surface },
    blockNote: { ...text, fontSize: 11, lineHeight: 16.5, color: tokens.faint },
    modes: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 9, backgroundColor: tokens['surface-2'] },
    mode: { flexGrow: 1, flexBasis: 0, alignItems: 'center', paddingVertical: 4, borderRadius: 7, borderWidth: 1, borderColor: 'transparent' },
    modeOn: { borderColor: tokens.accent, backgroundColor: tokens['accent-tint'] },
    modeLabel: { ...text, fontSize: 12, lineHeight: 18, fontWeight: '600', color: tokens['ink-soft'] },
    modeLabelOn: { color: tokens['accent-deep'] },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: -4, paddingHorizontal: 4, borderRadius: 6 },
    timeRowLit: { backgroundColor: tokens['accent-tint'] },
    clock: { ...text, flexGrow: 1, flexShrink: 1, fontSize: 12, lineHeight: 18, fontWeight: '600', color: tokens['ink-soft'] },
    icon: { ...text, fontSize: 12, lineHeight: 18, color: tokens.faint },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: 8, borderRadius: 999, borderWidth: 1, borderColor: tokens.line, backgroundColor: tokens['surface-2'] },
    chipOn: { borderColor: tokens.accent, backgroundColor: tokens['accent-tint'] },
    chipLabel: { ...text, fontSize: 12, lineHeight: 18, fontWeight: '700', color: tokens['ink-soft'] },
    chipLabelOn: { color: tokens['accent-deep'] },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chipOff: { opacity: 0.4 },
    plus: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: tokens.line, backgroundColor: tokens['surface-2'] },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 8 },
    fileName: { maxWidth: 120 },
    spaceList: { maxHeight: 150 },
    list: { gap: 6, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: tokens.line, backgroundColor: tokens['surface-2'] },
    presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    preset: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: tokens.line, backgroundColor: tokens.surface },
    customField: { ...text, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: tokens.line, backgroundColor: tokens.surface },
    customInvalid: { borderColor: tokens.brick, backgroundColor: tokens['brick-tint'] },
    name: { ...text, fontSize: 14, lineHeight: 21, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: tokens['line-strong'] },
    description: { ...text, minHeight: 68, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: tokens.line },
    descriptionOff: { opacity: 0.4 },
    footer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 2 },
    hint: { ...text, flexGrow: 1, flexShrink: 1, fontSize: 11, lineHeight: 16.5, color: tokens.faint },
    cancel: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8 },
    cancelLabel: { ...text, fontSize: 12, lineHeight: 18, fontWeight: '600', color: tokens['ink-soft'] },
    add: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 8, backgroundColor: tokens.accent },
    addOff: { opacity: 0.5 },
    addLabel: { ...text, fontSize: 12, lineHeight: 18, fontWeight: '700', color: tokens['on-accent'] },
  });

  const modeButton = (which: 'task' | 'block', label: string): React.ReactElement => (
    <Pressable
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ checked: props.mode === which }}
      aria-pressed={props.mode === which}
      onPress={() => props.onChangeMode(which)}
      {...guard}
      dataSet={{ composeMode: which }}
      style={[styles.mode, props.mode === which && styles.modeOn]}
      testID={part(`mode-${which}`)}
    >
      <Text style={[styles.modeLabel, props.mode === which && styles.modeLabelOn]}>{label}</Text>
    </Pressable>
  );

  const canAdd = isSubmittable(typed.trim()) && !props.busy && !waitingForPeople(props);

  const fields = props.fields;
  const words = fields?.words;
  const choices = fields?.choices ?? null;
  const patch = (next: QuickCreateFieldsPatch): void => {
    touchedRef.current = true;
    fields?.onChange(next);
  };
  const repeatWords: Record<string, string> = words === undefined ? {} : {
    daily: words.repeatDaily,
    weekly: words.repeatWeekly,
    monthly: words.repeatMonthly,
    yearly: words.repeatYearly,
    weekdays: words.repeatWeekdays,
  };
  const chosenSection = choices?.sections.find((one) => String(one.id) === fields?.sectionId) ?? null;
  const chosenLabels = choices === null ? [] : choices.labels.filter((one) => fields?.labelIds.includes(String(one.id)));
  const chosenPerson = choices?.people.find((one) => String(one.id) === fields?.assigneeId) ?? null;

  // The modal's `MORE_ACTIONS`, minus Description (the card already draws that field) — Priority stays, opening the chip's own list.
  const menu: Array<{ name: string; glyph: string; label: string; disabled?: boolean; run: () => void }> = [];

  if (fields !== undefined && words !== undefined) {
    if (fields.onOpenFilePicker !== undefined) {
      menu.push({
        name: 'attachment',
        glyph: 'fas fa-paperclip',
        label: words.attachment,
        disabled: fields.attachDisabled === true,
        run: () => {
          pickingRef.current = 'armed';
          fields.onOpenFilePicker?.();
          setOpen(null);
        },
      });
    }

    menu.push({ name: 'priority', glyph: 'fas fa-flag', label: props.vocabulary.priority, run: () => setOpen('priority') });
    if (choices !== null) menu.push({ name: 'section', glyph: 'fas fa-layer-group', label: words.section, run: () => setOpen('section') });
    menu.push({ name: 'repeat', glyph: 'fas fa-repeat', label: words.repeat, run: () => setOpen('repeat') });
    if (choices !== null) menu.push({ name: 'label', glyph: 'fas fa-tag', label: words.addLabel, run: () => setOpen('labels') });
    if (choices !== null && choices.people.length > 0) menu.push({ name: 'assignee', glyph: 'fas fa-user', label: words.assignee, run: () => setOpen('assignee') });
  }

  // A create's word stays until the next name is typed; a refusal stays until the next attempt answers.
  const shown = props.notice ?? null;
  const notice = shown !== null && (shown.kind === 'error' || typed.trim() === '') ? shown : null;
  const at = notice?.start === undefined ? '' : ` · ${offerFace(notice.start, 0, false, props.timeFormat ?? '24h')}`;
  const noticeText =
    notice === null ? '' : notice.kind === 'error' ? notice.text : `✓ ${notice.kind === 'block' ? props.vocabulary.blockAdded : props.vocabulary.taskAdded.replace(':title', notice.text)}${at}`;
  // What a task would take and a block does not — kept in the draft for a press back on Task.
  const keptForTask =
    props.description.trim() !== '' ||
    props.priority !== null ||
    (fields !== undefined && (fields.sectionId !== null || fields.labelIds.length > 0 || fields.assigneeId !== null || fields.repeat !== null || fields.files.length > 0));

  const fieldChip = (which: Exclude<OpenList, null>, key: string, label: string, aria: string): React.ReactElement => (
    <Pressable
      key={key}
      role="button"
      accessibilityLabel={aria}
      accessibilityState={{ expanded: open === which, disabled: block }}
      aria-expanded={open === which}
      disabled={block}
      onPress={() => toggle(which)}
      {...guard}
      style={[styles.chip, open === which && styles.chipOn, block && styles.chipOff]}
      testID={part(key)}
    >
      <Text style={[styles.chipLabel, open === which && styles.chipLabelOn]}>{label}</Text>
      <Text style={[styles.chipLabel, open === which && styles.chipLabelOn]}>▾</Text>
    </Pressable>
  );

  return (
    <View
      ref={(node) => {
        rootRef.current = node as unknown as NodeHandle | null;
      }}
      style={[styles.card, props.maxHeight !== undefined && { maxHeight: props.maxHeight }]}
      dataSet={{ mineAgendaCompose: '' }}
      testID={props.testID}
    >
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} testID={part('body')}>
      <View style={[styles.notice, notice === null ? styles.noticeIdle : notice.kind === 'error' && styles.noticeError]} testID={part('notice')}>
        {/* The count is INSIDE the live text: a second identical create changes only the count, and must still be announced. */}
        <Text role="status" aria-live="polite" style={[styles.noticeText, notice?.kind === 'error' && styles.noticeTextError]}>
          {noticeText}
          {notice !== null && notice.kind !== 'error' && notice.count > 1 && (
            <>
              {' '}
              <Text style={styles.count} testID={part('notice-count')}>
                {props.vocabulary.addedCount.replace(':count', String(notice.count))}
              </Text>
            </>
          )}
        </Text>
      </View>

      {props.showModeToggle && (
        <View role="group" accessibilityLabel={props.vocabulary.composeMode} style={styles.modes} testID={part('modes')}>
          {modeButton('task', props.vocabulary.newTask)}
          {modeButton('block', props.vocabulary.timeBlock)}
        </View>
      )}

      <View style={[styles.timeRow, flashing && styles.timeRowLit]} testID={part('time-row')}>
        <Text style={styles.icon}>{props.icon('far fa-clock')}</Text>
        <Text style={styles.clock} testID={part('clock')}>
          {timed ? `${props.dayLabel} · ${range}` : props.dayLabel}
        </Text>
        {timed && <Pressable
          role="button"
          accessibilityLabel={`${props.vocabulary.duration}: ${durationLabel(minutes, units)}`}
          accessibilityState={{ expanded: open === 'duration' }}
          aria-expanded={open === 'duration'}
          onPress={() => toggle('duration')}
          {...guard}
          style={[styles.chip, open === 'duration' && styles.chipOn]}
          testID={part('duration')}
        >
          <Text style={[styles.chipLabel, open === 'duration' && styles.chipLabelOn]}>{durationLabel(minutes, units)}</Text>
          <Text style={[styles.chipLabel, open === 'duration' && styles.chipLabelOn]}>▾</Text>
        </Pressable>}
      </View>

      {timed && open === 'duration' && (
        <View style={styles.list} testID={part('durations')}>
          <View style={styles.presets}>
            {DURATION_PRESETS.map((preset) => (
              <Pressable
                key={preset}
                role="button"
                accessibilityLabel={durationLabel(preset, units)}
                aria-pressed={preset === minutes}
                onPress={() => {
                  touchedRef.current = true;
                  props.onChangeMinutes?.(preset);
                  setOpen(null);
                }}
                {...guard}
                style={[styles.preset, preset === minutes && styles.chipOn]}
                testID={part(`duration-${preset}`)}
              >
                <Text style={[styles.chipLabel, preset === minutes && styles.chipLabelOn]}>{durationLabel(preset, units)}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            onChangeText={(next) => {
              customRef.current = next;
              setInvalid(false);
            }}
            onKeyDown={(event) => {
              if (!isEnter(event)) return;

              // Default prevented: react-native-web would blur the field after a submit, and a refused entry
              // would leave the caret nowhere.
              event.preventDefault();
              applyCustom();
            }}
            // The native path: a native TextInput never calls `onKeyDown`. On react-native-web the default-prevented
            // keydown above already answered, and RNW skips `onSubmitEditing` for a prevented event — one submit.
            onSubmitEditing={applyCustom}
            {...guard}
            maxLength={8}
            placeholder={props.vocabulary.durationCustom}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={props.vocabulary.duration}
            aria-invalid={invalid}
            style={[styles.customField, invalid && styles.customInvalid]}
            testID={part('duration-custom')}
          />
        </View>
      )}

      <TextInput
        key={`quick-create:${props.focusToken}`}
        ref={(node) => {
          nameRef.current = node as unknown as { focus?: () => void } | null;
        }}
        defaultValue={props.title}
        onChangeText={(next) => {
          typedRef.current = next;
          setTyped(next);
          props.onChangeTitle(next);
        }}
        onKeyDown={(event) => {
          if (!isEnter(event)) return;

          event.preventDefault();
          enter();
        }}
        onSubmitEditing={enter}
        {...guard}
        editable={!props.busy}
        autoFocus
        maxLength={255}
        placeholder={placeholder}
        placeholderTextColor={tokens.faint}
        accessibilityLabel={props.accessibilityLabel}
        style={styles.name}
        testID={part('field')}
      />

      <TextInput
        key={`quick-create-description:${props.focusToken}`}
        defaultValue={props.description}
        onChangeText={(next) => {
          describedRef.current = next;
          props.onChangeDescription(next);
        }}
        {...guard}
        multiline
        numberOfLines={3}
        editable={!block && !props.busy}
        placeholder={props.vocabulary.descriptionPlaceholder}
        placeholderTextColor={tokens.faint}
        accessibilityLabel={props.vocabulary.descriptionPlaceholder}
        style={[styles.description, block && styles.descriptionOff]}
        testID={part('description')}
      />

      <View style={styles.chips}>
          {menu.length > 0 && words !== undefined && (
            <Pressable
              role="button"
              accessibilityLabel={words.more}
              accessibilityState={{ expanded: open === 'more', disabled: block }}
              aria-expanded={open === 'more'}
              disabled={block}
              onPress={() => {
                if (open !== 'more') fields?.onOpenMenu?.();
                toggle('more');
              }}
              {...guard}
              style={[styles.plus, open === 'more' && styles.chipOn, block && styles.chipOff]}
              testID={part('more')}
            >
              <Text style={[styles.chipLabel, open === 'more' && styles.chipLabelOn]}>{props.icon('fas fa-plus')}</Text>
            </Pressable>
          )}
          {chosenSpace !== null && props.spaces !== null && (
            <Pressable
              role="button"
              accessibilityLabel={`${props.vocabulary.space}: ${chosenSpace.name}`}
              accessibilityState={{ expanded: open === 'space', disabled: block }}
              aria-expanded={open === 'space'}
              disabled={block}
              onPress={() => toggle('space')}
              {...guard}
              style={[styles.chip, open === 'space' && styles.chipOn, block && styles.chipOff]}
              testID={part('space')}
            >
              <Text style={[styles.chipLabel, open === 'space' && styles.chipLabelOn]}>{chosenSpace.name}</Text>
              <Text style={[styles.chipLabel, open === 'space' && styles.chipLabelOn]}>▾</Text>
            </Pressable>
          )}
          <Pressable
            role="button"
            accessibilityLabel={`${props.vocabulary.priority}: ${props.priority === null ? props.vocabulary.priorityNone : priorityLabels[props.priority] ?? props.priority}`}
            accessibilityState={{ expanded: open === 'priority', disabled: block }}
            aria-expanded={open === 'priority'}
            disabled={block}
            onPress={() => toggle('priority')}
            {...guard}
            style={[styles.chip, open === 'priority' && styles.chipOn, block && styles.chipOff]}
            testID={part('priority')}
          >
            <Text style={[styles.chipLabel, open === 'priority' && styles.chipLabelOn]}>
              {props.priority === null ? props.vocabulary.priority : priorityLabels[props.priority] ?? props.priority}
            </Text>
            <Text style={[styles.chipLabel, open === 'priority' && styles.chipLabelOn]}>▾</Text>
          </Pressable>
          {words !== undefined && chosenSection !== null && fieldChip('section', 'section-chip', chosenSection.name, `${words.section}: ${chosenSection.name}`)}
          {words !== undefined && fields?.repeat != null && fieldChip('repeat', 'repeat-chip', repeatWords[fields.repeat] ?? fields.repeat, `${words.repeat}: ${repeatWords[fields.repeat] ?? fields.repeat}`)}
          {words !== undefined && chosenLabels.map((one) => fieldChip('labels', `label-chip-${one.id}`, one.name, `${words.addLabel}: ${one.name}`))}
          {words !== undefined && chosenPerson !== null && fieldChip('assignee', 'assignee-chip', chosenPerson.name, `${words.assignee}: ${chosenPerson.name}`)}
          {/* An assignee whose space has not named its people (loading, or the read failed): Add waits, and this is the way out. */}
          {words !== undefined && chosenPerson === null && waitingForPeople(props) && (
            <Pressable
              role="button"
              accessibilityLabel={`${words.assignee} ✕`}
              onPress={() => patch({ assigneeId: null })}
              {...guard}
              style={styles.chip}
              testID={part('assignee-pending')}
            >
              <Text style={styles.chipLabel}>{`${words.assignee} …`}</Text>
              <Text style={styles.chipLabel}>✕</Text>
            </Pressable>
          )}
          {words !== undefined && fields?.files.map((file) => (
            <View key={file.key} style={[styles.chip, block && styles.chipOff]} testID={part(`file-${file.key}`)}>
              <Text style={styles.chipLabel}>{props.icon('fas fa-paperclip')}</Text>
              <Text numberOfLines={1} style={[styles.chipLabel, styles.fileName]}>{file.name}</Text>
              <Pressable
                role="button"
                accessibilityLabel={words.removeFile.replace(':name', file.name)}
                disabled={block}
                onPress={() => fields?.onRemoveFile?.(file.key)}
                {...guard}
                testID={part(`file-remove-${file.key}`)}
              >
                <Text style={styles.chipLabel}>✕</Text>
              </Pressable>
            </View>
          ))}
        </View>

      {open === 'space' && props.spaces !== null && !block && (
        <ScrollView style={[styles.list, styles.spaceList]} testID={part('spaces')}>
          {props.spaces.map((one) => (
            <Pressable
              key={one.id}
              role="button"
              aria-pressed={one.id === chosenSpace?.id}
              onPress={() => {
                touchedRef.current = true;
                props.onChangeSpace(one.id);
                setOpen(null);
              }}
              {...guard}
              style={[styles.preset, one.id === chosenSpace?.id && styles.chipOn]}
              testID={part(`space-${one.id}`)}
            >
              <Text style={[styles.chipLabel, one.id === chosenSpace?.id && styles.chipLabelOn]}>
                {one.workspace ? `${one.workspace} · ${one.name}` : one.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {open === 'priority' && !block && (
        <View style={styles.list} testID={part('priorities')}>
          <View style={styles.presets}>
            {[null, ...PRIORITIES].map((rank) => (
              <Pressable
                key={rank ?? 'none'}
                role="button"
                aria-pressed={rank === props.priority}
                onPress={() => {
                  touchedRef.current = true;
                  props.onChangePriority(rank);
                  setOpen(null);
                }}
                {...guard}
                style={[styles.preset, rank === props.priority && styles.chipOn]}
                testID={part(`priority-${rank ?? 'none'}`)}
              >
                <Text style={[styles.chipLabel, rank === props.priority && styles.chipLabelOn]}>
                  {rank === null ? props.vocabulary.priorityNone : priorityLabels[rank]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {open === 'more' && !block && menu.length > 0 && (
        <View style={styles.list} testID={part('more-menu')}>
          {menu.map((item) => (
            <Pressable
              key={item.name}
              role="button"
              accessibilityState={{ disabled: item.disabled === true }}
              disabled={item.disabled === true}
              onPress={item.run}
              {...guard}
              style={[styles.menuRow, item.disabled === true && styles.chipOff]}
              testID={part(`more-${item.name}`)}
            >
              <Text style={styles.icon}>{props.icon(item.glyph)}</Text>
              <Text style={styles.chipLabel}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {open === 'section' && !block && choices !== null && words !== undefined && (
        <ScrollView style={[styles.list, styles.spaceList]} testID={part('sections')}>
          <SectionPanel
            labels={{ noSections: words.noSections, sectionDone: words.sectionDone }}
            icon={props.icon}
            known={choices.known}
            sections={[...choices.sections]}
            chosen={chosenSection}
            onPick={(one) => {
              patch({ sectionId: String(one.id) === fields?.sectionId ? null : String(one.id) });
              setOpen(null);
            }}
            testID={part('section-panel')}
          />
        </ScrollView>
      )}

      {open === 'labels' && !block && choices !== null && words !== undefined && (
        <ScrollView style={[styles.list, styles.spaceList]} testID={part('labels')}>
          <LabelPanel
            labels={{ noLabels: words.noLabels }}
            icon={props.icon}
            known={choices.known}
            available={[...choices.labels]}
            chosen={chosenLabels}
            onToggle={(one) => {
              const id = String(one.id);
              const held = fields?.labelIds ?? [];

              patch({ labelIds: held.includes(id) ? held.filter((was) => was !== id) : [...held, id] });
            }}
            testID={part('label-panel')}
          />
        </ScrollView>
      )}

      {open === 'assignee' && !block && choices !== null && words !== undefined && (
        <ScrollView style={[styles.list, styles.spaceList]} testID={part('people')}>
          {/* The modal's `@` roster is the same rows as a section list: a name, a tick, one choice. */}
          <SectionPanel
            labels={{ noSections: '', sectionDone: '' }}
            icon={props.icon}
            known
            sections={choices.people.map((one) => ({ id: one.id, name: one.name }))}
            chosen={chosenPerson === null ? null : { id: chosenPerson.id, name: chosenPerson.name }}
            onPick={(one) => {
              patch({ assigneeId: String(one.id) === fields?.assigneeId ? null : String(one.id) });
              setOpen(null);
            }}
            testID={part('people-panel')}
          />
        </ScrollView>
      )}

      {open === 'repeat' && !block && words !== undefined && (
        <View style={styles.list} testID={part('repeats')}>
          <View style={styles.presets}>
            {[...QUICK_REPEAT_KINDS, null].map((kind) => (
              <Pressable
                key={kind ?? 'none'}
                role="button"
                aria-pressed={kind === (fields?.repeat ?? null)}
                onPress={() => {
                  patch({ repeat: kind });
                  setOpen(null);
                }}
                {...guard}
                style={[styles.preset, kind === (fields?.repeat ?? null) && styles.chipOn]}
                testID={part(`repeat-${kind ?? 'none'}`)}
              >
                <Text style={[styles.chipLabel, kind === (fields?.repeat ?? null) && styles.chipLabelOn]}>
                  {kind === null ? words.repeatNone : repeatWords[kind]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {block && keptForTask && (
        <Text style={styles.blockNote} testID={part('block-note')}>
          {props.vocabulary.blockIgnores}
        </Text>
      )}

      {fields?.filePicker}
      </ScrollView>

      <View style={styles.footer}>
        <Text style={styles.hint}>{props.vocabulary.hint}</Text>
        <Pressable role="button" onPress={props.onClose} {...guard} style={styles.cancel} testID={part('cancel')}>
          <Text style={styles.cancelLabel}>{props.vocabulary.cancel}</Text>
        </Pressable>
        <Pressable
          role="button"
          accessibilityState={{ disabled: !canAdd }}
          disabled={!canAdd}
          onPress={() => {
            submitTyped();
          }}
          {...guard}
          style={[styles.add, !canAdd && styles.addOff]}
          testID={part('submit')}
        >
          <Text style={styles.addLabel}>{block ? props.vocabulary.addBlock : props.vocabulary.addTask}</Text>
        </Pressable>
      </View>
    </View>
  );
}
