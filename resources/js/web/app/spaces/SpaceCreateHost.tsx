/**
 * The "New space" dialog's Tier B half: the veil, the fixed centred
 * placement, Escape/veil-press close, the `createOptions` fetch and the one
 * `POST /spaces` this page makes. `SpaceCreate.tsx` (Tier A, page 5c) draws
 * the four labelled blocks and reports every act through a callback; this
 * file is what mounts it in a dialog, the same split `MastHost.tsx` keeps for
 * `IdentityEditor`/`AccessRoster` — read in full before this file was
 * written. See `<SCRATCH>/spaces-props-contract.md` for `SpacesCreateOptions`
 * and `<SCRATCH>/rules.md` for page 5's standing rules.
 *
 * ⚠️ `createOptions` IS `undefined` UNTIL THE DIALOG'S FIRST OPEN RESOLVES —
 * `Inertia::optional()` on the page, a sibling of `spaces`, never a member of
 * it. Fetched with `router.visit(window.location.href, { only:
 * ['createOptions'], preserveUrl: true, preserveState: true, preserveScroll:
 * true })` the moment `open` turns true, and only then — the exact
 * `only`/`preserveUrl`/`preserveState`/`preserveScroll` combination
 * `MastHost.tsx`'s own `reask()` uses for `identityCatalogue`/`access`, for
 * the same reason: `router.reload()` would force `async: true` and drop the
 * query string (see `rules.md`'s own warning), and a plain `router.visit`
 * with no `preserveState` would remount this whole screen and lose whichever
 * card's popover or dialog was open.
 *
 * ⚠️ KEYED ON WHETHER `createOptions` HAS ARRIVED — page 4's own fixer-round
 * lesson (`MastHost.tsx`'s docblock), restated for this dialog.
 * `SpaceCreate.tsx` seeds `chosenTeams`/`pickPersonRole`/etc from `useState`
 * INITIALISERS that run once, at mount; without a `key` that flips from
 * `'loading'` to `'loaded'` once the real bundle lands, a dialog opened before
 * the fetch resolves would stay frozen at whatever `null`/`[]` the pre-fetch
 * render produced. This file's own test drives exactly that transition
 * (mount with the dialog already open and `createOptions` still `undefined`,
 * THEN hand it the real bundle) rather than only ever rendering the loaded
 * state.
 *
 * ⚠️ `SpaceDraft` HAS NO INDEX SIGNATURE, SO IT IS CAST, NOT WIDENED. `write.ts`'s
 * `post()` takes `Json = Record<string, unknown>`; `SpaceCreate.tsx`'s own
 * `SpaceDraft` is a plain named interface with no such signature (by design —
 * see that file's own docblock on why every field but `name`/`visibility` is
 * OPTIONAL rather than nullable, so an untouched field is omitted rather than
 * sent as `null`). `draft as unknown as Json` is the one cast this file makes
 * for that reason; every field the interface declares is still exactly what
 * reaches the wire.
 *
 * ⚠️ THE CREATE RESPONSE CARRIES NO `space.href` — A CONTRACT GAP, REPORTED,
 * NOT WORKED AROUND SILENTLY. `spaces-props-contract.md`'s own "Writes go
 * through write.ts" section reads "navigates to the new board with
 * `router.visit(space.href)`", but `SpaceController::store()` answers
 * `{success, space_id, skipped}` — an integer id, never an `href`. Building
 * the slug path here would duplicate `SpacePath::for()`'s own rule in a
 * second place, which `SpaceRow.href`'s own docblock says not to do. `'/' +
 * space_id` is `space-create.js`'s own target (confirmed in
 * `<SCRATCH>/explore5-js.md` §1: `window.location.href = '/' + answer.space_id`)
 * and it is a real, still-registered route — `routes/app.php:2507-2512`,
 * `app.show.legacy`, a bare `[0-9]+` path that 301s to `SpacePath::for($space)`
 * AFTER the access check specifically so the Location header never names a
 * board the reader is about to be denied.
 *
 * ⚠️ FIXER ROUND — THIS NAVIGATES WITH `window.location.assign()`, NEVER
 * `router.visit()`. The contract's own words ("`router.visit()` the new
 * board") rest on a claim this docblock used to repeat and that is FALSE for
 * `@inertiajs/core@3.7.0`: a response with no `X-Inertia` header does not fall
 * back to a full location visit on its own — that fallback needs 409 +
 * `X-Inertia-Location` — and `app.show.legacy` answers a plain 301, not that
 * pair. Confirmed in a browser: the same failure `Spaces.tsx`'s own `onOpen`
 * had, on the one navigation a reader takes right after creating something.
 * See `Spaces.tsx`'s own docblock, `Chrome.php:105-112` and `Activity.tsx`'s
 * two-helper split for the same rule stated elsewhere.
 *
 * ⚠️ THE PICTURE IS STAGED HERE AND POSTED **AFTER** THE CREATE, AND A
 * REFUSED PICTURE IS NOT A REFUSED CREATE. `POST /spaces` is JSON and takes
 * no file; `POST /spaces/{id}/icon` is the product's only multipart endpoint
 * (`SpaceController::storeIcon()`, `required|file|max: SpaceImage::MAX_BYTES
 * / 1024`, JSON back) and it needs a board that already exists. So this file
 * holds the chosen `File` and an object URL for it while the dialog is open,
 * hands the URL down (never the file — Tier A may not name `File`), and sends
 * the multipart request only once the create has answered with an id.
 *
 * ⚠️ BY THE TIME THAT REQUEST RUNS THE BOARD IS ALREADY MADE, WHICH DECIDES
 * EVERY BRANCH BELOW. A refusal there cannot roll the board back — nothing on
 * the wire does that, and doing it by hand would delete a board the reader
 * asked for because their JPEG was 300 KB too big. It cannot be shown in this
 * dialog either: the dialog is about to close, and leaving it open over an
 * error would read as "the board was not created", which is false and would
 * be acted on (they would press Create again and get a second board). So the
 * picture's refusal is FLASHED — `labels.picturePostponed` says the board was
 * made and the picture was not, followed by the server's own reason when it
 * gave one — and the navigation happens regardless, exactly as it would have
 * with no picture at all. The reader lands on their new board and can set the
 * picture from its own masthead, which is the same control in the same
 * component (`FacePicker`).
 *
 * ⚠️ AND IT IS AWAITED, NOT FIRED AND FORGOTTEN. `window.location.assign()` is
 * a full navigation: it tears down this document and every request it still
 * has in flight. Uploading in the background and navigating in the same tick
 * would drop the picture most of the time and keep it occasionally, which is
 * the worst of both. The upload resolves first, then the dialog closes and
 * the board opens.
 *
 * ⚠️ `iconHref` COMES FROM THE SERVER WITH A LITERAL `:space` IN IT —
 * `SpacesScreen::createOptions()`, the same idiom that page's own
 * `grantTeam`/`revokeTeam` already use. This file substitutes the id it was
 * just given rather than concatenating a path, so `routes/app.php` stays the
 * only place that knows what a board's icon endpoint looks like.
 *
 * ⚠️ `colourPicker` IS A NATIVE `<input type="color">`, AND IT IS DECORATIVE —
 * `SpaceCreate.tsx`'s OWN DOCBLOCK SAYS SO, CONFIRMED HERE RATHER THAN FIXED.
 * That file names no `onColour` callback (its own docblock: the ten preset
 * swatches plus the hex text field are what actually drive `colour`), so this
 * slot cannot report a value back into the dialog's state no matter what this
 * file renders into it. Filled per the brief's own instruction ("fills the
 * `colourPicker` slot with a native `<input type="color">`"), not left empty —
 * but pressing it changes nothing, which this file's report names rather than
 * hides.
 *
 * ⚠️ FIXER ROUND — `addMember`/`role`/`manageTeams`/`nameRequired`/
 * `removeStaged` ALL ARRIVE ON THE WIRE NOW, AND `labels.create` REPLACES
 * `labels.createSpace`. This used to report `addMember`/`role` as a
 * `SpacesScreen::createOptions()` gap and flash `''` for `nameRequired`/
 * `removeStaged` pending the orchestrator's lang pass — `SpacesScreen.php`
 * (Fixer 2's file) now sends all five, plus `manageTeamsHref`/
 * `invitePeopleHref` (queue §C6, the empty-picker's own links) and
 * `labels.manageTeams`. `toCreateOptions()` below maps every one straight
 * through; nothing here is blank any more.
 */

