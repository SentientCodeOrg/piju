/**
 * The Space settings screen's props — the shapes every Tier A leaf under
 * `ui/app/spaceSettings/` and the Tier B container agree on. Owned by batch
 * 9b1, read by 9b2 and 9c. Every field here mirrors
 * `SpaceSettingsController::settingsProps()` (`<SCRATCH>/space-settings-props-
 * contract-v2.md` §2.1) — nothing here is invented, and nothing there is
 * missing from here.
 *
 * ⚠️ `text`, NOT `labels`. Every other crossed screen calls its copy bag
 * `labels`; on this one screen `labels` is a domain noun (the Labels pane's
 * own rows, and the controller's own variable name). Rows keep `labels`; the
 * copy bag is `text` — deliberate, once, here (§2.1's own note).
 *
 * ⚠️ `SpaceSettingsText` IS NOT SPELLED OUT IN THE CONTRACT DOCUMENT — only
 * its dotted paths are, in §2.2's table. The interfaces below are built from
 * that table, one group per pane, so every batch reading this file gets the
 * exact same shape rather than five slightly different guesses.
 */

/** The screen's six panes, in the order the strip draws them. */
export type SpaceSettingsTabKey = 'sections' | 'labels' | 'fields' | 'tabs' | 'share' | 'space';

export interface SpaceSettingsTab {
  key: SpaceSettingsTabKey;
  /** Finished, already gated: the array holds 3 for an editor, 6 for an owner of a shared board. */
  label: string;
  /** Font Awesome name, drawn through the `icon` render prop. */
  icon: string;
}

/**
 * A colour, and whether "none" is one of its answers.
 *
 * ⚠️ THREE STATES, NOT TWO — `colour-pick.blade.php`'s `$pickOn = !isset($colored)
 * || $colored` makes the parameter's ABSENCE a third meaning:
 *   `true`  — a colour is set: filled dot, `data-colored="1"`.
 *   `false` — explicitly none: hollow dot (`.is-blank`), `data-colored="0"`.
 *   `null`  — this control has no "none": labels, whose picker is included
 *             without `colored` at all.
 * `hex` is NEVER null: the partial falls back to `SpaceColours::FALLBACK`
 * (`#667eea`) so the dot has something to paint and the picker something to
 * open on, even when `colored` is false.
 */
export interface ColourValue {
  hex: string;
  colored: boolean | null;
}

export interface SectionRow {
  id: number;
  name: string;
  colour: ColourValue;
  isDone: boolean;
  /** Trimmed; '' when there is none. */
  description: string;
}

export interface LabelRow {
  id: number;
  name: string;
  colour: ColourValue; // `colored` is always null here
  /**
   * `space_id === null`. UNREACHABLE FROM THIS CONTROLLER — `Label::where('space_id',
   * $found->id)` means this is always `false` on this screen. The chip is
   * ported because the markup is ported; it is not a state the page can
   * receive. Nothing gates the name input on it either — that is `canEdit`
   * alone.
   */
  orgWide: boolean;
}

export type FieldType = 'text' | 'number' | 'date' | 'select' | 'checkbox';

export interface FieldChoice {
  label: string;
  colour: ColourValue;
}

export interface FieldRow {
  id: number;
  name: string;
  type: FieldType;
  /** `__('app.field_type_' . type)` — stated, never editable. */
  typeLabel: string;
  isSelect: boolean;
  /** [] unless isSelect. */
  choices: FieldChoice[];
}

export interface FieldTemplateButton {
  key: string; // status | health | effort | review | waiting_on
  label: string; // __('app.template_' . key)
  /** The field already made from it, or null. Non-null means aria-disabled, never `disabled`. */
  addedAs: string | null;
  /** `__('app.field_template_already', ['name' => addedAs])`; null when addedAs is null. */
  addedTitle: string | null;
}

export interface ViewTabRow {
  key: string; // SpaceTabs::CATALOGUE key
  label: string; // __(CATALOGUE[key][1])
  icon: string; // CATALOGUE[key][0]
  /** In SpaceTabs::FLOOR — a chip, no control. */
  fixed: boolean;
  on: boolean;
}

