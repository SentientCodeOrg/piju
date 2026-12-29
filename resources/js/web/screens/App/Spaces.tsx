import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { locale as navigationLocale } from '../../../lang/store.js';
/**
 * Spaces — the container half. `SpacesView` (Tier A, page 5b) draws the
 * intro sentence, the toolbar, the archived note, the lens note and either
 * the empty state or the bands/grid; this file is the app bar (title,
 * `countChip`, the templates and "Show archived" toggles, "Manage teams" and
 * "New space" — see `SpacesView.tsx`'s own docblock for why none of those
 * live in that file), Inertia, the create dialog's host and the two per-card
 * team writes.
 * `SpacesScreen::for()` already built every sentence, count and href this
 * screen draws — see `<SCRATCH>/spaces-props-contract.md` — so this file
 * moves no data of its own, the same split `Files.tsx` (page 4) keeps for its
 * own masthead.
 *
 * ⚠️ `/spaces` IS THE TOP OF THE TRAIL — NO `back` SLOT. `AppBarPage` grew one
 * for page 4's board (`Files.tsx`'s own chevron out of the board); this page
 * is where that trail starts, so it passes none, exactly as `back` is
 * optional and every screen before page 4 already passed none.
 *
 * ⚠️ FIXER ROUND — THE SURFACE IS `.tasks-shell.tasks-shell--page` WRAPPING A
 * `.tasks-pane.tasks-pane--stack`, NEVER `.tasks-shell--page` ALONE — queue
 * §G1, the page's own lost padding. `body.app .tasks-shell--page` (
 * `app-shell.css:47`) deliberately zeroes its OWN padding under the new app
 * shell ("the gutter belongs to the pane now"); the real gutter is
 * `body.app .tasks-pane`'s `padding: 0 var(--app-pane-pad) var(--app-pane-pad)`
 * plus `.tasks-pane--stack`'s own `padding-top`, THE SAME WRAPPER `Files.tsx`
 * and `Activity.tsx` already use for this exact page shape. This file used to
 * put `SpacesView` directly inside the shell with no pane at all, so every
 * block sat flush left and 20px too high — confirmed against
 * `<SCRATCH>/measure5-blade.json`. The 275.6px/21.6px Blade measured is the
 * OLD chrome's own (wider) rail; the new `body.app` shell's rail edge is
 * 238px (`app-chrome.css`'s own note: "rail ending at 238, bar starting at
 * 254"), so 238 + 20 (`--app-pane-pad`) = 258 is the correct number for THIS
 * chrome, not Blade's 275.6 — the same kind of already-accepted divergence
 * this file and `SpaceCard.tsx` record elsewhere rather than chasing.
 *
 * ⚠️ EVERY NAVIGATION IS `router.visit(href, { preserveState: true,
 * preserveScroll: true })`, NEVER `router.reload()` — `rules.md`'s own
 * warning: `reload()` forces `async: true` after the spread and
 * `shouldSetPage()` ignores the query string, and a visit with no
 * `preserveState` would re-key this whole screen and remount it (dropping
 * whichever card's popover or the create dialog was open).
 *
 * ⚠️ NO PAGE-LEVEL "ARCHIVED" CHIP-ROW BADGE — A REPORTED GAP, NOT A DROPPED
 * ONE. `index.blade.php`'s own `x-slot:chips` draws `countChip` and, only
 * while `$showArchived`, a bare `{{ __('app.archived') }}` pill beside it.
 * `SpacesProps` carries `archive.label` (the TOGGLE's own caption, "Show
 * archived"/"Spaces" — the wrong word for a badge) and, per row,
 * `SpaceRow.archivedLabel`, but no page-level string for this exact spot; a
 * `spaces` list with none currently archived and the toggle already on has no
 * row to borrow the word from either. Reported rather than hand-writing
 * "Archived" into this file, which would be exactly the "js group gains a
 * sentence a batch invented" the page's own string rule forbids.
 *
 * ⚠️ FIXER ROUND — `labels.saveFailed` NOW BACKS THE REVOKE-TEAM REFUSAL.
 * This used to report no `saveFailed`-style fallback for a refused write whose
 * `error` came back `null` (a thrown `fetch`) and flash an empty string;
 * `SpacesLabels.saveFailed` (`SpacesView.tsx`) now carries the same
 * `app.js.save_failed` fallback `MastLabels`/`RailLabels` already do. The
 * server side of this wire (`SpacesScreen::createOptions()`/`for()`) is not
 * this batch's file — reported so whoever sends `SpacesProps.labels` fills it.
 *
 * ⚠️ `onAddToTeam` AND `onOpenIdentity` HAVE PANELS AGAIN, AND THE NOTE THAT
 * SAID THEY COULD NOT IS THE REASON THIS IS WORTH READING. Both were wired to
 * documented no-ops here on the reasoning that nothing on the wire could build
 * either picker from. That was true when it was written and had stopped being
 * true before it was read: `grantableTeams` came back in page 5's own fixer
 * round (`SpacesScreen.php:239`, keyed by workspace), and the identity
 * catalogue is one bundle for every board on the page, not a per-board fetch —
 * `SpaceMast::identityCatalogue()` takes no `Space` at all. What was actually
 * missing was smaller than the note claimed and is now sent: the card's own
 * `workspaceId` (a name cannot key a map, and `workspace` is null for a reader
 * in one workspace), `writes.updateSpace`/`spaceIcon`/`spaceIconRemove`, and
 * `SpaceMast::labels()` under `identityLabels`. `SpacePopovers.tsx` is the
 * container both controls named. The reader's experience of the gap was a face
 * tile and a chip that did nothing at all when pressed.
 *
 * ⚠️ `onOpenAccess` NEEDED A PER-CARD FETCH, AND NOW HAS ONE. Unlike the
 * catalogue, `SpaceMast::access()` takes a `Space` and reads its members, its
 * grants and its assignable people, so it cannot ride as one bundle for forty
 * cards. The card names itself in `?access_space=` on a partial visit for that
 * key alone, and `SpacesScreen::accessFor()` resolves the id through
 * `Space::visibleTo()` rather than `find()` — an id from the browser names any
 * row in the table, and a roster is a list of people's names and faces.
 *
 * ⚠️ THE SEARCH VISIT'S HREF IS BUILT FROM `window.location.href`, NOT FROM A
 * `search.action` PROP — `SpacesProps` (unlike `FilesProps`) carries no
 * `search.action`/hidden-field bag, only the CURRENT trimmed value. Blade's
 * own form (`index.blade.php:146-169`) posts to a literal `action="/spaces"`
 * with `sort`/`archived`/`workspace` riding as hidden fields so a search never
 * drops the reader's other filters; reproducing that here by re-deriving
 * those three query keys from props would be re-implementing
 * `index.blade.php:22-40`'s own `$spacesUrl` closure a second time, which the
 * contract's own "what the browser must NOT own" list forbids ("Building any
 * URL that names a route"). `withParam()` below instead edits ONLY `q` on the
 * browser's own current address, leaving whatever `sort`/`archived`/`workspace`
 * are already there untouched — reported as an assumption, not a silent
 * reconstruction.
 *
 * ⚠️ FIXER ROUND — `onOpen` IS `open()` (`window.location.assign`), NEVER
 * `visit()`. `space.href` is a Blade destination (`SpaceController::show()`
 * answers Blade, not Inertia) and `router.visit()` against a plain 200 with no
 * `X-Inertia` header does not fall back to a full navigation in
 * `@inertiajs/core@3.7.0` — that fallback needs 409 + `X-Inertia-Location`.
 * Confirmed in a browser: pressing a card left the URL at `/spaces` and opened
 * `#inertia-error-dialog`, a modal holding the board in a sandboxed iframe.
 * `Chrome.php:105-112`, `Activity.tsx`'s own two-helper split
 * (`visit()`/`open()`) and `Spaces.test.tsx:293`'s existing assertion for
 * "Manage teams" all already state the same rule for a Blade destination —
 * this file just never applied it to the one control whose whole job is
 * opening a board.
 */

