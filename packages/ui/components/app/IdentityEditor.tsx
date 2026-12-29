/**
 * The identity editor's BODY: name, description, the ten colour swatches
 * plus the custom-colour slot, the three face tabs, the icon grid, the
 * emoji grid, the picture pane, the state line and Save. The React twin of
 * `resources/views/app/partials/space-identity-pop.blade.php`, read in full
 * for this port, and of the identity half of `resources/js/app/space-identity.js`
 * (`faceChoice`, `paint()`/`markIcon()`/`markEmoji()`, the save() shape).
 *
 * ⚠️ TIER A. Placement is `web/app/board/MastHost.tsx`'s job (4d) — this
 * component knows nothing about where it sits on screen, only what is
 * inside it. It renders none of `space-identity-pop.blade.php`'s ids
 * (`tasks-identity-*`) — those are captured by `space-identity.js` at
 * import time and would go stale under React's own DOM (see `Mast.tsx`'s
 * docblock for the long version); the CSS classes those ids used to sit
 * beside stay in `app.css` untouched, this file simply does not reach for
 * them (a Tier A `View`/`Text`/`Pressable` has no `className` to give it
 * anyway — the stylesheet survives for whichever Tier B wrapper still wants
 * it, not by this file emitting the same class names).
 *
 * ⚠️ `faceChoice` IS THE ONE THING THIS FILE MUST GET RIGHT. `'' | 'icon' |
 * 'emoji'`, seeded `''` on every mount (this component is mounted fresh each
 * time the popover opens — see `Mast.tsx`'s docblock on why the popovers are
 * not children of `Mast` — so a fresh `useState('')` already IS "reset every
 * time the editor opens", with no extra effort). It is what decides whether
 * `icon`/`emoji` even reach the reported draft: a rename-only save must
 * report `faceChoice: ''` and both fields `null`, because the container
 * cannot recover which tab, if any, the reader actually touched. See
 * `<SCRATCH>/files-props-contract.md`'s "⚠️ The update payload: omitting a
 * key is not sending null" — this file's job stops at reporting `faceChoice`
 * honestly; building the actual `{ icon, icon_emoji }` (or omitting them) is
 * the CONTAINER's job, since it is the container that knows how to turn
 * "faceChoice is not 'icon'" into "the `icon` key is absent from the POST
 * body", not merely `null` in a JS object this file hands it.
 *
 * ⚠️ NO PREVIEW TILE. Blade's panel opens on a live preview
 * (`tasks-identity-preview`) redrawn on every keystroke and swatch/glyph
 * press. The brief for this file lists name, description, swatches, tabs,
 * grids, the picture pane, the state line and Save — not a preview — so this
 * port does not build one. Flagged as a deliberate simplification, not an
 * oversight: restoring it is a product decision for the checkpoint.
 *
 * ⚠️ THE FACE HALF OF THIS PANEL IS NOT DRAWN HERE ANY MORE — IT IS
 * `FacePicker.tsx`, SHARED WITH `SpaceCreate.tsx`. The colour swatches, the
 * custom-hex field and its colour-well slot, the three tabs, both grids and
 * the picture pane all moved there verbatim, keeping every `identity-*`
 * `testID` (the component takes the prefix as a prop for exactly that
 * reason). What is left here is what only the EDITOR means: the name and
 * description fields, the `faceChoice` bookkeeping below, the error line and
 * Save. The product used to pick a board's face in two places with two
 * components that disagreed — one had a picture tab and the other did not,
 * neither could be searched — and this is the half of closing that gap that
 * lives on this side.
 *
 * ⚠️ THE CUSTOM COLOUR IS A HEX TEXT FIELD **AND** A SLOT NOW. `FacePicker`
 * takes an optional `colourPicker` node beside the field; this editor's
 * container (`MastHost.tsx`) does not fill it, because a native colour well
 * was never one of this panel's controls and adding one is a product change
 * rather than a port. `SpaceRequest`'s own rule is
 * `regex:/^#[0-9a-fA-F]{6}$/` and nothing narrower, so the text field remains
 * a complete way to say any colour the server accepts. Flagged for the
 * checkpoint, not decided here.
 *
 * ⚠️ `catalogue === null` IS HANDLED DEFENSIVELY, NOT AS A DESIGNED STATE.
 * `identityCatalogue` is an `Inertia::optional()` prop the container fetches
 * on first open; this component assumes it is already present by the time
 * `MastHost` mounts it (the same way `FocusView.tsx` assumes `task` is only
 * `null` when `empty` says so). A null catalogue draws the name and
 * description fields and nothing else — no crash, but not the expected
 * steady state, and no loading label is drawn (the contract's `MastLabels`
 * carries none, and inventing a browser-composed one was out of scope for
 * this file to decide).
 *
 * ⚠️ THE ICON GRID IS SEARCHABLE HERE, THE SAME WAY IT IS IN THE CREATE DIALOG.
 * `FacePicker` draws the field wherever `labels.search`/`labels.searchNone`
 * carry words, and `SpaceMast::labels()` sends both — so seventy glyphs narrow
 * to one as soon as somebody types. The emoji grid has no field, because an
 * emoji reaches this component as a bare grapheme and a search over graphemes
 * can only ever hide the thing being looked for; `FacePicker`'s own docblock
 * carries the reasoning and what the wire would need to change.
 *
 * ⚠️ AUTOFOCUS, NOT AUTOFOCUS-AND-SELECT. `space-identity.js` calls both
 * `.focus()` and `.select()` on open; `resources/js/ui/system/Field.tsx`'s
 * `TextInput` exposes `autoFocus` (which this file sets on the name field)
 * but no ref this file could call `.select()` through — `Field` does not
 * forward one. The field still focuses; a reader's first keystroke replaces
 * the whole name only on a platform whose native "select all on focus"
 * behaviour does that already (none, today). Flagged rather than adding a
 * ref path `Field` does not expose.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Field } from '@piju/ui/components/system/Field';
import { FacePicker, type FaceTab } from './FacePicker';
import type { MastLabels, SpaceFace } from './Mast';

export interface IdentityColourChoice {
  key: string;
  hex: string;
  label: string;
}

export interface IdentityIconChoice {
  key: string;
  /** A full Font Awesome class string, named only as `props.icon()`'s argument. */
  class: string;
  label: string;
}

