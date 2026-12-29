/**
 * The rail: the mark, the workspace lens, the destinations, the boards this
 * reader keeps, the More row and the items held against the foot — as React
 * Native over `@piju/ui`, so one drawing serves the web, the desktop and a
 * phone.
 *
 * ⚠️ IT IS THE WEB'S `resources/js/web/chrome/Rail.tsx` AND THE DESKTOP'S
 * `apps/desktop/src/chrome/Rail.tsx`, RECONCILED. The web's contract was the
 * richer of the two: everything the desktop cannot answer — the lens, the More
 * panel, pin reordering, the ✕, the unseen count, the identity card — is
 * OPTIONAL here, and absent means not drawn. Nothing about the desktop's shape
 * is lost: its `DesktopNavItem` is `RailLink` minus `href` and `badge`, and its
 * `DesktopPin` is `RailPin` minus `image`, `href` and `onUnpin`.
 *
 * ⚠️ NO TRANSPORT CROSSES THIS LINE. `ChromeRail.reorderUrl` was a URL to POST
 * to, and a URL is the host's business: this takes `onReorder(spaceIds)` and
 * the host decides what a save is. The same rule made every destination an
 * `onSelect`, with `href` riding along as an OPTIONAL field so a web host keeps
 * real anchor semantics (middle click, ⌘-click, "copy link address") — see
 * `RailLink.href` on why a host that supplies both must also claim the click.
 *
 * ⚠️ THE PANELS ARE THE HOST'S, AND THAT IS THE WHOLE OF WHY THIS FILE HAS NO
 * DROPDOWN IN IT. A flyout is a portal to `<body>` measured against the
 * viewport on the web (`web/chrome/Flyout.tsx` says why UIkit's own JS may not
 * do it) and a bottom sheet on a phone; neither is expressible over these
 * primitives. This component owns the ROW — its glyph, its label, its caret,
 * `aria-expanded`, and the open/shut state, which it drops on every navigation
 * — and calls `more.panel(open, close)` / `lens.panel(open, close)` for the
 * thing that hangs off it. A host with no panel to draw passes none and the row
 * is not drawn at all.
 *
 * ⚠️ AND NEITHER IS THE PICTURE. `brand` and `icon` are host-rendered nodes for
 * one reason each: a wordmark is sized by its own intrinsic aspect ratio, which
 * React Native's `Image` has no way to ask for, and a Font Awesome class list
 * is a font ligature on the web and an SVG on a phone. Both are the shape
 * `BoardTile.icon` already established in this package.
 *
 * ⚠️ NOTHING HERE DECIDES WHAT IS LIT. `lit.keys`, `lit.pins` and `lit.more`
 * are computed by the host from where the screen says it is — this component
 * reads them and draws.
 *
 * ⚠️ AND EVERY SENTENCE ARRIVES FINISHED. There is no translator in Tier A:
 * `labels`, every item's `label` and the badge's title are built by the host.
 *
 * ⚠️ THE HOVER-ONLY RULES THE STYLESHEET HELD ARE STATE HERE, NOT CSS. React
 * Native has no `:hover` and no sibling selector, so `.app-sidebar-pin-row:hover
 * .app-sidebar-unpin` and `.app-sidebar-pin-row:hover ~ .app-sidebar-pins-hint`
 * are one `pointed` state read by both. `hovered` is always false off the web,
 * so a phone draws the resting state, which is what those rules meant there.
 *
 * ⚠️ THE MARKS ARE `data-*`, NOT CLASSES, AND THEY ARE NOT TEST HOOKS. A Tier A
 * component has no `className` to give, and the web still needs handles for the
 * three things it must do from outside: follow a pointer across `[data-rail-pin]`
 * to reorder, (tooltips are `data-tip`, written only while the rail is shut), and hang a flyout off `[data-rail-more]`. They are the same shape
 * `data-piju-pressable` already is in this package.
 */

import React from 'react';

import { Image, Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens, type Tokens } from '../../../tokens';
import { railPalette } from './railPalette';

/** How the host draws one Font Awesome class list. */
export type RailIcon = (glyph: string) => React.ReactNode;

/** How much is waiting behind an entry, already counted. */
export interface RailBadge {
  /** `3`, or `9+`. */
  text: string;
  /** The finished sentence, with the count already in it. */
  title: string;
}

/** One destination in the rail. */
export interface RailLink {
  /** What the host lights it by. */
  key: string;
  label: string;
  /** A Font Awesome class list, handed to `icon`. */
  icon: string;
  /**
   * The real destination, where the host has one.
   *
   * ⚠️ A HOST THAT SUPPLIES BOTH `href` AND `onSelect` MUST CLAIM THE CLICK
   * ITSELF. `Pressable`'s `onPress` is zero-argument and never sees the event,
   * so it cannot `preventDefault()` the anchor underneath it — wired to both
   * and left alone, a same-app route both visits and navigates. The web
   * container intercepts the press for exactly the rows it routes; the desktop
   * supplies `onSelect` alone and has no anchor to fight.
   */
  href?: string;
  /** Opens away from the product — `target="_blank"` on a host that has tabs. */
  external?: boolean;
  onSelect?: () => void;
  /** Already counted by the host. `null`/absent draws no pill. */
  badge?: RailBadge | null;
  /** What the collapsed rail says on hover, where that is not simply the label. */
  tooltip?: string;
  /** The keys that reach it, e.g. `⌘K / S`: added to the tip, which then shows at every width. */
  shortcut?: string;
  /**
   * Makes this row a group, not a link: a button that folds `children` under
   * it. Lit when a child is; open while the host says so (`openGroups`) or a
   * child is lit. A shut rail has no room for it and draws the children as
   * plain rows — `href`/`onSelect` of the group itself are never used.
   */
  children?: RailLink[];
}

