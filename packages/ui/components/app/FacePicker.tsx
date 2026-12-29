/**
 * Choosing a board's face, once — the colour row, the custom-hex field and
 * its native colour-well slot, the icon/emoji/picture tab strip, a search
 * field over whichever grid is showing, the two grids and the picture pane.
 *
 * ⚠️ IT EXISTS BECAUSE THE PRODUCT HAD TWO OF THESE AND THEY DISAGREED.
 * `IdentityEditor.tsx` (page 4) offered colour, icon, emoji AND picture;
 * `SpaceCreate.tsx` (page 5) offered colour, icon and emoji and no picture at
 * all, in a second set of styles, with a second set of grids, neither of them
 * searchable. Every control both of them drew is still drawn here, under its
 * OWN caller's `testID` (see `idPrefix`), so page 4's suite and its browser QA
 * script both keep resolving; what is new is the picture in the create dialog,
 * the search field, and one look instead of two.
 *
 * ⚠️ IT IS CONTROLLED, AND IT HOLDS ALMOST NOTHING. The colour, the lit glyph,
 * the emoji and the picture all live in the CALLER's state, because the two
 * callers mean genuinely different things by them: the editor reports a
 * `faceChoice` so a rename-only save can omit the face keys entirely, and the
 * create dialog clears icon and emoji against each other so at most one is
 * ever posted. Neither rule belongs here. What this file owns is which tab is
 * showing, what has been typed into the search field, and two remount tokens
 * (below) — nothing a caller would ever want to read back.
 *
 * ⚠️ THE TWO REMOUNT TOKENS ARE NOT STATE, THEY ARE `key`s. `@piju/ui`'s
 * `TextInput` is deliberately uncontrolled (no `value` prop — see its own
 * docblock), so pressing a swatch cannot rewrite the hex field's text by
 * setting a prop, and pressing a grid emoji cannot rewrite the free-emoji
 * field's. `SpaceCreate.tsx` already solved that by bumping a generation
 * counter and passing it as the field's `key`; that mechanism moves here
 * unchanged, so the create dialog keeps the behaviour it had. The identity
 * editor GAINS it: pressing a swatch there used to leave a stale hex sitting
 * in the field beside it. Typing never bumps a generation, so a keystroke
 * never loses focus or cursor position.
 *
 * ⚠️ THE PICTURE IS `{ url: string | null }` AND NOTHING MORE — THE ONE PLACE
 * THE TWO CALLERS REALLY DIFFER. In the editor a picture is already STORED:
 * `face.kind === 'image'` and the URL comes from the server. In the create
 * dialog there is no board yet, so a picture is STAGED: the container holds
 * the file and an object URL and posts it only after the create returns an id
 * (see `SpaceCreateHost.tsx`). This file is told neither of those things — it
 * is handed a URL or a `null`, renders the container's own `picturePicker`
 * slot (a Tier A component cannot open an OS file chooser, and may not so
 * much as name `File`), and offers Remove when there is something to remove.
 *
 * ⚠️ THE SEARCH FIELD IS DRAWN ONLY OVER THE ICON GRID, AND ONLY WHEN IT HAS A
 * WORD. Both callers send the pair now — `SpacesScreen::createOptions()` for
 * the dialog, `SpaceMast::labels()` for the editor — so it is live in both
 * places; the labels stay optional because a field with an empty accessible
 * name is worse than no field, and drawing nothing is a better fallback than
 * inventing a browser-side string. What it is NOT drawn over is the emoji grid:
 * see the next note.
 *
 * ⚠️ EMOJI MATCH ON THE CHARACTER, BECAUSE THE WIRE CARRIES NOTHING ELSE.
 * `IdentityEmojiGroup.choices` is `string[]` — graphemes, no labels, no
 * keywords (`SpaceMast::identityCatalogue()` builds it from
 * `SpaceEmoji::catalogue()`, which is a map of group to graphemes). Typing
 * "rocket" therefore matches the ICON `fa-rocket` and cannot match 🚀. What a
 * keyword search would need is named in this batch's report, not invented
 * here.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { IdentityCatalogue, IdentityEmojiGroup, IdentityIconGroup } from './IdentityEditor';

/** The three panes, named as `SpaceFace.kind` names them. */
export type FaceTab = 'icon' | 'emoji' | 'image';

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Every word this component draws. Both callers already carry all but the
 * last two as server-built props — `MastLabels` for the editor,
 * `SpacesCreateLabels` for the create dialog — so nothing here is composed in
 * the browser.
 */
