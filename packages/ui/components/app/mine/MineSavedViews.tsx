/**
 * `/mine`'s saved-views picker — the Tier A twin of
 * `resources/views/app/partials/saved-views.blade.php` (382 lines, read
 * whole) for stage 6's Batch 2
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, Batch 2). Props and
 * callbacks only, no transport: `resources/js/web/app/mine/
 * SavedViewsPicker.tsx` (the host) and `useSavedViews.ts` (the five writes)
 * are what compute everything this file draws and answer every press.
 *
 * ⚠️ EVERY ROW IS A REAL ANCHOR — §2.0a, full parity. The five stock presets
 * and every one of the reader's own rows are `Pressable href`, never
 * `onPress` on the same control (§0 rule 4: a control is a link OR a
 * button, never both — the host's own capture-phase listener,
 * `usePickerLinks`, is the only thing that turns a plain left press into a
 * visit). The one exception the partial itself carves out is the
 * unavailable row: Blade draws it as an `<a>` with no `href` at all — inert
 * by construction, not merely styled to look it — and this file matches
 * that by never setting `href` there either, which is why that one row is
 * plain text rather than a `Pressable`.
 *
 * ⚠️ THE KEYBOARD CONTRACT IS (b), DISCLOSURE-SHAPED, NOT (a) MENU-SHAPED —
 * stage6-build-plan.md §1.4, settled with the user 2026-09-12. A saved-view
 * row carries a pencil, a star, a ⟳ and a ✕ beside its own link, which
 * `role="menuitem"` cannot contain, so the trigger below carries NO
 * `aria-haspopup` and instead names the panel through `aria-controls`; the
 * panel carries no menu role at all. Every control keeps the ordinary tab
 * order default — no row here sets `tabIndex`, which is §1.4(a)'s rule
 * alone. Escape is the coordinator's, not this file's: closing on it and
 * refocusing the trigger is `useMinePickerEscape.ts`'s one document-level
 * listener (Tier B, already wired into `Toolbar.tsx`), reached through the
 * registration this file's own trigger ref makes below — nothing in this
 * file binds its own panel-wide Escape handler, which would be a second,
 * possibly disagreeing copy of the same rule.
 *
 * ⚠️ THE TRIGGER'S WORD STAYS LIT WHILE IT HOLDS A VALUE — the one control on
 * this row that keeps its word: which named arrangement the reader is in,
 * the one fact nothing else on the row states (`app.css:10113-10123`'s own
 * comment, quoted in the build plan). `data-picker-on` is Tier A's stand-in
 * for `.is-on`, which this file cannot carry, and the lead's own CSS twin
 * (`app.css`, `.tasks-toolbar .tasks-saved-menu
 * [data-picker-toggle][data-picker-on] [data-picker-label]`) is already
 * live and keyed on exactly this attribute — emitted here ONLY while
 * `props.isOn`, never unconditionally.
 *
 * ⚠️ THE 2PX RULE IS THIS FILE'S, NOT A CSS TWIN — `app.css:10078-10081`:
 * *"THE STOCK FIVE END WHERE THE READER'S OWN ROWS BEGIN, and the heavier
 * rule is the only thing saying so."* Ordinary borders are RN-expressible
 * (stage6-build-plan.md §9's own principle: "if a rule is not on the list,
 * Tier A owns it," and this one is not on it), so the heavier border is
 * this file's own `StyleSheet`, keyed on plain row position: no border on
 * the very first row overall, a 1px border between two rows of the same
 * kind, and the 2px border on the first of the reader's OWN rows
 * immediately after the last stock preset.
 *
 * ⚠️ RESTATED LOCALLY, NOT IMPORTED — `MineSavedView`/`MineSavedViewChrome`/
 * `MineSavedViewPreset`/`MineSavedViewRowChrome` all live in
 * `resources/js/web/app/mine/props.ts`, which this file may not import even
 * as a type (`TierAStaysPortableTest` matches the specifier text, an erased
 * `import type` included). `MineSavedViewsPreset`/`MineSavedViewsRow` below
 * are structurally the parts of those wire shapes this component actually
 * draws — deliberately, so the host's own mapping is a no-op —
 * `MineBoardDetails.tsx:232`'s own precedent for the shape of this trade.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type Style } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useMinePickerGroup } from './MinePickerGroup';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

const PICKER_ID = 'tasks-saved-btn';
const PANEL_ID = 'tasks-saved-panel';

/** One of `toolbarChrome.savedViews.presets`, restated — see this file's own top docblock. */
export interface MineSavedViewsPreset {
  key: string;
  /** Already the full Font Awesome class. */
  icon: string;
  /** Already translated. */
  name: string;
  /** `ViewState::canonical()`'s own shape — carried only so it can ride on `data-saved-preset-state`, unread by anything in this file. */
  state: string;
  href: string;
  isOn: boolean;
}

