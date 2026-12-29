/**
 * `App/Workspace/General` — the container. `GET /workspace`.
 *
 * `GeneralView` (Tier A, `resources/js/ui/app/workspace/GeneralView.tsx`)
 * draws the picture, the name, the language, single sign-on, the plan, the
 * export links, the danger zone and the not-for-profit waiver; this file is
 * everything a Tier A view cannot own — Inertia, the app bar, the section
 * shell, `write.ts`'s eight writes and the two Tier B nodes (`ImagePicker`,
 * `DeleteDialog`) the view's own docblock names as injected.
 *
 * ⚠️ EVERY SUCCESSFUL WRITE RE-ASKS THE PAGE, NEVER PATCHES LOCAL STATE.
 * `router.visit(window.location.href, { only, preserveState, preserveScroll,
 * preserveUrl })` — never `router.reload()` — matches `Home.tsx`'s own rule:
 * this page too carries `?workspace=` in its URL, and `reload()`'s
 * `shouldSetPage()` ignores the query string. `GeneralView`'s own `useEffect`
 * on `workspace.name` is what closes the rename field once the fresh prop
 * arrives — this file does not toggle any "renaming" UI state itself beyond
 * the in-flight `renaming`/`savingLanguage`/`savingPlan`/`waiverSubmitting`/
 * `cancelingDelete` booleans a `saved()` call is in flight for.
 *
 * ⚠️ A PLAN CHANGE ALSO CHANGES `text` — `WorkspaceController::generalText()`
 * bakes the plan's own `maxTeams`/`maxSeats` INTO `text.teamsUsed`/
 * `text.seatsUsed` as finished sentences, so `plans` and `workspace` are not
 * the whole of what a plan write invalidates; the re-ask after
 * `onSavePlan`/`onApplyWaiver`(none)/`onDeleteOpen`(none) lists `text` too
 * where the write can move a number inside one of those sentences.
 *
 * ⚠️ `notices` IS THE LAST WRITE'S OWN MESSAGE, NOT A GROWING LOG. Every
 * write on this screen already has its own field slot (`nameError`,
 * `languageError`, `planError`, `waiverErrors`) except the picture upload,
 * whose refusal has nowhere else to go — `ImagePicker.onError` is what
 * populates `notices`, matching the top-of-page `$errors->any()` list Blade
 * drew for exactly that case (`general.blade.php:41-50`).
 *
 * ⚠️ A SUCCESS TOAST IS SAID HERE, NOT READ FROM `flash`. `settingsSaved()`'s
 * panel branch reads the session flash and CLEARS it in the same call
 * (`AnswersSettingsPanel::settingsSaved()`'s own docblock), so the sentence
 * this write set never reaches a later Inertia visit's `flash` prop —
 * `useFlash(flash)` only ever catches a flash left by a full navigation
 * (the `create()` redirect that lands here, say). Every write's own
 * success message is said through `seams.ts`'s `flash()` the moment it comes
 * back, aliased `sayFlash` here to keep it apart from the `flash` PROP.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { GeneralView, type GeneralViewProps, type GeneralWaiverValues } from '@piju/ui/components/app/workspace/GeneralView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { DeleteDialog } from '../../../app/workspace/DeleteDialog';
import { ImagePicker } from '../../../app/workspace/ImagePicker';
import { flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { saved } from '../../../write';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  workspace: GeneralViewProps['workspace'];
  isDefault: boolean;
  locales: GeneralViewProps['locales'];
  plans: GeneralViewProps['plans'];
  waiver: GeneralViewProps['waiver'];
  deleteHint: string;
  deletePendingLine: string | null;
  exportJsonHref: string | null;
  exportCsvHref: string | null;
  /** `App\Services\WorkspaceImage::acceptAttribute()` — never hard-coded here, so the picker and the hint beside it cannot disagree with the server. */
  imageAccept: string;
  text: GeneralViewProps['text'] & {
    imageHint: string;
    imageFormats: string;
    imageChoose: string;
    imageRemove: string;
    deleteFor: string;
    deleteTakesTeams: string;
    deleteTakesPeople: string;
    deleteTakesWork: string;
    deleteConfirmLabel: string;
    deleteDo: string;
  };
}>;

