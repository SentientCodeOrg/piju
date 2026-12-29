/**
 * The masthead's Tier B half, free of Inertia so the desktop mounts it too —
 * `MastHost.tsx` wraps it for the web (Inertia's partial reload, the settings
 * modal, the web's own `post`/`upload`) through `MastHostPorts`; the desktop's
 * `SpaceMastHost.tsx` supplies its bearer mirrors instead. The rest of this
 * docblock is the web's, and still true of both: placement of the two measured popovers (the
 * identity editor, the audience roster), the file input a Tier A component
 * cannot render, and every one of the mast's writes. `Mast.tsx` (Tier A)
 * draws the bar itself and asks this file, through `onOpenIdentity`/
 * `onOpenAccess`, to open one of the two — see that file's own docblock for
 * why neither popover is a child of it. `IdentityEditor.tsx`/`AccessRoster.tsx`
 * are pure bodies this file mounts wherever it places them.
 *
 * ⚠️ ONE POPOVER AT A TIME, THE CONTAINER'S OWN STATE — page 3's
 * `DeferChoices` lesson, restated in `<SCRATCH>/files-props-contract.md` for
 * this page. Escape closes and RETURNS FOCUS to whichever control opened it;
 * an outside press closes and returns focus to nothing — the same asymmetry
 * `space-identity.js`'s own `close(restoreFocus)` keeps, read in full for
 * this port. The opener is `document.activeElement` at the moment
 * `onOpenIdentity`/`onOpenAccess` fires, not a guessed `testID` — a button
 * receives focus on press before its `onClick` runs, so this is the actual
 * control the reader pressed whichever of the two (the identity tile or the
 * name) asked for the same popover.
 *
 * ⚠️ PLACEMENT IS THE PORT OF `space-identity.js`'s `place()` AND
 * `space-panel.js`'s `placeAccess()` — measured `position: fixed`: below the
 * opening control when the content fits, else above, else — under 160px
 * either way — pinned full-height at the top with the panel's own scroll
 * (`--identity-max`/`--access-max`, which the KEPT `.tasks-identity-pop`/
 * `.tasks-space-access-pop` CSS already reads). Re-measured on `scroll`
 * (capture, passive — board columns scroll independently of the window) and
 * on `resize`, and again whenever the popover's own content changes shape
 * (the async `access`/`identityCatalogue` prop landing after first open).
 * `space-panel.js`'s own early return under 40rem is not reproduced: its
 * media query already overrides every inset `!important`, so measuring
 * unconditionally (`space-identity.js`'s own choice) is harmless at that
 * width and one function serves both popovers instead of two.
 *
 * ⚠️ THE UPDATE PAYLOAD OMITS A KEY RATHER THAN SENDING null — see the
 * contract's own warning, pinned by `SpaceFaceTest` server-side. `icon` is
 * sent only when `faceChoice === 'icon'` AND a glyph is actually lit;
 * `icon_emoji` is sent (possibly `null`, which is how the emoji comes off)
 * only when `faceChoice === 'emoji'`. `IdentityEditor.tsx` hands back its own
 * `IdentityDraft` — never the wire shape — and turning that into the POST
 * body is this file's job, not that component's.
 *
 * ⚠️ NO LOCAL PATCH FROM THE WRITE'S OWN ANSWER. The update/icon/icon-remove
 * endpoints answer with only the face (`SpaceGlyph::payload()`); a save
 * closes the popover and every write re-asks the page for `mast` itself
 * (`only: ['mast', 'chrome']` after an identity write — the rail draws the
 * board's face too — `only: ['mast', 'access']` after a roster write) through
 * the page-2 paging visit (`preserveState`/`preserveScroll`/`preserveUrl`,
 * never `router.reload`). The fresh `mast`/`access` props that come back are
 * already the full, server-built truth, so there is nothing this file needs
 * to patch from the response by hand — the one thing worth naming is that the
 * popover may show the PREVIOUS state for the moment between the write
 * resolving and that visit landing, which is a redraw a moment later, not a
 * wrong answer kept.
 *
 * ⚠️ FIXER ROUND — `children` IS A RENDER PROP, `(parts: MastHostParts) =>
 * React.ReactNode`, WHERE `Mast` USED TO BE ONE NODE. This component used to
 * render a single `<Mast .../>` that `Files.tsx` handed whole to
 * `AppBarPage`'s `heading` prop — leaving `chips`/`actions` unused and
 * stacking all three of `Mast`'s rows in the 52px bar (see `Mast.tsx`'s own
 * docblock for the overflow this caused). `MastHeading`/`MastChips`/
 * `MastActions` are now three siblings; this file still owns all the state
 * they share (which popover is open, the placement, every write) and hands
 * the three finished nodes to whichever caller asked for them, unchanged
 * otherwise — `Files.tsx` is the only caller and passes them straight to
 * `AppBarPage`'s three matching props.
 *
 * ⚠️ THE IDENTITY POPOVER'S FACE HALF IS `FacePicker.tsx` NOW, SHARED WITH
 * `/spaces`' CREATE DIALOG. Nothing in this file changed for it: the same
 * `picturePicker` slot, the same `onRemovePicture`, the same `IdentityDraft`
 * out of `onSave`, and every `identity-*` `testID` in the same place. The one
 * thing that moved here is `MastWire['labels']`, widened by two optional
 * fields — see that member's own note.
 *
 * ⚠️ FIXER ROUND — `IdentityEditor`/`AccessRoster` ARE KEYED ON WHETHER THEIR
 * ASYNC PROP HAS ARRIVED. Both used to mount the instant their popover opened
 * — before the `only: ['identityCatalogue']`/`only: ['access']` visit
 * returned — against `undefined` (defaulted to `[]`/`null` at the call
 * site below). Both components seed some local state from that prop in a
 * `useState` INITIALISER, which runs once, at mount, and never again — so
 * once the real data landed on the SAME mounted instance, that local state
 * stayed frozen at whatever `[]`/`null` produced. For `AccessRoster` this was
 * a real bug, not cosmetic: the add row's role select stayed on its initial
 * (empty, pre-fix: `owner`) value forever, and pressing + posted it. Keying
 * each popover's body on `props.identityCatalogue`/`props.access` having
 * arrived (`'loading'` vs `'loaded'`) makes React remount it the moment the
 * real data lands, so every `useState` initialiser re-runs against the real
 * thing — the fix the contract itself suggested ("key the body on the
 * catalogue's arrival").
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

// ⚠️ THE MEASUREMENT MOVED OUT, and the note that was beside it went with it.
// `/spaces` draws the same identity editor from a card and needs the same
// placement — see `popoverPlacement.ts`.
import { measurePlacement } from '../popoverPlacement';

import {
  AccessRoster,
  IdentityEditor,
  MastActions,
  MastChips,
  MastHeading,
  type AccessCandidate,
  type AccessMember,
  type AccessRoleOption,
  type AccessTeamCandidate,
  type AccessTeamGrant,
  type IdentityCatalogue,
  type IdentityDraft,
  type MastAction,
  type MastAudience,
  type MastBin,
  type MastLabels,
  type MastPersonalNote,
  type MastWorkspace,
  type SpaceFace,
} from '@piju/ui/components/app/index';
import { flash as say, planWithAi, quickAdd } from '../../seams';
import type { Json, WriteResult } from '../../write';

export interface MastWirePin {
  on: boolean;
  label: string;
  endpoint: string;
}

export interface MastWireWrites {
  update: string;
  icon: string;
  iconRemove: string;
  visibility: string;
  members: string;
  membersRemove: string;
  teams: string;
  teamsRemove: string;
}

/** `App\Services\SpaceMast::for()`'s own return shape — the `mast` page prop, verbatim. */
export interface MastWire {
  spaceId: number;
  spaceUrl: string;
  name: string;
  description: string;
  face: SpaceFace;
  color: string | null;
  personal: boolean;
  /**
   * ⚠️ NOT `personal` ALONE — `App\Models\Space::isPersonalMineTo()`'s own
   * flag, compared by id against the signed-in reader rather than merely
   * "is this A personal board". True only on the READER'S OWN personal board
   * — the one case where a screen reached by its numbered `/spaces/{id}` URL
   * (before `SpaceController::show()`'s own redirect to `/mine` runs, on the
   * `?view=files`/`?view=notes` tabs) must light the rail's "My tasks" pin
   * rather than let `chrome/lights.ts`'s path rule light Spaces instead.
   */
  personalMine: boolean;
  canManage: boolean;
  /**
   * The workspace chip — `space.blade.php:61-75`, and a piece of the masthead
   * NO React board tab has ever drawn. `null` for the commonest account; see
   * `MastWorkspace`'s own docblock on why the "is this reader in several
   * workspaces" gate is the server's and never this file's.
   *
   * ⚠️ NORMALISED WITH `?? null` AT THE CALL SITE BELOW, not read straight.
   * This key is being added to `App\Services\SpaceMast::for()` in the same
   * round as this file, and `SpaceMast` feeds Files, Notes and — once the flip
   * lands — the board from one method. Until that method ships the key, the
   * wire carries `undefined` here, and `undefined !== null` would send a
   * chip-shaped `undefined` into `MastChips`. `??` collapses both spellings of
   * "no chip" into the one the view's own type names.
   */
  workspace: MastWorkspace | null;
  /**
   * This board's bin — `space-header-menus.blade.php:103-108`, the ONLY door
   * to `?view=trash`. Same `?? null` normalisation, same reason.
   */
  bin: MastBin | null;
  audience: MastAudience | null;
  personalNote: MastPersonalNote | null;
  pin: MastWirePin | null;
  settingsHref: string | null;
  /** The chevron out of the board, `files.blade.php`'s own `<x-slot:back>`. Both strings server-built. */
  back: { href: string; label: string };
  quickAdd: { add: MastAction; aiAssist: MastAction | null } | null;
  writes: MastWireWrites;
  /**
   * ⚠️ `MastLabels` STRAIGHT THROUGH, INCLUDING THE TWO WORDS THE FACE PICKER
   * NEEDS. `IdentityEditor` draws its face half with `FacePicker` — the same
   * component `/spaces`' create dialog uses — and that component draws its
   * search over the icon grid wherever `search`/`searchNone` carry words.
   * `SpaceMast::labels()` sends both, so this panel's grid is searchable; they
   * are required fields on `MastLabels` for that reason, rather than the
   * optional pair this file briefly widened the type with.
   */
  labels: MastLabels;
}