import { recentSpaces } from '@piju/core/view/spaceNavigation';
import { useSpaceVisits, forgetWebSpaceVisits } from '../../chrome/spaceVisits';
import { RecentSpaceMenu } from '../../chrome/RecentSpaceMenu';
import type { ChromeProps } from '../../chrome/types';
import { router, usePage } from '@inertiajs/react';
import React, { useState } from 'react';

import { SpacesView, type IdentityCatalogue, type MastLabels, type SpaceBand, type SpaceRow, type SpaceSort, type SpaceSortTab, type SpacesArchive, type SpacesEmpty, type SpacesLabels, type SpacesLens, type SpacesWrites } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { SpaceCreateHost, type SpaceCreateOptionsWire } from '../../app/spaces/SpaceCreateHost';
import { SpacePopovers, type SpaceAccessWire, type SpaceFilingWire, type SpacePopoverOpen } from '../../app/spaces/SpacePopovers';
import { SpaceSettingsModal } from '../../app/mine/SpaceSettingsModal';
import type { AppScreenProps } from '../../app/types';
import { flash, confirmThen } from '../../seams';
import { useFlash } from '../../system/useFlash';
import { post } from '../../write';

interface SpaceTemplateRow {
  id: number;
  name: string;
  description: string | null;
  parts: string[];
  can_manage: boolean;
  /** Present when the Spaces page is on "All workspaces" and the reader has several. */
  workspace_id?: number;
  workspace?: string;
}