import { router } from '@inertiajs/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { SpaceCreate, type IdentityCatalogue, type SpaceCreateOption, type SpaceCreatePersonOption, type SpaceCreateTeamOption, type SpaceCreateTemplateOption, type SpaceCreateWorkspaceOption, type SpaceDraft, type SpacesCreateOptions } from '@piju/ui/components/app/index';
import { OVERLAY_ATTR, openOverlay } from '../../chrome/overlayInert';
import { flash, flashOnNextPage } from '../../seams';
import { t } from '../../t';
import { post, upload, type Json } from '../../write';

/**
 * `SpacesScreen::createOptions()`'s OWN return shape, field for field — the
 * top-level `createOptions` page prop, `Inertia::optional()`. Deliberately
 * NOT `SpacesCreateOptions` (the component's own prop type, page 5c): the two
 * disagree on `labels` (see `toCreateOptions()` below and this file's own
 * report), and a wire type that silently matched the component's wishful
 * shape would hide that gap rather than name it.
 */
export interface SpaceCreateOptionsWire {
  workspaceId: number;
  workspaces: SpaceCreateWorkspaceOption[];
  teams: SpaceCreateTeamOption[];
  people: SpaceCreatePersonOption[];
  templates?: SpaceCreateTemplateOption[];
  visibilities: SpaceCreateOption[];
  teamRoles: SpaceCreateOption[];
  memberRoles: SpaceCreateOption[];
  catalogue: IdentityCatalogue;
  /** queue §C6 — nullable, gated on THIS offer's own workspace; see `SpacesScreen`'s own docblock. */
  manageTeamsHref: string | null;
  /** The same shape, for the members block's own empty state. */
  invitePeopleHref: string | null;
  /**
   * `POST /spaces/{space}/icon` with a literal `:space` still in it — see this
   * file's own docblock. Optional so a server that has not been redeployed
   * yet simply offers no picture tab rather than posting to a broken path.
   */
  iconHref?: string;
  labels: {
    spaceName: string;
    namePlaceholder: string;
    spaceDescription: string;
    descriptionPlaceholder: string;
    colour: string;
    colourCustom: string;
    icon: string;
    faceIcon: string;
    faceEmoji: string;
    facePicture: string;
    pictureChoose: string;
    pictureRemove: string;
    emojiOwn: string;
    emojiNone: string;
    faceSearch: string;
    faceSearchNone: string;
    /** Flashed by THIS file, never drawn by `SpaceCreate` — see the docblock. */
    picturePostponed: string;
    workspace: string;
    whoCanSee: string;
    teams: string;
    addTeam: string;
    addMember: string;
    role: string;
    add: string;
    noTeamsHere: string;
    members: string;
    noOneToAdd: string;
    manageTeams: string;
    invitePeople: string;
    cancel: string;
    create: string;
    nameRequired: string;
    removeStaged: string;
    startFromTemplate?: string;
    templateNone?: string;
  };
}

