/**
 * The two popovers a card on `/spaces` opens: its identity editor, and the
 * picker that files it under a team.
 *
 * ⚠️ THIS IS THE PANEL BOTH CONTROLS LOST. `SpaceCard.tsx` draws the face tile
 * and the "Add to team" chip exactly where Blade drew `data-identity-open` and
 * the teams chip, and `Spaces.tsx` wired both to documented no-ops — the card
 * reported it, the screen reported it, and a reader pressing either got
 * nothing at all. Blade's own panels were `space-identity-pop.blade.php`
 * (still included, but only by a BOARD's page) and `space-teams-pop.blade.php`
 * (deleted by page 5 along with its 410-line module). This file is the
 * container both of them named.
 *
 * ⚠️ THE BODIES ARE TIER A AND ALREADY EXISTED, or nearly. `IdentityEditor` is
 * the same component the board's own mast opens — same props, same
 * `picturePicker` slot, same `IdentityDraft` out of `onSave` — so a rename
 * made from a card and a rename made from a board are the same code, and
 * `SpaceMast::labels()` is sent for both. `TeamFiler` is the one new leaf, and
 * it posts to the same `POST /spaces/{space}/teams` the board's access roster
 * does.
 *
 * ⚠️ ONE PANEL, RETARGETED — the rule both Blade partials state at length and
 * the reason this is not a child of `SpaceCard`. Forty cards each carrying a
 * sixteen-icon picker is six hundred buttons in the markup for a panel at most
 * one of which is ever open. Which card is open is the container's state, and
 * this file draws that one.
 *
 * ⚠️ THE ANCHOR IS `document.activeElement`, AND THE FALLBACK IS THE CARD.
 * `MastHost.tsx` reads the focused element for the same reason: it IS the
 * control the reader pressed, whichever of the two it was, and no guessed
 * `testID` can say that. A Tier A `Pressable` renders a focusable element, so
 * a press focuses it — but a press that somehow did not (a synthetic event, a
 * browser that does not focus a `tabindex` div on mousedown) would otherwise
 * measure against nothing and pin the panel to the top-left corner. The card's
 * own root is the fallback, which is at worst a panel beside the right card.
 *
 * ⚠️ `identityCatalogue` IS FETCHED ON FIRST OPEN, exactly as the board's is —
 * `Inertia::optional()` on the page, asked for with `only:`. It is the same
 * bundle for every board, so the second card the reader opens pays nothing.
 * And the editor is KEYED on whether it has arrived: `IdentityEditor` seeds
 * local state in `useState` initialisers, which run once, so a body mounted
 * before the catalogue landed would stay frozen at "nothing lit" — the defect
 * `MastHost.tsx` records in full, kept fixed here rather than rediscovered.
 *
 * ⚠️ AND KEYED ON THE SPACE TOO. One panel serving forty cards means the body
 * must re-seed when the reader closes one card and opens another; without the
 * id in the key, the second card's editor would open holding the first card's
 * name.
 *
 * ⚠️ THE ROSTER IS FETCHED PER CARD, AND THAT IS THE ONE REAL DIFFERENCE
 * BETWEEN THE THREE PANELS. The catalogue is the same sixteen icons for every
 * board, so it is asked for once; a roster is a SPECIFIC board's members,
 * grants and assignable people, so the card names itself in `?access_space=`
 * and the fetch is repeated whenever the reader opens a different card. The
 * arriving bundle carries its own `spaceId`, and this file refuses to draw a
 * roster whose id does not match the card that is open — without that check,
 * the second card a reader pressed would show the first card's members for as
 * long as the fetch took, which is a membership list attributed to the wrong
 * board.
 *
 * ⚠️ AND THE ADD-MEMBER ROW'S ROLE LIST IS `addMemberRoles`, NEVER
 * `memberRoles`. That is a security fix this product has already made once:
 * seeding the add row from the owner-first list granted OWNERSHIP of a board to
 * anyone added with an untouched picker. `AccessRoster` reads the two lists
 * separately and this file passes both through untouched.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  AccessRoster,
  IdentityEditor,
  TeamFiler,
  type IdentityCatalogue,
  type IdentityDraft,
  type MastLabels,
  type SpaceRow,
  type SpacesLabels,
  type SpacesWrites,
} from '@piju/ui/components/app/index';
// ⚠️ TYPE-ONLY, so nothing of the board's own host is pulled into this chunk.
// The roster's wire shape is one shape whichever page fetches it, and a second
// declaration of it here is how the two would drift.
import type { AccessWire } from '../board/MastHost';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { measurePlacement } from '../popoverPlacement';
import type { Json } from '../../write';
import { post, upload } from '../../write';

/** `filing` — the "Add to team" panel's own bundle, built by `SpacesScreen::for()`. */
export interface SpaceFilingWire {
  roles: SelectOption[];
  labels: {
    title: string;
    teams: string;
    addTeam: string;
    role: string;
    add: string;
    manageTeams: string;
    noTeamsHere: string;
    everyTeamAlready: string;
  };
  /** Workspace id (as a string key) => `/workspace/teams?workspace=N`. Null where the reader manages no workspace's teams. */
  manageTeamsHref: Record<string, string> | null;
}