/** `App\Services\SpaceMast::access()`'s own return shape — the top-level `access` page prop, `Inertia::optional()`. */
export interface AccessWire {
  canManage: boolean;
  visibility: { value: string; choices: AccessRoleOption[] };
  members: AccessMember[];
  teams: AccessTeamGrant[];
  assignable: AccessCandidate[];
  grantableTeams: AccessTeamCandidate[];
  memberRoles: AccessRoleOption[];
  /**
   * ⚠️ SECURITY — the add row's OWN role list, `editor` first — see
   * `AccessRoster.tsx`'s own docblock and `SpaceMast::access()`'s. Never fall
   * back to `memberRoles` here: that list is `owner`-first for the
   * EXISTING-member selects and seeding the add row from it is the
   * privilege-escalation regression this field exists to fix.
   */
  addMemberRoles: AccessRoleOption[];
  teamRoles: AccessRoleOption[];
  empty: { members: string; teams: string };
  lockedNote: string;
  /** The six strings `AccessRoster.tsx` names that neither `MastLabels` nor its own contract carried — see this batch's report. */
  labels: {
    addMember: string;
    addTeam: string;
    role: string;
    add: string;
    removeMember: string;
    revokeTeam: string;
  };
}

/** The three finished nodes `MastHost` hands its caller — see this file's own docblock. */
export interface MastHostParts {
  heading: React.ReactNode;
  chips: React.ReactNode;
  actions: React.ReactNode;
}

