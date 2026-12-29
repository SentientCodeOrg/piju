/**
 * Account › Profile — the Tier B container both hosts draw.
 *
 * ⚠️ THE CONTAINER IS THE SHARED UNIT, NOT ONLY THE VIEW —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.4. The dialog's pane
 * renders this with props from its own fetch; the full page at
 * `/account/profile` renders it from `resources/js/web/screens/Account/
 * Profile.tsx`. The form logic exists once, here.
 *
 * ⚠️ FOUR WRITES, FOUR HOOKS, FOUR DRAFT KEYS. `useSettingsForm`'s first
 * argument is the key its draft is filed under (`drafts.ts`), so four forms
 * sharing the tab's own key would read each other's drafts back as their own
 * `values` — the identity form's five fields would be posted to
 * `/account/profile/avatar` by the picker on the first upload after a
 * keystroke. Only the identity form uses the bare tab key, because it is the
 * only one with anything worth keeping across a trip to another tab; the
 * other three never call `setData` and so never write a draft at all.
 *
 * ⚠️ NOT `useForm`, AND NOT `router.post` — §3.3, and `useSettingsForm`'s own
 * docblock. An Inertia post carries `X-Inertia`, which forces a redirect-back
 * for validation; right for a screen with an Inertia app around it, wrong for
 * a dialog on a Blade page that has none.
 *
 * ⚠️ `reload` IS REWRITTEN TO THE DOCUMENT'S OWN URL BEFORE IT IS FORWARDED,
 * AND ONLY FOR THE IDENTITY FORM. A language change means every sentence
 * already on screen was chosen under the old locale, including the ones in
 * the page UNDER the dialog — so the reload has to be of THAT page, and the
 * server cannot know which one it is (the dialog opens over anything, and
 * `Referer` is not a target this codebase reads: see
 * `ProfileController::language()`'s own ⚠️). The server names
 * `/account/profile`, which is right for the full page and is the answer the
 * phone will get; this is the one place that knows better, and it only ever
 * substitutes the URL the reader is already on — never one from a payload.
 * The account deletion's `reload: '/'` is deliberately NOT rewritten: it is a
 * destination, not a refresh.
 *
 * ⚠️ THE PICTURE IS ECHOED LOCALLY AS WELL AS ANNOUNCED. `shell.avatar` tells
 * the HOST to redraw the chrome's face (§3.3's table); the tab's own props
 * came from a fetch that has already happened and would keep showing the old
 * photo until the dialog was closed and reopened. Blade got this for free by
 * redirecting; here it is one piece of state seeded from the props and moved
 * by the answer.
 */

import React, { useRef, useState } from 'react';

import {
  ProfileView,
  type PendingEmailChange,
  type ProfileFormValues,
  type ProfileLabels,
  type ProfilePerson,
} from '@piju/ui/components/settings/ProfileView';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { AvatarPicker, AvatarUploadButton } from '../leaves/AvatarPicker';
import { ZonePicker, type ZoneOption } from '../leaves/ZonePicker';
import { useSettingsOpen } from '../open';
import { post } from '../../write';
import { useSettingsForm, type SettingsAnswer } from '../useSettingsForm';
import type { SettingsTabContainerProps } from './index';

/** The tab key, which is also the identity form's draft key. */
export const TAB = 'account-profile';

/** What `ProfileController::show()` answers with, JSON branch and page alike. */
export interface ProfileTabProps {
  person: ProfilePerson;
  avatar: { url: string | null; initials: string; accept: string };
  locales: SelectOption[];
  zones: ZoneOption[];
  /** `monday|sunday|saturday` — dev-docs/2026-09-25-week-start-and-time-format.md §7 P1. */
  weekStarts: SelectOption[];
  /** `auto|24h|12h` */
  timeFormats: SelectOption[];
  exportUrl: string;
  urls: {
    save: string;
    avatar: string;
    avatarRemove: string;
    delete: string;
    /** Optional only so the older fixtures in this file's own tests still typecheck. */
    emailResend?: string;
    emailCancel?: string;
  };
  /** A change already asked for, waiting on the new address — see `ProfileView`'s own docblock on it. */
  pendingEmail?: PendingEmailChange;
  /**
   * ⚠️ `timezoneNarrow` IS NOT ON `ProfileLabels`. That interface is
   * `ProfileView`'s own contract, and the truncation row's sentence never
   * reaches `ProfileView` — it goes straight from here into `ZonePicker`'s
   * `narrowLabel` prop, the same way `timezoneSearch` already does. Widening
   * `ProfileLabels` for a string `ProfileView` never renders would be the
   * wrong file learning about it.
   */
  labels: ProfileLabels & { timezoneNarrow: string };
}

