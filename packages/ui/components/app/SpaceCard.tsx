/**
 * One board, on the `/spaces` grid — `index.blade.php`'s own card
 * (`.tasks-space-card`, `:230`-`:377`) plus the `card` variant of
 * `app.partials.space-identity` it includes for the face and the name. See
 * `<SCRATCH>/spaces-props-contract.md`'s `SpaceRow`/`SpaceTeamChip` for the
 * shape this draws, and `<SCRATCH>/brief-5b.md` for the callback list.
 *
 * ⚠️ TIER A. `@piju/ui` only — no transport, no DOM, no `fetch`. Every
 * sentence, glyph and href already arrived finished.
 *
 * ⚠️ THE FACE TILE IS `Mast.tsx`'S `iconTile`, READ RATHER THAN GUESSED —
 * `.tasks-identity-icon` (app.css:17410) is the SAME class both the
 * masthead's identity control and every card on this page draw with (checked
 * against `space-identity.blade.php`, which is the one partial behind both
 * `variant="mast"` and `variant="card"`): 2.1rem (33.6px) square, 10px
 * radius, an 8-digit-hex wash (`${identityInk}24`, ⚠️ not `color-mix()` —
 * `@piju/ui`'s style guard has no CSS-function escape hatch) rather than a
 * second stored variable. `identityInk` is the row's own `color` where it
 * parses, `tokens.accent` otherwise — the same fallback `Mast.tsx` uses and
 * for the same reason (`tokens.css`'s `--identity-color-ink`, which
 * `.tasks-identity-icon` reads through `--identity-ink`, is defined only
 * where `--identity-color` is set on the element).
 *
 * ⚠️ THE GLYPH ITSELF IS FLAT `tokens.accent`, NOT `identityInk` — A REAL
 * DIFFERENCE FROM `Mast.tsx`'S OWN ICON, measured rather than assumed
 * symmetric. `.tasks-space-name i { color: var(--accent); font-size: .85em; }`
 * (app.css:1083) sits ABOVE `.tasks-identity-icon` in specificity terms that
 * do not even need arguing: a specified value on the `<i>` itself always
 * beats whatever it would otherwise INHERIT from the tile around it, so on
 * every card the glyph paints in the product's one flat accent regardless of
 * the board's own colour — only the tile's WASH is tinted per board. That
 * selector is scoped to `.tasks-space-name`, which only the CARD variant of
 * the identity partial sits inside (the masthead's own heading is not an
 * `<h3 class="tasks-space-name">`), so `Mast.tsx`'s `iconGlyph` keeping
 * `identityInk` is not a bug either — the two really do draw differently.
 * `.85em` is relative to `.tasks-space-name`'s own `1.02rem` (16.32px), so
 * 13.87px, not Mast's flat 16.
 *
 * ⚠️ THE EMOJI FACE IS 15.2px, NOT 16 — `.tasks-space-face--emoji`'s `.95em`
 * (app.css:17602) is relative to `.tasks-identity-icon`'s OWN `font-size:
 * 1rem` (16px), a different em-context than the glyph above, giving .95 × 16
 * = 15.2. `Mast.tsx`'s flat 16 is that file's own number, not copied here
 * uncritically — see this file's own docblock rule: read the card's numbers
 * off `app.css`, do not assume a sibling component already got them right for
 * a different variant of the same partial.
 *
 * ⚠️ FIXER ROUND — THE FACE TILE AND THE VISIBILITY CHIP ARE BUTTONS AGAIN,
 * WHERE `canManage` — queue §B1. This used to draw both as plain facts,
 * reasoning that `<SCRATCH>/brief-5b.md`'s own closed callback list had no
 * room for them; that was the brief for `SpacesView.tsx`'s OWN callback
 * surface, not a ban on this card ever growing one, and the card losing two
 * controls the reader may manage the board with was the adversarial review's
 * own finding, not a decision. `onOpenIdentity(space)`/`onOpenAccess(space)`
 * are new, additive props (every other prop and callback here is unchanged),
 * drawn as `Pressable` exactly where Blade's `data-identity-open`/
 * `data-access-open` are (`canManage` for the tile, `canManage` for the chip —
 * Blade's own `canFile` on the chip is `canManage && !archived`, already
 * `SpaceRow.canFile`'s own definition, so this reuses that field rather than
 * repeating the conjunction). `labels.access`/`labels.editSpace` are read now.
 *
 * ⚠️ ALL THREE CALLBACKS HAVE PANELS NOW, AND THE NOTE THAT SAID THEY COULD
 * NOT IS KEPT IN OUTLINE BECAUSE IT WAS HALF RIGHT. This file used to record
 * `onOpenIdentity`/`onOpenAccess`/`onAddToTeam` as reported no-ops: the
 * board's own `MastHost.tsx` scopes `IdentityEditor`/`AccessRoster` to THE
 * PAGE BEING VIEWED, and `/spaces` is a list with no single board to scope
 * them to. What that reasoning missed is that the two questions are not the
 * same size. The icon-and-colour catalogue takes no `Space` at all, so it is
 * one bundle for the whole page; `grantableTeams` was already on the wire,
 * keyed by workspace. Only the ROSTER genuinely needed a per-card fetch, and
 * it has one — the card names itself in `?access_space=` and
 * `SpacesScreen::accessFor()` resolves that id through `Space::visibleTo()`.
 * `SpacePopovers.tsx` is the container; nothing in THIS file changed for it,
 * which is what the additive props were for.
 *
 * ⚠️ THE TOP HAIRLINE IS THE BOARD'S OWN COLOUR NOW, AND THE HISTORY IS THE
 * POINT. `index.blade.php:265` set an inline `--card-accent` custom property
 * on every card, but grepping the whole of `app.css` for `card-accent` turned
 * up nothing: no rule anywhere read it, so `.tasks-space-card::before`'s
 * `background: var(--accent)` (app.css:1067) was the only declaration that
 * ever painted that edge and it never varied by board. The port reproduced
 * that faithfully — flat accent — and reported the dead wire rather than
 * repairing it, which was the right call for a port and the wrong answer for a
 * reader: the colour is chosen in the identity editor, one control away, and
 * then appeared nowhere on the card that opened it. Asked for directly
 * 2026-09-07, it is `identityInk` (`space.color ?? tokens.accent`), the same
 * value the face tile's wash already uses, so a board with no colour set is
 * unchanged.
 *
 * ⚠️ THE REVOKE ✕'S HOVER-ONLY VISIBILITY IS NOT REPRODUCED. `.tasks-chip-off`
 * is `opacity: 0` until the card is hovered or the button itself has focus
 * (`opacity: .7`/`1`), with an `@media (hover: none)` escape for touch. A
 * resting `opacity: 0` control that is nonetheless in the tab order and live
 * on touch is a hover simulation this file has no portable way to build
 * (`@piju/ui` has no `:hover` pseudo-selector), so the ✕ is simply always
 * drawn — a permanent, discoverable affordance rather than Blade's
 * reveal-on-proximity one.
 *
 * ⚠️ THE DESCRIPTION'S THREE-LINE CLAMP IS `numberOfLines={3}`, NOT
 * `-webkit-line-clamp`. React Native has no line-clamp property at all; this
 * is the same trade `FilesView.tsx`'s empty-state text and `Mast.tsx`'s name
 * field make elsewhere in this product for a CSS feature with no port.
 *
 * ⚠️ THE CARD IS NOT ITSELF A LINK. Only the name is
 * (`space-identity.blade.php:114`, `<a class="tasks-identity-name is-static"
 * href="{{ space_path($space) }}">`) — pressing anywhere else on a Blade card
 * does nothing, so `onOpen` fires from the name alone here too.
 *
 * ⚠️ FIXER ROUND — THE WORKSPACE CHIP CARRIES `title={labels.workspace}` NOW.
 * `index.blade.php:305` sets `title="{{ __('app.workspace') }}"` on the whole
 * chip; this had rendered no tooltip at all even though `labels.workspace` was
 * already threaded through and unused — a miss, not a missing primitive
 * (`@piju/ui`'s `Text` supports `title`, `primitives.tsx:149-173`; plain
 * `View` does not, which is why both `Text` children of the chip carry it
 * rather than the wrapping `View`).
 *
 * ⚠️ FOUR CONTROLS ON THIS CARD HAVE NO `href` ROUTE, AND THAT IS REPORTED,
 * NOT FIXED. The card's own name is `Pressable role="link"` with no `href` —
 * `@piju/ui`'s `Pressable` (`packages/ui/primitives.tsx`) carries no `href`
 * prop at all, so it renders a `<div role="link">`, never a real `<a>`.
 * Blade's own name is a real `<a href>`
 * (`space-identity.blade.php:114`), so middle-click, ⌘-click, "Copy link
 * address" and the status-bar preview all work there and do not here. Adding
 * an `href` escape hatch to `packages/ui` is out of scope for this batch (only
 * the orchestrator edits that package — `rules.md`) — reported rather than
 * worked around. The same gap applies to `SpacesView.tsx`'s three sort tabs,
 * its search ✕ and its lens clear, for the same reason.
 */

