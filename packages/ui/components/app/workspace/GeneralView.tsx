/**
 * Collaboration › General: one workspace's name, its plan, whether it is
 * this reader's default, and how to end it — `general.blade.php` +
 * `partials/waiver.blade.php`, ported to the workspace vocabulary (plan
 * §1.1 for the controller's own prop shapes; this file is the Tier A VIEW a
 * web container feeds from them).
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()`, this directory's own
 * `FieldRow`/`SettingsHeading`/`SettingsHint`/`PlanCards`/`WaiverPanel`, and
 * `ui/settings/Select` (the Tier A `<select>` stand-in every locale picker on
 * the settings dialog already uses) and `ui/system/{Button,Notice,TextLink}`
 * only. No `document`, no `window`, no `fetch`, no Inertia — every write is a
 * callback the web container supplies and answers with `write.ts`'s `saved()`
 * (plan §2.2); this file knows none of that.
 *
 * ⚠️ THIS FILE'S OWN PROP INTERFACE IS NOT `WorkspaceGeneralProps` FROM PLAN
 * §1.1 — that interface is what `WorkspaceController::show()` sends Inertia.
 * §1.1 does not (and could not) specify a Tier A view's own shape: a view
 * needs controlled-form state, per-write callbacks and per-write error maps
 * that a static server prop bag has no room for — the same gap `ProfileView`
 * closes for `ProfileController::show()`. `GeneralViewProps` below is this
 * batch's own adaptation, kept field-for-field compatible with §1.1 wherever
 * the shape is just DATA (`workspace`, `locales`, `plans`, `waiver`,
 * `deleteHint`, …) so the container (batch 14l) can pass most of it straight
 * through, and adding only what a live form needs on top.
 *
 * ⚠️ THREE THINGS HERE ARE TIER B NODES, INJECTED, NOT BUILT — the same split
 * `ProfileView.tsx` takes for its `avatarPicker`/`zonePicker`/`exportLink`:
 *   - `imagePicker` — `WorkspaceImagePicker.tsx` (plan §1.1's own table): the
 *     thumbnail-as-label, the hidden `<input type="file">`, the choose/upload
 *     control and (when there is a picture) its own remove control. Tier A
 *     has no file input and no way to open one by script (Safari blocks
 *     `input.click()` from anywhere but a real user gesture on a real
 *     element), so the whole interactive block is the container's, not this
 *     file's — this view only draws the heading around it.
 *   - `waiverProofPicker` — passed straight through to `WaiverPanel`'s own
 *     `proofPicker` slot, for the same reason.
 *   - `deleteDialog` — `WorkspaceDeleteDialog.tsx` (plan §1.1's own table):
 *     the UIkit modal's replacement, "a `web/seams.ts` confirm + a typed-name
 *     field". Tier A has no portal and no `<dialog>` (`ConfirmPanel.tsx`'s own
 *     docblock states the general rule); this screen's own danger-zone
 *     modal is consequential enough that the plan keeps it a real overlay
 *     rather than `ConfirmPanel`'s inline reveal, so it is Tier B outright.
 *     This view renders `props.deleteDialog` unconditionally and lets the
 *     node itself decide whether it is visible — the container owns whatever
 *     "open" state feeds that decision; this view only asks it to open, via
 *     `onDeleteOpen`, exactly the shape `PeopleRow.tsx`'s own `onRemove`
 *     already establishes ("fires unconditionally on press; gating it behind
 *     a confirmation is the web container's job").
 *
 * ⚠️ EVERY FORM HOLDS ITS OWN STATE, AND NO `errors`/`old` PROP IS SHARED —
 * plan §1.0f/R3: these writes are `fetch`, not `router.post`, so Inertia's
 * shared `errors` bag never fills for them. The rename field, the language
 * select, the plan radios and the waiver's five fields are all controlled
 * from inside THIS file (or, for the waiver, forwarded into `WaiverPanel`,
 * which already declares the same contract) — a refusal leaves what was
 * typed exactly where it was, which is what `old()` bought Blade for free.
 * Each write's own field errors come back through this file's own
 * `nameError`/`languageError`/`planError`/`waiverErrors` props, never a
 * shared bag.
 *
 * ⚠️ THE RENAME FIELD CLOSES ITSELF ON SUCCESS, NOT ON A DEDICATED PROP. A
 * successful rename changes `props.workspace.name` (the container's next
 * render carries the new value back down); this file listens for exactly
 * that with a `useEffect` keyed on it, matching what a full Blade page reload
 * did for free. A refusal leaves `workspace.name` unchanged, so the field
 * stays open with whatever was typed still in it.
 *
 * ⚠️ `text.cancel` FEEDS THE RENAME FORM'S CANCEL BUTTON EVEN THOUGH BLADE
 * SOURCED THAT STRING FROM THE `js` GROUP (`app.js.confirm_cancel`), NOT A
 * CONTROLLER PROP. Tier A has no translator at all (this file's own rule,
 * stated once here rather than on every string): whatever the STRING'S
 * origin, it reaches this view as a plain prop. The container is free to
 * resolve `text.cancel` from `PijuT`/`js.confirm_cancel` rather than from a
 * new `app.cancel` key — that is a wiring decision below this file, not one
 * this interface makes for it.
 *
 * ⚠️ THE LANGUAGE SELECT DRAWS ITS CAPTION ONCE, MATCHING BLADE. Blade
 * visually hides the `<select>`'s own `<label>` (`uk-hidden`) because the
 * "Language" `<h2>` above it already says so; `ui/settings/Select.tsx` now
 * takes the same `hideLabel` escape hatch `FieldRow` already had (parity fix,
 * work surfaces page 14), and this screen passes it — the outer `FieldRow`'s
 * own hidden caption and `Select`'s own hidden caption both stay in the
 * accessibility tree, off the canvas, so nothing a screen reader needs is
 * lost, and the heading is the only "Language" a sighted reader sees.
 *
 * ⚠️ EVERY `SettingsHeading` ON THIS SCREEN TAKES AN `icon` NODE, MATCHING
 * `general.blade.php`'s `<h2>` GLYPHS (parity fix, work surfaces page
 * 14): `imageIcon` (`fa-image`), `nameIcon` (`fa-building`), `languageIcon`
 * (`fa-globe`), `planIcon` (`fa-gem`),
 * `exportIcon` (`fa-file-export`), `dangerIcon` (`fa-triangle-exclamation`).
 * Every one is optional and a Font Awesome node from the web container, the
 * same split `SettingsHeading.tsx`'s own docblock states — native passes
 * none of them.
 */

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, Notice, TextLink } from '../../system/index';
import { Select } from '../../settings/Select';
import { FieldRow } from './FieldRow';
import { PlanCards, type PlanCardOption } from './PlanCards';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';
import { WaiverPanel, type WaiverStatus } from './WaiverPanel';