/** `toolbarChrome.savedViews.kinds`' one entry, resolved for a row's own `view` — restated, see this file's own top docblock. */
export interface MineSavedViewsKind {
  icon: string;
  label: string;
}

/** One of the reader's own rows, merging `savedViews` and `toolbarChrome.savedViews.rows` — restated, see this file's own top docblock. */
export interface MineSavedViewsRow {
  id: number;
  name: string;
  /** `null` exactly when `unavailable` — see this file's own top docblock on the inert row that follows from it. */
  href: string | null;
  unavailable: boolean;
  isCurrent: boolean;
  isDefault: boolean;
  /** `null` only defensively, for a `view` the catalogue does not name. */
  kind: MineSavedViewsKind | null;
}

export interface MineSavedViewsProps {
  /** The trigger's own word — the current arrangement's name, a lit stock preset's name, or the generic title. */
  label: string;
  /** Whether the trigger holds a value at all — drives `data-picker-on` and the accent tint. */
  isOn: boolean;
  /** The panel's own heading, and the trigger's tooltip when nothing is named. */
  title: string;
  /** The panel's own ✕ — `t('close_panel')`, the same sentence every other stage-6 picker's panel draws it with. */
  closeLabel: string;
  presets: readonly MineSavedViewsPreset[];
  rows: readonly MineSavedViewsRow[];
  /** Whether the "save this" name box has earned its row — `useSavedViews.ts`'s own `showAddBox`. */
  showAddBox: boolean;
  /** Whether the advice sentence has earned its row instead — mutually exclusive with `showAddBox`. */
  showHint: boolean;
  /** Only read while `showHint` — already the chosen one of `how`/`stockHow`. */
  hintText: string;
  saveThisLabel: string;
  nameHint: string;
  nameMax: number;
  saveLabel: string;
  renameLabel: string;
  updateLabel: string;
  deleteLabel: string;
  setDefaultLabel: string;
  unsetDefaultLabel: string;
  unavailableLabel: string;
  /** The shared refusal line — `null` when nothing has gone wrong since the last write. */
  statusMessage: string | null;
  /** Whether the Save/create write is in flight — disables the Save button only, never the name box (`saved-views.js`'s own `held`). */
  createBusy: boolean;
  /** ids currently mid-flight for star, overwrite or delete. */
  busyIds: ReadonlySet<number>;
  /** Called with the RAW, untrimmed box text — `saved-views.js:256`'s own `nameBox.value`. The empty check this file makes first uses a trimmed copy and never reaches this callback when it fails. */
  onCreate: (name: string) => void;
  /** Called with the TRIMMED name — `saved-views.js:353`'s own `box.value.trim()`, unlike `onCreate` above. */
  onRename: (id: number, name: string) => Promise<{ ok: boolean; error?: string }>;
  onToggleDefault: (id: number, nextOn: boolean) => void;
  onUpdate: (id: number) => void;
  onDelete: (id: number) => void;
  /** `(glyph: string) => React.ReactNode` — see `MineBoardDetails.tsx`'s own top docblock on this seam. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function MineSavedViews(props: MineSavedViewsProps): React.ReactElement {
  const tokens = useTokens();
  const group = useMinePickerGroup();
  const [solo, setSolo] = useState(false);
  // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459) — see
  // `MineBoardDetails.tsx`'s own identical `triggerHover`.
  const [triggerHovered, setTriggerHovered] = useState(false);
  // `.tasks-picker-close:hover, :focus-visible` (app.css:9718-9722).
  const [closeHovered, setCloseHovered] = useState(false);
  // `.tasks-saved-option:hover, :hover i` (app.css:10052-10053) — keyed by
  // preset key, each its own `Pressable` in a `.map()`.
  const [hoveredPresetKey, setHoveredPresetKey] = useState<string | null>(null);
  // `.tasks-saved-go:hover` (app.css:10224).
  const [addGoHovered, setAddGoHovered] = useState(false);
  const open = group ? group.isOpen(PICKER_ID) : solo;
  const setOpen = (next: boolean): void => {
    group ? (next ? group.open(PICKER_ID) : group.close(PICKER_ID)) : setSolo(next);
  };
  const triggerRef = React.useRef<FocusHandle | null>(null);
  const [typed, setTyped] = useState('');

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  function closePanel(): void {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function submitCreate(): void {
    // ⚠️ REFUSED HERE TOO, EMPTY-CHECKED ON THE TRIMMED COPY — `saved-
    // views.js:248-254`'s own guard: the round trip for an empty box would
    // answer a question the reader can already see the answer to. The
    // value handed to `onCreate` is the RAW box text, never this trimmed
    // copy — see this file's own `onCreate` docblock.
    if (typed.trim() === '' || props.createBusy) {
      return;
    }

    props.onCreate(typed);
  }

  const styles = StyleSheet.create({
    // ⚠️ FE FIX ROUND — measured against the running Blade page: this was the
    // STANDALONE `.tasks-picker-btn` shape (`app.css:9562-9577`), not the
    // toolbar-narrowed one (`.tasks-toolbar .tasks-picker-btn`,
    // `app.css:9449-9454`) this row actually draws with —
    // 32px/0 7.2px/5.6px/9px, not 31.5px(auto)/6px 10px/6px/8px. A real
    // (invisible) border is also part of the base rule: `border: 1px solid
    // var(--line)`, narrowed to `border-color: transparent` in the toolbar —
    // a 1px-wide, fully-transparent border, not the absence of one
    // (`borderWidth: 0` reads back as an opaque `currentColor` border,
    // measured black, until both the width AND the color are stated).
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      height: 32,
      paddingHorizontal: 7.2,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      // `.tasks-picker-btn` states font-family/size/weight/color on the
      // BUTTON itself (not a nested span), so Blade's label inherits them
      // for free; this node never carried them and fell to the UA default
      // button font (Arial 13.3333px/400, measured black) — see
      // `rnw-text-default-font`.
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-picker-btn.is-on { color: var(--accent) }` — stated on the
    // button for the same reason the base `trigger.color` above is.
    triggerOn: {
      backgroundColor: tokens['accent-tint'],
      color: tokens.accent,
    },
    // `.tasks-picker-btn i { color: var(--faint) }` — this was `tokens.ink`,
    // the LABEL's own colour, not the icon's.
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.faint,
    },
    // `.tasks-picker-btn.is-on i { color: var(--accent) }` — this file had
    // no on-variant for either the glyph or the label at all, unlike its
    // four siblings (`MineFilterPanel`/`MineSortPanel`/`MineGroupPanel`/
    // `MineBulkToggle` all already carry the matching pair). Found while
    // matching this trigger to the authoritative `.is-on` rule; in scope
    // because it is the same trigger this fix round already touches.
    triggerGlyphOn: {
      color: tokens.accent,
    },
    triggerLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 600,
      color: tokens.ink,
      lineHeight: 19.2,
    },
    triggerLabelOn: {
      color: tokens.accent,
    },
    // `.tasks-toolbar .tasks-picker-btn:hover` (app.css:9456-9459) — placed
    // after `triggerOn` in the style array below so it wins on specificity
    // exactly as Blade's own more-qualified selector does.
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    // The popover's own final shape (decision A): a vertical list of stacked
    // rows, not the old in-flow wrapping row. `position`/width/max-height
    // are CSS's job (step 2); this file owns only the look — surface,
    // border, radii, padding — and the F5 direct-child reset below, so the
    // stacked rows never squash.
    panel: {
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      gap: 0,
    },
    // F5 — every direct panel child is `flexBasis: 'auto', flexGrow: 0,
    // flexShrink: 0`, so a `max-height`/`overflow-y` CSS rule (step 2) can
    // scroll the list without any row itself squashing.
    head: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 6,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      lineHeight: 18,
    },
    // ⚠️ FE FIX ROUND — measured against `.tasks-picker-close`
    // (`app.css:9701-9715`): width/height were unstated (computed from
    // padding, 2px/4px, not the rule's fixed 24x24), the radius was 4 not
    // 6, and the colour was `tokens.muted` (`rgb(100,116,139)`) rather than
    // the rule's own `--faint` (`rgb(148,163,184)`).
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      // `margin: -.2rem -.25rem -.2rem 0` — pulls the glyph's own box back
      // into the head's padding on three sides so the injected control
      // costs the row no extra height. `marginLeft` stays at the default 0.
      marginTop: -3.2,
      marginRight: -4,
      marginBottom: -3.2,
      borderRadius: 6,
      backgroundColor: 'transparent',
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeHover: {
      backgroundColor: tokens['surface-2'],
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    closeGlyphHover: {
      color: tokens.ink,
    },
    // F5 — see `head` above.
    row: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 4.8,
      paddingHorizontal: 4,
      borderRadius: 8,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    rowBorderNone: { borderTopWidth: 0 },
    rowBorder: { borderTopWidth: 1 },
    rowBorderHeavy: { borderTopWidth: 2, borderTopColor: tokens.line },
    rowCurrent: { backgroundColor: tokens['accent-tint'] },
    option: {
      flexGrow: 1,
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      minWidth: 0,
    },
    optionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.faint,
    },
    // `.tasks-saved-option:hover, :hover i` (app.css:10052-10053) — never
    // reached by an `.is-unavailable` row, which this port never makes a
    // `Pressable` at all (see `unavailableRow` below).
    optionGlyphHover: {
      color: tokens.accent,
    },
    optionName: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 13.4,
      lineHeight: 20,
      color: tokens.ink,
    },
    optionNameHover: {
      color: tokens.accent,
    },
    optionNameUnavailable: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    unavailableRow: {
      flexGrow: 1,
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      minWidth: 0,
    },
    kind: {
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: 'auto',
      paddingLeft: 8,
    },
    kindGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17,
      color: tokens.faint,
    },
    kindHiddenLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.faint,
      marginLeft: 4,
    },
    iconButton: {
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      borderRadius: 6,
    },
    // `.tasks-saved-edit:hover, .tasks-saved-star:hover, .tasks-saved-update
    // :hover, .tasks-saved-drop:hover` (app.css:10098-10101) — one background
    // for all four.
    iconButtonHover: {
      backgroundColor: tokens['surface-2'],
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens.faint,
    },
    iconGlyphOn: {
      color: tokens.accent,
    },
    // The rest of the same rule's `color: var(--ink)` — rename/star/update
    // only; `.tasks-saved-drop:hover` (app.css:10108) overrides this one
    // property back to `--accent` for the delete button specifically, and
    // `.tasks-saved-star.is-on` (app.css:10106, equal specificity, later in
    // the cascade) keeps a lit star accent-coloured through a hover too.
    iconGlyphHover: {
      color: tokens.ink,
    },
    iconGlyphHoverDelete: {
      color: tokens.accent,
    },
    renameBox: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      height: 26,
      fontSize: 13.4,
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
    },
    // F5 — see `head` above.
    hint: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 6.4,
      marginTop: 6.4,
      paddingTop: 8,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens.muted,
    },
    hintGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens.faint,
    },
    // F5 — see `head` above.
    addBox: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
      marginTop: 6.4,
      paddingTop: 8,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    addLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 18.75,
      color: tokens.muted,
    },
    addLabelGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens.faint,
    },
    addNameBox: {
      flexGrow: 1,
      flexBasis: 160,
      maxWidth: 288,
      minWidth: 0,
      height: 30,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
    },
    addGo: {
      flexShrink: 0,
      height: 30,
      paddingHorizontal: 11.2,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // `.tasks-saved-go:hover` (app.css:10224) — `border-color`/`color`, both
    // to `--accent`.
    addGoHover: {
      borderColor: tokens.accent,
    },
    addGoLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 18.75,
      color: tokens.ink,
    },
    addGoLabelHover: {
      color: tokens.accent,
    },
    // F5 — see `head` above.
    status: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      marginTop: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens.accent,
    },
  });

  return (
    <>
      <Pressable
        ref={(node): void => {
          triggerRef.current = node;
          group?.register(PICKER_ID, node);
        }}
        onPress={(): void => setOpen(!open)}
        accessibilityLabel={props.label}
        aria-controls={PANEL_ID}
        accessibilityState={{ expanded: open }}
        onHoverIn={() => setTriggerHovered(true)}
        onHoverOut={() => setTriggerHovered(false)}
        style={[styles.trigger, props.isOn ? styles.triggerOn : undefined, triggerHovered && styles.triggerHover]}
        testID={part('trigger')}
        id={PICKER_ID}
        dataSet={{ pickerToggle: PICKER_ID, tip: props.label, ...(props.isOn ? { pickerOn: '' } : {}) }}
      >
        <Text style={[styles.triggerGlyph, props.isOn ? styles.triggerGlyphOn : undefined]} aria-hidden>
          {props.icon('fas fa-bookmark')}
        </Text>
        {/* ⚠️ UN-CLIPPED WHILE `isOn` — the lead's own CSS twin, keyed on
            `data-picker-on` beside `data-picker-label`. See this file's own
            top docblock. */}
        <Text
          style={[styles.triggerLabel, props.isOn ? styles.triggerLabelOn : undefined]}
          dataSet={{ pickerLabel: '' }}
          numberOfLines={1}
        >
          {props.label}
        </Text>
      </Pressable>

      {open && (
        <View style={styles.panel} testID={part('panel')} id={PANEL_ID} dataSet={{ pickerPanel: PICKER_ID }}>
          <View style={styles.head}>
            <Text style={styles.title}>{props.title}</Text>
            <Pressable
              accessibilityLabel={props.closeLabel}
              dataSet={{ tip: props.closeLabel }}
              onPress={closePanel}
              onHoverIn={() => setCloseHovered(true)}
              onHoverOut={() => setCloseHovered(false)}
              style={[styles.close, closeHovered && styles.closeHover]}
              testID={part('close')}
            >
              <Text style={[styles.closeGlyph, closeHovered && styles.closeGlyphHover]} aria-hidden>
                {props.icon('fas fa-xmark')}
              </Text>
            </Pressable>
          </View>

          {/* ⚠️ THE STOCK FIVE, FIRST AND ALWAYS — links and nothing else,
              drawn from a constant rather than from rows, which is why they
              carry no pencil, star, ⟳ or ✕. See this file's own top
              docblock on the 2px rule the FIRST of these never draws. */}
          {props.presets.map((preset, index) => (
            <View
              key={preset.key}
              style={[styles.row, index === 0 ? styles.rowBorderNone : styles.rowBorder, preset.isOn ? styles.rowCurrent : undefined]}
              dataSet={{ savedPreset: preset.key, savedPresetState: preset.state }}
              testID={part(`preset-${preset.key}`)}
            >
              <Pressable
                href={preset.href}
                role="link"
                onHoverIn={() => setHoveredPresetKey(preset.key)}
                onHoverOut={() => setHoveredPresetKey((was) => (was === preset.key ? null : was))}
                style={styles.option}
              >
                <Text style={[styles.optionGlyph, hoveredPresetKey === preset.key && styles.optionGlyphHover]} aria-hidden>
                  {props.icon(preset.icon)}
                </Text>
                <Text style={[styles.optionName, hoveredPresetKey === preset.key && styles.optionNameHover]} numberOfLines={1}>
                  {preset.name}
                </Text>
              </Pressable>
            </View>
          ))}

          {props.rows.map((row, index) => (
            <SavedRow
              key={row.id}
              row={row}
              // The stock five are never empty (`TaskSavedViewService::PRESETS`
              // is a constant five rows), so the first own row always follows
              // at least one preset — this file's own top docblock on the 2px
              // rule.
              borderStyle={index === 0 ? styles.rowBorderHeavy : styles.rowBorder}
              busy={props.busyIds.has(row.id)}
              renameLabel={props.renameLabel}
              updateLabel={props.updateLabel}
              deleteLabel={props.deleteLabel}
              setDefaultLabel={props.setDefaultLabel}
              unsetDefaultLabel={props.unsetDefaultLabel}
              unavailableLabel={props.unavailableLabel}
              nameMax={props.nameMax}
              onRename={props.onRename}
              onToggleDefault={props.onToggleDefault}
              onUpdate={props.onUpdate}
              onDelete={props.onDelete}
              icon={props.icon}
              styles={styles}
              testID={part(`row-${row.id}`)}
              starTestID={part(`star-${row.id}`)}
              updateTestID={part(`update-${row.id}`)}
              deleteTestID={part(`delete-${row.id}`)}
              renameTestID={part(`rename-${row.id}`)}
            />
          ))}

          {props.showAddBox && (
            <View style={styles.addBox} testID={part('add')}>
              <Text style={styles.addLabel}>
                <Text style={styles.addLabelGlyph} aria-hidden>
                  {props.icon('fas fa-plus')}
                </Text>
                {' '}
                {props.saveThisLabel}
              </Text>
              <TextInput
                key="create"
                defaultValue=""
                onChangeText={setTyped}
                onSubmitEditing={submitCreate}
                maxLength={props.nameMax}
                placeholder={props.nameHint}
                placeholderTextColor={tokens.faint}
                accessibilityLabel={props.saveThisLabel}
                style={styles.addNameBox}
                testID={part('add-name')}
              />
              <Pressable
                onPress={submitCreate}
                disabled={props.createBusy}
                onHoverIn={() => setAddGoHovered(true)}
                onHoverOut={() => setAddGoHovered(false)}
                style={[styles.addGo, addGoHovered && styles.addGoHover]}
                testID={part('add-go')}
              >
                <Text style={[styles.addGoLabel, addGoHovered && styles.addGoLabelHover]}>{props.saveLabel}</Text>
              </Pressable>
            </View>
          )}

          {props.showHint && (
            <Text style={styles.hint}>
              <Text style={styles.hintGlyph} aria-hidden>
                {props.icon('fas fa-circle-info')}
              </Text>
              {' '}
              {props.hintText}
            </Text>
          )}

          {props.statusMessage !== null && (
            <Text role="status" aria-live="polite" style={styles.status}>
              {props.statusMessage}
            </Text>
          )}
        </View>
      )}
    </>
  );
}

