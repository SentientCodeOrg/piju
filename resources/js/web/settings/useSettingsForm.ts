/**
 * One settings tab's form: values, field errors, a draft that survives a trip
 * to another tab, and the one transport every tab and every host writes
 * through — dev-docs/2026-09-05-react-settings-dialog.md §3.3 and §4.
 *
 * ⚠️ NOT `useForm`, AND NOT `router.post`. THIS IS THE ONE PLACE THE MAILBOX
 * WORKED EXAMPLE MUST NOT BE COPIED — §3.3. An Inertia post carries
 * `X-Inertia`, which `App\Http\Requests\FormRequest::wantsJsonFailure()`
 * reads first and unconditionally to force a redirect-back: right for a
 * screen with an Inertia app around it, wrong for a dialog that has none on a
 * Blade page. `fetch` with `X-Tasks-Panel: 1` is the one transport both hosts
 * use, on a plain page and inside the dialog alike, so a write can never come
 * back shaped for the wrong one.
 *
 * ⚠️ THE FETCH IS ALWAYS A POST. `method: 'delete'` does not change the verb
 * on the wire — it appends Laravel's own `_method=DELETE` spoof field to the
 * body instead, the same convention `<form method="POST">` plus a hidden
 * `_method` input already uses everywhere else in this product. A dialog
 * pane cannot submit a real HTML form with a DELETE method any more than a
 * browser can, so this is that trick done through `fetch` instead.
 *
 * ⚠️ BOOLEANS AND ARRAYS ARE ENCODED FOR A LARAVEL REQUEST, NOT FOR JSON.
 * `FormData` has no boolean or array type of its own: a boolean becomes the
 * `'1'`/`'0'` a `sometimes|boolean` rule reads, and an array field `tags`
 * becomes repeated `tags[]` entries, which is what `$request->input('tags')`
 * expects back as a PHP array. `null`/`undefined` are skipped entirely rather
 * than sent as the string `"null"` — an absent field and a field sent empty
 * are different things to a validation rule, and only the caller's own
 * `initial` shape decides which one a setting should be.
 *
 * ⚠️ A 401/419 IS NOT A FAILED SAVE. `settings-modal.js` used to degrade any
 * non-JSON answer to a bare ok/fail with no text, so a session that expired
 * mid-dialog read as "that could not be saved" over a form that was actually
 * fine. Both statuses mean the same thing here — the session is gone — and
 * the only honest answer is to leave for `/login` before anything is painted
 * as a failure; `onAnswer` is deliberately not called on this branch, and the
 * resolved promise exists only so `submit()`'s type is not a lie about a page
 * that is, by the time anything could read it, already navigating away.
 *
 * ⚠️ `errors` IS FLATTENED TO ONE MESSAGE PER FIELD, the shape
 * `Field.error` (`resources/js/ui/system/`) already takes — Laravel's 422
 * envelope (`App\Http\Requests\FormRequest::failedValidation()`) carries an
 * array of messages per field, of which only the first is ever shown.
 *
 * ⚠️ `ok` IN THE ANSWER IS THE SERVER'S OWN VERDICT, NOT THE HTTP STATUS.
 * `AnswersSettingsPanel::settingsSaved()` can answer 200 with `ok: false` for
 * a write the flash recorded as a domain-level failure — nothing to do with
 * validation — and a draft must not be thrown away for a save that did not
 * actually land. Only `ok: true` clears it.
 *
 * ⚠️ A REJECTED `fetch` IS CAUGHT TOO, NOT ONLY A BAD RESPONSE. A dropped
 * connection, a DNS failure, a CORS refusal or a proxy reset never produces a
 * `Response` at all — `fetch` itself rejects — so there is no `statusText` to
 * answer with the way the 403 and non-JSON branches above do. The deleted
 * vanilla's `settings-modal.js:849` ended its own chain with exactly this
 * arm: `.catch(() => notify({ ok: false, message: null, status: 'danger' }))`.
 * Without it here, the promise this hook returns rejects, `onAnswer` is never
 * called, `processing` is stuck true past the `finally` only because nothing
 * upstream awaited the rejection, and the reader is told nothing at all.
 */

import { useCallback, useEffect, useState } from 'react';

import { clearDraft, clearMoved, onDraftPatched, readDraft, readMoved, writeDraft } from './drafts';
import { t } from '../t';

/** What a settings write answers with, beyond the field errors on a 422. */
export type SettingsAnswer = {
  ok: boolean;
  message: string | null;
  status?: string;
  /** A whole-page consequence: reload this URL — see plan §3.3's table. */
  reload?: string;
  /**
   * A whole-page consequence: re-paint the shell's own attributes/classes.
   *
   * ⚠️ `boolean` JOINS THE UNION FOR ONE KEY ONLY: `shell.black` —
   * `AppearancePreference::blackAttribute()` answers `true | null`, never a
   * string, because `data-black` carries no value to choose between. Every
   * other key still reads as `string | null`.
   */
  shell?: Record<string, string | boolean | null>;
  [k: string]: unknown;
};