export interface GeneralWorkspace {
  id: number;
  name: string;
  plan: string;
  /** `__(Plans::label(plan))` — finished. Not drawn on this screen directly (the app-bar chip carries it), kept for shape parity with plan §1.1. */
  planLabel: string;
  personal: boolean;
  /** `null` is UNLIMITED — never cast, `(int) null` is 0, the opposite meaning. Not read directly here; `text.teamsUsed`/`seatsUsed` already carry it. */
  maxTeams: number | null;
  maxSeats: number | null;
  teams: number;
  seats: number;
  locale: string | null;
  imageUrl: string | null;
  /** `isoFormat('LL')`, or `null` when no deletion is scheduled — formatted server-side, verbatim, never reformatted here. */
  deleteAfter: string | null;
}

/**
 * `Locales::shipped()`/`Locales::name()`, per plan §1.1 — a superset of
 * `ui/settings/Select.tsx`'s own `SelectOption` (which knows only
 * `value`/`label`), because THIS screen's own current choice is resolved
 * server-side onto `current` rather than read off `workspace.locale`
 * directly (§1.1's own note: "the current choice falls back to
 * `config('app.fallback_locale')`, never to `app.locale`" — a workspace with
 * no row stored still has a real current locale, and `current` is where
 * that already-resolved fact lives). Passed straight through to `Select`,
 * whose narrower prop type accepts it structurally.
 */