interface Props extends AppScreenProps {
  spaces: SpaceRow[];
  bands: SpaceBand[] | null;
  countChip: string;
  sort: SpaceSort;
  sortTabs: SpaceSortTab[];
  search: string;
  clearHref: string | null;
  archive: SpacesArchive;
  lens: SpacesLens | null;
  canCreate: boolean;
  manageTeamsHref: string | null;
  empty: SpacesEmpty | null;
  intro: string;
  archivedNote: string | null;
  writes: SpacesWrites;
  labels: SpacesLabels;
  /** Workspace board templates for the current lens — empty when none. */
  templates?: SpaceTemplateRow[];
  /** Workspace id (as a string key) => the teams a board there can be filed under. `{}` where the reader manages none. */
  grantableTeams: Record<string, Array<{ id: number; name: string }>>;
  /** `SpaceMast::labels()` — the identity editor's words, the same set the board's own mast draws. */
  identityLabels: MastLabels;
  /** The "Add to team" panel's roles, sentences and per-workspace way out. */
  filing: SpaceFilingWire;
  /** `Inertia::optional()` — absent from the first render, fetched by `SpaceCreateHost` on the dialog's first open. */
  createOptions?: SpaceCreateOptionsWire;
  /** `Inertia::optional()` — absent until a card's identity editor is first opened. One bundle for every board on the page. */
  identityCatalogue?: IdentityCatalogue;
  /**
   * `Inertia::optional()` — one card's audience roster, asked for with
   * `?access_space=` and re-asked whenever a different card is opened. `null`
   * where the id named no board this reader may see.
   */
  access?: SpaceAccessWire | null;
}

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

/** The current URL with one query param set (`value !== ''`) or removed — see this file's own docblock on why this edits the browser's own address rather than rebuilding one from props. */
function withParam(base: string, key: string, value: string): string {
  const target = new URL(base, window.location.origin);

  if (value === '') {
    target.searchParams.delete(key);
  } else {
    target.searchParams.set(key, value);
  }

  return target.pathname + target.search;
}

