/**
 * `/mine`'s toolbar row — `my-tasks.blade.php:189-345`'s workspace lens and
 * `<div class="tasks-toolbar">`, plus the two "why the drag grips are gone"
 * sentences `list.blade.php:596-608` draws above the table. Tier B: a real
 * `<Link>` (`ViewSwitch`) and a URL rebuilt from `window.location`, neither
 * of which Tier A can do.
 *
 * ⚠️ STAGE 1 DRAWS THE ROW, NOT ITS FIVE PICKERS. Saved views, filters, sort,
 * group and search — `my-tasks.blade.php:262-345`'s five `@include`s between
 * the break and the search box — are stage 6
 * (`dev-docs/2026-09-09-pijuapp-my-tasks.md` §6's own table); so is
 * `bulk-toggle` (`:422`, stage 2's `bulk-actions`). This component draws only
 * the view switch and the mandatory break, exactly what stage 1 owns — no
 * empty picker button standing in for one of the six.
 *
 * ⚠️ `.tasks-toolbar-break` IS A REAL ELEMENT, NOT A SPACER TO DROP
 * (`my-tasks.blade.php:266-273`). The row is two lines at every width — which
 * view, then everything that says what is on screen — and CSS cannot force a
 * wrap between two flex siblings; `<span class="tasks-toolbar-break">` is
 * what takes a whole line and pushes `order`-positioned siblings after it
 * onto the next. Drawn even though nothing sits after it yet at stage 1, or
 * the day a picker lands in stage 6 the toolbar quietly collapses to one row
 * until somebody notices.
 *
 * ⚠️ TWO EXPORTS: `Toolbar` (the lens + the row) and `MineNotices` (the two
 * sentences). They are NOT one component because they do not share a DOM
 * parent — see `MineNotices`'s own docblock for why splitting them here,
 * across the same file `my-tasks-notes.md` assigns both to, is what the
 * stylesheet actually requires.
 *
 * ⚠️ THE VIEW-TOOL SLOT — GROWN IN THE STAGE 3 FIX ROUND, SETTLED WITH THE
 * USER 2026-09-10 (`stage3-fix-contract.md` §2.1, N13), NOT WAITING FOR
 * STAGE 6. `board-menu.blade.php:11-18` names what this is: *"This and the
 * calendar's window and the list's bulk toggle are the same slot — the tool
 * that belongs to the view you are on — and exactly one of the three is ever
 * drawn."* Before this fix the board's own picker (`MineBoardDetails`) was
 * rendered by `BoardHost.tsx` inline, above the board — a band of page on its
 * own rather than living in this row (the defect the lead's own L22 and the
 * review's N13 both name). Only the SLOT is built here; stage 6 is what
 * supplies a `viewTool` for the calendar and the list, so `undefined` is the
 * expected value on every screen but the board for the moment, not a gap
 * this batch left open.
 *
 * ⚠️ TWO NAMES, FIXED BY CONTRACT §3, NOT THIS FILE'S TO RENAME: the prop is
 * `viewTool`, the DOM marker is `data-mine-view-tool-slot`. Batch F2's
 * `BoardHost.tsx` depends on both spellings.
 *
 * ⚠️ THE SLOT NODE IS UNCONDITIONAL — IT DRAWS EMPTY, NEVER ABSENT. `Toolbar`
 * and `BoardHost` are SIBLINGS under `Mine.tsx` (neither wraps the other), and
 * `BoardHost` owns `useMineCardDetails`'s state because that state is what
 * writes `data-details` on the board scope — so it cannot reach this slot
 * through a prop `Mine.tsx` would have to thread between two components that
 * do not know about each other. Contract §3's answer is a portal:
 * `BoardHost` finds this exact node with
 * `document.querySelector('[data-mine-view-tool-slot]')` (the identical
 * pattern `useMineCardDetails.ts`'s own `SCOPE_SELECTOR` already uses for
 * `[data-mine-board-scope]`) and portals `<MineBoardDetails>` into it. A
 * portal target that only existed when `viewTool` was already non-empty would
 * be a node found AFTER the very portal that was going to fill it — so the
 * `<div data-mine-view-tool-slot>` below always renders; what "renders
 * nothing when absent" describes is its CONTENT, `viewTool ?? null`, which is
 * an empty node with no visible footprint in the flex row, not a missing one.
 *
 * ⚠️ `order: 2` IS LIVE — FIXED, R7, STAGE 3'S SECOND FIX ROUND. This
 * paragraph used to call it "A DISCLOSED, OUTSTANDING GAP… the slot sits
 * wherever plain DOM order puts it… rather than at the head of the right-hand
 * cluster the way `order: 2` promises." That stopped being true once the
 * lead wrote `[data-mine-view-tool-slot]`'s own attribute-keyed twin —
 * measured on the running board, the slot sits at `order: 2`, x 1272, leading
 * the cluster exactly as vanilla's own six-selector rule
 * (`.tasks-toolbar > .tasks-card-detail-menu > .tasks-picker-btn, …
 * { order: 2; … }`, `app.css:~8600-8626`) means for the classed pickers.
 * `app.css:8643-8657` is the twin: `.tasks-toolbar > [data-mine-view-tool-
 * slot] { order: 2; margin-left: 0; display: inline-flex; align-items:
 * center; gap: .35rem; }`. Read the rule before trusting this paragraph
 * further — CSS is not this batch's file, and the lead may move it again.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import type { ActivityTab } from '@piju/ui/components/app/index';
import { ViewSwitch } from '../ViewSwitch';
import { useMinePickerEscape, useMinePickerOutsidePress } from './useMinePickerEscape';

export interface ToolbarProps {
  tabs: { label: string; items: ActivityTab[] };
  /**
   * `MineScreen`'s own finished lens note, or `null` when nothing is narrowed.
   * See `MineLensNote`.
   */
  lensNote: MineLensNote | null;
  /**
   * The view's own tool — board-menu today, the calendar's window and the
   * list's bulk toggle from stage 6 on. See this file's own top docblock
   * ("THE VIEW-TOOL SLOT") for the slot this fills, why it is a prop AND a
   * portal target, and the two names contract §3 fixes. `undefined` (the
   * value every current caller passes) draws the slot empty.
   */
  viewTool?: React.ReactNode;
  /**
   * Saved views + filters + sort + group, in that DOM order —
   * `my-tasks.blade.php:280,289,325,338` — stage6-build-plan.md §2.2. DOM
   * order is tab order here, which is why this is one prop naming a fixed
   * sequence rather than four separate ones a caller could reorder.
   */
  pickers?: React.ReactNode;
  /** The search box — `my-tasks.blade.php:439`, drawn AFTER the view tool. */
  search?: React.ReactNode;
}