import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { SpaceRow, SpacesLabels, SpaceTeamChip } from './SpacesView';

export interface SpaceCardProps {
  space: SpaceRow;
  labels: SpacesLabels;
  icon: (glyph: string) => React.ReactNode;
  /** The card's own link — the name. */
  onOpen: (space: SpaceRow) => void;
  /** A team chip's own ✕. */
  onRevokeTeam: (space: SpaceRow, teamId: number) => void;
  /** The "Add to team" chip — opens the container's picker. */
  onAddToTeam: (space: SpaceRow) => void;
  /** The face tile, where `space.canManage` — opens the container's identity editor. See this file's own docblock: not yet backed by a working panel. */
  onOpenIdentity: (space: SpaceRow) => void;
  /** The separate settings action for a manageable space. */
  onOpenSettings?: (space: SpaceRow) => void;
  /** The visibility chip, where `space.canFile` — opens the container's access roster. See this file's own docblock: not yet backed by a working panel. */
  onOpenAccess: (space: SpaceRow) => void;
  testID?: string;
}

const GLYPH = {
  team: 'fas fa-users',
  workspace: 'fas fa-building',
  addToTeam: 'fas fa-plus',
  revoke: 'fas fa-xmark',
} as const;

export function SpaceCard(props: SpaceCardProps): React.ReactElement {
  const tokens = useTokens();
  const space = props.space;
  const face = space.face;
  // `Mast.tsx`'s own fallback — the row's stored colour where it parsed,
  // `tokens.accent` otherwise. Tints the tile's wash only; see this file's
  // own docblock for why the glyph itself does not use it.
  const identityInk = space.color ?? tokens.accent;
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the visibility chip's and
  // "Add to team" chip's own label/glyph colour, and the revoke ✕'s own
  // glyph colour, none of which `Pressable`'s style callback can reach on a
  // nested `Text` — see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered`
  // for the same fix. One id for the revoke ✕, since it is drawn once per
  // team chip.
  const [visibilityHovered, setVisibilityHovered] = useState(false);
  const [addToTeamHovered, setAddToTeamHovered] = useState(false);
  const [revokeHoverId, setRevokeHoverId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    // `.tasks-space-card` (app.css:1039).
    card: {
      position: 'relative',
      flexDirection: 'column',
      gap: 5.6,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
      paddingTop: 16,
      paddingHorizontal: 16.8,
      paddingBottom: 16.8,
      overflow: 'hidden',
      // `box-shadow: var(--shadow-sm)` — the `shadow*` quartet's own far
      // layer, the same recipe `FocusView.tsx`'s card already keeps for this
      // token (`@piju/ui` refuses `boxShadow` outright).
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 14,
    },
    // `.tasks-space-card.is-archived` (app.css:1071).
    archived: {
      opacity: 0.62,
    },
    // `.tasks-space-card::before` (app.css:1061) — no pseudo-elements in
    // React Native, so this is a real sibling view instead.
    topBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 3,
      // ⚠️ THE BOARD'S OWN COLOUR — see this file's own docblock. Blade meant
      // to paint this edge per board and the rule that would have read it was
      // never written; asked for directly 2026-09-07, this is where it goes.
      backgroundColor: identityInk,
    },
    // `.tasks-identity` (app.css:17393).
    identityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      minWidth: 0,
    },
    // `.tasks-identity-icon` (app.css:17410).
    iconTile: {
      width: 33.6,
      height: 33.6,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: `${identityInk}24`,
    },
    // `.tasks-identity-icon:not(.is-static):hover` (`app.css:18267`, from the
    // deleted `files.blade.php`'s mast, the same rule the CARD variant reads
    // too — `space-identity.blade.php` is one partial for both, per this
    // file's own docblock): the same wash at 24% instead of 14%. The
    // `translateY(-1px)` lift is left off, same as `Mast.tsx`'s own
    // `iconTileHovered`.
    iconTileHovered: {
      backgroundColor: `${identityInk}3D`,
    },
    // `.tasks-space-name i` (app.css:1083) — flat accent, not identityInk;
    // see this file's own docblock. Font Awesome's own `.fas` rule is
    // `line-height: 1` (`FilesView.tsx`'s own note on the same fact), so the
    // glyph's line box is its own font-size, not the product's 1.5 body ratio.
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.87,
      lineHeight: 13.87,
      color: tokens.accent,
    },
    // `.tasks-space-face--emoji` (app.css:17602), in `.tasks-identity-icon`'s
    // own 1rem (16px) context.
    emojiGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 15.2,
    },
    // `.tasks-identity-icon .tasks-space-face--image` (app.css:17623).
    faceImage: {
      width: 33.6,
      height: 33.6,
      borderRadius: 10,
    },
    // `.tasks-space-name` (app.css:1073) + `.tasks-identity-name.is-static`
    // (app.css:17480)'s own `.3rem` padding. Neither class sets its own
    // `line-height`, so this is the product's own base ratio —
    // `public/assets/css/uikit.min.css`'s `html{font-size:16px;
    // line-height:1.5}` — applied to this face's 1.02rem (16.32px): 24.48.
    nameBox: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 16.32,
      fontWeight: 700,
      lineHeight: 24.48,
      color: tokens.ink,
      paddingHorizontal: 4.8,
      minWidth: 0,
    },
    settings: { flexShrink: 0, padding: 6, borderRadius: 7, opacity: 0.5 },
    settingsHovered: { opacity: 1 },
    settingsGlyph: { color: tokens.muted, fontSize: 13 },
    // `.tasks-space-meta` (app.css:1087).
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    // `.tasks-chip` (app.css:706).
    //
    // ⚠️ `flexShrink: 1, minWidth: 0` — A REACT-NATIVE-WEB TRAP, NOT DECORATION.
    // A `View` is `flex-shrink: 0`, so a chip holding a long team name (this
    // product has one called "Operations, facilities and the people who keep
    // the lights on") grew past the card's own edge and drew over the card
    // beside it. `minWidth: 0` is what lets the label inside it actually
    // ellipsise: without it the text's own intrinsic width is the floor.
    chip: {
      flexShrink: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      fontWeight: 700,
      lineHeight: 17.66,
      color: tokens.muted,
    },
    // `.tasks-chip--audience:hover` (`app.css:1024`): border/background/colour.
    chipAudienceHovered: {
      borderColor: tokens['line-strong'],
      backgroundColor: tokens['surface-2'],
    },
    chipTextInkHovered: {
      color: tokens.ink,
    },
    /** The half of a chip that carries words rather than a glyph — see `chip`. */
    chipLabel: {
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-chip--team` (app.css:935).
    chipTextTeam: {
      color: tokens['ink-soft'],
    },
    // `.tasks-chip--file` (app.css:970) — dashed, no fill, `faint`.
    chipFile: {
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
      backgroundColor: 'transparent',
    },
    chipTextFile: {
      color: tokens.faint,
    },
    // `.tasks-chip--file:hover` (`app.css:1007`): the dash becomes a solid
    // border, and the background/colour move the same way `--audience`'s do.
    chipFileHovered: {
      borderStyle: 'solid',
      backgroundColor: tokens['surface-2'],
    },
    chipTextFileHovered: {
      color: tokens.ink,
    },
    // `.tasks-chip-off` (app.css:941). Always shown — see this file's own
    // docblock on the dropped hover-reveal.
    revoke: {
      paddingLeft: 2.4,
    },
    revokeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 8.8,
      lineHeight: 8.8,
      color: tokens['ink-soft'],
    },
    // `.tasks-chip-off:hover { opacity: 1; color: var(--brick); }` (`app.css:986`)
    // — only the colour restates; the opacity half of that rule is Blade's
    // own reveal-from-0, which this file's own docblock already reports as
    // not portable (the ✕ is drawn at full opacity always, see above).
    revokeGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 8.8,
      lineHeight: 8.8,
      color: tokens.brick,
    },
    // `.tasks-space-description` (app.css:1100).
    description: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
      marginTop: 3.2,
    },
  });

  return (
    <View style={[styles.card, space.archived && styles.archived]} testID={props.testID ?? `space-card-${space.id}`}>
      <View style={styles.topBar} />

      <View style={styles.identityRow} testID="space-card-identity">
        {/* The face tile — a button where `canManage`, opening the identity
            editor, exactly as Blade's own `data-identity-open`; see this
            file's own docblock. */}
        {space.canManage ? (
          <Pressable
            style={({ hovered }) => [styles.iconTile, hovered && styles.iconTileHovered]}
            onPress={() => props.onOpenIdentity(space)}
            accessibilityLabel={props.labels.editSpace}
            title={props.labels.editSpace}
            testID="space-card-face"
          >
            {face.kind === 'image' && face.url !== null ? (
              <Image source={{ uri: face.url }} style={styles.faceImage} accessibilityLabel="" testID="space-card-face-image" />
            ) : face.kind === 'emoji' && face.emoji !== null ? (
              <Text style={styles.emojiGlyph}>{face.emoji}</Text>
            ) : (
              <Text style={styles.iconGlyph}>{props.icon(face.class)}</Text>
            )}
          </Pressable>
        ) : (
          <View style={styles.iconTile} testID="space-card-face">
            {face.kind === 'image' && face.url !== null ? (
              <Image source={{ uri: face.url }} style={styles.faceImage} accessibilityLabel="" testID="space-card-face-image" />
            ) : face.kind === 'emoji' && face.emoji !== null ? (
              <Text style={styles.emojiGlyph}>{face.emoji}</Text>
            ) : (
              <Text style={styles.iconGlyph}>{props.icon(face.class)}</Text>
            )}
          </View>
        )}

        {/* ⚠️ `flexShrink: 1, minWidth: 0` ON THE PRESSABLE, not only
            `numberOfLines` on the text. `numberOfLines={1}` was always here
            and a long board name still ran off the card, because the wrapper
            it sits in is a `View` and a `View` is `flex-shrink: 0` — the
            ellipsis has nothing to ellipsise INTO until the box is allowed to
            be narrower than its own text. */}
        <Pressable
          role="link"
          onPress={() => props.onOpen(space)}
          style={styles.nameBox}
          // ⚠️ THE FULL NAME ON HOVER, because the line above it is now cut
          // with an ellipsis. `data-tip` rather than `title`: its bubble
          // (`web/tooltip.ts`) is the one the rest of the product draws.
          dataSet={{ tip: space.name }}
          testID="space-card-name"
        >
          <Text style={styles.name} numberOfLines={1}>
            {space.name}
          </Text>
        </Pressable>
        {space.canManage && props.onOpenSettings && (
          <Pressable
            onPress={() => props.onOpenSettings?.(space)}
            accessibilityLabel={props.labels.settings}
            title={props.labels.settings}
            style={({ hovered }) => [styles.settings, hovered && styles.settingsHovered]}
            testID="space-card-settings"
          >
            <Text style={styles.settingsGlyph}>{props.icon('fas fa-gear')}</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.meta} testID="space-card-meta">
        {/* The visibility chip — a button where `canFile`, opening the access
            roster, exactly as Blade's own `data-access-open`; see this file's
            own docblock. */}
        {space.canFile ? (
          <Pressable
            style={({ hovered }) => [styles.chip, hovered && styles.chipAudienceHovered]}
            onPress={() => props.onOpenAccess(space)}
            accessibilityLabel={props.labels.access}
            onHoverIn={() => setVisibilityHovered(true)}
            onHoverOut={() => setVisibilityHovered(false)}
            dataSet={{ tip: space.visibilityLabel }}
            testID="space-card-visibility"
          >
            <Text style={visibilityHovered ? [styles.chipText, styles.chipTextInkHovered] : styles.chipText}>
              {props.icon(space.visibilityGlyph)}
            </Text>
            <Text
              style={visibilityHovered ? [styles.chipText, styles.chipLabel, styles.chipTextInkHovered] : [styles.chipText, styles.chipLabel]}
              numberOfLines={1}
            >
              {space.visibilityLabel}
            </Text>
          </Pressable>
        ) : (
          <View
            style={styles.chip}
            dataSet={{ tip: space.visibilityLabel }}
            testID="space-card-visibility"
          >
            <Text style={styles.chipText}>{props.icon(space.visibilityGlyph)}</Text>
            <Text style={[styles.chipText, styles.chipLabel]} numberOfLines={1}>
              {space.visibilityLabel}
            </Text>
          </View>
        )}

        {space.archived && space.archivedLabel !== null && (
          <View style={styles.chip} testID="space-card-archived-chip">
            <Text style={styles.chipText}>{space.archivedLabel}</Text>
          </View>
        )}

        {space.workspace !== null && (
          <View
            style={styles.chip}
            // ⚠️ THE CAPTION AND THE NAME IN ONE TIP. `title` said only
            // "Workspace" — a label for the glyph — and a `title` beside a
            // `data-tip` would draw two tooltips, so the two cannot both stay. Neither is worth losing: the glyph needs naming and
            // the name is what gets cut.
            dataSet={{ tip: `${props.labels.workspace} · ${space.workspace}` }}
            testID="space-card-workspace-chip"
          >
            <Text style={styles.chipText}>{props.icon(GLYPH.workspace)}</Text>
            <Text style={[styles.chipText, styles.chipLabel]} numberOfLines={1}>
              {space.workspace}
            </Text>
          </View>
        )}

        {space.teams.map((team: SpaceTeamChip) => (
          <View
            key={team.teamId}
            style={styles.chip}
            // The role was the chip's `title`; the name is what truncates.
            // One tip carries both — see the workspace chip's own note.
            dataSet={{ tip: `${team.name} · ${team.roleLabel}` }}
            testID={`space-card-team-chip-${team.teamId}`}
          >
            <Text style={styles.chipText}>{props.icon(GLYPH.team)}</Text>
            <Text
              style={[styles.chipText, styles.chipTextTeam, styles.chipLabel]}
              numberOfLines={1}
            >
              {team.name}
            </Text>
            {space.canFile && (
              <Pressable
                style={styles.revoke}
                onPress={() => props.onRevokeTeam(space, team.teamId)}
                accessibilityLabel={props.labels.revokeTeam}
                title={props.labels.revokeTeam}
                onHoverIn={() => setRevokeHoverId(team.teamId)}
                onHoverOut={() => setRevokeHoverId((current) => (current === team.teamId ? null : current))}
                testID={`space-card-revoke-team-${team.teamId}`}
              >
                <Text style={revokeHoverId === team.teamId ? styles.revokeGlyphHovered : styles.revokeGlyph}>
                  {props.icon(GLYPH.revoke)}
                </Text>
              </Pressable>
            )}
          </View>
        ))}

        {space.canFile && (
          <Pressable
            style={({ hovered }) => [styles.chip, styles.chipFile, hovered && styles.chipFileHovered]}
            onPress={() => props.onAddToTeam(space)}
            accessibilityLabel={props.labels.addToTeam}
            onHoverIn={() => setAddToTeamHovered(true)}
            onHoverOut={() => setAddToTeamHovered(false)}
            testID="space-card-add-to-team"
          >
            <Text style={[styles.chipText, styles.chipTextFile, addToTeamHovered && styles.chipTextFileHovered]}>
              {props.icon(GLYPH.addToTeam)}
            </Text>
            <Text style={[styles.chipText, styles.chipTextFile, addToTeamHovered && styles.chipTextFileHovered]}>
              {props.labels.addToTeam}
            </Text>
          </Pressable>
        )}
      </View>

      {space.description !== '' && (
        <Text style={styles.description} numberOfLines={3} testID="space-card-description">
          {space.description}
        </Text>
      )}
    </View>
  );
}