export interface Option {
  value: string;
  label: string;
}

export interface Publication {
  url: string;
  view: string;
  title: string; // '' when null
  showAssignees: boolean;
  showCompleted: boolean;
  locked: boolean;
  /**
   * The finished sentence — `publish_last_seen` with the reader-zone time, or
   * `publish_never_seen`. NOT recomputed after a save, and the write answer
   * does not carry it — see `PublishPayload`/`repainted()` in the container.
   */
  seen: string;
}

/** __('app.colour_' . key) */
export interface PaletteSwatch {
  hex: string;
  label: string;
}

/**
 * Every `maxlength` the Blade markup carries, by the control it caps. All are
 * server truths, not decoration: four of them are refusals and two are silent
 * truncations, and a port without them turns a keystroke the browser refused
 * into a request the server refuses.
 */
export interface SpaceSettingsCaps {
  /** 120. `SectionRequest::rules()` `name` `max:120` -> 422. */
  sectionName: number;
  /** 60. `LabelRequest::rules()` `name` `max:60` -> 422. */
  labelName: number;
  /** 60. `FieldDefinitionRequest::rules()` `name` `max:60` -> 422. */
  fieldName: number;
  /** 60. `FieldDefinitionRequest::rules()` `options.*.label` `max:60` -> 422. */
  choiceLabel: number;
  /** 160. `PublishedSpace::TITLE_MAX`; `SpacePublication::title()` `mb_substr()`s — SILENT truncation. */
  publishTitle: number;
  /** 1000. `TaskSpaceService::MAX_SECTION_DESCRIPTION`; the service `mb_substr()`s — SILENT truncation. */
  description: number;
}

/** `SectionNote`'s own three sentences — `text.sections.note`. */
export interface SectionNoteText {
  /** `app.js.section_description` — the written textarea's aria-label, and the "open" button's aria-label when there is text to read. */
  open: string;
  /** `app.js.section_add_description` — the empty state's glyph button, both aria-label and tooltip. */
  add: string;
  /** `app.js.section_description_placeholder`. */
  placeholder: string;
}

export interface SectionsText {
  heading: string;
  hint: string;
  moveUp: string;
  moveDown: string;
  colour: string;
  nameLabel: string;
  doneChip: string;
  toggleDone: string;
  /** The delete button's only explanation — its own accessible name is `delete` below. */
  deleteHint: string;
  delete: string;
  empty: string;
  newPlaceholder: string;
  add: string;
  note: SectionNoteText;
}

export interface LabelsText {
  heading: string;
  hint: string;
  /** The label dot's and the new-label dot's accessible name. */
  colour: string;
  nameLabel: string;
  orgWide: string;
  empty: string;
  newPlaceholder: string;
  /**
   * `app.delete` — the remove button's accessible name. §2.2's table folds
   * every `app.delete` call site (sections, labels, fields, space, the
   * choice editor) under one row keyed `sections.delete`; this file gives
   * `LabelsPane` its own copy of the same string instead, following the
   * `colour` precedent the table states explicitly ("`text.sections.colour`
   * is not reachable from `LabelsPane`") — a pane reaches into its own bag
   * only.
   */
  delete: string;
  /** `app.add` — the add form's submit. Its own copy, like `delete`. */
  add: string;
}

export interface FieldsText {
  heading: string;
  hint: string;
  templatesHint: string;
  nameLabel: string;
  namePlaceholder: string;
  typeLabel: string;
  empty: string;
  choicesLabel: string;
  /** The choice dot's accessible name — never `text.sections.colour`. */
  colour: string;
  addChoice: string;
  clearColour: string;
  /** `app.delete` — see `LabelsText.delete`'s docblock for why every pane keeps its own copy. */
  delete: string;
  /** `app.add` — the add form's submit. Its own copy, like `delete`. */
  add: string;
}

/** The colour popover's own two sentences, shared by every `ColourDot` on the screen. */
export interface ColourText {
  /** The native `<input type="color">` escape hatch's title AND aria-label. */
  custom: string;
  /** The popover's own `role="dialog"` name. */
  dialog: string;
}