/**
 * The roster as THIS page fetches it — `SpaceMast::access()` plus the three
 * facts a board's own page reads off `mast` and this one has no `mast` for.
 */
export interface SpaceAccessWire extends AccessWire {
  /** The board this roster is about — see this file's own docblock. */
  spaceId: number;
  /** `space_path($space)` — what "Copy link" copies. */
  spaceUrl: string;
  /** `space_path($space, '/settings')`, null unless the reader may manage. */
  manageHref: string | null;
}

/** Which panel is open, over which card. */
export interface SpacePopoverOpen {
  which: 'identity' | 'filing' | 'access';
  space: SpaceRow;
}

export interface SpacePopoversProps {
  open: SpacePopoverOpen | null;
  onClose: () => void;
  /** `Inertia::optional()` — absent until a card's identity editor is first opened. */
  identityCatalogue: IdentityCatalogue | undefined;
  /** `Inertia::optional()` — absent until a card's roster is opened, and re-fetched per card. */
  access: SpaceAccessWire | null | undefined;
  /** `SpaceMast::labels()` — the same words the board's own editor draws. */
  identityLabels: MastLabels;
  filing: SpaceFilingWire;
  /** Workspace id (as a string key) => the teams a board there can be filed under. */
  grantableTeams: Record<string, Array<{ id: number; name: string }>>;
  writes: SpacesWrites;
  labels: SpacesLabels;
  icon: (glyph: string) => React.ReactNode;
  /** A Blade destination — the container decides how to leave (`window.location.assign`). */
  onNavigate: (href: string) => void;
}