export interface FacePickerLabels {
  /** `app.colour` — the caption over the swatches. */
  colour: string;
  /** `app.colour_custom` — names the hex field and its colour well. */
  colourCustom: string;
  /** `app.icon` — the caption over the tab strip, and the tablist's own name. */
  icon: string;
  faceIcon: string;
  faceEmoji: string;
  facePicture: string;
  emojiOwn: string;
  emojiNone: string;
  pictureChoose: string;
  pictureRemove: string;
  /** `app.search`. Optional — see this file's own docblock on the reported gap. */
  search?: string;
  /** `app.face_search_none`. Optional, for the same reason. */
  searchNone?: string;
}

export interface FacePickerProps {
  /** `Inertia::optional()` on both pages — `null` until the first open resolves. */
  catalogue: IdentityCatalogue | null;

  /**
   * What every `testID` in here starts with — `'identity'` for the editor,
   * `'space-create'` for the dialog. ⚠️ IT IS A CONTRACT, NOT A CONVENIENCE:
   * page 4's suite and its browser QA script both address these controls by
   * name, so the two prefixes are exactly the two the two files already had.
   */
  idPrefix: string;

  /** The hex in force, or `null` when nothing has been chosen. */
  colour: string | null;
  /** `null` when the reader emptied the hex field — the caller decides what that means. */
  onColour: (next: string | null) => void;
  /** A real `<input type="color">` the container may put beside the field. */
  colourPicker?: React.ReactNode;

  /** The lit glyph's full class string, or `null`. */
  iconClass: string | null;
  onIcon: (glyph: string) => void;

  /** The emoji in force, or `null`. */
  emoji: string | null;
  /** A grid press. */
  onEmoji: (value: string) => void;
  /** The free field, raw — the caller trims and decides what an empty one means. */
  onEmojiText: (text: string) => void;
  /** The "No emoji" button. */
  onNoEmoji: () => void;

  /**
   * Stored or staged, this file cannot tell — see its own docblock. Omit it
   * (with `picturePicker`) and there is no picture tab at all.
   */
  picture?: { url: string | null };
  /** The real `<input type="file">` a Tier A component cannot render. */
  picturePicker?: React.ReactNode;
  onRemovePicture?: () => void;

  /** Which pane opens first. Defaults to the icons. */
  initialTab?: FaceTab;

  /**
   * Caps the grid pane and scrolls inside it. The create dialog needs one (it
   * is a fixed-height dialog with five more blocks under this); the identity
   * popover does not — `MastHost.tsx` measures the whole popover and gives it
   * `--identity-max`, so a second scroller inside would fight it.
   */
  paneMaxHeight?: number;