interface SavedRowProps {
  row: MineSavedViewsRow;
  borderStyle: Style;
  /** Star/overwrite/delete in flight for THIS row, from the host. */
  busy: boolean;
  renameLabel: string;
  updateLabel: string;
  deleteLabel: string;
  setDefaultLabel: string;
  unsetDefaultLabel: string;
  unavailableLabel: string;
  nameMax: number;
  onRename: (id: number, name: string) => Promise<{ ok: boolean; error?: string }>;
  onToggleDefault: (id: number, nextOn: boolean) => void;
  onUpdate: (id: number) => void;
  onDelete: (id: number) => void;
  icon: (glyph: string) => React.ReactNode;
  styles: Record<string, Style>;
  testID?: string;
  starTestID?: string;
  updateTestID?: string;
  deleteTestID?: string;
  renameTestID?: string;
}

/**
 * One of the reader's own rows — a link (or, unavailable, plain text) plus a
 * pencil, a star, a ⟳ (all but the row on screen) and a ✕. The pencil swaps
 * the link for a text box in place, exactly `saved-views.js:280-418`'s own
 * `rename()`: Enter and blur commit, Escape cancels (refused while a commit
 * is already in flight), and every other control on the row is held while
 * this one is open — a row-local stand-in for the mousedown/blur race
 * `saved-views.js:459-466` guards against by querying the DOM for a
 * still-open rename box.
 */