/**
 * Where a write goes, when not this page's own `fetch` — the desktop's bearer
 * transport (`/api/v1` + the web path), dev-docs/2026-09-24-desktop-settings-and-language.md A1.
 *
 * ⚠️ A 401/419 IS THE SENDER'S TO ANSWER. The web's default leaves for
 * `/login`; a sender answers it itself (the desktop parks, as its sync does),
 * and this hook navigates nowhere.
 */
export type SettingsSender = (
  action: string,
  body: FormData
) => Promise<{ status: number; statusText: string; json(): Promise<unknown> }>;

/** The web's own transport — see the class docblock. */
const sendFromPage: SettingsSender = (action, body) =>
  fetch(action, {
    method: 'POST',
    body,
    headers: {
      'X-Tasks-Panel': '1',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': csrfToken(),
    },
    credentials: 'same-origin',
  });

function csrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

/**
 * The message a rejected `fetch` answers with when no caller supplies its own
 * — see the class docblock's note on why there is no `statusText` to reuse
 * here. A browser-only sentence, because the server never spoke: it is the
 * one string on this surface that cannot be a prop, so it lives in the `js`
 * group like every other sentence the browser says on its own
 * (`lang/{locale}/app.php`, `js.settings_save_failed`) and is read through `t()`
 * at the moment it is needed, after the reader's own dictionary has loaded.
 */
function networkFailureMessage(): string {
  return t('settings_save_failed');
}

/** `values` as a Laravel-shaped `FormData` body — see the class docblock. */
function toFormData(values: Record<string, unknown>): FormData {
  const form = new FormData();

  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;

    if (typeof value === 'boolean') {
      form.append(key, value ? '1' : '0');
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        form.append(`${key}[]`, String(item));
      }
      continue;
    }

    form.append(key, String(value));
  }

  return form;
}

/**
 * A patch from `drafts.ts` laid over a form's values.
 *
 * ⚠️ ONLY FIELDS THIS FORM ALREADY HAS, and only when the value really
 * differs. A patch naming something outside `T` would otherwise smuggle a
 * field into a body `toFormData()` then posts; an equal value would re-render
 * a form for nothing. The same rule serves both callers below — the seed of a
 * form that is only now mounting, and the live update of one already on
 * screen — because it is the same question asked at two moments, and two
 * copies of it drifted once already.
 */
function withMoved<T extends Record<string, unknown>>(base: T, patch: Record<string, unknown> | undefined): T {
  if (patch === undefined) return base;

  const next: Record<string, unknown> = { ...base };
  let changed = false;

  for (const [field, value] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(next, field)) continue;
    if (next[field] === value) continue;

    next[field] = value;
    changed = true;
  }

  return changed ? (next as T) : base;
}

/** Laravel's 422 envelope's `errors`, to one message per field. */
function flattenErrors<T>(errors: Record<string, unknown>): Partial<Record<keyof T, string>> {
  const out: Record<string, string> = {};

  for (const [field, messages] of Object.entries(errors)) {
    if (Array.isArray(messages) && typeof messages[0] === 'string') {
      out[field] = messages[0];
    } else if (typeof messages === 'string') {
      out[field] = messages;
    }
  }

  return out as Partial<Record<keyof T, string>>;
}