/** A board the reader keeps in the rail. */
export interface RailPin {
  id: number;
  name: string;
  /** The workspace's name, or '' for a reader in only one. */
  workspace?: string;
  href?: string;
  /** A Font Awesome class list, or '' for the default glyph. */
  icon?: string;
  /** An emoji face, or ''. */
  emoji?: string;
  /** A picture's URL, or ''. */
  image?: string;
  /** `#rrggbb`, or null for the rail's own icon ink. */
  color?: string | null;
  onSelect?: () => void;
  /** Absent → no ✕ on this row. */
  onUnpin?: () => void;
  /** The ✕ is in flight: shown, disabled, and quieter. */
  unpinning?: boolean;
}

/** The workspace switcher. Absent → the page does not narrow, or the reader is in one. */
export interface RailLens {
  /** "Showing" */
  label: string;
  /** The current choice's name, or the "all workspaces" sentence. */
  said: string;
  /** "Showing: Alpha Org" — what the collapsed rail says on hover. */
  tooltip: string;
  /** The current choice's mark, or null for the glyph. */
  image: string | null;
  /** Whether the current choice is one workspace (building) or all of them (city). */
  narrowed: boolean;
  /** The list itself, drawn by the host. */
  panel: (open: boolean, close: () => void) => React.ReactNode;
  /**
   * The page cannot narrow (a space, the bin…): the row still holds its place,
   * so the destinations under it never move, but is muted, has no chevron,
   * opens nothing, and `tooltip` says why — at every width.
   */
  disabled?: boolean;
}

/** The More row, and the panel the host opens beside it. Absent → no More row. */
export interface RailMore {
  label: string;
  panel: (open: boolean, close: () => void) => React.ReactNode;
}

/** What the host says is lit, computed once per render from where the screen is. */
export interface RailLit {
  keys: ReadonlySet<string>;
  pins: ReadonlySet<number>;
  /** The active item is inside the More panel. */
  more: boolean;
}

export interface RailLabels {
  collapse: string;
  expand: string;
  /** The heading over the pinned boards. */
  pinned: string;
  /** What an empty list says. '' draws no pinned block at all. */
  pinnedEmpty: string;
  /** The ✕'s own name. */
  unpin: string;
  /** How to arrange them, shown while a row is pointed at or focused. */
  reorderHint: string;
  /**
   * The last row of an open group: "Customise sidebar…" — or, when no group
   * is drawn, a row of its own after the primary rows. Drawn only with
   * `onCustomise` and only while the rail is expanded; absent draws nothing.
   */
  customise?: string;
  /**
   * The nav list's own name, for a reader who never sees it.
   *
   * ⚠️ OPTIONAL BECAUSE ONLY ONE HOST EVER HAD ONE. The desktop's rail was
   * `<ul className="app-sidebar-menu" aria-label="Task views">` and the web's
   * was a bare `<ul>`, so requiring it would invent a string for web that has
   * no lang key, and defaulting it would put an English one in front of every
   * reader. Absent draws no landmark, which is exactly what web had.
   */
  nav?: string;
}

export interface RailProps {
  /** The mark, drawn by the host: a wordmark's size is its own picture's business. */
  brand: React.ReactNode;
  icon: RailIcon;
  primary: RailLink[];
  /** Held against the foot, above the identity card. */
  foot?: RailLink[];
  pins?: RailPin[];
  lens?: RailLens | null;
  more?: RailMore | null;
  /** The keys of the groups (`RailLink.children`) the reader has opened. */
  openGroups?: ReadonlySet<string>;
  onToggleGroup?: (key: string) => void;
  /** What the "Customise sidebar…" row inside an open group does. Absent → no such row. */
  onCustomise?: () => void;
  lit: RailLit;
  collapsed: boolean;
  /** Absent → no toggle in the head: the web draws it in its top bar (AppBar.tsx). */
  onToggle?: () => void;
  labels: RailLabels;
  /**
   * The order the reader dropped the rows in. Absent → the pins cannot be
   * arranged: no grab affordance, no Alt+↑/↓, and no hint offering either.
   */
  onReorder?: (spaceIds: number[]) => void;
  /**
   * The row the host's pointer code has in the air. `pins` already arrives in
   * the order the drag has reached; this only says which one is travelling, so
   * it can be faded. A host with no pointer to follow passes nothing.
   */
  draggingPin?: number | null;
  /** The identity card, or whatever the host keeps at the foot of the column. */
  userSlot?: React.ReactNode;
  testID?: string;
}

/**
 * The order with one row carried onto another.
 *
 * ⚠️ WHICH SIDE DEPENDS ON THE DIRECTION OF TRAVEL. Going down, the row lands
 * after what it is over; going up, before it. Always-before and a downward drag
 * stalls, because the row arrives back above the thing it just passed.
 *
 * ⚠️ EXPORTED, BECAUSE THE POINTER IS THE HOST'S AND THE ARITHMETIC IS NOT.
 * `web/chrome/Rail.tsx` follows the pointer and calls this; the Alt+arrow path
 * below never needs it, which is why it is a function rather than a prop.
 */
export function carried(order: readonly number[], moving: number, over: number): number[] {
  const from = order.indexOf(moving);
  const to = order.indexOf(over);

  if (from === -1 || to === -1 || from === to) return order.slice();

  const next = order.slice();

  next.splice(from, 1);
  next.splice(next.indexOf(over) + (from < to ? 1 : 0), 0, moving);

  return next;
}