interface Props extends SettingsTabContainerProps {
  /**
   * Inertia's shared `errors` bag, when the full page has one — the two
   * writes that still redirect back with one (a refused photo, a refused
   * deletion) land on the page, not in the dialog. The dialog passes nothing.
   */
  notices?: string[];
}

/** The document under the dialog, path and query only — never a payload's. */
function here(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export default function Profile({ props, onAnswer, notices }: Props): React.ReactElement {
  const tab = props as ProfileTabProps;
  const open = useSettingsOpen();

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(tab.avatar.url);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [aiConsent, setAiConsent] = useState(tab.person.aiConsent === true);
  const [pendingEmail, setPendingEmail] = useState<PendingEmailChange | null>(tab.pendingEmail ?? null);

  /** Whatever the answer says about the shell's face, echoed on this tab too. */
  const echoAvatar = (answer: SettingsAnswer): void => {
    const shell = answer.shell;

    if (shell === undefined || !Object.prototype.hasOwnProperty.call(shell, 'avatar')) return;

    setAvatarUrl(shell.avatar as string | null);
  };

  /**
   * ⚠️ THREE WRITES CAN MOVE THIS ONE PIECE OF STATE — the identity save, the
   * resend and the cancel — and none of them re-fetches the tab afterwards.
   * `ProfileController` puts the fresh truth in every one of those answers'
   * `pendingEmail`, on the same reasoning `echoAvatar()` states for the
   * shell's face: without this the "waiting for confirmation" block would
   * keep showing whatever was true when the tab first loaded.
   */
  const echoPendingEmail = (answer: SettingsAnswer): void => {
    if (!Object.prototype.hasOwnProperty.call(answer, 'pendingEmail')) return;

    setPendingEmail((answer.pendingEmail as PendingEmailChange | null | undefined) ?? null);
  };

  const identity = useSettingsForm<ProfileFormValues>({
    tab: TAB,
    action: tab.urls.save,
    initial: {
      full_name: tab.person.fullName,
      email: tab.person.email,
      username: tab.person.username,
      language_preference: tab.person.language,
      timezone: tab.person.timezone,
      timezone_auto: tab.person.timezoneAuto,
      week_start: tab.person.weekStart,
      time_format: tab.person.timeFormat,
      quick_add_suggestions: tab.person.quickAddSuggestions,
    },
    onAnswer: (answer) => {
      echoPendingEmail(answer);
      onAnswer(
        typeof answer.reload === 'string' && answer.reload !== ''
          ? { ...answer, reload: here() }
          : answer
      );
    },
  });

  const emailResend = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:email-resend`,
    action: tab.urls.emailResend ?? '',
    initial: {},
    onAnswer: (answer) => {
      echoPendingEmail(answer);
      onAnswer(answer);
    },
  });

  const emailCancel = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:email-cancel`,
    action: tab.urls.emailCancel ?? '',
    initial: {},
    onAnswer: (answer) => {
      echoPendingEmail(answer);
      onAnswer(answer);
    },
  });

  const photo = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:avatar`,
    action: tab.urls.avatar,
    initial: {},
    onAnswer: (answer) => {
      echoAvatar(answer);
      onAnswer(answer);
    },
  });

  const photoRemoval = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:avatar-remove`,
    action: tab.urls.avatarRemove,
    initial: {},
    onAnswer: (answer) => {
      echoAvatar(answer);
      onAnswer(answer);
    },
  });

  const deletion = useSettingsForm<Record<string, string>>({
    tab: `${TAB}:delete`,
    action: tab.urls.delete,
    initial: {},
    onAnswer,
  });

  /**
   * ⚠️ AN EXPLICITLY GENERIC FUNCTION, NOT A PLAIN ARROW — `ProfileView`'s own
   * docblock on `onChange` says why (`timezone_auto` is a boolean beside four
   * string fields) and `Appearance.tsx`'s `onChange` is the same shape for
   * the same reason. A plain `(field, value) => identity.setData(field, value)`
   * would not correlate `field` and `value` through `setData`'s own generic
   * signature; declaring the parameter list generic here is what does.
   */
  const onProfileChange = <K extends keyof ProfileFormValues>(field: K, value: ProfileFormValues[K]): void => {
    identity.setData(field, value);
  };

  const onPick = (file: File): void => {
    const body = new FormData();

    body.append('avatar', file);

    void photo.submit(body);
  };

  /** Takes the Anthropic consent back (GDPR Art. 7(3)) — its own write, like the picture's, not part of Save. */
  const onWithdrawAiConsent = (): void => {
    void post('/ai-consent', {}, undefined, undefined, 'DELETE').then((result) => {
      if (result.kind === 'ok') setAiConsent(false);

      onAnswer({ ok: result.kind === 'ok', message: result.kind === 'refused' ? result.error : null });
    });
  };

  const onDelete = (typed: string): void => {
    const body = new FormData();

    body.append('email', typed);

    void deletion.submit(body).then((answer) => {
      // A refusal leaves the panel open over the field that was mistyped;
      // a deletion never gets here — the host is already navigating.
      if (answer.ok) setDeleteOpen(false);
    });
  };

  return (
    <ProfileView
      person={{ ...tab.person, aiConsent }}
      onWithdrawAiConsent={onWithdrawAiConsent}
      labels={tab.labels}
      locales={tab.locales}
      weekStarts={tab.weekStarts}
      timeFormats={tab.timeFormats}
      values={identity.values}
      errors={identity.errors}
      onChange={onProfileChange}
      onSave={() => void identity.submit()}
      saving={identity.processing}
      pendingEmail={pendingEmail ?? undefined}
      onResendEmail={() => void emailResend.submit()}
      onCancelEmail={() => void emailCancel.submit()}
      resendingEmail={emailResend.processing}
      cancelingEmail={emailCancel.processing}
      notices={notices}
      highlight={open.anchor}
      hasAvatar={avatarUrl !== null}
      avatarError={photo.errors.avatar ?? photoRemoval.errors.avatar}
      onRemoveAvatar={() => void photoRemoval.submit()}
      avatarPicker={
        <AvatarPicker
          url={avatarUrl}
          initials={tab.avatar.initials}
          accept={tab.avatar.accept}
          uploadLabel={tab.labels.photoUpload}
          inputRef={fileRef}
          onPick={onPick}
        />
      }
      avatarUpload={<AvatarUploadButton label={tab.labels.photoUpload} inputRef={fileRef} />}
      zonePicker={
        <ZonePicker
          label={tab.labels.timezone}
          hint={tab.labels.timezoneHint}
          searchPlaceholder={tab.labels.timezoneSearch}
          narrowLabel={tab.labels.timezoneNarrow}
          options={tab.zones}
          value={identity.values.timezone}
          onChange={(next) => identity.setData('timezone', next)}
        />
      }
      exportLink={
        <a
          className="nl-btn nl-btn-sm"
          href={tab.exportUrl}
          id="profile-export-link"
          data-testid="account-profile-export-link"
          download
        >
          <i className="fas fa-download" aria-hidden="true" />
          {tab.labels.exportButton}
        </a>
      }
      deleteOpen={deleteOpen}
      onDeleteOpen={() => setDeleteOpen(true)}
      onDeleteCancel={() => setDeleteOpen(false)}
      onDelete={onDelete}
      deleteError={deletion.errors.email}
    />
  );
}