export interface IdentityIconGroup {
  group: string;
  /** Already resolved server-side through `app.icon_group_*` — drawn as-is. */
  label: string;
  choices: IdentityIconChoice[];
}

export interface IdentityEmojiGroup {
  group: string;
  /** ⚠️ Also `app.icon_group_*` — there is no `emoji_group_*` key in any locale. */
  label: string;
  choices: string[];
}

export interface IdentityCatalogue {
  colours: IdentityColourChoice[];
  icons: IdentityIconGroup[];
  emoji: IdentityEmojiGroup[];
  picture: { accept: string; maxMb: number; px: number; hint: string };
}

export type IdentityFaceChoice = '' | 'icon' | 'emoji';

/**
 * What this component hands `onSave` — not the wire payload. The container
 * turns this into `{ name, description, color, icon?, icon_emoji? }`,
 * including `icon`/`icon_emoji` only when `faceChoice` says the reader
 * touched that tab. This file never builds that payload itself.
 */
export interface IdentityDraft {
  name: string;
  description: string | null;
  color: string;
  faceChoice: IdentityFaceChoice;
  /** Meaningful only when `faceChoice === 'icon'`. */
  icon: string | null;
  /** Meaningful only when `faceChoice === 'emoji'`. */
  emoji: string | null;
}

export interface IdentityEditorProps {
  /** PHONE-ONLY — web and desktop pass none; output unchanged. `false` keeps
   *  the keyboard shut on a settings screen, where it would cover the form. */
  autoFocus?: boolean;
  name: string;
  description: string;
  color: string | null;
  face: SpaceFace;
  /** `Inertia::optional()` — absent until first open. See this file's own docblock. */
  catalogue: IdentityCatalogue | null;
  /** The real `<input type="file">` a Tier A component cannot render — the container's slot. */
  picturePicker: React.ReactNode;
  onRemovePicture: () => void;
  onSave: (draft: IdentityDraft) => void;
  /** A save is in flight — Save is disabled and shows no distinct spinner (none is specified). */
  busy: boolean;
  /** The container's own read of a refused write — a 422's sentence, or `labels.saveFailed`. */
  error: string | null;
  labels: Pick<
    MastLabels,
    | 'spaceName'
    | 'spaceDescription'
    | 'descriptionPlaceholder'
    | 'colour'
    | 'colourCustom'
    | 'icon'
    | 'faceIcon'
    | 'faceEmoji'
    | 'facePicture'
    | 'emojiOwn'
    | 'emojiNone'
    | 'pictureChoose'
    | 'pictureRemove'
    | 'save'
  > & {
    /**
     * ⚠️ NEITHER IS ON `MastLabels`, AND THAT IS WHY BOTH ARE OPTIONAL — see
     * this file's own docblock. `FacePicker` draws its search field only when
     * `search` carries a word, so an editor whose server does not send one
     * looks exactly as it did before this component was split.
     */
    search?: string;
    searchNone?: string;
  };
  icon: (glyph: string) => React.ReactNode;
  /**
   * PHONE-ONLY — web and desktop pass none; output unchanged. Given, the
   * editor draws no Save of its own and hands its press (and whether it can
   * run) to the host, which puts it in its header — the foot sat below the
   * whole icon picker, out of reach.
   */
  onSaveControl?: (control: { save: () => void; canSave: boolean }) => void;
  testID?: string;
}