/**
 * The keystroke the Alt+arrow reorder reads.
 *
 * ⚠️ THE THREE MEMBERS IT USES, NOT `React.KeyboardEvent`. Naming a DOM event
 * type in Tier A is the same dependency as naming a DOM node — a phone's own
 * key event satisfies this shape and `HTMLElement` does not exist there. The
 * host's real event is structurally assignable, so no caller changes.
 */
export interface RailKeyPress {
  key: string;
  altKey: boolean;
  preventDefault: () => void;
}

/** Which of a pin's three faces is the one it wears. */
export function faceOf(pin: RailPin): 'image' | 'emoji' | 'class' {
  if ((pin.image ?? '') !== '') return 'image';

  return (pin.emoji ?? '') !== '' ? 'emoji' : 'class';
}

/**
 * Every measurement in the rail, in the pixels `app-sidebar.css` resolves to.
 *
 * ⚠️ THE REMS ARE WORKED OUT, NOT COPIED ACROSS. `.55rem` is 8.8px and
 * `.62rem` is 9.92; rounding either to a whole number moves a row. Where the
 * stylesheet states no `line-height` the body's 1.5 is inherited, and a `Text`
 * that does not name one draws 10–14% short — so every one below names it.
 */
function railStyles(tokens: Tokens) {
  const rail = railPalette(tokens);

  return StyleSheet.create({
    root: { flex: 1, minWidth: 0, flexDirection: 'column' },

    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingRight: 8,
      borderBottomWidth: 1,
      borderBottomColor: rail.divider,
      marginBottom: 6.4,
    },
    // 3.5rem of rail will not hold a 32px mark and a button side by side.
    headShut: { flexDirection: 'column', gap: 2.4, paddingRight: 0, paddingBottom: 8 },

    // 1.5rem is the floor, not a size to keep shrinking: the hit area is the
    // button's own box, so at 24x24 it is exactly WCAG 2.2's minimum (2.5.8).
    toggle: {
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 24,
      borderRadius: 5,
    },
    toggleOn: { backgroundColor: rail.hover },
    toggleGlyph: { fontFamily: tokens['font-sans'], fontSize: 11.2, lineHeight: 11.2, color: rail.inkIcon },
    toggleGlyphOn: { color: rail.ink },

    menu: { flexDirection: 'column', gap: 2 },

    link: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9.6,
      paddingVertical: 8.8,
      paddingHorizontal: 12,
      borderRadius: 6,
    },
    linkNested: { marginLeft: 14 },
    linkShut: { justifyContent: 'center', paddingHorizontal: 0, position: 'relative' },
    linkHovered: { backgroundColor: rail.hover },
    linkActive: {
      backgroundColor: rail.surface,
      shadowColor: rail.shade,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.08,
      shadowRadius: 3,
    },

    // 6.2:1 on the rail. The palette's usual muted ink measures 4.2:1 there and
    // misses AA's 4.5 for 14px text.
    label: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      fontWeight: 500,
      color: rail.inkIdle,
    },
    labelOn: { color: rail.ink },

    // A real colour rather than 70% of the link ink, which resolved to 2.5:1 —
    // under the 3:1 an icon carrying meaning needs.
    // ⚠️ `lineHeight` IS THE FONT SIZE HERE, NOT THE BODY'S 1.5, AND THAT IS
    // THE INVERSION OF THE USUAL RULE IN THIS REPO. A run of prose ported to a
    // `Text` draws 10–14% short unless it names the 1.5 it used to inherit; a
    // GLYPH does the opposite. `.app-sidebar-link i:first-child` was an inline
    // element whose box is its own font metrics — 14px — so a `Text` around it
    // at 21 makes the flex item 7px taller, which the open rail hides behind
    // the 21px label and the COLLAPSED rail does not: measured before this
    // line, every shut row stood 38.6px against the Blade rail's 31.6, and the
    // foot drifted 14px down the column. Same for the caret, the ✕ and the
    // toggle below.
    glyph: {
      flexShrink: 0,
      width: 17.6,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 14,
      color: rail.inkIcon,
    },
    glyphHovered: { color: rail.inkSoft },
    glyphActive: { color: rail.accent },

    caret: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 9.8,
      lineHeight: 9.8,
      color: rail.inkIcon,
    },

    // It sits at the end of the row, not beside the label, so a two-word entry
    // and a one-word entry put their counts in the same column.
    badge: {
      marginLeft: 'auto',
      flexShrink: 0,
      minWidth: 20,
      paddingHorizontal: 5.6,
      borderRadius: 999,
      backgroundColor: rail.surface,
      color: rail.inkSoft,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      fontWeight: 700,
      lineHeight: 16.24,
      textAlign: 'center',
    },
    badgeOnActive: { backgroundColor: rail.bg },
    // ⚠️ A DOT WHEN THE RAIL IS SHUT, NOT NOTHING. "Three are waiting over
    // there" is exactly what collapsing the rail costs, and it is the one thing
    // in the row the icon does not already say. The number goes: 8px of pill
    // cannot hold a digit. What survives is that there IS something.
    dot: {
      position: 'absolute',
      top: 4,
      right: 10,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: tokens.accent,
    },

    lens: { marginBottom: 5.6 },
    // Present but not a control: quieter than a live row.
    lensFixed: { opacity: 0.6 },
    // Two lines in one row, so the pair's own line height has to stop it
    // setting the height of every other row.
    lensSaid: { flexDirection: 'column', flexShrink: 1, minWidth: 0 },
    // The small line is load-bearing: the name alone would read as "you are
    // inside this workspace", which is the one thing this control must not say.
    lensLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      // ⚠️ INHERITED FROM `.app-sidebar-link` IN THE STYLESHEET, WHICH A
      // PORTABLE `Text` CANNOT INHERIT. `.app-rail-lens-label` states no
      // weight of its own; left unsaid here the line came out at 400.
      fontWeight: 500,
      lineHeight: 12.5,
      letterSpacing: 0.435,
      textTransform: 'uppercase',
      color: rail.inkIdle,
      opacity: 0.75,
    },
    lensName: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 16.1,
      fontWeight: 600,
      color: rail.ink,
    },
    // A rounded square, not a disc: a person is a circle everywhere in this
    // product and a workspace is not a person.
    mark: { width: 17.6, height: 17.6, borderRadius: 4, resizeMode: 'cover' },
    // Collapsed, the mark IS the control, so it takes the room the glyph had.
    markShut: { width: 20, height: 20 },

    pinsHead: {
      marginTop: 9.6,
      marginHorizontal: 12,
      marginBottom: 2.4,
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 14.88,
      fontWeight: 800,
      letterSpacing: 0.79,
      textTransform: 'uppercase',
      color: rail.inkLabel,
    },
    pinsEmpty: {
      marginHorizontal: 12,
      marginBottom: 5.6,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 15.1,
      color: rail.inkLabel,
    },
    // ⚠️ IT TAKES NO ROOM WHEN IT IS NOT WANTED. A hint that pushes the bin and
    // Settings down the rail every time the pointer crosses a pin is worse than
    // no hint — so a ceiling of zero rather than a row that comes and goes.
    pinsHint: {
      maxHeight: 0,
      overflow: 'hidden',
      marginHorizontal: 12,
      opacity: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 14.8,
      color: rail.inkLabel,
    },
    pinsHintShown: { maxHeight: 64, marginBottom: 2.4, opacity: 1 },

    // The row is the positioning context, and the ✕ is placed in it rather than
    // laid out beside the link: laid out, it would take width off every row
    // whether or not anybody is pointing at one.
    pinRow: { position: 'relative' },
    // Faded rather than hidden while it travels: the row IS the drag image, and
    // a list with a gap in it does not say where the thing came from.
    pinRowDragging: { opacity: 0.4 },
    // The link keeps room for the ✕ so a long name does not run underneath.
    pinLink: { paddingRight: 30.4 },
    pinBody: { flexShrink: 1, minWidth: 0, flexDirection: 'column' },
    // Which workspace a pinned board is in, under its name — drawn only for a
    // reader in more than one, because two boards can share a name.
    pinOrg: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 12.5,
      color: tokens.muted,
    },
    // Emoji have no stroke to inherit, so they ignore `color` and read a shade
    // larger than a glyph at the same size — .95em is the size that matches.
    // `.tasks-space-face--emoji`'s own `font-size: .95em; line-height: 1`.
    // ⚠️ AND IT TAKES THE GLYPH'S COLUMN WIDTH, which the Blade span never did:
    // an emoji is narrower than a Font Awesome box, so an emoji-faced board put
    // its NAME 4px left of every other row's. See this component's report.
    pinFaceEmoji: { flexShrink: 0, width: 17.6, textAlign: 'center', fontFamily: tokens['font-sans'], fontSize: 13.3, lineHeight: 13.3 },
    pinFaceImage: { width: 17.5, height: 17.5, borderRadius: 5, resizeMode: 'cover' },

    // ⚠️ OPACITY RATHER THAN "NOT DRAWN", for both states: a control that is
    // absent until the pointer arrives cannot be reached by the keyboard at
    // all, because it is not there to be focused first.
    unpin: {
      position: 'absolute',
      right: 5.6,
      top: '50%',
      marginTop: -10.8,
      width: 21.6,
      height: 21.6,
      borderRadius: 5,
      alignItems: 'center',
      justifyContent: 'center',
      opacity: 0,
    },
    unpinShown: { opacity: 1 },
    // Tighter than the shown state above, because the ✕ is disabled the instant
    // it is pressed and the pointer is by definition still over the row.
    unpinBusy: { opacity: 0.4 },
    unpinHovered: { backgroundColor: rail.hover },
    unpinGlyph: { fontFamily: tokens['font-sans'], fontSize: 11.2, lineHeight: 11.2, color: rail.inkIcon },
    unpinGlyphHovered: { color: rail.ink },

    // ⚠️ THE ONE `marginTop: auto` IN THIS COLUMN, AND IT IS ON THE WRAPPER.
    // The foot list can be empty while the identity card renders anyway; only a
    // wrapper around both is guaranteed to be the column's last child.
    footGroup: { marginTop: 'auto', flexDirection: 'column' },
    footList: {
      flexDirection: 'column',
      gap: 2,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: rail.divider,
    },
  });
}

