/**
 * The appearance tab, applied while the reader is still choosing it — the
 * React port of `resources/js/app/appearance-preview.js:96-130`'s own
 * `wear()`, kept to exactly the same two rules: "system" is the ABSENCE of
 * `data-theme` and the default accent is the ABSENCE of `data-accent`, because
 * `:root` already declares both (`App\Services\AppearancePreference::
 * themeAttribute()`/`accentAttribute()`).
 *
 * ⚠️ THE COMMITTED STATE IS KEPT HERE, NOT READ FROM `defaultChecked`. The
 * vanilla script read a radio's own `defaultChecked` — the attribute the
 * SERVER rendered — because the DOM was the only place that value lived. A
 * React container holds its own state instead, so `commit()` is the explicit
 * call that says "this is what was actually saved" — once on mount, with
 * `toAttributes(initial.theme, initial.accent, defaultAccent)`, and again
 * after every successful save, straight from that write's own
 * `answer.shell.theme`/`.accent` (already in this exact `string | null`
 * shape — the one `resources/js/web/settings/answers.ts`'s
 * `dressShellPalette()` reads), so a commit after a save needs no
 * `defaultAccent` conversion of its own.
 *
 * ⚠️ ONLY THE DIALOG NEEDS PUTTING BACK, and only on the HOST'S close, never
 * on the container's unmount — dev-docs/2026-09-05-react-settings-
 * dialog.md §3.5/§8. `resources/js/web/settings/answers.ts`'s
 * `restoreAppearance()` is the seam every close path already calls; it
 * imports `restore` from here. A tab switch does not call `restore()` at
 * all, which is what "a tab switch keeps the preview" (plan §6) means in
 * code: nothing here is tied to mount/unmount.
 */

export interface AppearancePreviewAttributes {
  /** `data-theme`'s value, or `null` to remove the attribute ("system"). */
  theme: string | null;
  /** `data-accent`'s value, or `null` to remove the attribute (the default). */
  accent: string | null;
  /** `data-contrast`'s value, or `null` to remove the attribute ("standard"). */
  contrast?: string | null;
  /** `data-text-size`'s value, or `null` to remove the attribute ("default"). */
  textSize?: string | null;
  /** `data-black`'s presence — a boolean attribute, never a value. */
  black?: boolean;
}

let committed: AppearancePreviewAttributes | null = null;

/** Raw form values, converted to the attribute-ready shape `wear()`/`commit()` take. */
export function toAttributes(
  theme: string,
  accent: string,
  defaultAccent: string,
  highContrast: boolean = false,
  textSize: string = 'default',
  pureBlack: boolean = false
): AppearancePreviewAttributes {
  return {
    theme: theme === 'light' || theme === 'dark' ? theme : null,
    accent: accent !== '' && accent !== defaultAccent ? accent : null,
    contrast: highContrast ? 'high' : null,
    textSize: textSize !== '' && textSize !== 'default' ? textSize : null,
    black: pureBlack,
  };
}

function wear(attributes: AppearancePreviewAttributes): void {
  const root = document.documentElement;

  if (attributes.theme === 'light' || attributes.theme === 'dark') {
    root.setAttribute('data-theme', attributes.theme);
  } else {
    root.removeAttribute('data-theme');
  }

  if (attributes.accent !== null && attributes.accent !== '') {
    root.setAttribute('data-accent', attributes.accent);
  } else {
    root.removeAttribute('data-accent');
  }

  if (attributes.contrast === 'high') {
    root.setAttribute('data-contrast', 'high');
  } else {
    root.removeAttribute('data-contrast');
  }

  if (attributes.textSize !== null && attributes.textSize !== undefined && attributes.textSize !== '') {
    root.setAttribute('data-text-size', attributes.textSize);
  } else {
    root.removeAttribute('data-text-size');
  }

  if (attributes.black === true) {
    root.setAttribute('data-black', '');
  } else {
    root.removeAttribute('data-black');
  }
}

/** Write theme/accent/contrast/textSize onto `<html>` the moment the reader changes any of them. */
export function preview(
  theme: string,
  accent: string,
  defaultAccent: string,
  highContrast: boolean = false,
  textSize: string = 'default',
  pureBlack: boolean = false
): void {
  wear(toAttributes(theme, accent, defaultAccent, highContrast, textSize, pureBlack));
}

/** Record what is actually saved now — see the file's own docblock. */
export function commit(attributes: AppearancePreviewAttributes): void {
  committed = attributes;
}

/** Put the committed state back. A no-op before the first `commit()`. */
export function restore(): void {
  if (committed !== null) wear(committed);
}

/** For tests: forget the committed baseline between cases. */
export function forgetAppearancePreview(): void {
  committed = null;
}