  labels: FacePickerLabels;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

/** Icons match on their label AND on their class — see the brief's own "fa-rocket". */
function matchingIcons(groups: IdentityIconGroup[], needle: string): IdentityIconGroup[] {
  if (needle === '') return groups;

  return groups
    .map((group) => ({
      ...group,
      choices: group.choices.filter(
        (choice) => choice.label.toLowerCase().includes(needle) || choice.class.toLowerCase().includes(needle)
      ),
    }))
    .filter((group) => group.choices.length !== 0);
}

/** Emoji carry no label on the wire, so the character itself is the only thing to match. */
function matchingEmoji(groups: IdentityEmojiGroup[], needle: string): IdentityEmojiGroup[] {
  if (needle === '') return groups;

  return groups
    .map((group) => ({ ...group, choices: group.choices.filter((choice) => choice.includes(needle)) }))
    .filter((group) => group.choices.length !== 0);
}

export function FacePicker(props: FacePickerProps): React.ReactElement {
  const tokens = useTokens();
  const at = props.idPrefix;

  const [activeTab, setActiveTab] = useState<FaceTab>(props.initialTab ?? 'icon');
  const [query, setQuery] = useState('');
  const [colourGen, setColourGen] = useState(0);
  const [emojiGen, setEmojiGen] = useState(0);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: a tab's own label and an
  // icon's own glyph both recolour on hover, which `Pressable`'s style
  // callback cannot reach on a nested `Text` — see `NoteGroup.tsx`'s own
  // `renameHovered`/`deleteHovered` for the same fix. The swatch and the
  // emoji choice need no such state: neither has a child `Text` whose colour
  // moves on hover.
  const [hoveredTab, setHoveredTab] = useState<FaceTab | null>(null);
  const [hoveredIconKey, setHoveredIconKey] = useState<string | null>(null);

  const styles = StyleSheet.create({
    root: { gap: 10 },

    // ⚠️ ONE CAPTION STYLE, AND IT IS NOT SHOUTY. The editor drew these at
    // 12px/600 in `muted`; the dialog drew the same words at 11.2px/700,
    // uppercased, letter-spaced and in `faint`. Two weights for one job, and
    // the louder of the two was the one over a row of coloured circles that
    // needs no announcing. Settled at one calm weight in sentence case; the
    // GROUP headings inside a grid stay tiny and uppercase, which is what
    // gives the pane two readable levels instead of two competing ones.
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: 600,
      letterSpacing: 0.2,
      color: tokens.muted,
    },
    section: { gap: 6 },

    // ⚠️ THE COLOUR ROW IS ONE CARD WITH TWO PARTS. It used to be ten
    // swatches, a raw hex box and a native colour well all abutting in a
    // single wrapping row, so the field read as an eleventh swatch. The
    // presets are the row; "any other colour" is a second line under a
    // hairline, captioned.
    card: {
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    colourCard: { paddingBlock: 10, paddingInline: 10 },
    swatchRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
    swatch: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    swatchOn: { borderColor: tokens.ink },
    // `.tasks-identity-swatch:hover` (`app.css:18582`) draws a double ring
    // with two comma-separated `box-shadow`s — a technique `@piju/ui`'s
    // `Style` cannot express (no `boxShadow`, and the `shadow*` quartet draws
    // one shadow, not a second concentric ring). The nearest portable stand-
    // in is the border this swatch already reserves at rest
    // (`borderWidth: 2`, transparent) — a single ring instead of two.
    swatchHovered: { borderColor: tokens['line-strong'] },
    customRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    customCaption: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      color: tokens.faint,
    },
    customField: {
      // ⚠️ `width` AND `minWidth`, BOTH — FIX ROUND. Dropping `width` for
      // `minWidth` alone (adversarial review, "larger" text size) stopped
      // the clipping but drew this bounded hex field as wide as a sentence —
      // a bare `<input>` with no `width` falls back to the browser's own
      // ~20-character default (`TextInputProps.widthFollowsText`'s own
      // docblock). `widthFollowsText` below scales `width` itself with the
      // words, so the field stays this compact AND never clips.
      width: 86,
      minWidth: 86,
      height: 30,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      paddingInline: 8,
      fontSize: 11.5,
      fontFamily: tokens['font-mono'],
      color: tokens.ink,
      outlineStyle: 'none',
    },
    colourPickerSlot: { flexDirection: 'row', alignItems: 'center' },

    tabs: {
      flexDirection: 'row',
      gap: 3,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
      padding: 3,
    },
    tab: { flex: 1, alignItems: 'center', paddingBlock: 5, borderRadius: 6 },
    tabOn: { backgroundColor: tokens.surface },
    tabText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: 600,
      color: tokens.muted,
    },
    tabTextOn: { color: tokens.ink, fontWeight: 700 },
    // `.tasks-face-tab:hover { color: var(--ink); }` (`app.css:18652`) —
    // `.is-on`'s own colour (also `ink`) wins the tie when a tab is both
    // current and hovered, same cascade order this array reproduces.
    tabTextHovered: { color: tokens.ink },

    // ⚠️ THE GRIDS SIT IN A CARD NOW. Both files ran them edge to edge under
    // the tab strip, so a 60-glyph pane had no boundary of its own and the
    // group headings inside it looked like page headings.
    pane: { paddingBlock: 8, paddingInline: 8, backgroundColor: tokens['surface-2'], gap: 6 },
    searchField: {
      height: 30,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingInline: 9,
      fontSize: 12,
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      outlineStyle: 'none',
    },
    groupHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      lineHeight: 14,
      fontWeight: 700,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: tokens.faint,
      marginTop: 8,
      marginBottom: 4,
    },
    groupHeadingFirst: { marginTop: 0 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
    choice: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    choiceOn: { borderColor: tokens.accent, backgroundColor: tokens['accent-tint'] },
    // `.tasks-identity-icons .tasks-icon-choice:hover` (`app.css:18757`):
    // `border-color`/`color` both go to `var(--identity-picked, var(--accent))`
    // — the board's OWN colour while one is chosen, `--accent` otherwise.
    // `props.colour` is that same value on this file's own wire.
    choiceHoveredIcon: { borderColor: props.colour ?? tokens.accent },
    // `.tasks-emoji-choice:hover` (`app.css:18706`): a plain border/background
    // tint, unlike the icon grid — an emoji keeps its own colours (this
    // file's own docblock on why `.is-on` is a ring, not a fill).
    choiceHoveredEmoji: { borderColor: tokens['line-strong'], backgroundColor: tokens['surface-2'] },
    iconGlyph: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens.muted },
    iconGlyphOn: { color: tokens.accent },
    iconGlyphHovered: { color: props.colour ?? tokens.accent },
    emojiGlyph: { fontFamily: tokens['font-sans'], fontSize: 16, lineHeight: 20, color: tokens.ink },
    nothing: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens.faint,
      paddingBlock: 6,
    },

    ownEmojiCaption: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: 600,
      letterSpacing: 0.2,
      color: tokens.muted,
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    ownEmojiRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
    ownEmojiInput: {
      // Same reason as `customField` above — `width` AND `minWidth`, with
      // `widthFollowsText` doing the scaling.
      width: 72,
      minWidth: 72,
      height: 32,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      color: tokens.ink,
      outlineStyle: 'none',
    },

    picturePane: { paddingBlock: 10, paddingInline: 10, gap: 8, backgroundColor: tokens['surface-2'] },
    hint: { fontFamily: tokens['font-sans'], fontSize: 11.5, lineHeight: 17, color: tokens.muted },

    ghostButton: {
      alignSelf: 'flex-start',
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    ghostButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — both "No emoji"
    // (`space-identity-pop.blade.php:199`) and "Remove picture" (`:236`) wear
    // `nl-btn nl-btn-ghost nl-btn-sm`.
    ghostButtonHovered: {
      borderColor: tokens.faint,
    },
  });

  const hasPictureTab = props.picturePicker !== undefined;
  const tabs: Array<[FaceTab, string]> = hasPictureTab
    ? [
        ['icon', props.labels.faceIcon],
        ['emoji', props.labels.faceEmoji],
        ['image', props.labels.facePicture],
      ]
    : [
        ['icon', props.labels.faceIcon],
        ['emoji', props.labels.faceEmoji],
      ];

  /**
   * ⚠️ THE ICON GRID ONLY, AND THAT IS THE HONEST SHAPE OF IT. An icon carries
   * a `label` and a `class`, so "rocket" finds `fa-rocket` and the field earns
   * its place over seventy glyphs. An emoji on this wire is a bare grapheme —
   * `SpaceEmoji::catalogue()` is a group-to-graphemes map with no words in it —
   * so the only thing a search there can match is the character the reader
   * would have to already be looking at. Drawn on that tab, the field could do
   * exactly one thing: type "rocket", hide 🚀, and print "Nothing matches
   * that." A control whose every honest use empties the grid is worse than no
   * control, so it is not offered until the catalogue carries keywords — see
   * this file's own docblock for what that would take.
   */
  const searchable =
    activeTab === 'icon' && typeof props.labels.search === 'string' && props.labels.search !== '';
  const needle = searchable ? query.trim().toLowerCase() : '';

  const iconGroups = matchingIcons(props.catalogue?.icons ?? [], needle);
  // The emoji grid is never narrowed — the field is not drawn over it.
  const emojiGroups = matchingEmoji(props.catalogue?.emoji ?? [], '');

  const searching = needle !== '';
  const nothingMatches = searching && activeTab === 'icon' && iconGroups.length === 0;

  /**
   * The pane scrolls only where the caller asked for a cap — see
   * `paneMaxHeight`. Both primitives take the same `style`/`role`/`testID`
   * props, so this is a choice of element and nothing else.
   */
  const Pane = props.paneMaxHeight === undefined ? View : ScrollView;
  const paneCap = props.paneMaxHeight === undefined ? undefined : { maxHeight: props.paneMaxHeight };

  // ⚠️ `key={activeTab}` IS "THE FIELD CLEARS WHEN THE TAB CHANGES". The state
  // is reset beside it; the `key` is what makes the uncontrolled `<input>`
  // itself go back to empty rather than keep the text of a search that no
  // longer applies.
  const searchField = searchable ? (
    <TextInput
      key={activeTab}
      defaultValue=""
      maxLength={40}
      placeholder={props.labels.search}
      // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
      // (`--ink` here) — Blade draws every placeholder in `--faint`
      // (`app-drawer.css:3160` and its two neighbours).
      placeholderTextColor={tokens.faint}
      accessibilityLabel={props.labels.search}
      spellCheck={false}
      onChangeText={setQuery}
      style={styles.searchField}
      testID={`${at}-face-search`}
    />
  ) : null;

  return (
    <View style={styles.root} testID={props.testID ?? `${at}-face-picker`}>
      <View style={styles.section}>
        <Text style={styles.caption}>{props.labels.colour}</Text>

        <View style={[styles.card, styles.colourCard]}>
          <View style={styles.swatchRow} testID={`${at}-swatches`}>
            {(props.catalogue?.colours ?? []).map((choice) => {
              const on = props.colour !== null && choice.hex.toLowerCase() === props.colour.toLowerCase();

              return (
                <Pressable
                  key={choice.key}
                  role="button"
                  accessibilityLabel={choice.label}
                  accessibilityState={{ checked: on }}
                  title={choice.label}
                  onPress={() => {
                    props.onColour(choice.hex);
                    setColourGen((gen) => gen + 1);
                  }}
                  style={({ hovered }) => [
                    styles.swatch,
                    { backgroundColor: choice.hex },
                    hovered && !on && styles.swatchHovered,
                    on && styles.swatchOn,
                  ]}
                  testID={`${at}-swatch-${choice.key}`}
                />
              );
            })}
          </View>

          <View style={styles.customRow}>
            <Text style={styles.customCaption} numberOfLines={1}>
              {props.labels.colourCustom}
            </Text>

            {props.colourPicker !== undefined && (
              <View style={styles.colourPickerSlot} testID={`${at}-color-picker`}>
                {props.colourPicker}
              </View>
            )}

            <TextInput
              key={colourGen}
              defaultValue={props.colour ?? ''}
              maxLength={7}
              placeholder="#667eea"
              placeholderTextColor={tokens.faint}
              accessibilityLabel={props.labels.colourCustom}
              spellCheck={false}
              autoCorrect={false}
              onChangeText={(next) => props.onColour(next === '' ? null : next)}
              style={[
                styles.customField,
                props.colour !== null && HEX.test(props.colour) && { backgroundColor: props.colour },
              ]}
              widthFollowsText
              testID={`${at}-color-custom`}
            />
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.caption}>{props.labels.icon}</Text>

        <View role="tablist" accessibilityLabel={props.labels.icon} style={styles.tabs} testID={`${at}-face-tabs`}>
          {tabs.map(([tab, label]) => (
            <Pressable
              key={tab}
              role="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: activeTab === tab }}
              onPress={() => {
                setActiveTab(tab);
                setQuery('');
              }}
              onHoverIn={() => setHoveredTab(tab)}
              onHoverOut={() => setHoveredTab((current) => (current === tab ? null : current))}
              style={[styles.tab, activeTab === tab && styles.tabOn]}
              testID={`${at}-face-tab-${tab}`}
            >
              <Text
                style={[styles.tabText, hoveredTab === tab && styles.tabTextHovered, activeTab === tab && styles.tabTextOn]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>

        {activeTab === 'icon' && (
          <View style={[styles.card, styles.pane]}>
            {searchField}

            <Pane role="tabpanel" style={paneCap} testID={`${at}-icons`}>
              {iconGroups.map((group, index) => (
                <View key={group.group}>
                  <Text style={[styles.groupHeading, index === 0 && styles.groupHeadingFirst]}>{group.label}</Text>
                  <View style={styles.grid}>
                    {group.choices.map((choice) => {
                      const on = props.iconClass === choice.class;

                      return (
                        <Pressable
                          key={choice.key}
                          role="button"
                          accessibilityLabel={choice.label}
                          accessibilityState={{ checked: on }}
                          title={choice.label}
                          onPress={() => props.onIcon(choice.class)}
                          onHoverIn={() => setHoveredIconKey(choice.key)}
                          onHoverOut={() => setHoveredIconKey((current) => (current === choice.key ? null : current))}
                          style={({ hovered }) => [styles.choice, hovered && !on && styles.choiceHoveredIcon, on && styles.choiceOn]}
                          testID={`${at}-icon-${choice.key}`}
                        >
                          <Text
                            style={[
                              styles.iconGlyph,
                              hoveredIconKey === choice.key && !on && styles.iconGlyphHovered,
                              on && styles.iconGlyphOn,
                            ]}
                          >
                            {props.icon(choice.class)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}

              {nothingMatches && (
                <Text style={styles.nothing} testID={`${at}-face-search-none`}>
                  {props.labels.searchNone ?? ''}
                </Text>
              )}
            </Pane>
          </View>
        )}

        {activeTab === 'emoji' && (
          <View style={[styles.card, styles.pane]}>
            {searchField}

            <Pane role="tabpanel" style={paneCap} testID={`${at}-emojis`}>
              {emojiGroups.map((group, index) => (
                <View key={group.group}>
                  <Text style={[styles.groupHeading, index === 0 && styles.groupHeadingFirst]}>{group.label}</Text>
                  <View style={styles.grid}>
                    {group.choices.map((one) => {
                      const on = props.emoji === one;

                      return (
                        <Pressable
                          key={one}
                          role="button"
                          accessibilityLabel={one}
                          accessibilityState={{ checked: on }}
                          onPress={() => {
                            props.onEmoji(one);
                            setEmojiGen((gen) => gen + 1);
                          }}
                          style={({ hovered }) => [styles.choice, hovered && !on && styles.choiceHoveredEmoji, on && styles.choiceOn]}
                          testID={`${at}-emoji-${one}`}
                        >
                          <Text style={styles.emojiGlyph}>{one}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}

              {nothingMatches && (
                <Text style={styles.nothing} testID={`${at}-face-search-none`}>
                  {props.labels.searchNone ?? ''}
                </Text>
              )}

              <Text style={styles.ownEmojiCaption}>{props.labels.emojiOwn}</Text>
              <View style={styles.ownEmojiRow}>
                <TextInput
                  key={emojiGen}
                  defaultValue={props.emoji ?? ''}
                  maxLength={8}
                  placeholder="🌱"
                  placeholderTextColor={tokens.faint}
                  accessibilityLabel={props.labels.emojiOwn}
                  spellCheck={false}
                  autoCorrect={false}
                  onChangeText={props.onEmojiText}
                  style={styles.ownEmojiInput}
                  widthFollowsText
                  testID={`${at}-emoji-own`}
                />

                <Pressable
                  role="button"
                  onPress={() => {
                    props.onNoEmoji();
                    setEmojiGen((gen) => gen + 1);
                  }}
                  style={({ hovered }) => [styles.ghostButton, hovered && styles.ghostButtonHovered]}
                  testID={`${at}-emoji-off`}
                >
                  <Text style={styles.ghostButtonText}>{props.labels.emojiNone}</Text>
                </Pressable>
              </View>
            </Pane>
          </View>
        )}

        {activeTab === 'image' && hasPictureTab && (
          <View role="tabpanel" style={[styles.card, styles.picturePane]} testID={`${at}-picture`}>
            <Text style={styles.caption}>{props.labels.pictureChoose}</Text>

            {props.picturePicker}

            {props.catalogue !== null && <Text style={styles.hint}>{props.catalogue.picture.hint}</Text>}

            {(props.picture?.url ?? null) !== null && props.onRemovePicture !== undefined && (
              <Pressable
                role="button"
                onPress={props.onRemovePicture}
                style={({ hovered }) => [styles.ghostButton, hovered && styles.ghostButtonHovered]}
                testID={`${at}-image-off`}
              >
                <Text style={styles.ghostButtonText}>{props.labels.pictureRemove}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