export interface SpaceCreateHostProps {
  open: boolean;
  onClose: () => void;
  /** `labels.newSpace` — the dialog draws no title of its own, see this file's own docblock. */
  title: string;
  /** `Inertia::optional()` — absent until the dialog's first open resolves. */
  createOptions: SpaceCreateOptionsWire | undefined;
  /** `writes.create` — the one endpoint this file posts to. */
  createHref: string;
  /** Pre-select a workspace template when opening from "Use template". */
  initialTemplateId?: number | null;
}

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

/** The current URL with one query param set (`value !== ''`) or removed. */
function withParam(base: string, key: string, value: string): string {
  const target = new URL(base, window.location.origin);

  if (value === '') {
    target.searchParams.delete(key);
  } else {
    target.searchParams.set(key, value);
  }

  return target.pathname + target.search;
}

/**
 * The wire shape to the component's own shape — see this file's own docblock
 * on why the two are not the same interface (`SpacesScreen::createOptions()`
 * now agrees on every field, so this is a straight field-for-field map, not a
 * fallback layer any more).
 */
function toCreateOptions(wire: SpaceCreateOptionsWire): SpacesCreateOptions {
  return {
    workspaceId: wire.workspaceId,
    workspaces: wire.workspaces,
    teams: wire.teams,
    people: wire.people,
    templates: wire.templates ?? [],
    visibilities: wire.visibilities,
    teamRoles: wire.teamRoles,
    memberRoles: wire.memberRoles,
    catalogue: wire.catalogue,
    manageTeamsHref: wire.manageTeamsHref,
    invitePeopleHref: wire.invitePeopleHref,
    labels: {
      spaceName: wire.labels.spaceName,
      namePlaceholder: wire.labels.namePlaceholder,
      spaceDescription: wire.labels.spaceDescription,
      descriptionPlaceholder: wire.labels.descriptionPlaceholder,
      workspace: wire.labels.workspace,
      colour: wire.labels.colour,
      colourCustom: wire.labels.colourCustom,
      icon: wire.labels.icon,
      faceIcon: wire.labels.faceIcon,
      faceEmoji: wire.labels.faceEmoji,
      facePicture: wire.labels.facePicture,
      pictureChoose: wire.labels.pictureChoose,
      pictureRemove: wire.labels.pictureRemove,
      emojiOwn: wire.labels.emojiOwn,
      emojiNone: wire.labels.emojiNone,
      faceSearch: wire.labels.faceSearch,
      faceSearchNone: wire.labels.faceSearchNone,
      whoCanSee: wire.labels.whoCanSee,
      teams: wire.labels.teams,
      members: wire.labels.members,
      addTeam: wire.labels.addTeam,
      addMember: wire.labels.addMember,
      role: wire.labels.role,
      add: wire.labels.add,
      noTeamsHere: wire.labels.noTeamsHere,
      noOneToAdd: wire.labels.noOneToAdd,
      manageTeams: wire.labels.manageTeams,
      invitePeople: wire.labels.invitePeople,
      cancel: wire.labels.cancel,
      create: wire.labels.create,
      nameRequired: wire.labels.nameRequired,
      removeStaged: wire.labels.removeStaged,
      startFromTemplate: wire.labels.startFromTemplate ?? '',
      templateNone: wire.labels.templateNone ?? '',
    },
  };
}