export interface GeneralLocaleOption {
  value: string;
  label: string;
  current: boolean;
}

/** The waiver form's own values — this file's own local state, forwarded into `WaiverPanel`. */
export interface GeneralWaiverValues {
  organisation: string;
  country: string;
  registry: string;
  registrationNumber: string;
  note: string;
}

export interface GeneralViewProps {
  workspace: GeneralWorkspace;
  /** Presentation only — every write re-asks `assertAdminOf()` server-side. */
  canEdit: boolean;
  /** `workspacesOf()[…].active` for this workspace's id. */
  isDefault: boolean;
  /** `Locales::shipped()` as the value, `Locales::name($code)` as the label — both resolved server-side. */
  locales: GeneralLocaleOption[];
  plans: PlanCardOption[];
  waiver: {
    status: WaiverStatus | null;
    stateLine: string | null;
    renewLine: string | null;
    note: string | null;
    hint: string;
    mayApply: boolean;
    applyLabel: string;
    personalNote: string | null;
    proofHint: string;
    registryPlaceholder: string;
  };
  /** `WorkspaceDeletion::GRACE_DAYS`, already inside `text.danger`'s companion hint. */
  deleteHint: string;
  /** `app.workspace_delete_pending`, with `deleteAfter` already formatted — `null` when nothing is scheduled. */
  deletePendingLine: string | null;
  /** `null` when `!canEdit` or `id === 0`. */
  exportJsonHref: string | null;
  exportCsvHref: string | null;

  /** The last write's own error list — replaces Blade's top-of-page `$errors->any()`. */
  notices?: string[];

  /** Tier B — see this file's own docblock. */
  imagePicker: React.ReactNode;
  /** Tier B — forwarded into `WaiverPanel.proofPicker` unchanged. */
  waiverProofPicker: React.ReactNode;
  /** Tier B — see this file's own docblock. Always rendered; the node itself decides whether it is visible. */
  deleteDialog: React.ReactNode;

  /** Font Awesome nodes from the web container, one per `<h2>` — see this file's own docblock. Native passes none of them. */
  imageIcon?: React.ReactNode;
  nameIcon?: React.ReactNode;
  languageIcon?: React.ReactNode;
  planIcon?: React.ReactNode;
  exportIcon?: React.ReactNode;
  dangerIcon?: React.ReactNode;

  /**
   * Font Awesome nodes for every non-heading glyph `general.blade.php` and
   * `partials/waiver.blade.php` draw (parity fix, work surfaces page 14):
   * `renameIcon` (`fa-pen`), `saveIcon` (`fa-check` — shared by the rename,
   * language and plan Save buttons, matching Blade's own reuse of the same
   * glyph on all three), `isDefaultIcon` (`fa-star`),
   * `deleteIcon` (`fa-trash-can`, the "Delete" trigger only — the modal's own
   * confirm button is `deleteDialog`'s, injected, not drawn here),
   * `deleteCancelIcon` (`fa-rotate-left`), `exportJsonIcon` (`fa-download`),
   * `exportCsvIcon` (`fa-file-csv`), `deletePersonalIcon` (`fa-circle-info`,
   * the personal-workspace note), `waiverIcon` (`fa-hand-holding-heart`,
   * forwarded into `WaiverPanel.icon` unchanged). Every one is optional;
   * native passes none of them.
   */
  renameIcon?: React.ReactNode;
  saveIcon?: React.ReactNode;
  /** `fa-plus` — the personal-workspace "create a workspace" button. */
  createIcon?: React.ReactNode;
  isDefaultIcon?: React.ReactNode;
  deleteIcon?: React.ReactNode;
  deleteCancelIcon?: React.ReactNode;
  exportJsonIcon?: React.ReactNode;
  exportCsvIcon?: React.ReactNode;
  deletePersonalIcon?: React.ReactNode;
  waiverIcon?: React.ReactNode;
  waiverApplyIcon?: React.ReactNode;

  onRename: (name: string) => void;
  renaming?: boolean;
  nameError?: string;

  onSaveLanguage: (locale: string) => void;
  savingLanguage?: boolean;
  languageError?: string;

