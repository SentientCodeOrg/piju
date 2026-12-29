/**
 * The one seam every settings tab's `onAnswer` goes through — the whole-page
 * consequences dev-docs/2026-09-05-react-settings-dialog.md §3.3's table
 * names, applied to the document under the dialog.
 *
 * ⚠️ `SettingsAnswer` IS `useSettingsForm.ts`'s OWN TYPE, RE-EXPORTED HERE,
 * NEVER REDECLARED. This batch's own reconciliation note is explicit about
 * it: `useSettingsForm.ts:57` already exports the shape every container's
 * `submit()` resolves to, and a second declaration here would be free to
 * drift the moment either file grows a field the other does not know about.
 *
 * ⚠️ ONE FUNCTION FOR BOTH HOSTS, BECAUSE THE ANSWER NEVER SAYS WHICH ONE IT
 * IS RUNNING ON. The toast, `data-theme`/`data-accent`, the body classes and
 * the reload are the same DOM write on a Blade page and inside the Inertia
 * root — they share one document. `shell.avatar` is the one exception
 * (below), which is why `ctx.host` exists at all.
 */

import { router } from '@inertiajs/react';

import { flash, flashOnNextPage } from '../seams';
import { restore as restoreAppearancePreview } from './appearancePreview';
import type { SettingsAnswer } from './useSettingsForm';

export type { SettingsAnswer };

export interface ApplyAnswerContext {
  host: 'blade' | 'inertia';
  /**
   * The tab the answer belongs to. Not read by anything in this file today —
   * every consequence below is document-wide, not tab-scoped — but part of
   * the frozen signature this batch's reconciliation note states, for a
   * later batch to reach for (a write whose consequence is "redraw THIS
   * tab", say) without every caller changing what it passes.
   */
  currentTab: string | null;
}

/**
 * `shell.managed`/`shell.classes` on `<body>` — the same two the vanilla
 * modal's `dressShell()` (`resources/js/app/settings-modal.js:871-914`,
 * deleted by the flip) used to write.
 *
 * ⚠️ BOTH ARE SPACE-SEPARATED STRINGS, NOT ARRAYS. The vanilla answer sent
 * `managed` as a JSON array; `SettingsAnswer.shell` (`useSettingsForm.ts`) is
 * typed `Record<string, string | null>`, so this batch's PHP side joins it
 * the same way `classes` already arrived — one string, split here, not
 * `Array.isArray()`.
 */
function dressShellClasses(shell: Record<string, string | boolean | null>): void {
  if (typeof shell.managed === 'string') {
    for (const name of shell.managed.split(/\s+/)) {
      if (name) document.body.classList.remove(name);
    }
  }

  if (typeof shell.classes === 'string') {
    for (const name of shell.classes.split(/\s+/)) {
      if (name) document.body.classList.add(name);
    }
  }
}

/**
 * `shell.theme`/`shell.accent`/`shell.contrast` on `<html>`.
 *
 * ⚠️ ABSENT MEANS "SYSTEM" / "DEFAULT", NEVER THE LITERAL WORD. `tokens.css`
 * matches neither `data-theme="system"` nor `data-accent="indigo"` — the
 * vanilla's own comment on this: writing the word would pin the reader away
 * from the value removing the attribute was supposed to mean.
 */