export interface MastHostProps {
  mast: MastWire;
  /** `Inertia::optional()` — absent until the identity editor is first opened. */
  identityCatalogue: IdentityCatalogue | undefined;
  /** `Inertia::optional()` — absent until the audience roster is first opened. */
  access: AccessWire | undefined;
  /** The cabinet's own props (`FilesProps`, not `MastProps`) — drawn in the chips row. */
  countChip: string;
  totalChip: string | null;
  icon: (glyph: string) => React.ReactNode;
  /** Page navigation for destinations outside the Settings modal, including the access roster. */
  onNavigate: (href: string) => void;
  /** Where `heading`/`chips`/`actions` actually land — `Files.tsx` hands them to `AppBarPage`'s three matching props. */
  children: (parts: MastHostParts) => React.ReactNode;
}

/**
 * What the host supplies. ⚠️ NO INERTIA IN THIS FILE —
 * `apps/desktop/src/__tests__/noInertia.test.ts` builds the desktop bundle,
 * which mounts it, to prove it.
 */
export interface MastHostPorts {
  /** Every JSON write — the web's `post()`. */
  send: (url: string, body: Json) => Promise<WriteResult>;
  /** The picture — the web's `upload()`. */
  upload: (url: string, form: FormData) => Promise<WriteResult>;
  /** Ask for these props again (`mast`, `access`, `identityCatalogue`, `chrome`). */
  reask: (only: string[]) => void;
  /** The gear, and the roster's "Publish & manage" — `href` carries its fragment. */
  onOpenSettings: (href: string) => void;
  /** The bin. */
  onOpenBin: (href: string) => void;
  /** The address the roster's "Copy link" copies, for the board's own path. */
  linkFor: (spaceUrl: string) => string;
  /** Replaces the pin's POST (the desktop's queued `space.pin`). */
  onPin?: () => void;
  /** Replace the seams' quick add and plan-with-AI (the desktop's own). */
  onQuickAdd?: () => void;
  onAiAssist?: () => void;
}

