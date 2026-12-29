/**
 * The profile photo: the picture, the file input under it, and the button
 * that opens the same input from beside it.
 *
 * ⚠️ TIER B, BECAUSE `<input type="file">` IS DOM AND HAS NO NATIVE
 * EQUIVALENT — dev-docs/2026-09-05-react-settings-dialog.md §3.5 names this
 * leaf and the node-prop pattern `UsageView` takes its `picker` by. It was
 * drawn class for class with `resources/views/app/account/partials/
 * profile-body.blade.php:40-101`, so `resources/css/app.css` styles it
 * identically and nothing had to move when the Blade was deleted at the flip.
 *
 * ⚠️ A LABEL AROUND THE PICTURE, WHICH IS WHY CLICKING IT OPENS THE PICKER.
 * The Blade's own ⚠️, carried: the input is visually hidden rather than
 * `display:none`, because a hidden input is not focusable and a keyboard
 * would have no way to reach it.
 *
 * ⚠️ AND THE INPUT SITS INSIDE THE LABEL HERE, WHERE THE BLADE PUT IT BESIDE
 * IT — the one deliberate difference. `app.css:23075` gives the focus ring
 * with `.profile-avatar-input:focus-visible + .profile-avatar-actions`, an
 * adjacent-sibling rule that only fires because the Blade happened to draw
 * the actions block next; here the actions are Tier A and this leaf has no
 * say in what follows it, so the ring would simply never appear. Nesting
 * makes `.profile-avatar-pick:focus-within` (:23076, the same rule's other
 * half) fire instead, on the picture itself, which is the element the ring
 * was always about. No `htmlFor`/`id` pair with it: a label that CONTAINS
 * its control needs neither, and having both is how a click gets counted
 * twice.
 *
 * ⚠️ IT SUBMITS ON CHOICE, WHICH IS WHAT `profile-avatar.js` DID. That module
 * auto-submitted the form the moment a file was picked and hid the submit
 * button with a `MutationObserver`; here the container's `useSettingsForm`
 * posts a multipart body from `onPick` and the button below stays, because
 * it is no longer a no-JavaScript fallback — it is the second way in that
 * the Blade drew, for somebody who does not read a picture as a control.
 *
 * ⚠️ AND THE FALLBACK IS LETTERS, NOT AN EMPTY `<img>`. A broken-file icon
 * reads as "your photo failed to load" rather than "you have not set one",
 * and they are different things to somebody looking at it.
 */

import React from 'react';

export interface AvatarPickerProps {
  /** The stored photo's URL, or `null` when there is none. */
  url: string | null;
  /** What to draw instead of a photo — `PersonInitials::of()`'s answer. */
  initials: string;
  /** `AvatarService::acceptAttribute()`'s list, verbatim. */
  accept: string;
  /** The input's accessible name; the same sentence the button carries. */
  uploadLabel: string;
  /** Held by the container so `AvatarUploadButton` can open the same input. */
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** One chosen file. The container turns it into a multipart write. */
  onPick: (file: File) => void;
}

export function AvatarPicker(props: AvatarPickerProps): React.ReactElement {
  return (
    <label className="profile-avatar-pick" data-avatar-picker>
      {props.url === null ? (
        <span className="profile-avatar profile-avatar--letters">{props.initials}</span>
      ) : (
        <img className="profile-avatar" src={props.url} alt="" width={72} height={72} />
      )}

      <span className="profile-avatar-badge" aria-hidden="true">
        <i className="fas fa-camera" />
      </span>

      <input
        ref={props.inputRef}
        className="profile-avatar-input"
        type="file"
        name="avatar"
        accept={props.accept}
        aria-label={props.uploadLabel}
        data-testid="account-profile-avatar-input"
        onChange={(event) => {
          const file = event.target.files?.[0];

          if (file === undefined) return;

          props.onPick(file);

          // ⚠️ THE INPUT IS EMPTIED AFTER THE WRITE IS HANDED ON. Choosing the
          // SAME file twice — the obvious thing to do after a refusal — fires
          // no `change` at all while the old value is still sitting in the
          // node, so the second attempt would look like a dead control.
          event.target.value = '';
        }}
      />
    </label>
  );
}

export interface AvatarUploadButtonProps {
  label: string;
  /** The same ref `AvatarPicker` was given. */
  inputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * The Blade's own "Upload a photo" button (`profile-body.blade.php:80-82`),
 * which opened the picker by submitting a form there and opens it directly
 * here. Kept for the reason the Blade kept it: a picture is not obviously a
 * control, and this is the affordance that says so in words.
 */
export function AvatarUploadButton(props: AvatarUploadButtonProps): React.ReactElement {
  return (
    <button
      className="uk-button uk-button-default uk-button-small"
      type="button"
      data-testid="account-profile-photo-upload"
      onClick={() => props.inputRef.current?.click()}
    >
      {props.label}
    </button>
  );
}