export function IdentityEditor(props: IdentityEditorProps): React.ReactElement {
  const tokens = useTokens();

  const [nameValue, setNameValue] = useState(props.name);
  const [descriptionValue, setDescriptionValue] = useState(props.description);
  const [colorValue, setColorValue] = useState(props.color ?? '#667eea');
  const [faceChoice, setFaceChoice] = useState<IdentityFaceChoice>('');
  const [chosenIcon, setChosenIcon] = useState<string | null>(() => {
    if (props.catalogue === null) return null;

    const known = props.catalogue.icons.some((group) => group.choices.some((choice) => choice.class === props.face.class));

    return known ? props.face.class : null;
  });
  const [emojiValue, setEmojiValue] = useState(props.face.emoji ?? '');

  // ⚠️ WHICH TAB IS SHOWING IS `FacePicker`'s, NOT THIS FILE'S — it is the only
  // state that component keeps. This is only the tab it OPENS on, which is
  // still decided from the board's own stored face.
  const initialTab: FaceTab = props.face.kind === 'image' ? 'image' : props.face.kind === 'emoji' ? 'emoji' : 'icon';

  const styles = StyleSheet.create({
    root: {
      gap: 9.6,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens['brick-ink'],
      lineHeight: 18,
    },
    /**
     * ⚠️ THE PANEL SCROLLS AND SAVE USED TO SCROLL WITH IT. The popover is
     * capped (`.tasks-identity-pop`, `max-height: min(30rem, …)`) and the
     * sixteen-icon grid is most of what is inside it, so the one button that
     * commits the edit sat below the fold on every open: you changed a name,
     * looked at the panel, and saw nothing to press. Reported 2026-09-07.
     *
     * ⚠️ THE STICKINESS ITSELF IS CSS, NOT A STYLE HERE, AND THE ATTEMPT IS
     * WORTH RECORDING. `position: 'sticky'` is a react-native-web extension,
     * and `@piju/ui`'s own `assertStyle` refuses it — "React Native has
     * `relative` and `absolute` only" — which is the guard doing exactly its
     * job in a Tier A file. So this bar carries `data-identity-foot` and the
     * KEPT stylesheet makes it stick inside the two popovers that draw it,
     * the same attribute-keyed twin pattern the rest of the product uses for
     * anything react-native-web cannot express. On a phone the attribute is
     * inert and the bar simply scrolls with the panel.
     *
     * ⚠️ THE NEGATIVE INSETS PAY BACK THE POPOVER'S OWN `.8rem` PADDING so the
     * bar spans the full width and sits flush on the bottom edge. Both
     * containers that draw this component use that same padding.
     */
    foot: {
      marginInline: -12.8,
      marginBottom: -12.8,
      paddingInline: 12.8,
      paddingBlock: 9.6,
      gap: 8,
      backgroundColor: tokens.surface,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    save: {
      // Full width, because it is the panel's one commit and a 60px button
      // floated left in a sticky bar reads as an afterthought.
      alignSelf: 'stretch',
      alignItems: 'center',
      paddingBlock: 9,
      paddingInline: 15,
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    saveDisabled: {
      opacity: 0.5,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — Save wears
    // `nl-btn nl-btn-primary nl-btn-sm` (`space-identity-pop.blade.php:245`).
    saveHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    saveText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
  });

  const trimmedName = nameValue.trim();
  const canSave = !props.busy && trimmedName !== '';

  function handleSave(): void {
    if (!canSave) return;

    const trimmedDescription = descriptionValue.trim();

    props.onSave({
      name: trimmedName,
      description: trimmedDescription === '' ? null : trimmedDescription,
      color: colorValue,
      faceChoice,
      icon: faceChoice === 'icon' ? chosenIcon : null,
      emoji: faceChoice === 'emoji' ? (emojiValue.trim() === '' ? null : emojiValue.trim()) : null,
    });
  }

  // The latest draft's save, so the host's header never presses a stale one.
  const latestSave = useRef(handleSave);
  latestSave.current = handleSave;
  const onSaveControl = props.onSaveControl;

  useEffect(() => {
    onSaveControl?.({ save: () => latestSave.current(), canSave });
  }, [onSaveControl, canSave]);

  return (
    <View style={styles.root} testID={props.testID ?? 'identity-editor'}>
      <Field
        label={props.labels.spaceName}
        defaultValue={props.name}
        maxLength={160}
        autoFocus={props.autoFocus ?? true}
        onChangeText={setNameValue}
        testID="identity-name"
      />

      <Field
        label={props.labels.spaceDescription}
        defaultValue={props.description}
        maxLength={1000}
        multiline
        placeholder={props.labels.descriptionPlaceholder}
        onChangeText={setDescriptionValue}
        testID="identity-description"
      />

      {/* ⚠️ EVERY CALLBACK BELOW ALSO SETS `faceChoice`, AND THAT IS THE WHOLE
          REASON THIS FILE STAYS CONTROLLED. `FacePicker` reports a press; only
          this component knows that a press on the emoji grid is what turns a
          rename-only save into one that may carry `icon_emoji`. It is
          deliberately NOT the two-way clearing `SpaceCreate.tsx` does — the
          editor never clears one face against the other, because it never
          sends both: `handleSave` above reads whichever tab `faceChoice`
          names and reports the other as `null`.

          ⚠️ NO `colourPicker` SLOT FILLED HERE — see this file's own docblock;
          the panel never had a native colour well and `MastHost.tsx` does not
          invent one. */}
      <FacePicker
        idPrefix="identity"
        catalogue={props.catalogue}
        colour={colorValue}
        onColour={(next) => setColorValue(next ?? '')}
        iconClass={chosenIcon}
        onIcon={(glyph) => {
          setChosenIcon(glyph);
          setFaceChoice('icon');
        }}
        emoji={emojiValue === '' ? null : emojiValue}
        onEmoji={(value) => {
          setEmojiValue(value);
          setFaceChoice('emoji');
        }}
        onEmojiText={(text) => {
          setEmojiValue(text.trim());
          setFaceChoice('emoji');
        }}
        onNoEmoji={() => {
          setEmojiValue('');
          setFaceChoice('emoji');
        }}
        picture={{ url: props.face.kind === 'image' ? props.face.url : null }}
        picturePicker={props.picturePicker}
        onRemovePicture={props.onRemovePicture}
        initialTab={initialTab}
        labels={{
          colour: props.labels.colour,
          colourCustom: props.labels.colourCustom,
          icon: props.labels.icon,
          faceIcon: props.labels.faceIcon,
          faceEmoji: props.labels.faceEmoji,
          facePicture: props.labels.facePicture,
          emojiOwn: props.labels.emojiOwn,
          emojiNone: props.labels.emojiNone,
          pictureChoose: props.labels.pictureChoose,
          pictureRemove: props.labels.pictureRemove,
          search: props.labels.search,
          searchNone: props.labels.searchNone,
        }}
        icon={props.icon}
      />

      {/* The refusal rides in the bar with the button it refused, so a reader
          who has scrolled to press Save does not have to scroll back to find
          out why nothing happened. */}
      {props.onSaveControl && props.error === null ? null : <View style={styles.foot} dataSet={{ identityFoot: '' }} testID="identity-foot">
        {props.error !== null && (
          <Text style={styles.error} testID="identity-state">
            {props.error}
          </Text>
        )}

        {props.onSaveControl ? null : (
          <Pressable
            role="button"
            disabled={!canSave}
            onPress={handleSave}
            style={({ hovered }) => [styles.save, hovered && styles.saveHovered, !canSave && styles.saveDisabled]}
            testID="identity-save"
          >
            <Text style={styles.saveText}>{props.labels.save}</Text>
          </Pressable>
        )}
      </View>}
    </View>
  );
}