export interface ViewTabsText {
  heading: string;
  hint: string;
  offHint: string;
  alwaysShown: string;
  toggle: string;
}

export interface ShareText {
  heading: string;
  hint: string;
  securityNote: string;
  addressLabel: string;
  copy: string;
  open: string;
  viewLabel: string;
  viewHint: string;
  titleLabel: string;
  titleHint: string;
  showAssignees: string;
  showAssigneesHint: string;
  showCompleted: string;
  passphraseLabel: string;
  passphrasePlaceholder: string;
  lockedOn: string;
  lockedOff: string;
  passphraseClear: string;
  publishDo: string;
  saveLabel: string;
  dangerZone: string;
  regenerateHint: string;
  regenerate: string;
  regenerateConfirm: string;
  revoke: string;
  revokeConfirm: string;
  saved: string;
  regenerated: string;
  revoked: string;
  copied: string;
  copyFailed: string;
  /**
   * §2.4: the container's `repainted()` uses this once — the first publish of
   * a board nobody has published before, where there is no previous `seen`
   * sentence to carry forward.
   */
  neverSeen: string;
  /** The confirm dialog's own button — `app.js.publish_regenerate`, which
   *  names the act, not the pane's short `feed_regenerate`. */
  regenerateGo: string;
  /** Its twin for revoke — `app.js.publish_revoke`. */
  revokeGo: string;
}

export interface SpaceText {
  heading: string;
  hint: string;
  dangerZone: string;
  archiveHint: string;
  restore: string;
  archive: string;
  /** `app.delete` — see `LabelsText.delete`'s docblock for why every pane keeps its own copy. */
  delete: string;
  duplicate: string;
  saveAsTemplate: string;
  /** Server-built `app.copy_of` with this board's name. */
  copyName: string;
  copyAccess: string;
  duplicateGo: string;
  saveTemplateGo: string;
  templateName: string;
  templateDescription: string;
  templateSaved: string;
  cancel: string;
  parts: {
    sections: string;
    labels: string;
    fields: string;
    saved_views: string;
    tabs: string;
  };
}

export const SPACE_STRUCTURE_PARTS = ['sections', 'labels', 'fields', 'saved_views', 'tabs'] as const;

export type SpaceStructurePart = (typeof SPACE_STRUCTURE_PARTS)[number];

export interface SpaceDuplicateDraft {
  name: string;
  parts: SpaceStructurePart[];
  copyAccess: boolean;
}

export interface SpaceTemplateDraft {
  name: string;
  description: string;
  parts: SpaceStructurePart[];
}

export interface ConfirmText {
  go: string;
  section: string;
  sectionCost: string;
  label: string;
  labelCost: string;
  field: string;
  fieldCost: string;
  space: string;
  spaceBody: string;
  choicesGone: string;
  choicesGoneBody: string;
  choicesGoneGo: string;
}

export interface WarnText {
  needsChoices: string;
  saveFailed: string;
}

export interface PageText {
  /** The tablist's own accessible name. */
  settings: string;
  /** The back button's label. */
  back: string;
}

export interface SpaceSettingsText {
  page: PageText;
  sections: SectionsText;
  labels: LabelsText;
  fields: FieldsText;
  colour: ColourText;
  viewTabs: ViewTabsText;
  share: ShareText;
  space: SpaceText;
  confirm: ConfirmText;
  warn: WarnText;
}

export interface SpaceSettingsData {
  space: { id: number; name: string; isPersonal: boolean; isDemo: boolean; archived: boolean };
  backHref: string;
  crumb: string;
  visibilityLabel: string;
  canEdit: boolean;
  canManage: boolean;
  tabs: SpaceSettingsTab[];
  sections: SectionRow[];
  labels: LabelRow[];
  fields: FieldRow[];
  fieldTypes: Option[];
  fieldTemplates: FieldTemplateButton[];
  viewTabs: ViewTabRow[]; // [] when the Tabs pane is not drawn
  publication: Publication | null;
  publishViews: Option[]; // [] when the Share pane is not drawn
  palette: PaletteSwatch[];
  defaultColour: string; // SpaceColours::FALLBACK
  caps: SpaceSettingsCaps;
  text: SpaceSettingsText;
}
