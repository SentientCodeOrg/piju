/**
 * The workspace's picture — General's own upload/remove pair, and the one
 * control on the seven screens that needs a real `<input type="file">`. Tier
 * A has none (react-native-web draws no file input), which is the whole
 * reason this lives here rather than in `GeneralView.tsx` — plan p14 §1.1's
 * own line: "a real `<input type=file>` — Tier A has no file input".
 *
 * ⚠️ CLASS FOR CLASS WITH `general.blade.php:65-176`'s markup, so
 * `workspace.css`'s `.workspace-image-*` rules keep doing their job
 * unchanged: `.workspace-image-row`, `.workspace-image-pick`,
 * `.workspace-image`/`.workspace-image--glyph`, `.workspace-image-badge`,
 * `.workspace-image-actions`, `.workspace-image-buttons`,
 * `.workspace-image-choose`, `.workspace-image-input`.
 *
 * ⚠️ A `<label for>`, NEVER A `<button onClick>` THAT CALLS `input.click()`.
 * The Blade comment this markup is copied from records why: Safari refuses a
 * script-driven `.click()` on a file input it considers hidden (the input
 * here is visually hidden, not `display:none`, so it stays focusable and
 * reachable by keyboard) but always honours a `<label>` activated the normal
 * way — by a click or a Space/Enter on the label itself. A `<label>`
 * wrapping the thumbnail AND a second one reading "Choose a picture" both
 * point `htmlFor` at the same input, exactly as the Blade markup does with
 * `for="workspace-image-input"` twice.
 *
 * ⚠️ NO SEPARATE "UPLOAD" SUBMIT BUTTON. Blade's own form has one, but its own
 * comment says why: "the SUBMIT is the no-script path, and workspace-image.js
 * hides it — … with the script, choosing a picture saves it." This screen
 * always has the script (it IS the script), so this component takes the
 * always-JS branch directly — choosing a file uploads it immediately, the
 * same instant `workspace-image.js` already gives every reader with
 * JavaScript on. `text.imageChoose` labels the one button there is to press;
 * no `imageUpload` string is read.
 *
 * ⚠️ WRITES THROUGH `write.ts::saved()`, NEVER `post()`/`upload()`. Both
 * `/workspace/image` and `/workspace/image/remove` answer
 * `AnswersSettingsPanel::settingsSaved()`'s envelope (A) — plan §2.2 — and
 * both are BODY-FIELD writes (§2.4): `tenant_id` travels in the body/form,
 * never in the URL or a query string, so this component takes `workspaceId`
 * and sends it on every request rather than trusting the URL alone to say
 * which workspace it is.
 */

import React, { useState } from 'react';

import { t } from '../../t';
import { saved, type Json, type SavedResult } from '../../write';

export interface ImagePickerProps {
  workspaceId: number;
  imageUrl: string | null;
  canEdit: boolean;
  /** `POST /workspace/image` */
  uploadUrl: string;
  /** `POST /workspace/image/remove` */
  removeUrl: string;
  /** `App\Services\WorkspaceImage::acceptAttribute()` — the `<input accept>` value. */
  accept: string;
  text: {
    image: string;
    imageHint: string;
    imageFormats: string;
    imageChoose: string;
    imageRemove: string;
    adminOnly: string;
  };
  /** The write landed — reload whatever server props follow from a new picture. */
  onSaved: (message: string | null) => void;
  /** The write was refused. */
  onError: (message: string) => void;
  /** Absent: the page's own `saved()`. The desktop's bearer mirror (A4) passes its own. */
  send?: (url: string, body: Json | FormData) => Promise<SavedResult>;
}

export function ImagePicker(props: ImagePickerProps): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const inputId = `workspace-image-input-${props.workspaceId}`;
  const send = props.send ?? saved;

  function handleChoose(event: React.ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];

    // Reset so choosing the SAME file a second time still fires change.
    event.target.value = '';

    if (file === undefined || busy) return;

    const form = new FormData();

    form.append('tenant_id', String(props.workspaceId));
    form.append('image', file);

    setBusy(true);

    void send(props.uploadUrl, form).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        props.onError(result.error ?? t('settings_save_failed'));

        return;
      }

      props.onSaved(result.message);
    });
  }

  function handleRemove(): void {
    if (busy) return;

    setBusy(true);

    void send(props.removeUrl, { tenant_id: props.workspaceId }).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        props.onError(result.error ?? t('settings_save_failed'));

        return;
      }

      props.onSaved(result.message);
    });
  }

  const thumb =
    props.imageUrl !== null ? (
      <img className="workspace-image" src={props.imageUrl} alt="" width={72} height={72} />
    ) : (
      <span className="workspace-image workspace-image--glyph" aria-hidden="true">
        <i className="fas fa-building" />
      </span>
    );

  return (
    <div className="workspace-image-row" data-testid="workspace-image-picker">
      {props.canEdit ? (
        <label className="workspace-image-pick" htmlFor={inputId}>
          {thumb}
          <span className="workspace-image-badge" aria-hidden="true">
            <i className="fas fa-camera" />
          </span>
        </label>
      ) : (
        <span className="workspace-image-pick">{thumb}</span>
      )}

      <div className="workspace-image-actions">
        <p className="tasks-settings-hint">{props.text.imageHint}</p>

        {props.canEdit ? (
          <>
            <input
              className="workspace-image-input"
              id={inputId}
              type="file"
              accept={props.accept}
              aria-label={props.text.imageChoose}
              disabled={busy}
              onChange={handleChoose}
            />

            <p className="tasks-settings-hint">{props.text.imageFormats}</p>

            <div className="workspace-image-buttons">
              <label className="uk-button uk-button-default uk-button-small workspace-image-choose" htmlFor={inputId}>
                <i className="fas fa-image" aria-hidden="true" />
                <span>{props.text.imageChoose}</span>
              </label>

              {props.imageUrl !== null && (
                <button
                  className="uk-button uk-button-link workspace-image-remove"
                  type="button"
                  disabled={busy}
                  onClick={handleRemove}
                >
                  {props.text.imageRemove}
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="tasks-settings-hint">{props.text.adminOnly}</p>
        )}
      </div>
    </div>
  );
}