  onSavePlan: (plan: string) => void;
  savingPlan?: boolean;
  planError?: string;

  onApplyWaiver: (values: GeneralWaiverValues) => void;
  waiverSubmitting?: boolean;
  waiverErrors?: Record<string, string[]>;

  /** "choose a different default" → `/workspace/new#profile-workspaces` — a same-app destination, so a callback, never an href this file would have to intercept (`WaiverPanel.onGoToApply`'s own docblock states the rule this follows). */
  onGoToDefaultWorkspaces: () => void;
  /** A personal workspace never has more than one person, so its plan is not for sale; the way to add people is a new workspace. */
  onCreateWorkspace: () => void;

  /**
   * A host that cannot make the plan change or the waiver application itself
   * (the desktop, A4 of dev-docs/2026-09-24-desktop-settings-and-language.md)
   * sends the reader to where they can: the plan cards are drawn read-only with
   * this one button instead of a choice typed here and then lost, and the
   * waiver shows `WaiverPanel`'s own go-to link. The web never sets either.
   */
  planElsewhere?: { label: string; onPress: () => void };
  waiverElsewhere?: { label: string; onPress: () => void };

  onDeleteOpen: () => void;
  onCancelDelete: () => void;
  cancelingDelete?: boolean;

  text: {
    image: string;
    adminOnly: string;
    name: string;
    rename: string;
    nameHint: string;
    isPersonal: string;
    workspacesIntro: string;
    isDefaultLine: string;
    defaultElsewhere: string;
    language: string;
    languageHint: string;
    plan: string;
    planHint: string;
    teamsUsed: string;
    seatsUsed: string;
    seatMeaning: string;
    planDowngradeNote: string;
    personalInviteHeading: string;
    personalInviteBody: string;
    createWorkspace: string;
    planChange: string;
    exportHeading: string;
    exportHint: string;
    exportJson: string;
    exportCsv: string;
    danger: string;
    deletePendingHint: string;
    deleteCancel: string;
    delete: string;
    deletePersonal: string;
    waiverHeading: string;
    waiverOrganisation: string;
    waiverCountry: string;
    waiverRegistry: string;
    waiverNumber: string;
    waiverProof: string;
    waiverNote: string;
    /** Reused for both the rename form's Save button and the language form's — Blade's own literal `__('Save')` duplication, fixed to `app.save` (plan §1.1). */
    save: string;
    /** The rename form's Cancel button — see this file's own docblock on its `js`-group origin. */
    cancel: string;
  };

  testID?: string;
}