const RELOAD_AFTER_PLAN = ['workspace', 'plans', 'text'];
// ⚠️ EVERY LOCALE-DEPENDENT PROP, NOT JUST THE TWO THE WRITE NAMES. Saving
// the workspace's language can change the READER'S OWN locale — `SetUserLocale`
// falls through to the workspace's language for an admin with no personal
// one of their own — so this is the one write on this screen that can move
// every sentence on the page at once, not merely the field it targets.
// `chrome` is the shared prop `App\Services\Chrome` puts on every Inertia
// response; re-asking it here is the same seam `Rail.tsx`/`MastHost.tsx` use
// after a write that can relabel the rail, not a mechanism invented for this
// screen.
const RELOAD_AFTER_LANGUAGE = ['workspace', 'locales', 'plans', 'waiver', 'deleteHint', 'deletePendingLine', 'text', 'chrome'];
const RELOAD_AFTER_IMAGE = ['workspace'];
const RELOAD_AFTER_WAIVER = ['waiver'];
const RELOAD_AFTER_DELETE = ['workspace', 'deleteHint', 'deletePendingLine'];
const RELOAD_AFTER_RENAME = ['workspace', 'isDefault'];

export default function General(props: Props): React.ReactElement {
  const { title, url, flash, workspaceId, workspaceQuery, canEdit, workspace, isDefault, locales, plans, waiver, deleteHint, deletePendingLine, exportJsonHref, exportCsvHref, imageAccept, text } = props;

  useChrome(url, title, 'workspace-general');
  useFlash(flash);

  const [notices, setNotices] = useState<string[]>([]);

  const [renaming, setRenaming] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageError, setLanguageError] = useState<string | undefined>(undefined);

  const [savingPlan, setSavingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | undefined>(undefined);

  const [waiverSubmitting, setWaiverSubmitting] = useState(false);
  const [waiverErrors, setWaiverErrors] = useState<Record<string, string[]> | undefined>(undefined);
  const [waiverProofFile, setWaiverProofFile] = useState<File | null>(null);

  const [cancelingDelete, setCancelingDelete] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  function refresh(only: string[]): void {
    router.visit(window.location.href, { only, preserveState: true, preserveScroll: true, preserveUrl: true });
  }

  async function onRename(name: string): Promise<void> {
    setRenaming(true);
    setNameError(undefined);

    const result = await saved('/workspace', { tenant_id: workspaceId, name });

    setRenaming(false);

    if (result.kind === 'refused') {
      setNameError(result.error ?? t('settings_save_failed'));

      return;
    }

    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(RELOAD_AFTER_RENAME);
  }

  async function onSaveLanguage(locale: string): Promise<void> {
    setSavingLanguage(true);
    setLanguageError(undefined);

    const result = await saved('/workspace/language', { tenant_id: workspaceId, locale });

    setSavingLanguage(false);

    if (result.kind === 'refused') {
      setLanguageError(result.error ?? t('settings_save_failed'));

      return;
    }

    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(RELOAD_AFTER_LANGUAGE);
  }

  async function onSavePlan(plan: string): Promise<void> {
    setSavingPlan(true);
    setPlanError(undefined);

    const result = await saved('/workspace/plan', { tenant_id: workspaceId, plan });

    setSavingPlan(false);

    if (result.kind === 'refused') {
      setPlanError(result.error ?? t('settings_save_failed'));

      return;
    }

    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(RELOAD_AFTER_PLAN);
  }

  async function onApplyWaiver(values: GeneralWaiverValues): Promise<void> {
    setWaiverSubmitting(true);
    setWaiverErrors(undefined);

    const form = new FormData();
    form.append('tenant_id', String(workspaceId));
    form.append('organisation_name', values.organisation);
    form.append('country', values.country);
    form.append('registry', values.registry);
    form.append('registration_number', values.registrationNumber);

    if (values.note !== '') {
      form.append('note', values.note);
    }

    if (waiverProofFile !== null) {
      form.append('proof', waiverProofFile);
    }

    const result = await saved('/workspace/nonprofit', form);

    setWaiverSubmitting(false);

    if (result.kind === 'refused') {
      setWaiverErrors(result.errors);
      setNotices(result.error !== null ? [result.error] : []);

      return;
    }

    setWaiverProofFile(null);
    setNotices([]);
    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(RELOAD_AFTER_WAIVER);
  }

  function onGoToDefaultWorkspaces(): void {
    router.visit('/workspace/new#profile-workspaces');
  }

  function onCreateWorkspace(): void {
    router.visit('/workspace/new');
  }

  function onCancelDelete(): void {
    setCancelingDelete(true);

    void saved(`/workspace/${workspaceId}/delete/cancel`, {}).then((result) => {
      setCancelingDelete(false);

      if (result.kind === 'refused') {
        setNotices([result.error ?? t('settings_save_failed')]);

        return;
      }

      setNotices([]);
      if (result.message !== null) sayFlash(result.message, 'success');
      refresh(RELOAD_AFTER_DELETE);
    });
  }

  const imagePicker = (
    <ImagePicker
      workspaceId={workspaceId}
      imageUrl={workspace.imageUrl}
      canEdit={canEdit}
      uploadUrl="/workspace/image"
      removeUrl="/workspace/image/remove"
      accept={imageAccept}
      text={{
        image: text.image,
        imageHint: text.imageHint,
        imageFormats: text.imageFormats,
        imageChoose: text.imageChoose,
        imageRemove: text.imageRemove,
        adminOnly: text.adminOnly,
      }}
      onSaved={(message) => {
        setNotices([]);
        if (message !== null) sayFlash(message, 'success');
        refresh(RELOAD_AFTER_IMAGE);
      }}
      onError={(message) => setNotices([message])}
    />
  );

  const waiverProofPicker = (
    <input
      className="uk-input uk-form-small"
      id="nonprofit-proof"
      type="file"
      accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*"
      disabled={waiverSubmitting}
      onChange={(event) => setWaiverProofFile(event.target.files?.[0] ?? null)}
    />
  );

  // ⚠️ CONTROLLED — `GeneralView` draws its OWN "Delete" trigger button
  // (`onDeleteOpen`) and renders `deleteDialog` unconditionally beside it.
  // `DeleteDialog`'s own trigger is switched off here (`open`/`onOpenChange`
  // supplied) so the page shows exactly one "Delete" control, not two — see
  // `DeleteDialog.tsx`'s own docblock.
  const deleteDialog = (
    <DeleteDialog
      workspaceName={workspace.name}
      deleteUrl={`/workspace/${workspaceId}/delete`}
      text={{
        delete: text.delete,
        deleteFor: text.deleteFor,
        deleteTakesTeams: text.deleteTakesTeams,
        deleteTakesPeople: text.deleteTakesPeople,
        deleteTakesWork: text.deleteTakesWork,
        deleteConfirmLabel: text.deleteConfirmLabel,
        deleteDo: text.deleteDo,
        cancel: text.cancel,
      }}
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      onScheduled={(message) => {
        setNotices([]);
        setDeleteOpen(false);
        if (message !== null) sayFlash(message, 'warning');
        refresh(RELOAD_AFTER_DELETE);
      }}
      onError={(message) => setNotices([message])}
    />
  );

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{workspace.name}</span>
            <span className="dot" />
            <span>{workspace.planLabel}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            <GeneralView
              workspace={workspace}
              canEdit={canEdit}
              isDefault={isDefault}
              locales={locales}
              plans={plans}
              waiver={waiver}
              deleteHint={deleteHint}
              deletePendingLine={deletePendingLine}
              exportJsonHref={exportJsonHref}
              exportCsvHref={exportCsvHref}
              notices={notices}
              imagePicker={imagePicker}
              waiverProofPicker={waiverProofPicker}
              deleteDialog={deleteDialog}
              imageIcon={<i className="fas fa-image" aria-hidden="true" />}
              nameIcon={<i className="fas fa-building" aria-hidden="true" />}
              languageIcon={<i className="fas fa-globe" aria-hidden="true" />}
              planIcon={<i className="fas fa-gem" aria-hidden="true" />}
              exportIcon={<i className="fas fa-file-export" aria-hidden="true" />}
              dangerIcon={<i className="fas fa-triangle-exclamation" aria-hidden="true" />}
              renameIcon={<i className="fas fa-pen" aria-hidden="true" />}
              saveIcon={<i className="fas fa-check" aria-hidden="true" />}
              createIcon={<i className="fas fa-plus" aria-hidden="true" />}
              isDefaultIcon={<i className="fas fa-star" aria-hidden="true" />}
              deleteIcon={<i className="fas fa-trash-can" aria-hidden="true" />}
              deleteCancelIcon={<i className="fas fa-rotate-left" aria-hidden="true" />}
              exportJsonIcon={<i className="fas fa-download" aria-hidden="true" />}
              exportCsvIcon={<i className="fas fa-file-csv" aria-hidden="true" />}
              deletePersonalIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
              waiverIcon={<i className="fas fa-hand-holding-heart" aria-hidden="true" />}
              waiverApplyIcon={<i className="fas fa-paper-plane" aria-hidden="true" />}
              onRename={onRename}
              renaming={renaming}
              nameError={nameError}
              onSaveLanguage={onSaveLanguage}
              savingLanguage={savingLanguage}
              languageError={languageError}
              onSavePlan={onSavePlan}
              savingPlan={savingPlan}
              planError={planError}
              onApplyWaiver={onApplyWaiver}
              waiverSubmitting={waiverSubmitting}
              waiverErrors={waiverErrors}
              onGoToDefaultWorkspaces={onGoToDefaultWorkspaces}
              onCreateWorkspace={onCreateWorkspace}
              onDeleteOpen={() => setDeleteOpen(true)}
              onCancelDelete={onCancelDelete}
              cancelingDelete={cancelingDelete}
              text={text}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