export function useSettingsForm<T extends Record<string, unknown>>(opts: {
  tab: string;
  initial: T;
  action: string;
  method?: 'post' | 'delete';
  onAnswer?: (a: SettingsAnswer) => void;
  /** The message a network-level failure answers with — see `networkFailureMessage()`'s own docblock. */
  labels?: { failed: string };
  /** Absent: the page's own `fetch` — see {@link SettingsSender}. */
  send?: SettingsSender;
}): {
  values: T;
  errors: Partial<Record<keyof T, string>>;
  processing: boolean;
  setData: <K extends keyof T>(k: K, v: T[K]) => void;
  reset: () => void;
  submit: (extra?: FormData) => Promise<SettingsAnswer>;
} {
  const { tab, initial, action, method, onAnswer, labels, send } = opts;

  // ⚠️ A DRAFT, WHEN THERE IS ONE, IS ALWAYS A COMPLETE `T` — `drafts.ts`'s
  // own docblock states it, because `setData` below never writes anything
  // less. `readDraft`'s own type is `Partial<T>` for a tab that has never
  // been touched at all, which is exactly `undefined` here.
  //
  // ⚠️ AND `readMoved()` GOES OVER THE TOP OF WHICHEVER OF THE TWO IT IS.
  // `initial` is the props this document (or this dialog open) was rendered
  // with, and a field the server has moved SINCE — the time-zone consent bar
  // is the one writer — makes them stale in exactly one place. Without this,
  // a tab that was never open when the consent was given seeded the zone the
  // page was rendered with and the reader's next Save posted it back over the
  // consent, silently. A draft, when there is one, has already been merged by
  // `patchDraft()`, so this changes nothing on that path.
  const [values, setValues] = useState<T>(() =>
    withMoved((readDraft<T>(tab) as T | undefined) ?? initial, readMoved(tab))
  );
  const [errors, setErrors] = useState<Partial<Record<keyof T, string>>>({});
  const [processing, setProcessing] = useState(false);

  /**
   * ⚠️ THE ONE THING THAT RE-SEEDS A MOUNTED FORM, AND IT IS NOT THE PROPS.
   * `values` above is seeded once on purpose — a tab must not lose what the
   * reader typed because a parent re-rendered, and `initial` is a new object
   * on every render. But a field the SERVER moves while this tab is open is a
   * different thing from a prop going stale: nothing the reader did is being
   * overruled, and leaving it would have the next Save post the old value back
   * over the new one. `drafts.ts`'s own `patchDraft()` docblock states the
   * case this exists for (the time-zone consent bar) and why it is narrow.
   *
   * ⚠️ ONLY FIELDS THIS FORM ALREADY HAS, and only when the value really
   * differs — `withMoved()` above states the rule, and is the same function
   * the seed uses.
   */
  useEffect(
    () =>
      onDraftPatched(tab, (patch) => {
        setValues((was) => withMoved(was, patch));
      }),
    [tab]
  );

  const setData = useCallback(
    <K extends keyof T>(key: K, value: T[K]): void => {
      setValues((was) => {
        const next = { ...was, [key]: value };

        writeDraft(tab, next);

        return next;
      });
    },
    [tab]
  );

  // ⚠️ BACK TO THE PROPS, PLUS WHAT THE SERVER HAS MOVED SINCE — the same sum
  // the seed above is made of, and for the same reason. Reset throws away what
  // the READER typed; the zone a consent already wrote to the row is not that,
  // and putting the stale rendered one back here would hand the next Save the
  // revert this all exists to stop. `clearMoved()` belongs to a successful
  // save, not to this — `drafts.ts` states why.
  const reset = useCallback((): void => {
    setValues(withMoved(initial, readMoved(tab)));
    setErrors({});
    clearDraft(tab);
  }, [tab, initial]);

  const submit = useCallback(
    async (extra?: FormData): Promise<SettingsAnswer> => {
      setProcessing(true);
      setErrors({});

      try {
        const form = toFormData(values);

        if (method === 'delete') {
          form.append('_method', 'DELETE');
        }

        if (extra) {
          for (const [key, value] of extra.entries()) {
            form.append(key, value);
          }
        }

        const response = await (send ?? sendFromPage)(action, form);

        // See the class docblock: not a failed save, a lapsed session.
        if (response.status === 401 || response.status === 419) {
          if (send === undefined) window.location.assign('/login');

          return { ok: false, message: null };
        }

        // ⚠️ 403 IS ANSWERED BY ITS STATUS TEXT ALONE, WHATEVER BODY CAME
        // WITH IT — grouped with the non-JSON case below because a refusal
        // this codebase's own middleware can render (a plain "Forbidden") and
        // one this form's own controller renders as JSON are both "the write
        // was refused", and a reader gets the same one sentence either way.
        if (response.status === 403) {
          const answer: SettingsAnswer = { ok: false, message: response.statusText };

          onAnswer?.(answer);

          return answer;
        }

        let payload: Record<string, unknown> | null = null;

        try {
          payload = (await response.json()) as Record<string, unknown>;
        } catch {
          payload = null;
        }

        if (payload === null) {
          const answer: SettingsAnswer = { ok: false, message: response.statusText };

          onAnswer?.(answer);

          return answer;
        }

        if (payload.errors !== undefined && payload.errors !== null && typeof payload.errors === 'object') {
          setErrors(flattenErrors<T>(payload.errors as Record<string, unknown>));

          const answer: SettingsAnswer = {
            ...(payload as Record<string, unknown>),
            ok: false,
            message: typeof payload.message === 'string' ? payload.message : null,
          } as SettingsAnswer;

          onAnswer?.(answer);

          return answer;
        }

        const answer = payload as SettingsAnswer;

        if (answer.ok) {
          setErrors({});
          clearDraft(tab);
          // This write posted those fields itself, from values at least as new
          // as the record — so there is nothing left for it to correct, and
          // keeping it would let it override a fresher value the next mount is
          // seeded with. `drafts.ts`'s `clearMoved()` states it in full.
          clearMoved(tab);
        }

        onAnswer?.(answer);

        return answer;
      } catch {
        // The `fetch` itself rejected — see the class docblock's own note.
        const answer: SettingsAnswer = {
          ok: false,
          message: labels?.failed ?? networkFailureMessage(),
          status: 'danger',
        };

        onAnswer?.(answer);

        return answer;
      } finally {
        setProcessing(false);
      }
    },
    [values, method, action, tab, onAnswer, labels, send]
  );

  return { values, errors, processing, setData, reset, submit };
}