export function GeneralView(props: GeneralViewProps): React.ReactElement {
  const tokens = useTokens();

  const [renameOpen, setRenameOpen] = useState(false);
  const [name, setName] = useState(props.workspace.name);
  const [pendingLocale, setPendingLocale] = useState(
    props.locales.find((option) => option.current)?.value ?? props.locales[0]?.value ?? ''
  );
  const [pendingPlan, setPendingPlan] = useState(props.workspace.plan);

  // "A control that can do nothing is not drawn" (`PeopleRow.tsx`'s own
  // `roleChanged`, the reference this follows) — the language and plan Save
  // buttons below draw only once the pending choice differs from the
  // CURRENT one. Both currents are read straight off props (`locales[].current`,
  // `workspace.plan`), which only move once the container's own `refresh()`
  // lands a successful write — a refusal leaves them exactly where they
  // were, so an in-flight or failed save never hides its own retry.
  const currentLocale = props.locales.find((option) => option.current)?.value ?? props.locales[0]?.value ?? '';
  const languageChanged = pendingLocale !== currentLocale;
  const planChanged = pendingPlan !== props.workspace.plan;

  const [organisation, setOrganisation] = useState('');
  const [country, setCountry] = useState('');
  const [registry, setRegistry] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [waiverNote, setWaiverNote] = useState('');

  // A successful rename changes `workspace.name`; that is this file's own
  // signal to close the reveal, matching what a full Blade reload did for
  // free. A refusal leaves the prop unchanged, so the field stays open with
  // whatever was typed.
  useEffect(() => {
    setRenameOpen(false);
    setName(props.workspace.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspace.name]);

  const styles = StyleSheet.create({
    page: {
      gap: 4,
    },
    nameRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 9.6,
    },
    // A glyph beside a hint or a link that has no `icon` prop of its own
    // (`SettingsHint`, `TextLink`) — the same wrapping `AiView.tsx`'s own
    // `intro` row uses for the identical reason.
    iconRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    nameStatic: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    renameForm: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      marginTop: 4.8,
    },
    input: {
      paddingVertical: 6.4,
      paddingHorizontal: 9.6,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      minWidth: 220,
      outlineStyle: 'none',
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['brick-ink'],
    },
    notesList: {
      gap: 2,
    },
    used: {
      gap: 2,
      marginBottom: 4.8,
    },
    inviteCard: {
      marginTop: 24,
      padding: 16,
      gap: 4,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
    },
    inviteHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 22.5,
      fontWeight: '600',
      color: tokens['ink'],
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 4.8,
    },
    exportRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4.8,
    },
    // ⚠️ `color` IS SET HERE, ON THE PRESSABLE ITSELF, NOT ONLY ON
    // `exportLinkText` BELOW. `exportJsonIcon`/`exportCsvIcon` are raw DOM
    // nodes the web container hands in beside the label (`<i className="fas
    // …">`, never a `<Text>`), and CSS `color` only reaches an icon like that
    // by inheriting from an ancestor that actually sets it — left unset here
    // the icon fell back to the browser's default black (work surfaces page
    // 14 follow-up; `ui/system/Button.tsx` states the same rule).
    exportLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 6.4,
      paddingHorizontal: 12.8,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      color: tokens.ink,
    },
    exportLinkHovered: {
      borderColor: tokens.accent,
    },
    exportLinkText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.page} testID={props.testID ?? 'workspace-general'}>
      {(props.notices ?? []).length > 0 && (
        <Notice tone="danger" testID="workspace-general-notices">
          <View>
            {(props.notices ?? []).map((message) => (
              <Text key={message} style={styles.error}>
                {message}
              </Text>
            ))}
          </View>
        </Notice>
      )}

      {/* ----------------------------------------------------------- image */}
      <SettingsHeading label={props.text.image} icon={props.imageIcon} anchor="workspace-image" testID="workspace-general-image-heading" />
      {props.imagePicker}
      {!props.canEdit && <SettingsHint>{props.text.adminOnly}</SettingsHint>}

      {/* ------------------------------------------------------------ name */}
      <SettingsHeading label={props.text.name} icon={props.nameIcon} anchor="workspace-name" testID="workspace-general-name-heading" />

      <View style={styles.nameRow} testID="workspace-general-name-row">
        <Text style={styles.nameStatic}>{props.workspace.name}</Text>
        {props.canEdit && !renameOpen && (
          <View style={styles.iconRow}>
            {props.renameIcon}
            <TextLink label={props.text.rename} onPress={() => setRenameOpen(true)} testID="workspace-general-rename-open" />
          </View>
        )}
      </View>

      <SettingsHint>{props.text.nameHint}</SettingsHint>

      {props.canEdit && renameOpen && (
        <View>
          <View style={styles.renameForm}>
            <TextInput
              defaultValue={name}
              onChangeText={setName}
              maxLength={255}
              accessibilityLabel={props.text.name}
              autoFocus
              editable={props.renaming !== true}
              style={styles.input}
              testID="workspace-general-rename-input"
            />
            <Button
              label={props.text.save}
              icon={props.saveIcon}
              onPress={() => props.onRename(name)}
              disabled={props.renaming === true}
              testID="workspace-general-rename-save"
            />
            <TextLink
              label={props.text.cancel}
              onPress={() => {
                setName(props.workspace.name);
                setRenameOpen(false);
              }}
              testID="workspace-general-rename-cancel"
            />
          </View>
          {props.nameError !== undefined && (
            <Text style={styles.error} testID="workspace-general-rename-error">
              {props.nameError}
            </Text>
          )}
        </View>
      )}

      <View style={styles.notesList}>
        {props.workspace.personal && <SettingsHint>{props.text.isPersonal}</SettingsHint>}
      </View>

      <SettingsHint>{props.text.workspacesIntro}</SettingsHint>
      {props.isDefault ? (
        <View style={styles.iconRow}>
          {props.isDefaultIcon}
          <SettingsHint>{props.text.isDefaultLine}</SettingsHint>
        </View>
      ) : (
        <TextLink label={props.text.defaultElsewhere} onPress={props.onGoToDefaultWorkspaces} testID="workspace-general-default-elsewhere" />
      )}

      {/* -------------------------------------------------------- language */}
      <SettingsHeading label={props.text.language} icon={props.languageIcon} anchor="workspace-language" testID="workspace-general-language-heading" />
      <SettingsHint>{props.text.languageHint}</SettingsHint>

      {props.canEdit ? (
        <FieldRow label={props.text.language} hideLabel testID="workspace-general-language-field">
          <Select
            label={props.text.language}
            value={pendingLocale}
            options={props.locales}
            onChange={setPendingLocale}
            error={props.languageError}
            disabled={props.savingLanguage === true}
            hideLabel
            testID="workspace-general-language-select"
          />
          {languageChanged && (
            <View style={styles.actionsRow}>
              <Button
                label={props.text.save}
                icon={props.saveIcon}
                onPress={() => props.onSaveLanguage(pendingLocale)}
                disabled={props.savingLanguage === true}
                testID="workspace-general-language-save"
              />
            </View>
          )}
        </FieldRow>
      ) : (
        <SettingsHint testID="workspace-general-language-current">
          {props.locales.find((option) => option.value === pendingLocale)?.label ?? pendingLocale}
        </SettingsHint>
      )}

      {/* A personal workspace has no plan to show: it ends with an invitation instead. */}
      {!props.workspace.personal && <>
      <SettingsHeading label={props.text.plan} icon={props.planIcon} anchor="workspace-plan" testID="workspace-general-plan-heading" />
      <SettingsHint>{props.text.planHint}</SettingsHint>

      <View style={styles.used}>
        <SettingsHint>{props.text.teamsUsed}</SettingsHint>
        <SettingsHint>{props.text.seatsUsed}</SettingsHint>
      </View>
      <SettingsHint>{props.text.seatMeaning}</SettingsHint>

      <PlanCards
        plans={props.plans}
        value={pendingPlan}
        onChange={setPendingPlan}
        disabled={!props.canEdit || props.savingPlan === true || props.planElsewhere !== undefined}
        accessibilityLabel={props.text.plan}
        testID="workspace-general-plan-cards"
      />

      <SettingsHint>{props.text.planDowngradeNote}</SettingsHint>
      {props.planError !== undefined && <Text style={styles.error}>{props.planError}</Text>}

      {props.canEdit && props.planElsewhere !== undefined ? (
        <View style={styles.actionsRow}>
          <Button label={props.planElsewhere.label} icon={props.saveIcon} onPress={props.planElsewhere.onPress} testID="workspace-general-plan-elsewhere" />
        </View>
      ) : props.canEdit ? (
        planChanged && (
          <View style={styles.actionsRow}>
            <Button
              label={props.text.planChange}
              icon={props.saveIcon}
              onPress={() => props.onSavePlan(pendingPlan)}
              disabled={props.savingPlan === true}
              testID="workspace-general-plan-save"
            />
          </View>
        )
      ) : (
        <SettingsHint>{props.text.adminOnly}</SettingsHint>
      )}
      </>}

      {/* ---------------------------------------------------------- waiver */}
      {!props.workspace.personal && <WaiverPanel
        heading={props.text.waiverHeading}
        icon={props.waiverIcon}
        applyIcon={props.waiverApplyIcon}
        status={props.waiver.status}
        stateLine={props.waiver.stateLine}
        renewLine={props.waiver.renewLine}
        note={props.waiver.note}
        hint={props.waiver.hint}
        mayApply={props.waiver.mayApply}
        applyLabel={props.waiver.applyLabel}
        personalNote={props.waiver.personalNote}
        organisation={organisation}
        onOrganisationChange={setOrganisation}
        country={country}
        onCountryChange={setCountry}
        registry={registry}
        onRegistryChange={setRegistry}
        registrationNumber={registrationNumber}
        onRegistrationNumberChange={setRegistrationNumber}
        formNote={waiverNote}
        onFormNoteChange={setWaiverNote}
        proofPicker={props.waiverProofPicker}
        goLabel={props.waiverElsewhere?.label}
        onGoToApply={props.waiverElsewhere?.onPress}
        onSubmit={() =>
          props.onApplyWaiver({ organisation, country, registry, registrationNumber, note: waiverNote })
        }
        submitting={props.waiverSubmitting}
        errors={props.waiverErrors}
        organisationLabel={props.text.waiverOrganisation}
        countryLabel={props.text.waiverCountry}
        registryLabel={props.text.waiverRegistry}
        registryPlaceholder={props.waiver.registryPlaceholder}
        numberLabel={props.text.waiverNumber}
        proofLabel={props.text.waiverProof}
        proofHint={props.waiver.proofHint}
        noteLabel={props.text.waiverNote}
        testID="workspace-general-waiver"
      />}

      {/* ---------------------------------------------------------- export */}
      {props.canEdit && props.workspace.id !== 0 && (
        <View>
          <SettingsHeading label={props.text.exportHeading} icon={props.exportIcon} anchor="workspace-export" testID="workspace-general-export-heading" />
          <SettingsHint>{props.text.exportHint}</SettingsHint>
          <View style={styles.exportRow}>
            {props.exportJsonHref !== null && (
              <Pressable
                href={props.exportJsonHref}
                hrefAttrs={{ download: true }}
                style={({ hovered }) => [styles.exportLink, hovered && styles.exportLinkHovered]}
                testID="workspace-general-export-json"
              >
                {props.exportJsonIcon}
                <Text style={styles.exportLinkText}>{props.text.exportJson}</Text>
              </Pressable>
            )}
            {props.exportCsvHref !== null && (
              <Pressable
                href={props.exportCsvHref}
                hrefAttrs={{ download: true }}
                style={({ hovered }) => [styles.exportLink, hovered && styles.exportLinkHovered]}
                testID="workspace-general-export-csv"
              >
                {props.exportCsvIcon}
                <Text style={styles.exportLinkText}>{props.text.exportCsv}</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      {/* ------------------------------------------------------------ danger zone */}
      {props.canEdit && !props.workspace.personal && (
        <View>
          <SettingsHeading label={props.text.danger} icon={props.dangerIcon} anchor="workspace-delete" testID="workspace-general-danger-heading" />

          {props.deletePendingLine !== null ? (
            <View>
              <Notice tone="warning" testID="workspace-general-delete-pending">
                {props.deletePendingLine}
              </Notice>
              <SettingsHint>{props.text.deletePendingHint}</SettingsHint>
              <View style={styles.actionsRow}>
                <Button
                  label={props.text.deleteCancel}
                  icon={props.deleteCancelIcon}
                  onPress={props.onCancelDelete}
                  disabled={props.cancelingDelete === true}
                  testID="workspace-general-delete-cancel"
                />
              </View>
            </View>
          ) : (
            <View>
              <SettingsHint>{props.deleteHint}</SettingsHint>
              <View style={styles.actionsRow}>
                <Button
                  label={props.text.delete}
                  icon={props.deleteIcon}
                  tone="danger"
                  onPress={props.onDeleteOpen}
                  testID="workspace-general-delete-open"
                />
              </View>
            </View>
          )}
        </View>
      )}
      {props.canEdit && props.workspace.personal && (
        <View style={styles.iconRow}>
          {props.deletePersonalIcon}
          <SettingsHint>{props.text.deletePersonal}</SettingsHint>
        </View>
      )}

      {props.workspace.personal && (
        <View style={styles.inviteCard} testID="workspace-general-invite">
          <Text style={styles.inviteHeading}>{props.text.personalInviteHeading}</Text>
          <SettingsHint>{props.text.personalInviteBody}</SettingsHint>
          <View style={styles.actionsRow}>
            <Button label={props.text.createWorkspace} icon={props.createIcon} onPress={props.onCreateWorkspace} testID="workspace-general-create-workspace" />
          </View>
        </View>
      )}

      {props.deleteDialog}
    </View>
  );
}
