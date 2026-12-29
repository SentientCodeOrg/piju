/**
 * Files — the container half. Everything between the app bar and the page
 * edge is `FilesView` (the cabinet, Tier A) plus the toolbar's own pickers,
 * search and layout toggle (Tier B leaves owned by this file), mirroring the
 * split `Activity.tsx` and `Focus.tsx` keep for pages 2 and 3.
 * `FilesController::forSpace()` and `App\Services\SpaceMast`/`SpaceTabStrip`
 * already built every sentence, date, glyph and href this screen draws — see
 * `<SCRATCH>/files-props-contract.md` — so this file moves no data of its
 * own: it is Inertia, the toolbar's open state, the lightbox's dynamic
 * import, the reader's own layout choice, and the masthead (`MastHost`,
 * which owns every one of the mast's writes).
 *
 * ⚠️ THE MASTHEAD STAYS HERE, ON PURPOSE, THE WAY IT STAYS IN `Activity.tsx`.
 * `AppBarPage` portals into anchors the shell's bar draws — `heading`/
 * `chips`/`actions`, three separate anchors, because `space-identity.blade.php`'s
 * own `<x-slot:heading>` was never plain text either (see `AppBarPage.tsx`'s
 * own docblock for the props this page is why). `title` still names the
 * document.
 *
 * ⚠️ FIXER ROUND — `MastHost` IS A RENDER PROP NOW, NOT A SINGLE NODE HANDED
 * TO `heading` ALONE. It used to be `heading={<MastHost .../>}`, which put
 * `Mast`'s whole three-row column (identity, chips, actions) inside the
 * bar's 52px lead — `chips`/`actions` were simply never read. `MastHost`'s
 * `children` is now `(parts) => ReactNode`; this file hands the three parts
 * it gets back straight to `AppBarPage`'s three matching props, the same
 * split `space.blade.php`'s markup always kept (identity in the lead, chips
 * beside the name, actions pushed right). See `Mast.tsx`'s own docblock for
 * the overflow this fixes.
 *
 * ⚠️ NO RAIL KEY ON AN ORDINARY BOARD TAB — `useChrome(url, title, null)`.
 * Naming nothing lets `chrome/lights.ts`'s path rule light the board's own pin
 * from `url`, exactly as every other `?view=` tab does (`Activity.tsx`'s own
 * docblock has the long version: `here.keys === null` means "guess from the
 * path", and an explicit `[]` would mean "light nothing", which is not this
 * page's rule).
 *
 * ⚠️ EXCEPT ON THE READER'S OWN PERSONAL BOARD, WHICH NAMES `'mine'`.
 * `?view=files` reaches this screen from `SpaceController::show()` BEFORE
 * that method's own redirect to `/mine` runs, so the URL stays the numbered
 * `/spaces/{id}` — a path `TasksNavigation`'s prefix table can only ever read
 * as Spaces, because it has no request, no auth and no database, and so
 * cannot tell one admin's own board from anybody else's. `mast.personalMine`
 * ({@see \App\Models\Space::isPersonalMineTo()}, via
 * `App\Services\SpaceMast::for()`) is the strictly-scoped answer — compared by
 * id against the signed-in reader, never merely `mast.personal` — so this is
 * the one board tab that DOES name a key.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM THE WIRE TO THE VIEW, same as
 * every other work-surface screen — every glyph on this page travels as a
 * full Font Awesome class string.
 *
 * ⚠️ `preserveState: true` ON EVERY VISIT THIS CONTAINER MAKES — a picker
 * choice, the clear link, the search submit — and that is a deliberate,
 * checked choice, not a copy-paste of `Activity.tsx`'s paging visit.
 * `@inertiajs/react`'s own `App` component (`node_modules/@inertiajs/react/
 * dist/index.js`) keys the rendered screen on `preserveState ? current.key :
 * Date.now()`: an ordinary `router.visit(href)` with no options gets a FRESH
 * key on every visit and React unmounts/remounts this whole component,
 * throwing away which picker was open, whether the mast's identity popover
 * was open, everything. `toolbar-picker.js`'s own docblock is explicit that
 * five of the toolbar's six panels "book themselves back open across the
 * navigation their own contents cause" — because arranging a board is
 * "changing one thing and looking at the rows" — and in a full-document
 * reload that took a `sessionStorage` bookkeeping trick to fake. In React,
 * `preserveState: true` gets the same outcome for free: the container never
 * unmounts, so a picker that was open when its own link was pressed is
 * simply still open once the fresh props land. Recorded here because it is
 * the one piece of Inertia's own behaviour that is easy to get backwards.
 *
 * ⚠️ THE LIGHTBOX IS THE ONE READ SEAM ON THIS PAGE. `web/filePreview.ts`
 * KEEPS `window.TasksFilePreview` — `web/menu/row.ts` reads it (`task-drawer.js`
 * did too, until round 5 deleted the file, 2026-09-18) — and this file
 * imports it in a mount effect exactly as `Focus.tsx` loads `web/cheer/`
 * (client only, `.catch(() => {})`), then reads it through `filePreview()`.
 * `window.TASKS_SPACE_FILES` is NOT written: that was a private contract
 * between the deleted `files.blade.php` and the deleted `space-files.js`;
 * handing the array to `show()` directly is the same call `task-drawer.js`
 * used to make.
 *
 * ⚠️ PAGE-6 FIXER ROUND — THE THREE ANCHORS HERE NO LONGER SWALLOW A
 * ⌘-CLICK. The picker's ✕, every choice inside a picker panel and the
 * toolbar's clear are all real `<a href>`s, and each called
 * `preventDefault()` UNCONDITIONALLY before visiting — so ⌘/ctrl-click (open
 * in a new tab), shift-click (new window) and alt-click were dead on this
 * page, on links whose whole reason for being anchors is that they are URLs
 * somebody can send. All three read `web/nav.ts`'s `handleVisit` now, which
 * is `toolbar-picker.js:438`'s own `navigates()` guard written once for the
 * four React sites that had copies or omissions of it. ⚠️ Middle-click and
 * "copy link address" were NOT among the casualties — a middle button raises
 * `auxclick`, not `click`, and a context-menu entry is not a `click` at all.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useMemo } from 'react';

import { FilesView, type ActivityTab, type FilesEmpty, type FilesLabels, type FilesRow, type IdentityCatalogue } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { MastHost, type AccessWire, type MastWire } from '../../app/board/MastHost';
import { Thumb } from '../../app/board/Thumb';
import { useLayoutChoice } from '../../app/board/useLayoutChoice';
import { ViewSwitch } from '../../app/ViewSwitch';
import type { AppScreenProps } from '../../app/types';
import { FilesToolbar, type FilesPicker, type FilesSearch } from '../../app/FilesToolbar';
import { filePreview, type FilePreviewRow } from '../../seams';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps {
  mast: MastWire;
  tabs: { label: string; items: ActivityTab[] };
  pickers: { type: FilesPicker; uploader: FilesPicker | null; sort: FilesPicker };
  clearHref: string | null;
  search: FilesSearch;
  files: FilesRow[];
  truncated: boolean;
  truncatedNote: string | null;
  empty: FilesEmpty | null;
  countChip: string;
  totalChip: string | null;
  labels: FilesLabels;
  access?: AccessWire;
  identityCatalogue?: IdentityCatalogue;
}

export default function Files({
  title,
  url,
  flash,
  appShell,
  bodyClass,
  mast,
  tabs,
  pickers,
  clearHref,
  search,
  files,
  truncated,
  truncatedNote,
  empty,
  countChip,
  totalChip,
  labels,
  access,
  identityCatalogue,
}: Props): React.ReactElement {
  // See the file's own docblock.
  void appShell;
  void bodyClass;

  useChrome(url, title, mast.personalMine ? 'mine' : null);
  useFlash(flash);

  const [layout, chooseLayout] = useLayoutChoice();
  // Client only, guarded — exactly as Focus.tsx loads `web/cheer/`. Puts
  // `window.TasksFilePreview` in place for this document's first press;
  // every visit after the first finds the module already evaluated.
  useEffect(() => {
    // No `@ts-expect-error` since Phase 8 seam #8: `web/filePreview.ts` is a TypeScript module in this program, as Focus.tsx's `web/cheer/` import now is.
    void import('../../filePreview').catch(() => {});
  }, []);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;
  const open = (href: string): void => window.location.assign(href);
  const visit = (href: string): void => router.visit(href, { preserveState: true });

  const lightboxRows = useMemo<FilePreviewRow[]>(
    () => files.map((file) => ({ id: file.id, original_name: file.name, preview_kind: file.preview, size_bytes: file.sizeBytes })),
    [files]
  );

  const onOpen = (file: FilesRow): void => {
    if (file.preview === null) {
      window.location.assign(file.downloadHref);

      return;
    }

    filePreview()?.show(lightboxRows, String(file.id));
  };

  const thumb = (file: FilesRow): React.ReactNode => <Thumb file={file} />;

  return (
    <>
      <MastHost
        mast={mast}
        identityCatalogue={identityCatalogue}
        access={access}
        countChip={countChip}
        totalChip={totalChip}
        icon={icon}
        onNavigate={open}
      >
        {({ heading, chips, actions }) => (
          <AppBarPage
            title={title}
            heading={heading}
            chips={chips}
            actions={actions}
            /* ⚠️ `.app-bar-back`, THE CLASS THE BAR'S OWN STYLESHEET NAMES — plain
               DOM rather than `@piju/ui`, like every other piece of chrome this
               file draws, because it belongs to the bar's layout and not to the
               portable screen. The tooltip attribute Blade set (`uk-tooltip`) is
               deliberately not reproduced: uikit's tooltips are wired on a Blade
               page load and this host has none, so the accessible name carries
               the whole of it. */
            back={
              <a className="app-bar-back" href={mast.back.href} aria-label={mast.back.label} title={mast.back.label}>
                <i className="fas fa-chevron-left" aria-hidden="true" />
              </a>
            }
          />
        )}
      </MastHost>

      <div className="tasks-shell tasks-shell--page" data-testid="files-surface">
        <FilesToolbar tabs={<ViewSwitch tabs={tabs} />} pickers={pickers} clearHref={clearHref} search={search}
          labels={labels} layout={layout} chooseLayout={chooseLayout} onNavigate={visit} />

        {/*
          ⚠️ `--stack`, WHICH IS WHERE THE TOP GUTTER COMES FROM. `body.app
          .tasks-pane` sets `padding: 0 var(--app-pane-pad) var(--app-pane-pad)`
          — no top — and `body.app .tasks-pane--stack` is the one rule that adds
          it (`app-shell.css:117`). Without the modifier the first file card sat
          flush against the toolbar's own rule, with the grid's top edge and the
          pane's at exactly the same y. `files.blade.php` had the same 0, so this
          is a correction under the new shell rather than a restoration —
          `Activity.tsx` and `Spaces.tsx` both take the modifier for the same
          page shape. `--stack-gap` stays at its default 0, so nothing else about
          the pane's children moves.
        */}
        <div className="tasks-pane tasks-pane--stack">
          <FilesView
            files={files}
            truncated={truncated}
            truncatedNote={truncatedNote}
            empty={empty}
            labels={labels}
            layout={layout}
            icon={icon}
            thumb={thumb}
            onOpen={onOpen}
            onNavigate={open}
            testID="files-view"
          />
        </div>
      </div>
    </>
  );
}
