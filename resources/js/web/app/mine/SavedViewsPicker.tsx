/**
 * `/mine`'s saved-views picker — the Tier B host, stage 6's Batch 2
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, Batch 2). Owns the
 * wrapper `<div>`, the anchor-click delegation, and the wiring between
 * `useSavedViews.ts` (the five writes) and `MineSavedViews.tsx` (Tier A,
 * the markup and the keyboard).
 *
 * ⚠️ THE WRAPPER NOW CARRIES `data-picker-anchor="tasks-saved-btn"` AND
 * ANCHORS LEFT — toolbar-popovers plan (dev-docs/2026-09-26-toolbar-
 * popovers.md), decision A, step 2. It was already the one picker that
 * floated rather than joining the band (the old `app.css` block this
 * replaced forced `display: flex !important`); it is a plain
 * `position: relative` box now, the same as the other three, and its panel's
 * `left: 0` — the one anchoring exception, since Saved's trigger is the
 * leftmost control — is stated in `shared/mine.css`, right before the phone
 * `@container` sheet (step 8, finding 4: it used to sit in `app.css`, whose
 * later source position made it always beat the sheet's inset at equal
 * specificity).
 *
 * ⚠️ `usePickerLinks()` IS CONSUMED, NEVER REWRITTEN — §2.0a. One
 * capture-phase listener on the wrapper turns a plain left click on any
 * descendant `<a href>` (the five stock presets, every one of the reader's
 * own rows) into a `preserveState`/`preserveScroll` Inertia visit, and
 * leaves every other gesture — ⌘/ctrl/shift/alt-click, middle-click, "open
 * in new tab" — to the browser. Nothing here binds a second listener.
 *
 * ⚠️ THE PROP SHAPE IS DELIBERATELY NARROW, NOT `page={props}` — a decision
 * the contract left open. `BoardHost`/`ListHost`/`CalendarHost` all take
 * `page`+`icon` because they narrow a big per-view union themselves; this
 * picker needs only six COMMON fields (`view`, `scope`, `savedViews`,
 * `savedViewCurrent`, `savedViewState`, `toolbarChrome.savedViews`), all of
 * which live on `MineCommonProps`/`MineScreenChrome` regardless of which
 * view is on screen. Naming them explicitly means this file does not need
 * to import `Mine.tsx`'s own (still-`?`-typed) `MineScreenChrome` at all,
 * and the lead's assembly step is a plain destructure:
 * `<SavedViewsPicker view={props.view} scope={props.scope}
 * savedViews={props.savedViews} savedViewCurrent={props.savedViewCurrent}
 * savedViewState={props.savedViewState}
 * chrome={props.toolbarChrome.savedViews} icon={icon} />`.
 */

import React from 'react';

import { t } from '../../t';
import { MineSavedViews } from '@piju/ui/components/app/mine/MineSavedViews';
import { usePickerLinks } from './usePickerLinks';
import { useSavedViews } from './useSavedViews';
import type { MineSavedView, MineSavedViewChrome, MineScope, MineView } from './props';

export interface SavedViewsPickerProps {
  view: MineView;
  scope: MineScope;
  savedViews: readonly MineSavedView[];
  savedViewCurrent: MineSavedView | null;
  savedViewState: string;
  /** The calendar mode on screen, or null off calendar — `props.calendar.mode` where `view === 'calendar'`. */
  calendarMode: string | null;
  chrome: MineSavedViewChrome;
  icon: (glyph: string) => React.ReactNode;
}

export function SavedViewsPicker(props: SavedViewsPickerProps): React.ReactElement {
  const saved = useSavedViews({
    view: props.view,
    scope: props.scope,
    state: props.savedViewState,
    calendarMode: props.calendarMode,
    savedViews: props.savedViews,
    savedViewCurrentId: props.savedViewCurrent?.id ?? null,
    chrome: props.chrome,
  });

  const wrapper = usePickerLinks();

  return (
    <div ref={wrapper} className="tasks-picker tasks-saved-menu" data-picker-anchor="tasks-saved-btn">
      <MineSavedViews
        label={saved.label}
        isOn={saved.isOn}
        title={props.chrome.title}
        // `saved-views.blade.php` draws no ✕ of its own — `toolbar-
        // picker.js` injects one at runtime for every panel, which the
        // Inertia host never loads. §1.3 row 4 assigns every picker its
        // own real one instead, the same sentence `BoardHost.tsx:1281`
        // already gives `MineBoardDetails`'s.
        closeLabel={t('close_panel')}
        presets={saved.presets}
        rows={saved.rows}
        showAddBox={saved.showAddBox}
        showHint={saved.showHint}
        hintText={saved.hintText}
        saveThisLabel={props.chrome.saveThis}
        nameHint={props.chrome.nameHint}
        nameMax={props.chrome.nameMax}
        saveLabel={props.chrome.save}
        renameLabel={props.chrome.rename}
        updateLabel={props.chrome.update}
        deleteLabel={props.chrome.delete}
        setDefaultLabel={props.chrome.setDefault}
        unsetDefaultLabel={props.chrome.unsetDefault}
        unavailableLabel={props.chrome.unavailable}
        statusMessage={saved.statusMessage}
        createBusy={saved.createBusy}
        busyIds={saved.busyIds}
        onCreate={saved.create}
        onRename={saved.rename}
        onToggleDefault={saved.toggleDefault}
        onUpdate={saved.requestOverwrite}
        onDelete={saved.requestDelete}
        icon={props.icon}
        testID="mine-picker-saved"
      />
    </div>
  );
}