/**
 * The picture the reader chose, before there is a board to hang it on — the
 * file for the multipart request and the object URL the preview tile and the
 * picture tab draw from. Tier A sees only the URL.
 */
interface StagedPicture {
  file: File;
  url: string;
}

export function SpaceCreateHost(props: SpaceCreateHostProps): React.ReactElement | null {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staged, setStaged] = useState<StagedPicture | null>(null);

  // Fetched once per opening, never before — the brief's own "does not fetch
  // its options until the dialog opens". `createOptions` staying populated
  // across a close/reopen (Inertia keeps a resolved `Inertia::optional()` on
  // later partial reloads) means a reopen after the first successful fetch
  // draws the loaded state immediately, with no second request — the same
  // guard `MastHost.tsx`'s own `openPopover()` uses for `identityCatalogue`/
  // `access`.
  useEffect(() => {
    if (!props.open || props.createOptions !== undefined) return;

    router.visit(window.location.href, {
      only: ['createOptions'],
      preserveUrl: true,
      preserveState: true,
      preserveScroll: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  // Cleared on every close, so a stale error/busy flag from a refused create
  // does not reappear on the next open — and neither does a picture staged
  // for a board the reader then decided not to make.
  useEffect(() => {
    if (!props.open) {
      setBusy(false);
      setError(null);
      setStaged((was) => {
        if (was !== null) URL.revokeObjectURL(was.url);

        return null;
      });
    }
  }, [props.open]);

  // ⚠️ ONE REVOKE PER URL, ON UNMOUNT. Every OTHER path that drops a staged
  // picture (Remove, choosing a second file, the close above) revokes as it
  // goes; this is the case none of them cover — the screen navigating away
  // while a picture is staged.
  useEffect(() => {
    return () => {
      if (staged !== null) URL.revokeObjectURL(staged.url);
    };
  }, [staged]);

  /**
   * ⚠️ THE SHARED OVERLAY STACK, NOT A `document` LISTENER OF THIS FILE'S OWN.
   * This dialog is `position: fixed` at `z-index` 991 over a full-viewport
   * veil at 990 (`app.css:19093`, `:19102`) — the same shape as the five
   * hosts round 5 repaired, and the SIXTH producer of it. The pass missed it
   * because it swept `web/chrome/` and the task tree; this file is a screen's
   * own dialog under `app/spaces/`.
   *
   * Two things were wrong with the listener this replaces:
   *
   *   - **Bubble phase on `document`**, so it did not stand in a stack with
   *     the hosts that bind window-capture. Escape with this dialog open over
   *     anything else was answered by BOTH.
   *   - **`[props.open]` alone, with the exhaustive-deps rule silenced**, so a
   *     render that handed down a new `onClose` left the first closure bound.
   *     `Spaces.tsx:347` passes an inline `() => setCreateOpen(false)`, which
   *     is a new function on every render of that screen.
   *
   * The latest-ref is `ShiftDialog.tsx`'s answer to the second point and is
   * here for its reason: `openOverlay()` keys its stack entry on the callback
   * it was given, so a callback whose identity changes per render releases and
   * re-pushes the entry each time and loses its place in the stack.
   *
   * ⚠️ THE ROOT IS PASSED so `closeOverlayAround()` can reach this dialog from
   * something drawn inside it — the seam `notePostIt/index.ts` uses, and the
   * half that is silently missing whenever an overlay registers without one.
   */
  const popRef = useRef<HTMLDivElement | null>(null);

  const closeRef = useRef(props.onClose);

  closeRef.current = props.onClose;

  const escape = useCallback(() => closeRef.current(), []);

  useEffect(() => {
    if (!props.open) return undefined;

    return openOverlay(escape, popRef.current);
  }, [props.open, escape]);

  if (!props.open) return null;

  /**
   * The dialog's own workspace picker moved — re-ask for `createOptions`
   * under the picked workspace's own key rather than the page's own lens.
   *
   * ⚠️ FIXER ROUND — `?tenant_id=`, NEVER `?workspace=` — queue §H2. This used
   * to ask with `?workspace=`, which `RemembersWorkspaceLens` reads on ANY
   * GET and PERSISTS to `session()->put('workspace_lens', …)` —
   * `preserveUrl: true` keeps the visible address bar unchanged, but nothing
   * about that stops the session write. Confirmed: opening "New space",
   * looking at another workspace's teams in the picker and pressing Cancel
   * left Home, Focus, Plan my day and `/spaces` itself narrowed to that
   * workspace from then on, with no explanation on screen. The vanilla dialog
   * could not do this — it fetched `/spaces/new?tenant_id=…`, a route with no
   * lens middleware and a different query key. `SpacesScreen::createOptions()`
   * is being changed (by the batch owning that file) to read `tenant_id`
   * instead of `workspace` for exactly this reason; this file asks with that
   * same key so the two agree.
   */
  function handleWorkspace(id: number): void {
    router.visit(withParam(window.location.href, 'tenant_id', String(id)), {
      only: ['createOptions'],
      preserveUrl: true,
      preserveState: true,
      preserveScroll: true,
    });
  }

  /** Close, then open the board that was just made. The last thing every path does. */
  function openTheNewBoard(spaceId: number | null): void {
    props.onClose();

    if (spaceId !== null) {
      // See this file's own docblock — a Blade destination, never `router.visit()`.
      window.location.assign('/' + String(spaceId));
    }
  }

  /**
   * The staged picture, once the board exists. ⚠️ IT NEVER STOPS THE
   * NAVIGATION, whatever it answers — see this file's own docblock on why a
   * refused picture is not a refused create.
   */
  function sendStagedPicture(spaceId: number, picture: StagedPicture, href: string, postponed: string): void {
    const form = new FormData();

    form.append('icon', picture.file);

    void upload(href.replace(':space', String(spaceId)), form).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        // Two server-built sentences, joined — never one composed here. The
        // first says what happened to the board (it exists); the second is
        // the server's own reason, when it gave one ("The picture is too
        // large.", "That file is not an image.").
        // ⚠️ `flashOnNextPage`, NOT `flash` — this line is followed by a real
        // navigation, and `flash()` draws the toast into THIS document, the
        // one `openTheNewBoard()` is about to tear down.
        // Said that way it was drawn and destroyed in the same tick: the
        // reader landed on their new board, glyph-only, told nothing, which is
        // the exact outcome this whole branch exists to prevent.
        flashOnNextPage(result.error === null ? postponed : postponed + ' ' + result.error, 'warning');
      }

      openTheNewBoard(spaceId);
    });
  }

  function handleCreate(draft: SpaceDraft): void {
    setBusy(true);
    setError(null);

    void post(props.createHref, draft as unknown as Json).then((result) => {
      if (result.kind === 'refused') {
        setBusy(false);
        setError(result.error ?? '');

        return;
      }

      if (result.kind === 'queued') {
        // `POST /spaces` is not one of the two paths `write.ts`'s own
        // docblock names as fabricating a queued 202 — unreachable in
        // practice, handled only so this stays exhaustive.
        setBusy(false);

        return;
      }

      const skipped = result.body.skipped as { teams?: unknown[]; members?: unknown[] } | undefined;
      const skippedCount = (skipped?.teams?.length ?? 0) + (skipped?.members?.length ?? 0);

      if (skippedCount > 0) {
        // `space_shared_partly` — a count decided after the server has
        // already spoken, exactly the case `t()`'s own docblock carves out
        // for the `js` group. See this file's own docblock on why this is
        // the vanilla's own key, not an invented one.
        flash(t('space_shared_partly', { count: skippedCount }), 'warning');
      }

      const answered = result.body.space_id;
      const spaceId = typeof answered === 'number' ? answered : null;
      const iconHref = props.createOptions?.iconHref;

      // Nothing staged, no id to hang it on, or a server that does not offer
      // the endpoint: the create is the whole write, exactly as before.
      if (staged === null || spaceId === null || iconHref === undefined) {
        setBusy(false);
        openTheNewBoard(spaceId);

        return;
      }

      sendStagedPicture(spaceId, staged, iconHref, props.createOptions?.labels.picturePostponed ?? '');
    });
  }

  /**
   * ⚠️ WHETHER THE PICTURE TAB IS OFFERED AT ALL, and it has to be asked here
   * rather than assumed. The upload needs `createOptions.iconHref`; a server
   * that has not been redeployed sends no such field, and `FacePicker` draws no
   * picture tab when it is handed no `picturePicker`. Passing the input
   * unconditionally made the tab appear against a server that could not receive
   * the file: the reader staged a picture, watched it fill the preview, pressed
   * Create — and the file was dropped with no upload, no message and no trace,
   * on the one silent branch this whole feature was written to avoid.
   */
  const offersPictures = props.createOptions?.iconHref !== undefined;

  /**
   * The real file input `SpaceCreate` cannot render — the same control, the
   * same reset-so-the-same-file-fires-again trick and the same class as
   * `MastHost.tsx`'s, differing in one thing: this one stages rather than
   * uploads, because there is no board yet to upload to.
   */
  const picturePicker = (
    <input
      className="tasks-image-input"
      type="file"
      accept={props.createOptions?.catalogue.picture.accept ?? ''}
      onChange={(event) => {
        const file = event.target.files?.[0];

        // Reset so choosing the SAME file a second time still fires change.
        event.target.value = '';

        if (file === undefined) return;

        setStaged((was) => {
          if (was !== null) URL.revokeObjectURL(was.url);

          return { file, url: URL.createObjectURL(file) };
        });
      }}
      data-testid="space-create-image-input"
    />
  );

  function handleRemovePicture(): void {
    setStaged((was) => {
      if (was !== null) URL.revokeObjectURL(was.url);

      return null;
    });
  }

  const options = props.createOptions === undefined ? null : toCreateOptions(props.createOptions);

  return (
    <>
      <div className="tasks-create-veil" onClick={props.onClose} data-testid="space-create-veil" />

      <div
        ref={popRef}
        className="tasks-create-pop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="space-create-title"
        data-testid="space-create-dialog"
        // ⚠️ THE FENCE MARK. Six modules ask `DIALOG_OVER_PAGE` before they
        // answer a key or a press on the page, and this dialog answered
        // none of them until round 5: the row cursor moved, the row menu
        // opened and `web/shortcuts.ts` took bare letters, all behind an
        // `aria-modal` dialog. It buys the fences only, NOT a `sweepInert()`
        // exemption — this renders inside `Spaces.tsx`'s own tree
        // (`:347`), not as a `<body>` child, so a sweep inerts the page
        // container and takes this with it whatever it wears. Same case as
        // `ShiftDialog.tsx` and `ClockHost.tsx`'s event dialog.
        {...{ [OVERLAY_ATTR]: '' }}
      >
        <h2 className="tasks-create-title" id="space-create-title">
          <i className="fas fa-plus" aria-hidden="true" />
          {props.title}
        </h2>

        <div className="tasks-create-body">
          {/* ⚠️ KEYED ON WHETHER `createOptions` HAS ARRIVED — see this file's own docblock. */}
          <SpaceCreate
            key={props.createOptions === undefined ? 'loading' : `loaded-${props.initialTemplateId ?? 'none'}`}
            options={options}
            busy={busy}
            error={error}
            initialTemplateId={props.initialTemplateId ?? null}
            onCreate={handleCreate}
            onCancel={props.onClose}
            onWorkspace={handleWorkspace}
            // ⚠️ `window.location.assign`, NOT `router.visit` — the two links
            // this hands out ("Manage teams", "Invite people") are Blade routes,
            // and a `router.visit()` at a Blade route opens Inertia's own error
            // dialog rather than the page. Same reason and same call as the
            // post-create navigation above; see this file's own docblock.
            onNavigate={(href) => window.location.assign(href)}
            icon={icon}
            colourPicker={<input type="color" aria-label={options?.labels.colourCustom ?? ''} data-testid="space-create-host-color-picker" />}
            picture={{ url: staged?.url ?? null }}
            picturePicker={offersPictures ? picturePicker : undefined}
            onRemovePicture={handleRemovePicture}
          />
        </div>
      </div>
    </>
  );
}