type RailStyles = ReturnType<typeof railStyles>;

/**
 * One destination row — the primary list and the foot draw the same thing.
 *
 * ⚠️ ITS OWN COMPONENT BECAUSE THE HOVER HAS TO REACH THE GLYPH AND THE LABEL,
 * not only the box. `Pressable`'s style callback redresses the control itself;
 * `.app-sidebar-link:hover i:first-child` and the label's own colour change are
 * two CHILDREN, which is what this `useState` (and `HomeEventRow`'s, for the
 * same reason) is for.
 */
function RailRow({
  link,
  lit,
  collapsed,
  icon,
  styles,
  nested = false,
}: {
  link: RailLink;
  lit: boolean;
  collapsed: boolean;
  icon: RailIcon;
  styles: RailStyles;
  nested?: boolean;
}): React.ReactElement {
  const [hovered, setHovered] = React.useState(false);
  const badge = link.badge ?? null;

  return (
    <Pressable
      style={[styles.link, collapsed && styles.linkShut, nested && !collapsed && styles.linkNested, hovered && styles.linkHovered, lit && styles.linkActive]}
      href={link.href}
      hrefAttrs={link.external === true ? { target: '_blank', rel: 'noreferrer' } : undefined}
      onPress={link.onSelect}
      aria-current={lit ? 'page' : undefined}
      accessibilityLabel={collapsed ? link.label : undefined}
      onHoverIn={() => {
        setHovered(true);
      }}
      onHoverOut={() => {
        setHovered(false);
      }}
      dataSet={{
        navKey: link.key,
        railLink: '',
        label: link.label,
        tip: link.shortcut !== undefined ? `${link.tooltip ?? link.label} · ${link.shortcut}` : collapsed ? link.tooltip ?? link.label : '',
      }}
    >
      <Text style={[styles.glyph, hovered && styles.glyphHovered, lit && styles.glyphActive]}>
        {icon(link.icon)}
      </Text>

      {!collapsed && (
        <Text style={[styles.label, (hovered || lit) && styles.labelOn]} numberOfLines={1}>
          {link.label}
        </Text>
      )}

      {badge !== null &&
        (collapsed ? (
          // ⚠️ IT CARRIES THE COUNT AS A NAME, because on a shut rail it is the
          // only thing left saying it. Blade drew the digit and re-showed it
          // with a three-class rule; this is a dot, so `aria-hidden` here meant
          // "3 are waiting" was announced to nobody. `role="img"` is what makes
          // a graphical indicator's text alternative reach the tree at all.
          <View style={styles.dot} dataSet={{ railBadge: '' }} role="img" accessibilityLabel={badge.title} />
        ) : (
          <Text style={[styles.badge, lit && styles.badgeOnActive]} title={badge.title} dataSet={{ railBadge: '' }}>
            {badge.text}
          </Text>
        ))}
    </Pressable>
  );
}