export function SpacePopovers(props: SpacePopoversProps): React.ReactElement | null {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placement, setPlacement] = useState<Record<string, string>>({});

  const popRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const open = props.open;
  const space = open?.space ?? null;
  const catalogue = props.identityCatalogue;

  /** A partial reload of THIS page — a rename or a grant can move a card between bands, so both ride together. */
  /**
   * ⚠️ `visit()` WITH `preserveUrl`, NEVER `router.reload()`. `data` is what
   * carries `?access_space=` to the server without it reaching the address bar
   * — the same shape the paging fix on this product's other lists settled on,
   * and `reload()` cannot take a `data` bag at all.
   */
  function reask(only: string[], data?: Record<string, number | string>): void {
    router.visit(window.location.href, {
      only,
      data,
      preserveUrl: true,
      preserveState: true,
      preserveScroll: true,
    });
  }

  function close(restoreFocus: boolean): void {
    if (restoreFocus) {
      openerRef.current?.focus();
    }

    setError(null);
    openerRef.current = null;
    props.onClose();
  }

  /**
   * The opener, captured on the edge into "open" and never on a later render:
   * by the time a save re-renders this, focus is inside the panel.
   *
   * ⚠️ A LAYOUT EFFECT, AND DECLARED BEFORE THE MEASUREMENT BELOW. This was a
   * passive `useEffect` and the panel opened in the top-left corner of the
   * window every time. React runs every layout effect before any passive one,
   * so the measurement ran first, found `openerRef.current` still `null`,
   * returned early, and left `placement` as `{}` — at which point
   * `.tasks-identity-pop`'s own `top: 0; left: 0` is what positions the panel.
   * `MastHost.tsx` never had the bug because it assigns its opener inside the
   * press handler, before the render that opens the popover; this file reaches
   * the same ordering by capturing in a layout effect that is declared first
   * (React runs them in declaration order).
   *
   * ⚠️ `document.activeElement` IS THE CONTROL, and the card is the fallback.
   * A `Pressable` renders a focusable element, so a press focuses it — but a
   * press that somehow did not (a synthetic event, a browser that does not
   * focus a `tabindex` div) would otherwise measure against nothing and pin
   * the panel to the corner all over again.
   */
  useLayoutEffect(() => {
    if (open === null) {
      openerRef.current = null;

      return;
    }

    const active = document.activeElement;

    openerRef.current = active instanceof HTMLElement && active.closest('[data-testid^="space-row-"]') !== null
      ? active
      : document.querySelector<HTMLElement>(`[data-testid="space-row-${open.space.workspaceId}:${open.space.id}"]`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.which, open?.space.id]);

  // The fetches and the reset stay passive: they are network and state, not
  // geometry, and nothing below measures them.
  useEffect(() => {
    if (open === null) {
      return;
    }

    setError(null);
    setBusy(false);

    if (open.which === 'identity' && props.identityCatalogue === undefined) {
      reask(['identityCatalogue']);
    }

    // ⚠️ RE-ASKED WHENEVER THE CARD CHANGES, not only when the prop is absent
    // — the roster in props is the LAST card's until this lands.
    if (open.which === 'access' && props.access?.spaceId !== open.space.id) {
      reask(['access'], { access_space: open.space.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.which, open?.space.id]);

  // Measured on open, on scroll/resize while open, and again once the async
  // catalogue lands — its content can grow the panel past what it measured.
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

      // ⚠️ EACH POPOVER'S OWN CUSTOM PROPERTY. The KEPT stylesheet caps each
      // by a different variable — `.tasks-identity-pop` reads `--identity-max`
      // and `.tasks-teams-pop` reads `--teams-max` — so writing one name for
      // both leaves the other uncapped and scrolling the window instead of
      // itself.
      setPlacement(
        measurePlacement(
          anchor,
          pop,
          open?.which === 'identity' ? '--identity-max' : open?.which === 'access' ? '--access-max' : '--teams-max'
        )
      );
    }

    place();

    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);

    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.which, open?.space.id, catalogue, props.access]);

  // Escape closes and returns focus to the opener; an outside press closes and
  // returns focus to nothing — `MastHost.tsx`'s own split, kept.
  useEffect(() => {
    if (open === null) {
      return undefined;
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        close(true);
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

      close(false);
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.which, open?.space.id]);

  if (open === null || space === null) {
    return null;
  }

  /** `:space` is a literal the server sends — see `SpacesWrites`. A bare id matches `SpacePath::PATTERN`. */
  function urlFor(template: string): string {
    return template.replace(':space', String(space?.id ?? 0));
  }

  function handleIdentitySave(draft: IdentityDraft): void {
    setBusy(true);
    setError(null);

    const payload: Json = {
      name: draft.name,
      description: draft.description,
      color: draft.color,
    };

    // ⚠️ OMITTED, NEVER null — `MastHost.tsx`'s own rule, and the contract's:
    // "omitting a key is not sending null". A save from the colour tab must
    // not clear the emoji the reader chose on another one.
    if (draft.faceChoice === 'emoji') {
      payload.icon_emoji = draft.emoji;
    }

    if (draft.faceChoice === 'icon' && draft.icon !== null) {
      payload.icon = draft.icon;
    }

    void post(urlFor(props.writes.updateSpace), payload).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.labels.saveFailed);

        return;
      }

      close(true);
      // ⚠️ `chrome` RIDES ALONG: the rail draws pinned boards by name and
      // face, so a rename made here would leave the rail disagreeing with the
      // card until the next hard load.
      reask(['spaces', 'bands', 'chrome']);
    });
  }

  function handlePictureUpload(file: File): void {
    const form = new FormData();

    form.append('icon', file);

    setBusy(true);
    setError(null);

    void upload(urlFor(props.writes.spaceIcon), form).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.labels.saveFailed);

        return;
      }

      reask(['spaces', 'bands', 'chrome']);
    });
  }

  function handleRemovePicture(): void {
    setBusy(true);
    setError(null);

    void post(urlFor(props.writes.spaceIconRemove), {}).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.labels.saveFailed);

        return;
      }

      reask(['spaces', 'bands', 'chrome']);
    });
  }

  function handleAddTeam(teamId: number, role: string): void {
    setBusy(true);
    setError(null);

    void post(urlFor(props.writes.grantTeam), { team_id: teamId, role }).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        setError(result.error ?? props.labels.saveFailed);

        return;
      }

      close(true);
      // A grant is a bucket: with `sort=team` the card moves band.
      reask(['spaces', 'bands']);
    });
  }

  /**
   * Every roster write, and every one of them re-asks for the roster it just
   * changed. `spaces`/`bands` ride along because three of these move a card:
   * a visibility change redraws its chip, and a team grant or revoke moves it
   * between bands under the default sort.
   */
  function rosterWrite(url: string, body: Json): void {
    setBusy(true);
    setError(null);

    void post(url, body).then((result) => {
      setBusy(false);

      if (result.kind === 'refused') {
        // ⚠️ THE SOLE-OWNER 422 REACHES HERE — "That would leave the space
        // with no owner." — and must be shown, not swallowed.
        setError(result.error ?? props.labels.saveFailed);

        return;
      }

      reask(['spaces', 'bands', 'access'], { access_space: space?.id ?? 0 });
    });
  }

  function handleCopyLink(): void {
    // The row's own `href` is `space_path($space)` already, so the roster's
    // `spaceUrl` is belt and braces rather than the only source.
    const wire = props.access;
    const path = wire !== null && wire !== undefined && wire.spaceId === space?.id ? wire.spaceUrl : (space?.href ?? '');

    void navigator.clipboard?.writeText(`${window.location.origin}${path}`).catch(() => {});
  }

  /**
   * ⚠️ FIVE WORDS FROM THE PAGE, SIX FROM THE FETCH. `whoCanSee`/`members`/
   * `teams`/`copyLink`/`publishManage` are `SpaceMast::labels()`, which this
   * page already has for the identity editor; the other six ride with the
   * roster itself because that is where `SpaceMast::access()` puts them. The
   * same split `MastHost.tsx` makes, for the same reason.
   */
  const rosterLabels = {
    whoCanSee: props.identityLabels.whoCanSee,
    members: props.identityLabels.members,
    teams: props.identityLabels.teams,
    copyLink: props.identityLabels.copyLink,
    publishManage: props.identityLabels.publishManage,
    addMember: props.access?.labels.addMember ?? '',
    addTeam: props.access?.labels.addTeam ?? '',
    role: props.access?.labels.role ?? '',
    add: props.access?.labels.add ?? '',
    removeMember: props.access?.labels.removeMember ?? '',
    revokeTeam: props.access?.labels.revokeTeam ?? '',
  };

  const picturePicker = (
    <input
      className="tasks-image-input"
      type="file"
      accept={catalogue?.picture.accept ?? ''}
      onChange={(event) => {
        const file = event.target.files?.[0];

        // Reset so choosing the SAME file a second time still fires change.
        event.target.value = '';

        if (file !== undefined) {
          handlePictureUpload(file);
        }
      }}
      data-testid="space-identity-image-input"
    />
  );

  // ⚠️ MINUS THE TEAMS IT IS ALREADY UNDER — `space-teams.js`'s own rule.
  // Re-granting an existing team is either a silent no-op or a role change by
  // accident, and neither is what the reader meant by "add".
  const workspaceTeams = props.grantableTeams[String(space.workspaceId)] ?? [];
  const already = new Set(space.teams.map((team) => team.teamId));
  const offerable = workspaceTeams.filter((team) => !already.has(team.id));

  if (open.which === 'access') {
    // ⚠️ A ROSTER FOR ANOTHER CARD IS NOT THIS CARD'S — see this file's own
    // docblock. Until the fetch lands, the panel draws its own empty shape
    // rather than the last board's members under this board's name.
    const roster = props.access?.spaceId === space.id ? props.access : null;

    return (
      <div
        ref={popRef}
        className="tasks-space-access-pop"
        style={placement as React.CSSProperties}
        role="dialog"
        aria-label={props.labels.access}
        data-testid="space-access-pop"
      >
        {/* ⚠️ KEYED ON THE CARD AND ON WHETHER ITS ROSTER HAS ARRIVED.
            `AccessRoster` seeds the add row's role in a `useState`
            initialiser, which runs once — a body mounted before the real
            `addMemberRoles` landed would keep posting whatever `[]` produced.
            That is the privilege-escalation-adjacent defect `MastHost.tsx`
            records, and the key is what keeps it fixed here. */}
        <AccessRoster
          key={`${space.id}-${roster === null ? 'loading' : 'loaded'}`}
          canManage={roster?.canManage ?? false}
          visibilityValue={roster?.visibility.value ?? ''}
          visibilityChoices={roster?.visibility.choices ?? []}
          members={roster?.members ?? []}
          teams={roster?.teams ?? []}
          assignable={roster?.assignable ?? []}
          grantableTeams={roster?.grantableTeams ?? []}
          memberRoles={roster?.memberRoles ?? []}
          addMemberRoles={roster?.addMemberRoles ?? []}
          teamRoles={roster?.teamRoles ?? []}
          emptyMembers={roster?.empty.members ?? ''}
          emptyTeams={roster?.empty.teams ?? ''}
          lockedNote={roster?.lockedNote ?? ''}
          manageHref={roster?.manageHref ?? null}
          busy={busy}
          error={error}
          labels={rosterLabels}
          onVisibility={(value) => rosterWrite(urlFor(props.writes.visibility), { visibility: value })}
          onAddMember={(id, role) => rosterWrite(urlFor(props.writes.members), { admin_id: id, role })}
          onMemberRole={(id, role) => rosterWrite(urlFor(props.writes.members), { admin_id: id, role })}
          onRemoveMember={(id) => rosterWrite(urlFor(props.writes.membersRemove), { admin_id: id })}
          onAddTeam={(id, role) => rosterWrite(urlFor(props.writes.grantTeam), { team_id: id, role })}
          onTeamRole={(id, role) => rosterWrite(urlFor(props.writes.grantTeam), { team_id: id, role })}
          onRevokeTeam={(id) => rosterWrite(urlFor(props.writes.revokeTeam), { team_id: id })}
          onCopyLink={handleCopyLink}
          onNavigate={props.onNavigate}
          icon={props.icon}
        />
      </div>
    );
  }

  return open.which === 'identity' ? (
    // ⚠️ CAST, NOT A LOOSER `style` TYPE — `React.CSSProperties` has no general
    // index signature, so a `Record<string, string>` carrying `--identity-max`
    // cannot satisfy it without one. `MastHost.tsx`'s own note.
    <div
      ref={popRef}
      className="tasks-identity-pop"
      style={placement as React.CSSProperties}
      role="dialog"
      aria-label={props.labels.editSpace}
      data-testid="space-identity-pop"
    >
      <IdentityEditor
        key={`${space.id}-${catalogue === undefined ? 'loading' : 'loaded'}`}
        name={space.name}
        description={space.description}
        color={space.color}
        face={space.face}
        catalogue={catalogue ?? null}
        picturePicker={picturePicker}
        onRemovePicture={handleRemovePicture}
        onSave={handleIdentitySave}
        busy={busy}
        error={error}
        labels={props.identityLabels}
        icon={props.icon}
      />
    </div>
  ) : (
    <div
      ref={popRef}
      // ⚠️ `.tasks-teams-pop`, THE CLASS THE DELETED BLADE PANEL WORE. It
      // survived page 5 in the stylesheet with its own width (17rem, against
      // the identity panel's 21) and its own `--teams-max`; the access
      // popover's class would have been the wrong size for a two-field form.
      className="tasks-teams-pop"
      style={placement as React.CSSProperties}
      role="dialog"
      aria-label={props.filing.labels.title}
      data-testid="space-filing-pop"
    >
      <TeamFiler
        key={space.id}
        teams={offerable}
        roles={props.filing.roles}
        labels={props.filing.labels}
        workspaceHasTeams={workspaceTeams.length > 0}
        manageTeamsHref={props.filing.manageTeamsHref?.[String(space.workspaceId)] ?? null}
        busy={busy}
        error={error}
        onAdd={handleAddTeam}
        onManageTeams={props.onNavigate}
        icon={props.icon}
      />
    </div>
  );
}