/**
 * "You are looking at one workspace", built on the server —
 * `app.partials.workspace-lens` as data.
 *
 * ⚠️ IT IS THE SERVER'S HREF NOW, AND THAT REVERSES WHAT THIS FILE USED TO
 * SAY. The first build reconstructed the clear link from
 * `window.location.search` with `workspace` set to `all`, on the stated
 * reasoning that "none of `MineWire`/`MineScreen` ever sees the request". That
 * is false — `App\Services\WorkspaceLensNote::for(request())` is a class
 * `HomeScreen` already used for exactly this — and the reconstruction dropped
 * the half that matters: `workspace-lens.blade.php:38-47` adds
 * `ViewState::RESET` whenever `ViewState::isExplicit()` is false, and its own
 * comment says why — "This line took the mark off the page and left the list
 * narrowed under it." Without it the ✕ removed the note and the reader's next
 * bare visit silently re-narrowed to the same workspace.
 */
export interface MineLensNote {
  /** `__('app.workspace_lens_narrowed', ['name' => …])`, finished. */
  text: string;
  /** The ✕ — `label` is `__('app.workspace_lens_clear')`, `href` carries `ViewState::RESET` where the partial does. */
  clear: { label: string; href: string };
}

export function Toolbar({ tabs, lensNote, viewTool, pickers, search }: ToolbarProps): React.ReactElement {
  // Stage 6 — this is the one place guaranteed to render inside
  // `Mine.tsx`'s `<MinePickerGroupProvider>` for as long as the toolbar
  // itself is on screen, so it is where the coordinator's document-level
  // Escape half attaches. See `useMinePickerEscape.ts`'s own top docblock.
  useMinePickerEscape();
  // 2026-09-26 toolbar-popovers plan, decision B — the outside-press half,
  // same reasoning as the line above.
  useMinePickerOutsidePress();

  return (
    <>
      {lensNote !== null && (
        <p className="tasks-org-lens-note" data-testid="mine-workspace-lens">
          <i className="fas fa-building" aria-hidden="true" />
          {lensNote.text}
          <Link
            className="tasks-org-lens-clear"
            href={lensNote.clear.href}
            preserveState
            data-testid="mine-workspace-lens-clear"
          >
            <i className="fas fa-xmark" aria-hidden="true" />
            {lensNote.clear.label}
          </Link>
        </p>
      )}

      <div className="tasks-toolbar" data-testid="mine-toolbar">
        <ViewSwitch tabs={tabs} />

        <span className="tasks-toolbar-break" aria-hidden="true" />

        {/* Stage 6 — saved views, filters, sort, group, in that DOM order.
             See this file's own `ToolbarProps.pickers` docblock. */}
        {pickers}

        {/* ⚠️ ALWAYS RENDERED, NEVER `viewTool !== undefined && (…)` — this
             file's own top docblock ("THE SLOT NODE IS UNCONDITIONAL") says
             why: `BoardHost` finds this node by its `data-mine-view-tool-slot`
             marker and portals into it, so the marker has to exist before
             anything is ever queued to fill it. */}
        <div data-mine-view-tool-slot="" data-testid="mine-view-tool-slot">
          {viewTool}
        </div>

        {/* Stage 6 — the search box, always after the view tool
             (`my-tasks.blade.php:439`). */}
        {search}
      </div>
    </>
  );
}