/**
 * A group row (`RailLink.children`): "More" over the rows the reader put there.
 * A button with `aria-expanded`; the children are rows in the tab order only
 * while it is open, followed by the "Customise sidebar…" row when the host
 * supplied one. A shut rail draws the children flat instead — no room for a
 * flyout, and no customise row either: the open rail is where that lives.
 */
function RailGroup({ link, litKeys, open, onToggle, customise, collapsed, icon, styles }: {
  link: RailLink;
  litKeys: ReadonlySet<string>;
  open: boolean;
  onToggle: () => void;
  customise: RailLink | undefined;
  collapsed: boolean;
  icon: RailIcon;
  styles: RailStyles;
}): React.ReactElement {
  const [hovered, setHovered] = React.useState(false);
  const children = link.children ?? [];
  const holdsLit = children.some((child) => litKeys.has(child.key));
  const shown = open;

  // A lit child opens (and so remembers) the group once, so the button always
  // says what its next press does.
  React.useEffect(() => {
    if (holdsLit && !open && !collapsed) onToggle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdsLit]);

  if (collapsed) {
    return (
      <>
        {children.map((child) => (
          <RailRow key={child.key} link={child} lit={litKeys.has(child.key)} collapsed icon={icon} styles={styles} />
        ))}
      </>
    );
  }

  return (
    <View>
      <Pressable
        style={[styles.link, hovered && styles.linkHovered]}
        accessibilityState={{ expanded: shown }}
        onPress={onToggle}
        onHoverIn={() => {
          setHovered(true);
        }}
        onHoverOut={() => {
          setHovered(false);
        }}
        dataSet={{ railGroup: link.key, label: link.label, tip: '' }}
      >
        <Text style={[styles.glyph, (hovered || holdsLit) && styles.glyphHovered]}>{icon(link.icon)}</Text>
        <Text style={[styles.label, (hovered || holdsLit) && styles.labelOn]} numberOfLines={1}>
          {link.label}
        </Text>
        <Text style={styles.caret}>{icon(shown ? 'fas fa-chevron-down' : 'fas fa-chevron-right')}</Text>
      </Pressable>
      {shown &&
        children.map((child) => (
          <RailRow key={child.key} link={child} lit={litKeys.has(child.key)} collapsed={false} icon={icon} styles={styles} nested />
        ))}
      {shown && customise !== undefined && (
        <RailRow link={customise} lit={false} collapsed={false} icon={icon} styles={styles} nested />
      )}
    </View>
  );
}