export default function Spaces({
  title,
  url,
  flash: pageFlash,
  appShell,
  bodyClass,
  spaces,
  bands,
  countChip,
  sort,
  sortTabs,
  search,
  clearHref,
  archive,
  lens,
  canCreate,
  manageTeamsHref,
  empty,
  intro,
  archivedNote,
  writes,
  labels,
  templates = [],
  grantableTeams,
  identityLabels,
  filing,
  createOptions,
  identityCatalogue,
  access,
}: Props): React.ReactElement {
  // See this file's own docblock — `appShell`/`bodyClass` ride through the
  // props object untouched, the same convention every work-surface screen
  // keeps.
  void appShell;
  void bodyClass;

  useChrome(url, title, null);
  useFlash(pageFlash);

  const chrome = (usePage().props as unknown as { chrome?: ChromeProps }).chrome;
  const recentKeys = useSpaceVisits(chrome?.spaceNavigation?.accountId);
  const forgetRecent = (keys?: string[]) => {
    if (chrome?.spaceNavigation) void forgetWebSpaceVisits(chrome.spaceNavigation.accountId, keys).catch(() => flash(labels.saveFailed, 'danger'));
  };
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsHref, setSettingsHref] = useState<string | null>(null);
  const [createTemplateId, setCreateTemplateId] = useState<number | null>(null);
  /** Which card's panel is open, and which of the two — see `SpacePopovers.tsx` on why there is one panel and not forty. */
  const [popover, setPopover] = useState<SpacePopoverOpen | null>(null);
  /**
   * The templates shelf used to stand open above the grid on every visit,
   * ahead of the boards the page is actually for. It is a drawer now, behind
   * its own header toggle beside "Show archived" — CLOSED by default, and
   * client-side only: the list is already in `props.templates`, so opening it
   * costs no request and there is nothing for the server to remember.
   */
  const [templatesOpen, setTemplatesOpen] = useState(false);

  function visit(href: string): void {
    router.visit(href, { preserveState: true, preserveScroll: true });
  }

  /** A Blade destination — see this file's own docblock on why `onOpen` uses this and not `visit()`. */
  function open(href: string): void {
    window.location.assign(href);
  }

  /** A partial reload of THIS page — a team grant/revoke's own bucket can move a card between bands, so both ride together. */
  function reask(only: string[]): void {
    router.visit(window.location.href, { only, preserveUrl: true, preserveState: true, preserveScroll: true });
  }

  const onOpen = (space: SpaceRow): void => open(space.href);
  const onSearch = (query: string): void => visit(withParam(window.location.href, 'q', query.trim()));
  const onSort = (tab: SpaceSortTab): void => visit(tab.href);
  const onClearSearch = (): void => {
    if (clearHref !== null) visit(clearHref);
  };
  const onClearLens = (): void => {
    if (lens !== null) visit(lens.clearHref);
  };
  const onToggleArchive = (): void => visit(archive.href);
  const onNewSpace = (): void => {
    setCreateTemplateId(null);
    setCreateOpen(true);
  };

  function useTemplate(row: SpaceTemplateRow): void {
    setCreateTemplateId(row.id);
    setCreateOpen(true);
  }

  function onRevokeTeam(space: SpaceRow, teamId: number): void {
    void post(writes.revokeTeam.replace(':space', String(space.id)), { team_id: teamId }).then((result) => {
      if (result.kind === 'refused') {
        flash(result.error ?? labels.saveFailed, 'danger');

        return;
      }

      if (result.kind === 'ok') {
        reask(['spaces', 'bands']);
      }
    });
  }

  /**
   * ⚠️ PRESSING THE SAME CONTROL TWICE CLOSES IT, which is what a popover
   * anchored to its own opener has always done here — `MastHost.tsx`'s
   * `openPopover()` makes the same choice for the board's pair.
   */
  function openPopover(which: SpacePopoverOpen['which'], space: SpaceRow): void {
    setPopover((was) =>
      was !== null && was.which === which && was.space.id === space.id ? null : { which, space }
    );
  }

  const onAddToTeam = (space: SpaceRow): void => openPopover('filing', space);
  const onOpenIdentity = (space: SpaceRow): void => openPopover('identity', space);

  const liveRow = popover === null ? undefined : spaces.find((row) => row.id === popover.space.id);
  const liveOpen: SpacePopoverOpen | null =
    popover === null || liveRow === undefined ? null : { which: popover.which, space: liveRow };

  const onOpenAccess = (space: SpaceRow): void => openPopover('access', space);

  function renameTemplate(row: SpaceTemplateRow): void {
    const next = window.prompt(labels.renameTemplate, row.name);

    if (next === null) return;

    const name = next.trim();

    if (name === '' || name === row.name) return;

    void post(writes.updateTemplate.replace(':id', String(row.id)), { name }).then((result) => {
      if (result.kind === 'refused') {
        flash(result.error ?? labels.saveFailed, 'danger');

        return;
      }

      if (result.kind === 'ok') reask(['templates']);
    });
  }

  function deleteTemplate(row: SpaceTemplateRow): void {
    confirmThen({
      title: labels.deleteTemplateConfirm,
      confirm: labels.deleteTemplate,
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void post(writes.deleteTemplate.replace(':id', String(row.id)), {}).then((result) => {
          if (result.kind === 'refused') {
            flash(result.error ?? labels.saveFailed, 'danger');

            return;
          }

          if (result.kind === 'ok') {
            flash(labels.templateDeleted, 'success');
            reask(['templates']);
          }
        });
      },
    });
  }

  // Server only stamps `workspace` when the page is on "All workspaces" and
  // the reader has several — that is the only case that needs group titles.
  const templateGroups = groupTemplatesByWorkspace(templates);

  function templateRow(row: SpaceTemplateRow): React.ReactElement {
    return (
      <li key={row.id} className="tasks-spaces-templates__row" data-testid={`spaces-template-${row.id}`}>
        <div>
          <strong>{row.name}</strong>
          {row.description ? <p className="tasks-spaces-templates__desc">{row.description}</p> : null}
        </div>
        <div className="tasks-spaces-templates__actions">
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => useTemplate(row)} data-testid={`spaces-template-use-${row.id}`}>
            {labels.useTemplate}
          </button>
          {row.can_manage && (
            <>
              <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => renameTemplate(row)}>
                {labels.renameTemplate}
              </button>
              <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => deleteTemplate(row)}>
                {labels.deleteTemplate}
              </button>
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span data-testid="spaces-count-chip">{countChip}</span>}
        actions={
          <>
            {templates.length > 0 && (
              <button
                type="button"
                className="nl-btn nl-btn-ghost nl-btn-sm tasks-spaces-templates-toggle"
                aria-pressed={templatesOpen}
                onClick={() => setTemplatesOpen((was) => !was)}
                data-testid="spaces-templates-toggle"
              >
                <i className="fas fa-clone" aria-hidden="true" />
                {labels.templates}
              </button>
            )}

            <a
              className="nl-btn nl-btn-ghost nl-btn-sm"
              href={archive.href}
              onClick={(event) => {
                event.preventDefault();
                onToggleArchive();
              }}
              data-testid="spaces-archive-toggle"
            >
              <i className="fas fa-box-archive" aria-hidden="true" />
              {archive.label}
            </a>



            {canCreate && (
              <button type="button" className="nl-btn nl-btn-primary nl-btn-sm" onClick={onNewSpace} data-testid="spaces-new-space">
                <i className="fas fa-plus" aria-hidden="true" />
                {labels.newSpace}
              </button>
            )}
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page" data-testid="spaces-surface">
        {/* See this file's own docblock — the gutter belongs to the pane, not
            the shell, under `body.app`'s own app-shell rules. */}
        <div className="tasks-pane tasks-pane--stack">
          {templatesOpen && templates.length > 0 && (
            <section className="tasks-spaces-templates" data-testid="spaces-templates">
              <h2 className="tasks-spaces-templates__title">{labels.templates}</h2>
              {templateGroups.map((group) => (
                <div key={group.workspaceId ?? 'one'} className="tasks-spaces-templates__group" data-testid={group.workspaceId === null ? undefined : `spaces-templates-workspace-${group.workspaceId}`}>
                  {group.title !== null && (
                    <h3 className="tasks-spaces-templates__workspace">{group.title}</h3>
                  )}
                  <ul className="tasks-spaces-templates__list">{group.rows.map(templateRow)}</ul>
                </div>
              ))}
            </section>
          )}
          <SpacesView
            onClearRecent={() => forgetRecent()}
            renderRecentSpace={(space, row) => <RecentSpaceMenu label={spaceNavigationLabels(navigationLocale()).hideRecent!} onHide={() => forgetRecent([space.key])}>{row}</RecentSpaceMenu>}
            recentKeys={recentKeys}
            recentSpaces={recentSpaces(chrome?.spaceNavigation?.spaces ?? [], recentKeys)}
            onOpenRecent={space => { if (space.href) open(space.href); }}
            navigationLabels={spaceNavigationLabels(navigationLocale())}
            onPin={space => { void post(`/spaces/${space.id}/pin`, { pinned: !space.pinned }).then(result => {
              if (result.kind === 'refused') flash(result.error ?? labels.saveFailed, 'danger');
              else reask(['spaces', 'chrome']);
            }); }}
            spaces={spaces}
            bands={bands}
            sort={sort}
            sortTabs={sortTabs}
            search={search}
            clearHref={clearHref}
            lens={lens}
            empty={empty}
            intro={intro}
            archivedNote={archivedNote}
            labels={labels}
            icon={icon}
            onOpen={onOpen}
            onSearch={onSearch}
            onSort={onSort}
            onClearSearch={onClearSearch}
            onToggleArchive={onToggleArchive}
            onRevokeTeam={onRevokeTeam}
            onAddToTeam={onAddToTeam}
            onOpenIdentity={onOpenIdentity}
            onOpenSettings={space => setSettingsHref(`${space.href.replace(/\/$/, '')}/settings`)}
            onOpenAccess={onOpenAccess}
            onNewSpace={onNewSpace}
            onClearLens={onClearLens}
            testID="spaces-view"
          />
        </div>
      </div>

      <SpaceCreateHost
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreateTemplateId(null);
        }}
        title={labels.newSpace}
        createOptions={createOptions}
        createHref={writes.create}
        initialTemplateId={createTemplateId}
      />

      {/* ⚠️ THE LIVE ROW, NOT THE ONE CAPTURED ON OPEN. A partial reload after
          a write hands this screen fresh `spaces`, and a panel still holding
          the row it opened with would show the old name back. Re-read by id,
          and the panel closes on its own if that card is no longer on the page
          (a rename that moved it out of a search, an archive from elsewhere). */}
      <SpacePopovers
        open={liveOpen}
        onClose={() => setPopover(null)}
        identityCatalogue={identityCatalogue}
        access={access}
        identityLabels={identityLabels}
        filing={filing}
        grantableTeams={grantableTeams}
        writes={writes}
        labels={labels}
        icon={icon}
        onNavigate={open}
      />
      {settingsHref !== null && <SpaceSettingsModal href={settingsHref} label={labels.settings} onClose={() => setSettingsHref(null)} />}
    </>
  );
}

/**
 * One flat group when rows have no workspace stamp (single-workspace lens);
 * otherwise consecutive rows sharing a workspace become titled groups.
 */
function groupTemplatesByWorkspace(rows: SpaceTemplateRow[]): Array<{ workspaceId: number | null; title: string | null; rows: SpaceTemplateRow[] }> {
  if (rows.length === 0) return [];

  if (rows.every((row) => row.workspace === undefined)) {
    return [{ workspaceId: null, title: null, rows }];
  }

  const groups: Array<{ workspaceId: number | null; title: string | null; rows: SpaceTemplateRow[] }> = [];

  for (const row of rows) {
    const workspaceId = row.workspace_id ?? null;
    const last = groups[groups.length - 1];

    if (last !== undefined && last.workspaceId === workspaceId) {
      last.rows.push(row);
      continue;
    }

    groups.push({
      workspaceId,
      title: row.workspace ?? null,
      rows: [row],
    });
  }

  return groups;
}