export interface MineNotice {
  glyph: string;
  text: string;
}

/**
 * The two "why the drag grips are gone" sentences — `list.blade.php:596-608`,
 * already finished by `MineScreen::notices()` (sort first, then group,
 * `list.blade.php`'s own order).
 *
 * ⚠️ NOT NESTED UNDER `Toolbar` ABOVE, AND NOT A STYLING CHOICE —
 * `app.css:10263`: `.tasks-pane > .tasks-sort-notice:first-child { margin-top:
 * .25rem }` overrides the class's own `margin: -.4rem 0 .7rem` (a negative
 * top margin that pulls the sentence up against whatever sits directly over
 * it — right beneath a heading, wrong against `.tasks-pane`'s own
 * `overflow: hidden`/`auto`, which is the exact defect that selector's own
 * comment measures: "the notice's top edge sat at 104 with the pane's at
 * 110... sliced through"). The selector demands a DIRECT CHILD of
 * `.tasks-pane`, so `Mine.tsx` renders this component as `.tasks-pane`'s own
 * first children, ahead of `<ListHost>` — never inside `Toolbar`'s own
 * fragment, which sits OUTSIDE `.tasks-pane` the same way the workspace lens
 * and the toolbar row do in `my-tasks.blade.php` itself.
 */
export function MineNotices({ notices }: { notices: MineNotice[] }): React.ReactElement {
  return (
    <>
      {notices.map((notice, index) => (
        <p className="tasks-sort-notice" key={index} data-testid={`mine-notice-${index}`}>
          <i className={notice.glyph} aria-hidden="true" />
          {notice.text}
        </p>
      ))}
    </>
  );
}