function SavedRow(props: SavedRowProps): React.ReactElement {
  const [renaming, setRenaming] = useState(false);
  const [renameBusy, setRenameBusy] = useState(false);
  const [typed, setTyped] = useState(props.row.name);
  const boxRef = React.useRef<FocusHandle | null>(null);
  // `.tasks-saved-option:hover`/`.tasks-saved-edit:hover`/`.tasks-saved-star
  // :hover`/`.tasks-saved-update:hover`/`.tasks-saved-drop:hover` — see
  // `MineSavedViews`'s own top-level styles for the cited rules; a Tier A
  // `Text`'s `color` cannot inherit from a hovered ancestor.
  const [optionHovered, setOptionHovered] = useState(false);
  const [renameHovered, setRenameHovered] = useState(false);
  const [starHovered, setStarHovered] = useState(false);
  const [updateHovered, setUpdateHovered] = useState(false);
  const [deleteHovered, setDeleteHovered] = useState(false);

  const disableSiblingActions = renaming || renameBusy || props.busy;

  function startRename(): void {
    if (renaming || props.busy) {
      return;
    }

    setTyped(props.row.name);
    setRenaming(true);
  }

  function cancelRename(): void {
    setRenaming(false);
  }

  function commitRename(): void {
    if (renameBusy || !renaming) {
      return;
    }

    // ⚠️ TRIMMED, UNLIKE `onCreate` — `saved-views.js:353`'s own `box.value
    // .trim()`. An unchanged or emptied name just closes, no write at all.
    const name = typed.trim();

    if (name === '' || name === props.row.name) {
      setRenaming(false);

      return;
    }

    setRenameBusy(true);

    void props.onRename(props.row.id, name).then((result) => {
      setRenameBusy(false);

      if (result.ok) {
        setRenaming(false);
      } else {
        boxRef.current?.focus();
      }
    });
  }

  return (
    <View
      style={[props.styles.row, props.borderStyle, props.row.isCurrent ? props.styles.rowCurrent : undefined]}
      dataSet={{ savedRow: String(props.row.id) }}
      testID={props.testID}
    >
      {renaming ? (
        <TextInput
          ref={(node): void => {
            boxRef.current = node;
          }}
          key={`rename-${props.row.id}`}
          defaultValue={props.row.name}
          onChangeText={setTyped}
          onSubmitEditing={commitRename}
          onBlur={commitRename}
          onKeyDown={(event): void => {
            if (event.key === 'Escape' && !renameBusy) {
              event.preventDefault();
              cancelRename();
            }
          }}
          autoFocus
          selectTextOnFocus
          editable={!renameBusy}
          maxLength={props.nameMax}
          accessibilityLabel={props.renameLabel}
          style={props.styles.renameBox}
        />
      ) : props.row.unavailable ? (
        // ⚠️ `Text`, NOT `View` — `ViewProps` carries no `title` at all
        // (`packages/ui/primitives.tsx`'s own `ViewProps` interface; the
        // hover tooltip is a `Text`/`Pressable`-only prop, set through a
        // ref rather than forwarded plainly). `Text` extends `ViewProps`,
        // so the row layout below is unaffected.
        <Text style={props.styles.unavailableRow} dataSet={{ tip: props.unavailableLabel }}>
          <Text style={props.styles.optionGlyph} aria-hidden>
            {props.icon('fas fa-bookmark')}
          </Text>
          <Text style={[props.styles.optionName, props.styles.optionNameUnavailable]} numberOfLines={1}>
            {props.row.name}
          </Text>
        </Text>
      ) : (
        <Pressable
          href={props.row.href ?? undefined}
          role="link"
          onHoverIn={() => setOptionHovered(true)}
          onHoverOut={() => setOptionHovered(false)}
          style={props.styles.option}
        >
          <Text style={[props.styles.optionGlyph, optionHovered && props.styles.optionGlyphHover]} aria-hidden>
            {props.icon('fas fa-bookmark')}
          </Text>
          <Text style={[props.styles.optionName, optionHovered && props.styles.optionNameHover]} numberOfLines={1}>
            {props.row.name}
          </Text>
          {props.row.kind !== null && (
            <Text style={props.styles.kind} dataSet={{ tip: props.row.kind.label }}>
              <Text style={props.styles.kindGlyph} aria-hidden>
                {props.icon(props.row.kind.icon)}
              </Text>
              <Text style={props.styles.kindHiddenLabel}>{props.row.kind.label}</Text>
            </Text>
          )}
        </Pressable>
      )}

      {!renaming && (
        <>
          <Pressable
            onPress={startRename}
            disabled={disableSiblingActions}
            accessibilityLabel={props.renameLabel}
            dataSet={{ tip: props.renameLabel }}
            onHoverIn={() => setRenameHovered(true)}
            onHoverOut={() => setRenameHovered(false)}
            style={[props.styles.iconButton, renameHovered && !disableSiblingActions && props.styles.iconButtonHover]}
            testID={props.renameTestID}
          >
            <Text style={[props.styles.iconGlyph, renameHovered && !disableSiblingActions && props.styles.iconGlyphHover]} aria-hidden>
              {props.icon('fas fa-pen')}
            </Text>
          </Pressable>

          <Pressable
            onPress={(): void => props.onToggleDefault(props.row.id, !props.row.isDefault)}
            disabled={disableSiblingActions}
            aria-pressed={props.row.isDefault}
            accessibilityLabel={props.row.isDefault ? props.unsetDefaultLabel : props.setDefaultLabel}
            dataSet={{ tip: props.row.isDefault ? props.unsetDefaultLabel : props.setDefaultLabel }}
            onHoverIn={() => setStarHovered(true)}
            onHoverOut={() => setStarHovered(false)}
            style={[props.styles.iconButton, starHovered && !disableSiblingActions && props.styles.iconButtonHover]}
            testID={props.starTestID}
          >
            <Text
              style={[
                props.styles.iconGlyph,
                // ⚠️ `is-on` OUTLASTS A HOVER — `.tasks-saved-star.is-on`
                // (app.css:10106) is equal specificity to `:hover` and later
                // in the cascade, so a lit star stays accent-coloured
                // through a hover rather than the shared `--ink` every other
                // icon button turns.
                props.row.isDefault ? props.styles.iconGlyphOn : starHovered && !disableSiblingActions && props.styles.iconGlyphHover,
              ]}
              aria-hidden
            >
              {props.icon(props.row.isDefault ? 'fas fa-star' : 'far fa-star')}
            </Text>
          </Pressable>

          {!props.row.isCurrent && (
            <Pressable
              onPress={(): void => props.onUpdate(props.row.id)}
              disabled={disableSiblingActions}
              accessibilityLabel={props.updateLabel}
              dataSet={{ tip: props.updateLabel }}
              onHoverIn={() => setUpdateHovered(true)}
              onHoverOut={() => setUpdateHovered(false)}
              style={[props.styles.iconButton, updateHovered && !disableSiblingActions && props.styles.iconButtonHover]}
              testID={props.updateTestID}
            >
              <Text style={[props.styles.iconGlyph, updateHovered && !disableSiblingActions && props.styles.iconGlyphHover]} aria-hidden>
                {props.icon('fas fa-arrows-rotate')}
              </Text>
            </Pressable>
          )}

          <Pressable
            onPress={(): void => props.onDelete(props.row.id)}
            disabled={disableSiblingActions}
            accessibilityLabel={props.deleteLabel}
            dataSet={{ tip: props.deleteLabel }}
            onHoverIn={() => setDeleteHovered(true)}
            onHoverOut={() => setDeleteHovered(false)}
            style={[props.styles.iconButton, deleteHovered && !disableSiblingActions && props.styles.iconButtonHover]}
            testID={props.deleteTestID}
          >
            <Text style={[props.styles.iconGlyph, deleteHovered && !disableSiblingActions && props.styles.iconGlyphHoverDelete]} aria-hidden>
              {props.icon('fas fa-xmark')}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