/** One pinned board: the face, the name, the workspace under it, and the ✕. */
function PinRow({
  pin,
  lit,
  collapsed,
  dragging,
  pointed,
  arrangeable,
  unpinLabel,
  icon,
  styles,
  onPointed,
  onNudge,
}: {
  pin: RailPin;
  lit: boolean;
  collapsed: boolean;
  dragging: boolean;
  pointed: boolean;
  arrangeable: boolean;
  unpinLabel: string;
  icon: RailIcon;
  styles: RailStyles;
  onPointed: (id: number, on: boolean) => void;
  onNudge: (event: RailKeyPress, id: number) => void;
}): React.ReactElement {
  const [hovered, setHovered] = React.useState(false);
  const [crossHovered, setCrossHovered] = React.useState(false);
  const [crossFocused, setCrossFocused] = React.useState(false);
  const face = faceOf(pin);
  const busy = pin.unpinning === true;

  return (
    <View
      style={[styles.pinRow, dragging && styles.pinRowDragging]}
      dataSet={{
        railPin: pin.id,
        // ⚠️ THE GRAB AFFORDANCE AND THE "DO NOT SELECT ME" RULES HANG OFF
        // THIS ONE, and they have to: `cursor` and `user-select` are refused by
        // `@piju/ui`'s style guard (a native surface has neither), so the web's
        // own stylesheet owns them and this is what it matches on.
        ...(arrangeable ? { railPinReorder: '' } : {}),
        // What the host's pointer code put in the air, for a stylesheet or a
        // test that needs to name the travelling row rather than read its
        // opacity.
        ...(dragging ? { railDragging: '' } : {}),
      }}
      onPointerEnter={() => {
        onPointed(pin.id, true);
      }}
      onPointerLeave={() => {
        onPointed(pin.id, false);
      }}
    >
      <Pressable
        style={[
          styles.link,
          !collapsed && styles.pinLink,
          collapsed && styles.linkShut,
          hovered && styles.linkHovered,
          lit && styles.linkActive,
        ]}
        href={pin.href}
        onPress={pin.onSelect}
        aria-current={lit ? 'page' : undefined}
        accessibilityLabel={collapsed ? pin.name : undefined}
        onKeyDown={(event) => {
          onNudge(event, pin.id);
        }}
        onHoverIn={() => {
          setHovered(true);
        }}
        onHoverOut={() => {
          setHovered(false);
        }}
        onFocus={() => {
          onPointed(pin.id, true);
        }}
        onBlur={() => {
          onPointed(pin.id, false);
        }}
        dataSet={{ railPinLink: '', label: pin.name, tip: collapsed ? pin.name : '' }}
      >
        {/* ⚠️ ONE FACE, NOT THREE. Blade shipped all three and hid two, because
            `space-identity.js` swapped between them in place on a rename; that
            module died with the Blade board and React owns the row now, so the
            two a board is not wearing are simply not drawn. ⚠️ AND THE BOARD'S
            OWN COLOUR BEATS BOTH RAIL INKS — a glyph given no colour still
            takes the accent when the row is active, which is what the
            stylesheet's two `--identity-color` fallback rules meant. (Spelt
            without the `var()` call on purpose: `TierAStaysPortableTest` greps
            the SOURCE, comments included, and it is right to — a custom
            property is invisible to React Native wherever it is written.) */}
        {face === 'image' ? (
          <Image source={{ uri: pin.image ?? '' }} style={styles.pinFaceImage} accessibilityLabel="" />
        ) : face === 'emoji' ? (
          <Text style={styles.pinFaceEmoji} dataSet={{ railPinFace: 'emoji' }} aria-hidden>
            {pin.emoji}
          </Text>
        ) : (
          <Text
            style={[
              styles.glyph,
              hovered && styles.glyphHovered,
              lit && styles.glyphActive,
              typeof pin.color === 'string' && { color: pin.color },
            ]}
            dataSet={{ railPinFace: 'class' }}
          >
            {icon((pin.icon ?? '') !== '' ? (pin.icon as string) : 'fas fa-table-columns')}
          </Text>
        )}

        {!collapsed && (
          <View style={styles.pinBody}>
            <Text style={[styles.label, (hovered || lit) && styles.labelOn]} numberOfLines={1}>
              {pin.name}
            </Text>
            {(pin.workspace ?? '') !== '' && (
              <Text style={styles.pinOrg} numberOfLines={1} dataSet={{ railPinOrg: '' }}>
                {pin.workspace}
              </Text>
            )}
          </View>
        )}
      </Pressable>

      {/* ⚠️ A SIBLING OF THE LINK, NOT A CHILD OF IT. Nested, it would be a
          button inside an anchor — invalid, and browsers resolve it by closing
          the anchor early, so the name after it stops being part of the link. */}
      {pin.onUnpin !== undefined && !collapsed && (
        <Pressable
          style={[
            styles.unpin,
            (pointed || crossFocused) && styles.unpinShown,
            crossHovered && styles.unpinHovered,
            busy && styles.unpinBusy,
          ]}
          accessibilityLabel={unpinLabel}
          disabled={busy}
          onPress={pin.onUnpin}
          // ⚠️ THE ROW'S KEYBOARD REORDER ANSWERS FROM HERE TOO. The Blade rail
          // hung this handler on the `<li>`, so Alt+↑/↓ worked from anywhere in
          // the row; a portable row is a `View`, which takes no key events, so
          // both focusable children have to ask. Without this the shortcut goes
          // silent the moment the reader tabs onto the ✕.
          onKeyDown={(event) => {
            onNudge(event, pin.id);
          }}
          onHoverIn={() => {
            setCrossHovered(true);
          }}
          onHoverOut={() => {
            setCrossHovered(false);
          }}
          // ⚠️ AND IT REPORTS THE ROW POINTED, for the same reason: the pins
          // hint used to reveal on `:focus-within`, which the ✕ satisfied.
          onFocus={() => {
            setCrossFocused(true);
            onPointed(pin.id, true);
          }}
          onBlur={() => {
            setCrossFocused(false);
            onPointed(pin.id, false);
          }}
          dataSet={{ railUnpin: pin.id }}
        >
          <Text style={[styles.unpinGlyph, crossHovered && styles.unpinGlyphHovered]}>{icon('fas fa-xmark')}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Rail(props: RailProps): React.ReactElement {
  const tokens = useTokens();
  const styles = railStyles(tokens);
  const { collapsed, labels, lit } = props;
  const pins = props.pins ?? [];
  const foot = props.foot ?? [];
  const lens = props.lens ?? null;
  const fixed = lens?.disabled === true;
  const more = props.more ?? null;
  const arrangeable = props.onReorder !== undefined;
  const customise: RailLink | undefined =
    props.onCustomise !== undefined && labels.customise !== undefined
      ? { key: 'customise', label: labels.customise, icon: 'fas fa-sliders', onSelect: props.onCustomise }
      : undefined;

  const [moreOpen, setMoreOpen] = React.useState(false);
  const [lensOpen, setLensOpen] = React.useState(false);
  const [moreHovered, setMoreHovered] = React.useState(false);
  const [lensHovered, setLensHovered] = React.useState(false);
  const [toggleOn, setToggleOn] = React.useState(false);

  // ⚠️ A ROW POINTED AT OR FOCUSED, WHICHEVER IT IS. The stylesheet said this
  // three ways — `:hover` on the row, `:focus-within` on it, and `.is-dragging`
  // — and all three revealed the same two things. One piece of state, read by
  // the ✕ (which belongs to its own row) and by the hint (which belongs to the
  // list).
  const [pointed, setPointed] = React.useState<number | null>(null);
  const dragging = props.draggingPin ?? null;
  const touched = pointed !== null || dragging !== null;

  const onPointed = React.useCallback((id: number, on: boolean): void => {
    setPointed((was) => (on ? id : was === id ? null : was));
  }, []);

  // A navigation swaps the screen and leaves this tree standing, so a panel
  // opened on the page you left would still be open on the one you arrived at.
  // What is lit changes on every visit, which is the cheapest thing to watch.
  React.useEffect(() => {
    setMoreOpen(false);
    setLensOpen(false);
  }, [lit]);

  const shutMore = React.useCallback(() => {
    setMoreOpen(false);
  }, []);
  const shutLens = React.useCallback(() => {
    setLensOpen(false);
  }, []);

  /**
   * ⚠️ A KEYBOARD WAY TO DO WHAT THE POINTER DOES. A drag is not reachable
   * without one, and a rail somebody arranges is not a decoration. The order is
   * the host's — `pins` arrives in it — so this computes the next one and hands
   * it back rather than holding a second opinion of the list.
   */
  const nudge = React.useCallback(
    (event: RailKeyPress, id: number): void => {
      const reorder = props.onReorder;

      if (reorder === undefined || !event.altKey) return;
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

      const order = pins.map((pin) => pin.id);
      const at = order.indexOf(id);
      const wanted = at + (event.key === 'ArrowUp' ? -1 : 1);

      if (at === -1 || wanted < 0 || wanted >= order.length) return;

      event.preventDefault();

      const next = order.slice();

      next.splice(at, 1);
      next.splice(wanted, 0, id);

      reorder(next);
    },
    [props.onReorder, pins]
  );

  return (
    <View style={styles.root} dataSet={{ railRoot: '' }} testID={props.testID}>
      <View style={[styles.head, collapsed && styles.headShut]} dataSet={{ railHead: '' }}>
        {props.brand}

        {/* ⚠️ NOT A CHEVRON, AND NOTHING TURNS IT. Phosphor's `SidebarSimple`
            (`.piju-icon-sidebar`, app-sidebar.css), the petlaw.it toggle, reads the
            same open or collapsed; the old chevron pointed somewhere and had to
            point the other way once shut. Still not a hamburger: this button
            neither opens a menu nor hides one — the rail stays, in icons. */}
        {props.onToggle !== undefined && (
          <Pressable
            style={[styles.toggle, toggleOn && styles.toggleOn]}
            accessibilityState={{ expanded: !collapsed }}
            accessibilityLabel={collapsed ? labels.expand : labels.collapse}
            onPress={props.onToggle}
            onHoverIn={() => {
              setToggleOn(true);
            }}
            onHoverOut={() => {
              setToggleOn(false);
            }}
            dataSet={{ railToggle: '' }}
          >
            <Text style={[styles.toggleGlyph, toggleOn && styles.toggleGlyphOn]}>
              {props.icon('piju-icon-sidebar')}
            </Text>
          </Pressable>
        )}
      </View>

      {/* WHICH WORKSPACE THE PRODUCT IS SHOWING. ⚠️ UNDER THE MARK AND ABOVE
          THE DESTINATIONS, because it scopes every one of them. */}
      {lens !== null && (
        <View style={styles.lens} dataSet={{ railLens: '' }}>
          <Pressable
            style={[styles.link, collapsed && styles.linkShut, lensHovered && styles.linkHovered, fixed && styles.lensFixed]}
            aria-haspopup={fixed ? undefined : 'true'}
            disabled={fixed}
            accessibilityState={fixed ? { disabled: true } : { expanded: lensOpen }}
            accessibilityLabel={collapsed || fixed ? lens.tooltip : undefined}
            onPress={() => {
              setLensOpen((was) => !was);
            }}
            onHoverIn={() => {
              if (!fixed) setLensHovered(true);
            }}
            onHoverOut={() => {
              setLensHovered(false);
            }}
            dataSet={{ railLensBtn: '', ...(fixed ? { railLensFixed: '' } : {}), label: lens.label, tip: collapsed || fixed ? lens.tooltip : '' }}
          >
            {/* ⚠️ THE CHOSEN WORKSPACE'S OWN MARK, which is the whole point of
                the picture: with the rail shut this row is a single glyph, and a
                logo says WHICH workspace is on screen where a building glyph
                says only that one is. "All workspaces" keeps the city — it is
                not a workspace and has no mark. */}
            {lens.image !== null ? (
              <Image
                source={{ uri: lens.image }}
                style={[styles.mark, collapsed && styles.markShut]}
                accessibilityLabel=""
              />
            ) : (
              <Text
                style={[styles.glyph, lensHovered && styles.glyphHovered]}
                dataSet={{ railLensGlyph: lens.narrowed ? 'building' : 'city' }}
              >
                {props.icon(lens.narrowed ? 'fas fa-building' : 'fas fa-city')}
              </Text>
            )}

            {!collapsed && (
              <View style={styles.lensSaid}>
                <Text style={styles.lensLabel} dataSet={{ railLensLabel: '' }}>
                  {lens.label}
                </Text>
                <Text style={styles.lensName} numberOfLines={1} dataSet={{ railLensName: '' }}>
                  {lens.said}
                </Text>
              </View>
            )}

            {!collapsed && !fixed && <Text style={styles.caret}>{props.icon('fas fa-chevron-right')}</Text>}
          </Pressable>

          {!fixed && lens.panel(lensOpen, shutLens)}
        </View>
      )}

      {/* ⚠️ `role` ONLY ALONGSIDE THE NAME. A bare `<div aria-label>` is not
          exposed at all — a name reaches the tree through a role, and a
          landmark with no name is worse than neither. */}
      <View
        style={styles.menu}
        dataSet={{ railMenu: '' }}
        role={props.labels.nav === undefined ? undefined : 'navigation'}
        accessibilityLabel={props.labels.nav}
      >
        {props.primary.map((link) =>
          link.children !== undefined ? (
            <RailGroup
              key={link.key}
              link={link}
              litKeys={lit.keys}
              open={props.openGroups?.has(link.key) ?? false}
              onToggle={() => {
                props.onToggleGroup?.(link.key);
              }}
              customise={customise}
              collapsed={collapsed}
              icon={props.icon}
              styles={styles}
            />
          ) : (
            <RailRow
              key={link.key}
              link={link}
              lit={lit.keys.has(link.key)}
              collapsed={collapsed}
              icon={props.icon}
              styles={styles}
            />
          )
        )}

        {/* ⚠️ NO GROUP, SO THE ROW STANDS ALONE. An empty More is not drawn
            (Habits off with nothing saved, or every row switched out), and
            the group was the only visible way back to the dialog. */}
        {!collapsed && customise !== undefined && !props.primary.some((link) => link.children !== undefined) && (
          <RailRow link={customise} lit={false} collapsed={false} icon={props.icon} styles={styles} />
        )}

        {(pins.length > 0 || labels.pinnedEmpty !== '') && (
          <>
            {!collapsed && (
              <Text style={styles.pinsHead} dataSet={{ railPinsHead: '' }}>
                {labels.pinned}
              </Text>
            )}

            {pins.map((pin) => (
              <PinRow
                key={pin.id}
                pin={pin}
                lit={lit.pins.has(pin.id)}
                collapsed={collapsed}
                dragging={dragging === pin.id}
                pointed={pointed === pin.id || dragging === pin.id}
                arrangeable={arrangeable}
                unpinLabel={labels.unpin}
                icon={props.icon}
                styles={styles}
                onPointed={onPointed}
                onNudge={nudge}
              />
            ))}

            {/* ⚠️ THE HEADING SURVIVES AN EMPTY LIST. The block used to
                disappear entirely with nothing pinned, so nothing in the rail
                suggested a board could be put there. */}
            {pins.length === 0 && !collapsed && (
              <Text style={styles.pinsEmpty} dataSet={{ railPinsEmpty: '' }}>
                {labels.pinnedEmpty}
              </Text>
            )}

            {/* ⚠️ AFTER EVERY ROW, and ⚠️ NOT FOR ONE PIN: a single row cannot
                be reordered, so the hint would be an instruction that does
                nothing. */}
            {arrangeable && pins.length > 1 && !collapsed && (
              <Text
                style={[styles.pinsHint, touched && styles.pinsHintShown]}
                dataSet={touched ? { railPinsHint: '', railPinsHintShown: '' } : { railPinsHint: '' }}
              >
                {labels.reorderHint}
              </Text>
            )}
          </>
        )}

        {more !== null && (
          <View>
            <Pressable
              style={[
                styles.link,
                collapsed && styles.linkShut,
                moreHovered && styles.linkHovered,
                lit.more && styles.linkActive,
              ]}
              aria-haspopup="true"
              accessibilityState={{ expanded: moreOpen }}
              accessibilityLabel={collapsed ? more.label : undefined}
              onPress={() => {
                setMoreOpen((was) => !was);
              }}
              onHoverIn={() => {
                setMoreHovered(true);
              }}
              onHoverOut={() => {
                setMoreHovered(false);
              }}
              dataSet={{ railMore: '', label: more.label, tip: collapsed ? more.label : '' }}
            >
              <Text style={[styles.glyph, moreHovered && styles.glyphHovered, lit.more && styles.glyphActive]}>
                {props.icon('fas fa-ellipsis-h')}
              </Text>
              {!collapsed && (
                <Text style={[styles.label, (moreHovered || lit.more) && styles.labelOn]} numberOfLines={1}>
                  {more.label}
                </Text>
              )}
              {!collapsed && <Text style={styles.caret}>{props.icon('fas fa-chevron-right')}</Text>}
            </Pressable>

            {more.panel(moreOpen, shutMore)}
          </View>
        )}
      </View>

      <View style={styles.footGroup} dataSet={{ railFootGroup: '' }}>
        {foot.length > 0 && (
          <View style={styles.footList} dataSet={{ railFoot: '' }}>
            {foot.map((link) => (
              <RailRow
                key={link.key}
                link={link}
                lit={lit.keys.has(link.key)}
                collapsed={collapsed}
                icon={props.icon}
                styles={styles}
              />
            ))}
          </View>
        )}

        {props.userSlot !== undefined && <View dataSet={{ railUserSlot: '' }}>{props.userSlot}</View>}
      </View>
    </View>
  );
}
