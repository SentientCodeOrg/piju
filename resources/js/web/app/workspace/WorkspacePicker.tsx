/**
 * The workspace picker, drawn a second time — for the phone's strip.
 *
 * ⚠️ A THIN WRAPPER AROUND `SectionSidebar.tsx`'s OWN `SectionPicker`, ON
 * PURPOSE, NOT A SECOND IMPLEMENTATION. `Chrome::section()`'s workspace
 * branch (`app/Services/WorkspaceSectionContext.php`,
 * `App\Services\Chrome::picker()`) builds ONE `ChromeSectionPicker` per
 * request; `SectionSidebar.tsx` draws it above the desktop sidebar's rows,
 * and this file draws the SAME data above the phone's horizontal tab strip
 * (`WorkspaceStrip.tsx`). `SectionPicker`'s own docblock names this second
 * call site directly ("the phone's strip's" id) and its props take an `id`
 * for exactly this reason — two copies of the control on one page (desktop
 * markup is merely CSS-hidden on a phone, not unmounted; `app-section.css`'s
 * `@media (min-width: 960px)` rule is what actually keeps only one visible)
 * must not collide on the DOM id a `<label for>` points at.
 *
 * ⚠️ THE NATIVE-FORM BEHAVIOUR THIS RELIES ON IS `SectionPicker`'s, NOT
 * REIMPLEMENTED HERE — R2 of plan p14 §7. A `<select>` whose selected
 * `<option>` is disabled submits no value at all, which is how pressing Show
 * on `/workspace/new` with the provisional row still picked lands on
 * `/workspace` with no `?workspace=` rather than `?workspace=0`. That is a
 * browser rule acting on markup `SectionPicker` already writes correctly
 * (`disabled={option.disabled}` on the `<option>`); reusing the component
 * is what keeps this file from needing to know the rule at all.
 *
 * ⚠️ JSDOM DOES NOT IMPLEMENT THAT CLAUSE OF THE HTML FORMS SPEC. A
 * `FormData` built from a submitted `<form>` under jsdom (as this file's own
 * vitest run does) reads a disabled option's `value` regardless of whether it
 * is selected, so a unit test here can only pin the MARKUP the browser rule
 * acts on (the `disabled` attribute is present, `defaultValue` names the
 * provisional row) — never the submitted `FormData` itself. The real
 * assertion is the browser pass plan p14 §7 R2 asks for: load `/workspace/new`
 * in a two-workspace account and press Show without touching the select.
 */

import React from 'react';

import { SectionPicker } from '../../chrome/SectionSidebar';
import type { ChromeSectionPicker } from '../../chrome/types';

export interface WorkspacePickerProps {
  picker: ChromeSectionPicker;
}

/** The `<select>`'s id on the phone strip — distinct from the sidebar's own `workspace-sidebar-pick`. */
export const WORKSPACE_STRIP_PICKER_ID = 'workspace-strip-pick';

export function WorkspacePicker({ picker }: WorkspacePickerProps): React.ReactElement {
  return <SectionPicker picker={picker} id={WORKSPACE_STRIP_PICKER_ID} />;
}