type Popover = 'identity' | 'access' | null;

export function MastHostCore(props: MastHostProps & MastHostPorts): React.ReactElement {
  const [open, setOpen] = useState<Popover>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [placement, setPlacement] = useState<Record<string, string>>({});

  const popRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const reask = props.reask;
  const post = props.send;
  const upload = props.upload;

  function closePopover(restoreFocus: boolean): void {
    if (restoreFocus) {
      openerRef.current?.focus();
    }

    setOpen(null);
    setError(null);
    openerRef.current = null;
  }

  function openPopover(which: Exclude<Popover, null>): void {
    if (open === which) {
      closePopover(true);

      return;
    }

    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError(null);
    setOpen(which);

    if (which === 'identity' && props.identityCatalogue === undefined) {
      reask(['identityCatalogue']);
    }

    if (which === 'access' && props.access === undefined) {
      reask(['access']);
    }
  }

  const openIdentity = (): void => openPopover('identity');
  const openAccess = (): void => openPopover('access');

  // Measured on open, on scroll/resize while open, and again once the async
  // `identityCatalogue`/`access` prop lands — its content can grow the
  // popover past what it measured on first open.
  useLayoutEffect(() => {
    if (open === null) {
      return undefined;
    }

    function place(): void {
      const anchor = openerRef.current;
      const pop = popRef.current;

      if (anchor === null || pop === null) {
        return;
      }

      setPlacement(measurePlacement(anchor, pop, open === 'identity' ? '--identity-max' : '--access-max'));
    }

    place();

    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);

    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, props.identityCatalogue, props.access]);

  // Escape closes and returns focus to the opener; an outside press closes
  // and returns focus to nothing — see this file's own docblock.
  useEffect(() => {
    if (open === null) {
      return undefined;
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        closePopover(true);
      }
    }

    function onPointerDown(event: PointerEvent): void {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (popRef.current?.contains(target) === true) {
        return;
      }

      if (openerRef.current?.contains(target) === true) {
        return;
      }

      closePopover(false);
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleIdentitySave(draft: IdentityDraft): void {
    setBusy(true);
    setError(null);

    const payload: Json = {
      name: draft.name,
      description: draft.description,
      color: draft.color,
    };

    // ⚠️ OMITTED, NEVER null — see this file's own docblock and the
    // contract's "omitting a key is not sending null".
    if (draft.faceChoice === 'emoji') {
      payload.icon_emoji = draft.emoji;
    }

    if (draft.faceChoice === 'icon' && draft.icon !== null) {
      payload.icon = draft.icon;
    }

    void post(props.mast.writes.update, payload).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.mast.labels.saveFailed);

        return;
      }

      closePopover(true);
      reask(['mast', 'chrome']);
    });
  }

  /**
   * The inline name field's own commit — see `Mast.tsx`'s own docblock on why
   * the name is an always-editable field again. ⚠️ NO FACE KEYS: `icon`/
   * `icon_emoji` are OMITTED entirely, exactly as a rename made through the
   * full editor omits them on an unrelated tab — this write only ever
   * touches name/description/colour. `description`/`color` are read from
   * `props.mast`, not from any popover state (the identity popover need not
   * even be open for this to fire), and `''` is converted to `null` the same
   * way `IdentityEditor.tsx`'s own save does — the contract's own rule that a
   * live description is never sent as an empty string. There is no popover
   * open for this write to show its own error in, so a refusal flashes
   * through `seams.flash()`, the same path `handlePin` below uses for the
   * same reason.
   */
  function handleRename(name: string): void {
    const payload: Json = {
      name,
      description: props.mast.description === '' ? null : props.mast.description,
      // `IdentityEditor.tsx`'s own default when no colour has ever been set.
      color: props.mast.color ?? '#667eea',
    };

    void post(props.mast.writes.update, payload).then((result) => {
      if (result.kind === 'refused') {
        say(result.error ?? props.mast.labels.saveFailed, 'danger');

        return;
      }

      reask(['mast', 'chrome']);
    });
  }

  function handlePictureUpload(file: File): void {
    const form = new FormData();

    form.append('icon', file);

    setBusy(true);
    setError(null);

    void upload(props.mast.writes.icon, form).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.mast.labels.saveFailed);

        return;
      }

      // The panel stays open on a picture save — `space-identity.js`'s own
      // choice, because there is nothing else on the panel this interrupts.
      reask(['mast', 'chrome']);
    });
  }

  function handleRemovePicture(): void {
    setBusy(true);
    setError(null);

    void post(props.mast.writes.iconRemove, {}).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.mast.labels.saveFailed);

        return;
      }

      reask(['mast', 'chrome']);
    });
  }

  function handlePin(): void {
    if (props.mast.pin === null || pinBusy) {
      return;
    }

    if (props.onPin) {
      props.onPin();

      return;
    }

    setPinBusy(true);

    void post(props.mast.pin.endpoint, { pinned: !props.mast.pin.on }).then((result) => {
      setPinBusy(false);

      if (result.kind === 'refused') {
        say(result.error ?? props.mast.labels.saveFailed, 'danger');

        return;
      }

      reask(['mast', 'chrome']);
    });
  }

  function handleCopyLink(): void {
    const link = props.linkFor(props.mast.spaceUrl);

    // Item 5e — the desktop's own `linkFor` (`SpaceMastHost.tsx`) answers
    // `''` when `webUrl()` has nothing to build a link from; copying that
    // to the clipboard would silently hand the reader an empty string.
    if (link === '') return;

    void navigator.clipboard?.writeText(link).catch(() => {});
  }

  function rosterWrite(url: string, body: Json): void {
    setBusy(true);
    setError(null);

    void post(url, body).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        // ⚠️ THE SOLE-OWNER 422 REACHES HERE — "That would leave the space
        // with no owner." — and must be flashed, not swallowed.
        setError(result.error ?? props.mast.labels.saveFailed);

        return;
      }

      reask(['mast', 'access']);
    });
  }

  const onVisibility = (value: string): void => rosterWrite(props.mast.writes.visibility, { visibility: value });
  const onAddMember = (id: number, role: string): void => rosterWrite(props.mast.writes.members, { admin_id: id, role });
  const onMemberRole = (id: number, role: string): void => rosterWrite(props.mast.writes.members, { admin_id: id, role });
  const onRemoveMember = (id: number): void => rosterWrite(props.mast.writes.membersRemove, { admin_id: id });
  const onAddTeam = (id: number, role: string): void => rosterWrite(props.mast.writes.teams, { team_id: id, role });
  const onTeamRole = (id: number, role: string): void => rosterWrite(props.mast.writes.teams, { team_id: id, role });
  const onRevokeTeam = (id: number): void => rosterWrite(props.mast.writes.teamsRemove, { team_id: id });

  const picturePicker = (
    <input
      className="tasks-image-input"
      type="file"
      accept={props.identityCatalogue?.picture.accept ?? ''}
      onChange={(event) => {
        const file = event.target.files?.[0];

        // Reset so choosing the SAME file a second time still fires change.
        event.target.value = '';

        if (file !== undefined) {
          handlePictureUpload(file);
        }
      }}
      data-testid="identity-image-input"
    />
  );

  /**
   * ⚠️ `?? null`, NOT A STRAIGHT READ — see `MastWire.workspace`'s own
   * docblock. Hoisted out of `mastShared` below because the navigation router
   * has to compare against the SAME normalised value the view was handed, not
   * re-read a key that may be `undefined`.
   */
  const workspace = props.mast.workspace ?? null;
  const bin = props.mast.bin ?? null;

  /**
   * WHERE A MASTHEAD DESTINATION ACTUALLY GOES — three answers, and each was
   * checked against the controller that answers it rather than guessed from
   * the URL.
   *
   * ⚠️ `settingsHref` (`/spaces/{id}/settings`) IS THE MODAL, NOT A VISIT.
   * `SpaceSettingsController::show()` answers Inertia for the bare path
   * (`:192`, `appScreen`) — but this masthead's established behaviour is to
   * open it OVER the board, so the reader does not lose the board's horizontal
   * scroll to change one field. `SpaceSettingsModal` fetches it with
   * `readInertiaPage(href, 'App/SpaceSettings')`, which is why the bare path is
   * the one that works here.
   *
   * ⚠️ AND THE ROSTER'S "Publish & manage" REACHES THIS TOO, SINCE 2026-09-14.
   * `AccessRoster`'s only `onNavigate` call is `manageHref`, which this file
   * sets to `settingsHref#tasks-publish-url` — the gear's path, Share tab.
   * Compare on the bare path so the fragment still opens the same modal; the
   * modal hands the fragment to `SpaceSettings` as `focusHash`. It was once
   * wired to the RAW `props.onNavigate` and so skipped this router entirely:
   * on Files and Notes that meant `window.location.assign()` — a full
   * document tear-down and rebuild for a page Inertia can swap in place, and
   * the one control on this masthead whose twin two pixels away opened a
   * modal instead. One destination, one behaviour.
   *
   * ⚠️ `bin.href` (`?view=trash`) IS AN INERTIA VISIT, NOT A DOCUMENT LOAD.
   * `TrashController::forSpace()` answers `Inertia::render('Trash', …)`
   * (`:84`, `:116`), so a full load would throw away and rebuild the whole
   * React shell for a page the client can swap. It is deliberately NOT in
   * `SpaceTabs::CATALOGUE`/`REACT_VIEWS` — `space-header-menus.blade.php:91-96`
   * argues the bin out of the view strip on purpose — so it can never arrive
   * here as a tab.
   *
   * ⚠️ NOTHING ELSE ARRIVES, AND THE AUDIENCE PILL HAS NO ADDRESS AT ALL.
   * It calls `onOpenAccess`, which opens the roster popover. It used to carry
   * an `href` beside that — "the plain-link fallback a modified click follows"
   * — pointing at `?panel=access`, which answered a Blade FRAGMENT. A Tier A
   * `Pressable` renders no anchor, so nothing ever read it, and the fragment
   * itself is gone: the roster's data comes from `SpaceMast::access()` as JSON
   * through a partial visit. `MastAudience` no longer declares the field and
   * `SpaceMast::audience()` no longer sends it. Do not reintroduce one — a
   * document load to a panel URL is the shape this removed.
   *
   * ⚠️ THE CALLER'S OWN `onNavigate` IS THE LAST RESORT AND IS UNREACHABLE
   * TODAY. It stays because this is a shared container and a later key may
   * carry a destination none of the branches above knows — and because that is
   * where a caller states what a still-Blade destination needs (a real
   * document load; a React `<Link>` or `router.visit` into a Blade route hands
   * `@inertiajs/core` a non-Inertia 200 and opens its error dialog).
   */
  function navigate(href: string): void {
    const settings = props.mast.settingsHref;
    // Strip the fragment: Publish opens `#tasks-publish-url`, Manage fields
    // opens `#tasks-field-list` — both are still the settings modal.
    if (settings !== null && href.split('#', 1)[0] === settings) {
      props.onOpenSettings(href);

      return;
    }

    if (bin !== null && href === bin.href) {
      props.onOpenBin(href);

      return;
    }

    props.onNavigate(href);
  }

  const mastShared = {
    name: props.mast.name,
    description: props.mast.description,
    face: props.mast.face,
    color: props.mast.color,
    personal: props.mast.personal,
    canManage: props.mast.canManage,
    // Normalised above, so the view and `navigate()` compare the same values.
    workspace,
    bin,
    audience: props.mast.audience,
    personalNote: props.mast.personalNote,
    pin: props.mast.pin === null ? null : { on: props.mast.pin.on, label: props.mast.pin.label },
    settingsHref: props.mast.settingsHref,
    quickAdd: props.mast.quickAdd,
    countChip: props.countChip,
    totalChip: props.totalChip,
    labels: props.mast.labels,
    icon: props.icon,
    onOpenIdentity: openIdentity,
    onOpenAccess: openAccess,
    onRename: handleRename,
    onPin: handlePin,
    // See `navigate()` above for what each destination is and why.
    onNavigate: navigate,
    // ⚠️ THE MASTHEAD'S PRIMARY ACTION, AND IT WAS INERT ON THIS PAGE FROM THE
    // DAY IT CROSSED. `Mast.tsx` used to reach `web/quickAdd/box.ts` and
    // `web/planWithAi.ts` through their document-level click delegates, by
    // carrying `data-quick-add-open` / `data-plan-ai-open` on the button. That
    // cannot work from inside a `Pressable`: react-native-web's
    // `PressResponder` calls `stopPropagation()` before it even inspects
    // `onPress`, and both listeners bind on `document` in the BUBBLE phase.
    // (This cited `web/quickAdd/box.ts:5857` for the first, which was wrong by
    // 190 lines — the real one was `:6047` — and that file is deleted anyway:
    // round 4b-ii moved the delegate into `web/chrome/QuickAddHost.tsx`.
    // `web/planWithAi.ts:1714` was where the second bound, until round 6
    // (2026-09-18) deleted that file too — the `[data-plan-ai-open]` delegate
    // is `web/app/plan/PlanWithAiHost.tsx`'s now.) Proven in a browser
    // on `/spaces/{id}?view=files`: a real click opened nothing, and a
    // hand-dispatched bubbling MouseEvent on the button never reached
    // `document` at all — while `window.TasksQuickAdd.open('')` called
    // directly opened the dialog immediately.
    //
    // So React owns the press and calls the module by name, through
    // `web/seams.ts` rather than off `window` (this project's own rule). Quick
    // add's global guards itself, the plan seam answers out of its own React
    // store now that the port took that global, and both seams are optional —
    // so a page draws a button that does nothing rather than throwing.
    onQuickAdd: props.onQuickAdd ?? (() => quickAdd()?.open?.()),
    onAiAssist: props.onAiAssist ?? (() => planWithAi()?.open?.()),
  };

  return (
    <>
      {props.children({
        heading: <MastHeading {...mastShared} />,
        chips: <MastChips {...mastShared} />,
        actions: <MastActions {...mastShared} />,
      })}

      {/* ⚠️ CAST, NOT A LOOSER `style` TYPE — `React.CSSProperties` has no
          general index signature (`@types/react`'s own note: "removed to
          enable closed typing"), so a plain `Record<string, string>` carrying
          `--identity-max`/`--access-max` cannot satisfy it without one. */}
      {open === 'identity' && (
        <div ref={popRef} className="tasks-identity-pop" style={placement as React.CSSProperties}
          role="dialog" aria-label={props.mast.labels.iconAndColour} data-testid="identity-pop">
          {/* ⚠️ KEYED ON WHETHER `identityCatalogue` HAS ARRIVED — see this
              file's own docblock. Remounts once the real catalogue lands so
              `chosenIcon`'s `useState` initialiser re-runs against it instead
              of staying frozen at "nothing lit" from the pre-fetch mount. */}
          <IdentityEditor
            key={props.identityCatalogue === undefined ? 'loading' : 'loaded'}
            name={props.mast.name}
            description={props.mast.description}
            color={props.mast.color}
            face={props.mast.face}
            catalogue={props.identityCatalogue ?? null}
            picturePicker={picturePicker}
            onRemovePicture={handleRemovePicture}
            onSave={handleIdentitySave}
            busy={busy}
            error={error}
            labels={props.mast.labels}
            icon={props.icon}
          />
        </div>
      )}

      {open === 'access' && (
        <div
          ref={popRef}
          className="tasks-space-access-pop"
          style={placement as React.CSSProperties}
          role="dialog"
          aria-label={props.mast.labels.access}
          data-testid="access-pop"
        >
          {/* ⚠️ KEYED ON WHETHER `access` HAS ARRIVED — see this file's own
              docblock. This is the fix for the privilege-escalation-adjacent
              bug: without it, the add row's role `useState` initialiser ran
              once against `memberRoles ?? []` (`[]`, before the fix; a stale
              `owner` after it) and never again, so the add row could post a
              role nobody chose. Remounting once `access` lands re-runs that
              initialiser against the real `addMemberRoles`. */}
          <AccessRoster
            key={props.access === undefined ? 'loading' : 'loaded'}
            canManage={props.access?.canManage ?? false}
            visibilityValue={props.access?.visibility.value ?? ''}
            visibilityChoices={props.access?.visibility.choices ?? []}
            members={props.access?.members ?? []}
            teams={props.access?.teams ?? []}
            assignable={props.access?.assignable ?? []}
            grantableTeams={props.access?.grantableTeams ?? []}
            memberRoles={props.access?.memberRoles ?? []}
            addMemberRoles={props.access?.addMemberRoles ?? []}
            teamRoles={props.access?.teamRoles ?? []}
            emptyMembers={props.access?.empty.members ?? ''}
            emptyTeams={props.access?.empty.teams ?? ''}
            lockedNote={props.access?.lockedNote ?? ''}
            manageHref={props.mast.settingsHref === null ? null : `${props.mast.settingsHref}#tasks-publish-url`}
            busy={busy}
            error={error}
            labels={{
              whoCanSee: props.mast.labels.whoCanSee,
              members: props.mast.labels.members,
              teams: props.mast.labels.teams,
              copyLink: props.mast.labels.copyLink,
              publishManage: props.mast.labels.publishManage,
              addMember: props.access?.labels.addMember ?? '',
              addTeam: props.access?.labels.addTeam ?? '',
              role: props.access?.labels.role ?? '',
              add: props.access?.labels.add ?? '',
              removeMember: props.access?.labels.removeMember ?? '',
              revokeTeam: props.access?.labels.revokeTeam ?? '',
            }}
            onVisibility={onVisibility}
            onAddMember={onAddMember}
            onMemberRole={onMemberRole}
            onRemoveMember={onRemoveMember}
            onAddTeam={onAddTeam}
            onTeamRole={onTeamRole}
            onRevokeTeam={onRevokeTeam}
            onCopyLink={handleCopyLink}
            /* ⚠️ `navigate`, NOT THE RAW `props.onNavigate` — fixed 2026-09-14.
               This roster's one navigation is `manageHref` (settings + Share
               fragment — see the prop above): the gear's path, Share tab.
               Wired to the raw prop it skipped the router entirely and
               Files/Notes did a full document load of an Inertia page. See
               `navigate()`'s own docblock. */
            onNavigate={navigate}
            icon={props.icon}
          />
        </div>
      )}
    </>
  );
}