function dressShellPalette(shell: Record<string, string | boolean | null>): void {
  if (Object.prototype.hasOwnProperty.call(shell, 'theme')) {
    if (shell.theme === 'light' || shell.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', shell.theme);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  if (Object.prototype.hasOwnProperty.call(shell, 'accent')) {
    if (shell.accent !== null && shell.accent !== '') {
      document.documentElement.setAttribute('data-accent', shell.accent as string);
    } else {
      document.documentElement.removeAttribute('data-accent');
    }
  }

  if (Object.prototype.hasOwnProperty.call(shell, 'contrast')) {
    if (shell.contrast === 'high') {
      document.documentElement.setAttribute('data-contrast', 'high');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
  }

  if (Object.prototype.hasOwnProperty.call(shell, 'textSize')) {
    if (shell.textSize !== null && shell.textSize !== '') {
      document.documentElement.setAttribute('data-text-size', shell.textSize as string);
    } else {
      document.documentElement.removeAttribute('data-text-size');
    }
  }

  // ⚠️ `true` OR `null`, NEVER A STRING — `blackAttribute()`'s own shape.
  // `data-black` is a boolean attribute: present or absent, no value to set.
  if (Object.prototype.hasOwnProperty.call(shell, 'black')) {
    if (shell.black === true) {
      document.documentElement.setAttribute('data-black', '');
    } else {
      document.documentElement.removeAttribute('data-black');
    }
  }
}

/**
 * `shell.avatar` — a change to the reader's own picture, the one shell
 * consequence that redraws chrome rather than an attribute on the document.
 *
 * ⚠️ BLADE HOST: `[data-account-avatar]` DOES NOT EXIST ON THE TREE YET.
 * `components/user-menu.blade.php:97,118`'s two `<span class="user-avatar">`
 * carry no such attribute until the flip adds it
 * (dev-docs/2026-09-05-react-settings-dialog.md §3.3's own table). This is
 * written against the attribute the flip lands, so nothing here needs to
 * change again once it does; until then `querySelectorAll` finds nothing and
 * this runs as a silent no-op on a real Blade page.
 *
 * ⚠️ THE `<img>` IS CREATED BEFORE THE LETTERS, NOT APPENDED AFTER THEM — the
 * same table: a first upload has no `.user-avatar-img` to update, only the
 * `.user-avatar-letters` span the Blade original always renders, and the
 * photo must show in front of the initials once `is-photo` is set.
 */
function refreshChromeAvatar(avatarUrl: string | null, host: 'blade' | 'inertia'): void {
  if (host === 'inertia') {
    router.reload({ only: ['chrome'] });

    return;
  }

  document.querySelectorAll<HTMLElement>('[data-account-avatar]').forEach((span) => {
    span.classList.toggle('is-photo', avatarUrl !== null);

    const img = span.querySelector<HTMLImageElement>('img.user-avatar-img');

    if (avatarUrl === null) {
      img?.remove();

      return;
    }

    if (img === null) {
      const created = document.createElement('img');
      created.className = 'user-avatar-img';
      created.alt = '';
      created.src = avatarUrl;
      span.insertBefore(created, span.firstChild);

      return;
    }

    img.src = avatarUrl;
  });
}

/**
 * Every whole-page consequence a settings write's answer can carry, applied
 * to the document under the dialog — §3.3's table, restated in code.
 *
 * ⚠️ THE MESSAGE SURVIVES `reload`, AND IS NOT MERELY SAID BEFORE IT. The
 * vanilla modal's `settings-modal.js:827-831` (deleted by the flip) returned
 * on `reload` and dropped the message entirely, so an account deletion's own
 * confirmation was never seen — the defect this function does not repeat.
 *
 * ⚠️ IT USED TO SAY IT HERE AND TRUST THE PAINT, and that stopped being
 * safe. The old reasoning was "`flash()` is a synchronous write to a seam
 * UIkit reads immediately, so it is on screen before
 * `window.location.assign` tears the document down" — true while `flash()`
 * reached `UIkit.notification`, which appended to the document in the same
 * tick. Phase 8 seam #2 moved it onto `chrome/flashStore.ts`: `flash()` now
 * writes a record and notifies, and the toast is drawn by a React render
 * React schedules. `window.location.assign` on the next line does not wait
 * for it, so the sentence was recorded into a document already on its way
 * out and never seen — the vanilla's own defect, arrived at by a different
 * road.
 *
 * So a navigating answer stores it instead: `flashOnNextPage` writes it to
 * sessionStorage and the document that loads next prints it. This is
 * `app/spaces/SpaceCreateHost.tsx`'s own rule ("`flashOnNextPage`, NOT
 * `flash` — this line is followed by a real navigation"), which that file
 * has carried since before this one needed it.
 */
export function applyAnswer(answer: SettingsAnswer, ctx: ApplyAnswerContext): void {
  const navigating = typeof answer.reload === 'string' && answer.reload !== '';

  if (answer.message) {
    const status = answer.status ?? (answer.ok ? 'success' : 'danger');

    if (navigating) flashOnNextPage(answer.message, status);
    else flash(answer.message, status);
  }

  if (answer.shell !== undefined) {
    dressShellClasses(answer.shell);
    dressShellPalette(answer.shell);

    if (Object.prototype.hasOwnProperty.call(answer.shell, 'avatar')) {
      refreshChromeAvatar(answer.shell.avatar as string | null, ctx.host);
    }
  }

  if (navigating) {
    window.location.assign(answer.reload as string);
    return;
  }

  // ⚠️ ANY SAVE CAN MOVE A SHARED PROP — `reader.region` (week start, clock)
  // is the one this exists for (dev-docs/2026-09-25-week-start-and-time-format.md
  // §5). The prefetch cache would answer a later visit with the OLD props, so
  // a successful save empties it. HERE, not in `useSettingsForm.ts`: that hook
  // is mounted by the desktop too, whose bundle refuses Inertia. Guarded
  // because several screen tests mock `@inertiajs/react` without it.
  if (answer.ok && typeof router.flushAll === 'function') router.flushAll();
}

/**
 * Undo whatever the appearance tab's live preview wrote onto `<html>` —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.5/§8: "the restore is the
 * HOST'S close, not the container's unmount". `Dialog.tsx`'s `closeAndRestore`
 * calls this on every close path (the dialog's own close button, ESC, a
 * backdrop click, "open in page" and any navigation away), in the same
 * breath as clearing the appearance draft, or the draft map and the document
 * would disagree about what is showing between now and the next open.
 *
 * ⚠️ FILLED IN BY BATCH 4, WHICH OWNS `resources/js/web/settings/
 * appearancePreview.ts` — that file is the one place that knows what was
 * previewed and never saved, because it is the one place that wrote it. This
 * seam still calls nothing else; it only forwards to that file's own
 * `restore()`, so every close path above needed no change at all.
 */
export function restoreAppearance(): void {
  restoreAppearancePreview();
}
