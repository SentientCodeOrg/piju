/**
 * "Where is that task", asked without losing the page you are on — the box
 * only. The Tier A twin of `resources/views/app/partials/search-modal.blade.php`
 * and of `resources/js/web/searchModal.ts`'s own `paint()`/`row()`/
 * `drawPicker()`. `BlockRepeatDialog.tsx` is this file's template for the
 * shape; read `searchModal.ts` before changing a behaviour here, because every
 * rule below is that file's and the reason is usually its own.
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `react-dom`, no
 * `window`, no `document`, no transport, no translator. The portal, the fixed
 * backdrop, `role="dialog"` + `aria-modal`, Escape, the backdrop press, the
 * focus trap, the `inert` sweep, the body scroll lock, the two fetches, the
 * debounce, the sequence guard, the navigation to the advanced page and the
 * two vanilla row menus are all `resources/js/web/chrome/SearchOverlayHost.tsx`'s
 * and `searchOverlayStore.ts`'s.
 *
 * ⚠️ CONTROLLED, AND HOLDS NOTHING THAT SURVIVES A CLOSE. The term, the
 * narrowing, the results and the facets cache all live in the store, which is
 * module scope — that is what makes "the pill state outlives a close, and the
 * picker does not" true here, exactly as it was true of a UIkit modal whose
 * markup stayed on the document. This file holds one `useState`, for whether
 * the pointer is over the ⋯ of a row, which is a hover and not a fact.
 *
 * ⚠️ THE PICKER TAKES THE BODY OVER RATHER THAN HANGING OFF ITS PILL, and the
 * partial's own reason still holds twice over. The dialog clips its children
 * for its rounded corners, so a drop under the pill row would be cut off on
 * every board with more than a handful of people; and at 360px a drop is
 * wider than the modal it is in. The React reason is a third: every
 * react-native-web `View` is its own stacking context at `z-index: 0`, so the
 * body would paint over a popover the pill row raised however high that
 * popover asked to be. Rendered in flow, in the body, none of the three can
 * happen.
 *
 * ⚠️ AT LEAST ONE KIND STAYS ON, AND THE PERSON PILL STANDS THE OTHER TWO
 * DOWN — both rules live in the store, which is where the state is; this file
 * draws `disabled` and the `title` that says why. A pill that switched itself
 * off would be the reader's own setting silently rewritten by an unrelated
 * control, so the two keep the state they had and get it back when the person
 * is cleared.
 *
 * ⚠️ EVERY SENTENCE ARRIVES TRANSLATED, AS A PROP. Twenty of the overlay's
 * twenty-four words are ROOT-level lang keys the browser translator cannot
 * reach at all — see `searchSpec.ts`'s own `SearchLabels` and
 * `App\Services\SearchChrome`. The partial carried them in `data-` attributes
 * for the same reason, one layer down.
 *
 * ⚠️ AND THE TWO PLACEHOLDER SENTENCES ARE FILLED HERE, NOT ON THE SERVER.
 * `:term` and `:limit` are not known until an answer arrives, which is after
 * the server has finished speaking — `__()` with no replacement leaves the
 * token where it is precisely so the browser can put the reader's own word in.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from '@piju/ui';

import { Avatar } from '@piju/ui/components/app/Avatar';
import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import type { PaletteAction, PaletteRow } from '@piju/core/view/palette';

import type {
  SearchAnswerState,
  SearchFacet,
  SearchFacetRow,
  SearchLabels,
  SearchResultRow,
} from './searchSpec';

/**
 * The kinds this file knows how to draw, in the order the server answers in.
 *
 * ⚠️ A ROW WHOSE `kind` IS NOT ONE OF THESE IS DRAWN AS A TASK —
 * `searchModal.ts`'s own `KINDS[result.kind] ? result.kind : 'task'`. The row
 * still links where the server said and simply carries no badge, which is
 * what a search box should do with a fourth kind it has not been taught yet.
 */
const KNOWN_KINDS: readonly string[] = ['task', 'note', 'file', 'space'];

/** `.tasks-search-foot-hint`'s own `@media (max-width: 420px) { display: none }`. */
const FOOT_HINT_FLOOR = 420;

/**
 * `.tasks-search-body { max-height: min(52vh, 520px) }`, in the one shape a
 * platform with no viewport units has: a fraction of the window's own height.
 */
const BODY_SHARE = 0.52;
const BODY_CEILING = 520;

export interface SearchOverlayProps {
  /** `App\Services\SearchChrome::labels()`'s twenty-four words. */
  labels: SearchLabels;
  /** `SpaceFilters::MAX_SEARCH` — the field's own bound, the server's own cap. */
  maxLength: number;
  /**
   * The term the store is holding. The field is UNCONTROLLED and takes this as
   * its `defaultValue`, which is what lets a reader type without the store
   * rewriting the box under the caret; the host remounts the overlay on every
   * open, so a reopened box shows the term it was closed with.
   */
  term: string;
  /**
   * The term the answer on screen is ABOUT, which is not always the term in
   * the field.
   *
   * ⚠️ AND THAT IS WHY IT IS A SECOND PROP. The vanilla wrote the empty
   * sentence once, when the answer landed, and the sentence then sat there
   * saying the word it was about while the reader carried on typing —
   * `hint('empty', …)` ran inside the `.then()` and nothing rewrote it per
   * keystroke. Drawn from `term` instead, "Nothing matches “zzz”." would
   * rewrite itself to "…“zzzq”." the instant a fourth letter was typed, a
   * quarter of a second before anything had asked the server about it.
   */
  answeredTerm: string;
  /** The kinds currently on, in the server's own order. */
  kinds: readonly string[];
  /** The URL word the assignee pill is holding — `me`, `none`, an id, or null. */
  assignee: string | null;
  /** The space id the space pill is holding, or null. */
  space: string | null;
  /** What `/search/facets` offered, or null while it has not answered yet. */
  people: readonly SearchFacetRow[];
  spaces: readonly SearchFacetRow[];
  /** Which picker is open, or null for none. */
  picking: SearchFacet | null;
  /** The open picker's own filter field — its own text, never the term above. */
  pickTerm: string;
  /** What the answer half is showing. */
  state: SearchAnswerState;
  results: readonly SearchResultRow[];
  /** The per-kind counts the last answer carried, or null for none to write. */
  counts: Record<string, number> | null;
  /** The cap the last answer reported, for the `:limit` in the capped sentence. */
  limit: number | null;
  /**
   * The advanced-search page, holding everything this box is holding —
   * `searchOverlayStore.ts` builds the query and the host composes the path,
   * because a query is state and a path is a route.
   */
  advancedHref: string;
  /**
   * The bin, carrying the term — `/trash?q=…`, composed by the host for the
   * same reason. `null` hides the control outright: the desktop has no
   * `/trash` page for it to lead to (`/trash` is Blade, not a route the app
   * ships), rather than a link with nowhere to go.
   */
  binHref: string | null;
  /**
   * The note and file badges, already translated: `{ note: t('result_kind_note'),
   * file: t('result_kind_file') }`. A kind with no entry draws no badge, which
   * is how "a task carries none" and "a kind nobody has heard of carries none"
   * end up being one rule — see `KNOWN_KINDS`.
   */
  resultKindLabels: Record<string, string>;
  /**
   * `t('row_menu')`, per kind, for the kinds whose menu is actually on the
   * page: `{ task: …, note: … }`, either key absent where its module is not.
   *
   * ⚠️ THE ⋯ IS DRAWN ONLY WHERE THE MENU IS, and the two menus are two
   * modules. A task's panel is `web/menu/row.ts`'s and a note's is
   * `web/noteMenu.ts`'s; `searchModal.ts` read one global per row, at the
   * moment the row was built, precisely so nothing depended on which script
   * ran first. A button with nothing behind it is worse than no button.
   *
   * ⚠️ AND A FILE NEVER GETS ONE WHATEVER THIS SAYS. A file is bytes: it is
   * not completed, duplicated or converted, and it has no note menu either.
   */
  rowMenuLabels: Record<string, string>;
  /** A ready-to-draw glyph, by Font Awesome class. Tier B knows what an icon is. */
  icon: (glyph: string) => React.ReactNode;
  onTermChange: (term: string) => void;
  /** Return in the field — the way to the page that filters further. */
  onSubmit: () => void;
  onToggleKind: (kind: string) => void;
  /** A press on a pick pill: opens its picker, or closes the one already open. */
  onPickerToggle: (facet: SearchFacet) => void;
  /** The picker's own back arrow. */
  onPickerClose: () => void;
  onPickTermChange: (text: string) => void;
  /** One row of the open picker chosen — null is the "Any" row, which clears it. */
  onPick: (value: string | null) => void;
  /** The ✕. */
  onClose: () => void;
  /** The row's own ⋯. The host finds the drawn row and opens the module's panel. */
  onRowMenu: (row: SearchResultRow) => void;
  /**
   * Present only on a host with no real link to navigate — a row presses
   * instead of following `row.url`, matching `BoardsStrip`'s `onOpenBoard`.
   * Absent on the web, which is unchanged.
   */
  onOpenRow?: (row: SearchResultRow) => void;
  /** Same pairing as `onOpenRow`, for the advanced-search footer link. */
  onAdvanced?: () => void;
  /**
   * The palette: "Go to" and "Do" rows over the results, from
   * `@piju/core/view/palette`'s `paletteRows()`. The first is selected, the
   * arrow keys walk them (and then the results, on a host that passes
   * `onOpenRow` — a web result is a real link and keeps Tab), and Return runs
   * the selected one; with none, Return is the advanced page as before.
   */
  commands?: readonly PaletteRow[];
  onCommand?: (row: PaletteRow) => void;
  testID?: string;
}

const PALETTE_GLYPH: Record<PaletteAction, string> = {
  home: 'fas fa-house',
  mine: 'fas fa-circle-check',
  plan: 'fas fa-calendar-days',
  held: 'fas fa-moon',
  settings: 'fas fa-gear',
  'new-task': 'fas fa-plus',
  'new-note': 'fas fa-note-sticky',
  theme: 'fas fa-circle-half-stroke',
};

/**
 * One result, as a row that opens the thing it found.
 *
 * ⚠️ THE IDENTITY GOES ON THE ROW, NOT ON THE LINK, and `web/menu/row.ts` and
 * `web/noteMenu.ts` both resolve it from either child. `data-task-row` is
 * `TaskRow.tsx`'s own mark — the entry in `MENU_TARGETS` that names no class,
 * because a Tier A row has none to pair with — and `data-note-row` is the
 * note menu's own.
 *
 * ⚠️ AND `data-menu-offers` IS EMPTY ON PURPOSE. That attribute is how a
 * SCREEN tells the menu which optional sections to draw, and this box opens
 * over every screen in the product: with no answer of its own a row here
 * would grow a priority submenu over a board and lose it over a list. An
 * empty declaration is the row saying none of them apply.
 *
 * ⚠️ `data-note-offers="pin postit"`. Labels and "Move to" read ONE board's
 * vocabulary and this list spans every board the reader belongs to; delete is
 * left off because a destructive act on a row somebody is skimming is the one
 * act a search should not carry.
 *
 * ⚠️ AND A FILE IS FETCHED, NOT NAVIGATED TO. Without `download` the browser
 * may render a PDF or an image in place of the board the reader was looking
 * at, which is a search result taking the page away.
 */
function ResultRow(props: {
  row: SearchResultRow;
  kind: string;
  badge: string | null;
  menuLabel: string | null;
  icon: (glyph: string) => React.ReactNode;
  onRowMenu: (row: SearchResultRow) => void;
  onOpenRow?: (row: SearchResultRow) => void;
  /** The palette's keyboard selection is on this row. */
  selected?: boolean;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const { row, kind } = props;
  const [hovered, setHovered] = React.useState(false);
  const [menuHovered, setMenuHovered] = React.useState(false);

  const styles = StyleSheet.create({
    // `.tasks-search-result-row { position: relative }` — the ⋯ is absolute
    // over it rather than a third flex child, so the link stays the whole row:
    // it is what a middle-click opens and what the keyboard reaches first.
    root: { position: 'relative' },
    link: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 9.6,
      paddingBlock: 8,
      paddingInline: 9.6,
      borderRadius: 9,
    },
    // `.tasks-search-result-row:hover > .tasks-search-result` — hung off the
    // ROW and not off the link, or moving onto the ⋯ un-highlights the row it
    // belongs to.
    linkHovered: { backgroundColor: tokens['accent-tint'] },
    withMenu: { paddingRight: 33.6 },
    // `.tasks-search-result-kind` (`app.css:17220`).
    badge: {
      flexGrow: 0,
      flexShrink: 0,
      paddingBlock: 0.8,
      paddingInline: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['accent-tint'],
    },
    badgeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      fontWeight: 700,
      letterSpacing: 0.317,
      textTransform: 'uppercase',
      color: tokens['accent-deep'],
    },
    title: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 24,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    titleHovered: { color: tokens.ink },
    titleDone: { textDecorationLine: 'line-through', color: tokens.faint },
    where: {
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
    },
    whereText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      color: tokens.faint,
    },
    // `.tasks-search-where-org` — a chip, because a second unstyled word beside
    // a board's name reads as part of the board's name.
    org: {
      marginLeft: 7.2,
      paddingBlock: 0.8,
      paddingInline: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['accent-tint'],
    },
    orgText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 600,
      letterSpacing: 0.109,
      color: tokens['ink-soft'],
    },
    // `.tasks-rowmenu` (`app.css:12801`) plus the modal's own absolute
    // placement (`app.css:4641`).
    menu: {
      position: 'absolute',
      top: '50%',
      right: 5.6,
      transform: [{ translateY: -12 }],
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: 0.45,
    },
    menuShown: { opacity: 1 },
    menuHovered: { opacity: 1, backgroundColor: tokens['surface-2'] },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      // `normal`, as `.tasks-search-pick-filter` drew it.
      lineHeight: 15,
      color: tokens.faint,
    },
    menuGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      // `normal`, as `.tasks-search-pick-filter` drew it.
      lineHeight: 15,
      color: tokens.ink,
    },
  });

  /**
   * Whether the ⋯ is offered at all.
   *
   * ⚠️ A NOTE AND A TASK GET ONE; A FILE DOES NOT. A file is bytes — it is not
   * completed, duplicated or converted — so it stays a plain link, which is
   * `searchModal.ts`'s own split between `arm()` and `armNote()`.
   *
   * ⚠️ AND A ROW THE SERVER SENT WITHOUT AN ID GETS NOTHING EITHER. It should
   * not happen, and a ⋯ that opens an empty panel is the shape of it going
   * wrong quietly.
   *
   * ⚠️ AND "NOTHING" MEANS THE IDENTITY TOO, NOT JUST THE BUTTON — see the
   * row's own `dataSet` below. This value gates both, because the right-click
   * and the long press need no button to reach the menu.
   */
  const menued = props.menuLabel !== null
    && (kind === 'task' || kind === 'note')
    && Number.isFinite(row.id)
    && row.id > 0;

  const identity: Record<string, string> = kind === 'note'
    ? {
      noteRow: String(row.id),
      noteOpen: String(row.url || ''),
      noteOffers: 'pin postit',
    }
    : {
      taskRow: '',
      taskId: String(row.id),
      taskType: String(row.taskType || 'task'),
      // ⚠️ PRESENTATION, NEVER THE GATE — the server answers this per board
      // because the list spans boards the reader may hold different roles in;
      // every endpoint behind the menu refuses on its own regardless.
      canEdit: row.canEdit ? '1' : '0',
      done: row.done ? '1' : '0',
      menuOffers: '',
    };

  return (
    <View
      role="listitem"
      style={styles.root}
      // ⚠️ `menued`, NOT `kind !== 'file'`, AND THE TWO ARE NOT THE SAME TEST.
      // The identity is what MAKES this row a menu target: `data-task-row` +
      // `data-task-id` is `web/menu/row.ts`'s `MENU_TARGETS` opt-in and
      // `data-note-row` is `web/noteMenu.ts`'s, so a row stamped with either
      // answers a right-click — and a long press, and `web/cursor/row.ts`'s
      // own `ROWS` — whether or not a ⋯ was drawn beside it. Stamped on
      // `kind` alone, a row the server sent with `id: 0` became a menu target
      // for task "0": a panel of acts pointed at nothing, from a gesture that
      // needs no button to discover. `searchModal.ts`'s `arm()` and
      // `armNote()` both RETURNED BEFORE WRITING ANYTHING in exactly this
      // case — "a row with no id is nothing the menu could act on" — and
      // before writing anything on a page carrying neither menu module, which
      // is the other half of what `menued` already answers.
      dataSet={menued ? identity : undefined}
      testID={props.testID}
    >
      <Pressable
        // ⚠️ `onOpenRow`, WHEN GIVEN, REPLACES THE HREF ENTIRELY — a host with
        // no `row.url` to navigate to (the desktop has no server routes)
        // presses instead, matching `BoardTile`'s own `onPress ?? href` split.
        {...(props.onOpenRow === undefined
          ? { href: row.url || undefined, hrefAttrs: kind === 'file' ? { download: true } : undefined }
          : { onPress: () => props.onOpenRow?.(row) })}
        // ⚠️ THE LINK LETS THE RIGHT-CLICK THROUGH. `web/menu/row.ts` stands
        // its right-click down over an anchor — on a card that anchor points
        // at somebody else's application, where "Open in New Tab" is what the
        // reader means — and this row IS an anchor, to the task the menu is
        // about. The product's own menu offers Open in new tab, Open in new
        // window and Copy task link, so nothing is given up.
        //
        // ⚠️ AND IT TRAVELS WITH THE IDENTITY, NOT WITH THE KIND. The vanilla
        // wrote it inside `arm()`/`armNote()`, past the same early return, and
        // it means nothing without them: `standsDownFor()` is only ever asked
        // once a press has resolved to a `MENU_TARGETS` element, so on a row
        // with no identity this is an opt-in to a menu that cannot open.
        dataSet={menued ? { menuThrough: '' } : undefined}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={[styles.link, (hovered || props.selected === true) && styles.linkHovered, menued && styles.withMenu]}
      >
        {props.badge !== null && (
          <View style={styles.badge} testID={props.testID === undefined ? undefined : `${props.testID}-kind`}>
            <Text style={styles.badgeText}>{props.badge}</Text>
          </View>
        )}

        {/*
          ⚠️ `data-note-title` ON A NOTE'S OWN HEADING, and it is the post-it's
          seam rather than decoration. `web/notePostIt/index.ts`'s `named()`
          renames the row a post-it was opened from, by writing into the
          heading INSIDE `[data-note-row="{id}"]` — it found the Blade
          overlay's `.tasks-search-result-title`, and a Tier A row has no class
          to be found by at all, so it wears the attribute `NoteRow.tsx`
          already wears for exactly this. The words are this `Text`'s only
          child, which is what makes a `textContent` write survivable.
        */}
        <Text
          numberOfLines={1}
          dataSet={kind === 'note' ? { noteTitle: '' } : undefined}
          style={[styles.title, (hovered || props.selected === true) && styles.titleHovered, row.done && styles.titleDone]}
        >
          {row.title}
        </Text>

        <View style={styles.where}>
          <Text style={styles.whereText}>{row.space}</Text>
          {/*
            ⚠️ WHICH WORKSPACE THAT BOARD IS IN, where the reader is in more
            than one — the server sends null otherwise. This list spans every
            workspace they belong to, so "Marketing" or "My tasks" on a row
            names one of several boards and the row is a guess without it.
          */}
          {row.workspace !== null && row.workspace !== '' && (
            <View style={styles.org}>
              <Text style={styles.orgText}>{row.workspace}</Text>
            </View>
          )}
        </View>
      </Pressable>

      {menued && (
        <Pressable
          role="button"
          accessibilityLabel={props.menuLabel ?? undefined}
          title={props.menuLabel ?? undefined}
          aria-haspopup="true"
          dataSet={kind === 'note'
            ? { noteMenuOpen: '' }
            : { rowMenu: '', rowMenuFor: String(row.id) }}
          onPress={() => props.onRowMenu(row)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          style={[styles.menu, hovered && styles.menuShown, menuHovered && styles.menuHovered]}
          testID={props.testID === undefined ? undefined : `${props.testID}-menu`}
        >
          <Text style={menuHovered ? styles.menuGlyphHovered : styles.menuGlyph}>
            {props.icon('fas fa-ellipsis')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** One row of either picker. */
function PickOption(props: {
  label: string;
  where: string;
  person: SearchFacetRow | null;
  picked: boolean;
  icon: (glyph: string) => React.ReactNode;
  onPress: () => void;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const [hovered, setHovered] = React.useState(false);

  const styles = StyleSheet.create({
    // `.tasks-search-pick-option`.
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      width: '100%',
      paddingBlock: 6.4,
      paddingInline: 9.6,
      borderRadius: 9,
    },
    optionHovered: { backgroundColor: tokens['accent-tint'] },
    // `.tasks-search-pick-option` set a `font-size` and no `line-height`, so
    // 1.3 rather than 1.5 — at 1.5 each row grows 2.6px and a seven-row
    // picker ends up 18px longer than the one it replaced.
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 15,
      color: tokens['ink-soft'],
    },
    nameHovered: { color: tokens.ink },
    // The one currently held. It is a list a reader opens to change their
    // mind, so what they chose last time has to be findable without reading
    // every row.
    namePicked: { color: tokens['accent-deep'], fontWeight: 700 },
    // `.tasks-search-pick-where` — muted and smaller: it is what tells two
    // identically named boards apart, not what the row is about.
    where: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 15.39,
      opacity: 0.75,
      color: tokens['ink-soft'],
    },
    // ⚠️ A REAL GLYPH, NOT A PSEUDO-ELEMENT. `::after { content: '\f00c' }`
    // has to name a Font Awesome major — this install is 7 and the last was 6
    // — and the way that fails is a hollow box beside the chosen row, which
    // reads as the one row that is NOT chosen. `marginLeft: auto` is what
    // keeps it at the end whatever else the row carries.
    tick: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens['accent-deep'],
    },
  });

  return (
    <View role="listitem">
      <Pressable
        role="button"
        onPress={props.onPress}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        accessibilityState={{ selected: props.picked }}
        style={[styles.option, hovered && styles.optionHovered]}
        testID={props.testID}
      >
        {/*
          ⚠️ THE PRODUCT'S OWN DISC, AND THERE IS ONLY ONE OF THEM IN TIER A.
          The vanilla reached the `TasksAssignPick.discFor` global per call,
          because `assignee-pick.js` was loaded by the PAGE while this box was
          included by the LAYOUT; a React overlay imports the shared
          component instead, and the compiler is what keeps the two in step.
          The initials fallback is `Avatar`'s own.
        */}
        {props.person !== null && (
          <Avatar
            initials={props.person.initials ?? '?'}
            avatar={props.person.avatar ?? null}
            size={20}
          />
        )}

        <Text
          numberOfLines={1}
          style={[styles.name, hovered && styles.nameHovered, props.picked && styles.namePicked]}
        >
          {props.label}
        </Text>

        {props.where !== '' && (
          <Text numberOfLines={1} style={styles.where}>
            {props.where}
          </Text>
        )}

        {props.picked && <Text style={styles.tick}>{props.icon('fas fa-check')}</Text>}
      </Pressable>
    </View>
  );
}

export function SearchOverlay(props: SearchOverlayProps): React.ReactElement {
  const tokens = useTokens();
  const { labels, kinds, picking } = props;
  const viewport = useWindowDimensions();

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  // The palette's selection: the commands, then the results a host can open
  // by pressing. A picker open means neither is drawn.
  const commands = picking === null ? props.commands ?? [] : [];
  const walked = picking === null && props.onOpenRow !== undefined && (props.state === 'results' || props.state === 'capped')
    ? props.results : [];
  const [active, setActive] = React.useState(0);
  const walkKey = commands.map((one) => one.id).join('|');
  React.useEffect(() => setActive(0), [walkKey, props.results]);
  const selectedAt = Math.min(active, commands.length + walked.length - 1);

  const activate = (at: number): boolean => {
    if (at < 0) return false;
    if (at < commands.length) props.onCommand?.(commands[at] as PaletteRow);
    else props.onOpenRow?.(walked[at - commands.length] as SearchResultRow);
    return true;
  };

  const styles = StyleSheet.create({
    // `.tasks-search-head`.
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9.6,
      paddingBlock: 13.6,
      paddingInline: 16,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    // ⚠️ 14.4, NOT 24, AND THE WHOLE HEAD'S HEIGHT RIDES ON IT. Both glyphs
    // here were `<i class="fas …">` in the Blade, which carried no
    // `line-height` of its own and so drew at `normal` — 0.9 of the font size
    // for this icon font, 14.4px at 16. Giving an ICON the body's 1.5 instead
    // makes the close button the tallest thing in the row (6.4 padding + 24)
    // and pushes the head from 49px to 58px — on every state of the overlay,
    // measured against the Blade in all eighteen. The rule the rest of this
    // file follows is "pin lineHeight or RNW draws it short"; an icon is the
    // one place where pinning it to body text draws it TALL instead.
    headGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 14.4,
      color: tokens.faint,
    },
    // `.tasks-search-head .tasks-search-input` — no border, no background, no
    // focus ring: the whole head IS the field, and a rectangle drawn round the
    // words inside a box that is already a search box says it twice.
    term: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      borderWidth: 0,
      backgroundColor: 'transparent',
      padding: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      // 20.8 = `normal`, which is what `.tasks-search-input` drew at: the
      // Blade set a `font-size` on this field and no `line-height`. This is
      // the tallest thing in the head, so it alone decides the 49px.
      lineHeight: 20.8,
      color: tokens.ink,
      outlineStyle: 'none',
    },
    close: {
      flexGrow: 0,
      flexShrink: 0,
      paddingBlock: 3.2,
      paddingInline: 4.8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // `.tasks-search-pills` — it scrolls sideways rather than wrapping: five
    // pills wrap onto a second line somewhere around 380px, and a modal whose
    // head grows a line the moment you turn a phone is a result list that
    // moves under the reader's thumb. It sits OUTSIDE the body, so a filter
    // never scrolls away with the list it filters.
    pills: {
      flexGrow: 0,
      flexShrink: 0,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    pillsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingBlock: 8,
      paddingInline: 10.4,
    },
    // `.tasks-search-pill-split` — the three toggles and the two pickers
    // narrow different things and behave differently, and a row of five
    // identical pills says otherwise.
    split: {
      flexGrow: 0,
      flexShrink: 0,
      width: 1,
      alignSelf: 'stretch',
      marginInline: 3.2,
      backgroundColor: tokens.line,
    },
    // The palette's own rows, drawn as the results' rows are.
    paletteHead: { paddingBlock: 4, paddingInline: 9.6 },
    paletteHeadText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      fontWeight: 700,
      letterSpacing: 0.317,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    paletteRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 9.6,
      paddingBlock: 8,
      paddingInline: 9.6,
      borderRadius: 9,
    },
    paletteRowOn: { backgroundColor: tokens['accent-tint'] },
    paletteGlyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 24,
      color: tokens.faint,
    },
    paletteLabel: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 24,
      fontWeight: 600,
      color: tokens.ink,
    },
    paletteHint: {
      flexShrink: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      color: tokens.faint,
    },
    // `.tasks-search-body`.
    body: {
      maxHeight: Math.min(viewport.height * BODY_SHARE, BODY_CEILING),
      padding: 8,
    },
    // `.tasks-search-hint`.
    hint: {
      paddingBlock: 14.4,
      paddingInline: 9.6,
    },
    hintText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.faint,
    },
    // `.tasks-search-bin` — it reads as a link and not as a button: what it
    // does is go somewhere and ask the same question again, and a filled
    // control there would compete with the sentence above it for the
    // attention of somebody who has just been told no.
    bin: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      marginTop: 7.2,
      alignSelf: 'flex-start',
    },
    binText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens['accent-deep'],
    },
    // `.tasks-search-pick-head` / `.tasks-search-pick-back`.
    pickHead: { paddingTop: 1.6, paddingInline: 3.2, paddingBottom: 6.4 },
    pickBack: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      alignSelf: 'flex-start',
      paddingBlock: 4,
      paddingInline: 6.4,
    },
    pickBackText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.muted,
    },
    // `.tasks-search-pick-filter` — its own field, and not the one above: the
    // box at the top is the search, and borrowing it to narrow a list of names
    // would make one field mean two things depending on invisible state.
    pickFilter: {
      width: '100%',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 9,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      // `normal`, as `.tasks-search-pick-filter` drew it.
      lineHeight: 15,
      paddingBlock: 5.6,
      paddingInline: 9.6,
      marginBottom: 5.6,
    },
    // `.tasks-search-foot`.
    foot: {
      flexGrow: 0,
      flexShrink: 0,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      paddingBlock: 9.6,
      paddingInline: 16,
    },
    footLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      alignSelf: 'flex-start',
    },
    footGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    // ⚠️ THE HINT IS INSIDE THE LINK AND IS NOT BOLD. The name is what the
    // reader presses and the hint is what it will get them — one weight for
    // both would be a sentence in the foot, and a hint outside the link would
    // be a line they have to read before finding the thing it is about.
    footName: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.muted,
    },
    footHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 400,
      color: tokens.faint,
    },
  });

  /**
   * Whether anything but the term is currently keeping rows off the list.
   *
   * ⚠️ THE TERM IS NOT ONE OF THEM, exactly as `SpaceFilters::isActive()` does
   * not count the search. This answers "did the READER narrow this", which is
   * the question the empty state has to get right: "nothing matches a" over a
   * box narrowed to Files on one space is a claim about the term that may be
   * flatly untrue, and it sends somebody to the bin looking for a task that is
   * on a board they have just excluded.
   */
  const narrowed = kinds.length !== 3 || props.assignee !== null || props.space !== null;

  /** A person narrows a search to tasks, so the other two toggles are out. */
  const personHeld = props.assignee !== null;

  /**
   * What to write on a pick pill for the value it is holding.
   *
   * ⚠️ IT FALLS BACK TO THE VALUE ITSELF. The facets are fetched lazily, so a
   * pill holding an id read back before the list arrived must not say
   * "undefined".
   *
   * ⚠️ AND IT NAMES THE WORKSPACE, where there is one to name. The pill is the
   * whole of what a narrowed search shows about its own narrowing, and
   * "Marketing" on it is ambiguous for exactly the reader the workspace was
   * added for.
   */
  const labelFor = (facet: SearchFacet, value: string | null): string => {
    const anyWord = facet === 'assignee' ? labels.anyAssignee : labels.anySpace;

    if (value === null) return anyWord;

    if (facet === 'assignee') {
      if (value === 'me') return labels.searchPickMe;
      if (value === 'none') return labels.searchPickUnassigned;
    }

    const among = facet === 'assignee' ? props.people : props.spaces;
    const hit = among.find((one) => String(one.id) === String(value));

    if (hit === undefined) return value;

    return hit.workspace ? `${hit.name} · ${hit.workspace}` : hit.name;
  };

  const kindPill = (kind: 'task' | 'note' | 'file', word: string): React.ReactElement => {
    const on = kinds.indexOf(kind) !== -1;
    // ⚠️ THEY KEEP THE STATE THEY HAD. A pill that switched itself off would
    // be the reader's setting silently rewritten by an unrelated control —
    // clearing the person has to give them back exactly the box they had.
    const dead = personHeld && kind !== 'task';
    const found = props.counts === null ? null : props.counts[kind];
    // ⚠️ A PILL THAT DID NOT RUN STATES NOTHING, and there are two ways for
    // that to be true: the reader turned it off, or a person filter stood it
    // down. Either way its "0" is not a result — it is the absence of a
    // question — and beside a control that is visibly not holding, it reads
    // as "no notes match".
    const count = !on || dead || typeof found !== 'number' ? null : String(found);

    const pill = StyleSheet.create({
      root: {
        flexGrow: 0,
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4.8,
        paddingBlock: 3.2,
        paddingInline: 9.6,
        borderRadius: 999,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: on ? 'transparent' : tokens.line,
        backgroundColor: on ? tokens['accent-tint'] : tokens['surface-2'],
      },
      // ⚠️ DIMMED, NOT HIDDEN. A control that vanishes when a person is picked
      // is a control the reader cannot learn; the `title` says why it is out.
      dead: { opacity: 0.45 },
      word: {
        fontFamily: tokens['font-sans'],
        fontSize: 11.84,
        lineHeight: 20.128,
        fontWeight: 700,
        color: on ? tokens['accent-deep'] : tokens.muted,
      },
      // Its own weight, because the label is the thing being pressed and the
      // number is what it found.
      count: {
        fontFamily: tokens['font-sans'],
        fontSize: 11.84,
        lineHeight: 20.128,
        fontWeight: 800,
        opacity: 0.75,
        color: on ? tokens['accent-deep'] : tokens.muted,
      },
    });

    return (
      <Pressable
        key={kind}
        role="button"
        aria-pressed={on}
        disabled={dead}
        title={dead ? labels.searchKindOffPerson : undefined}
        onPress={() => props.onToggleKind(kind)}
        style={[pill.root, dead && pill.dead]}
        testID={id(`kind-${kind}`)}
      >
        <Text style={pill.word}>{word}</Text>
        {count !== null && (
          <Text style={pill.count} testID={id(`count-${kind}`)}>
            {count}
          </Text>
        )}
      </Pressable>
    );
  };

  const facetPill = (facet: SearchFacet): React.ReactElement => {
    const held = facet === 'assignee' ? props.assignee : props.space;
    const on = held !== null;

    const pill = StyleSheet.create({
      root: {
        flexGrow: 0,
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4.8,
        maxWidth: 176,
        paddingBlock: 3.2,
        paddingInline: 9.6,
        borderRadius: 999,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: on ? 'transparent' : tokens.line,
        backgroundColor: on ? tokens['accent-tint'] : tokens['surface-2'],
      },
      word: {
        flexShrink: 1,
        minWidth: 0,
        fontFamily: tokens['font-sans'],
        fontSize: 11.84,
        lineHeight: 20.128,
        fontWeight: 700,
        color: on ? tokens['accent-deep'] : tokens.muted,
      },
      glyph: {
        fontFamily: tokens['font-sans'],
        fontSize: 11.84,
        lineHeight: 20.128,
        color: on ? tokens['accent-deep'] : tokens.muted,
      },
      chevron: {
        fontFamily: tokens['font-sans'],
        fontSize: 9.6,
        lineHeight: 20.128,
        opacity: 0.7,
        color: on ? tokens['accent-deep'] : tokens.muted,
      },
    });

    return (
      <Pressable
        key={facet}
        role="button"
        aria-haspopup="true"
        accessibilityState={{ expanded: picking === facet }}
        onPress={() => props.onPickerToggle(facet)}
        style={pill.root}
        testID={id(`facet-${facet}`)}
      >
        <Text style={pill.glyph}>
          {props.icon(facet === 'assignee' ? 'fas fa-user' : 'fas fa-layer-group')}
        </Text>
        <Text numberOfLines={1} style={pill.word} testID={id(`facet-${facet}-name`)}>
          {labelFor(facet, held)}
        </Text>
        <Text style={pill.chevron}>{props.icon('fas fa-chevron-down')}</Text>
      </Pressable>
    );
  };

  /**
   * The open picker, drawn over the answer.
   *
   * ⚠️ THE "ANY" ROW IS NEVER FILTERED OUT. It is the way back to an
   * unnarrowed search, and a reader who has typed three letters that match
   * nobody would otherwise be left in a picker with no way out but Escape.
   *
   * ⚠️ THE WORKSPACE IS MATCHED TOO. Three boards called "My tasks" cannot be
   * narrowed by typing their name, and the thing the reader knows about the
   * one they want is which workspace it is in — so that is what the field has
   * to accept.
   *
   * ⚠️ AND THE EMPTY NOTE IS ABOUT THE SERVER'S LIST, NOT ABOUT THE PICKER. A
   * list emptied by the reader's own typing explains itself; the assignee
   * picker always draws Anyone, Me and Nobody, so the sentence has to be about
   * COLLEAGUES — "nobody to choose from" over three rows a reader can press
   * said the opposite of what it meant.
   */
  const picker = (facet: SearchFacet): React.ReactElement => {
    const among = facet === 'assignee' ? props.people : props.spaces;
    const held = facet === 'assignee' ? props.assignee : props.space;
    const needle = props.pickTerm.trim().toLowerCase();
    const matches = (label: string, where: string): boolean =>
      needle === ''
      || label.toLowerCase().indexOf(needle) !== -1
      || where.toLowerCase().indexOf(needle) !== -1;

    // ⚠️ TWO VALUES THAT ARE NOT PEOPLE, and they are `SpaceFilters`' own:
    // `me` resolves against whoever opened the box, so a link carrying it
    // shows the READER's work rather than the sender's, and `none` is the work
    // nobody has picked up. Neither is in the list the server sent, and both
    // are what somebody comes here for.
    const fixed = facet === 'assignee'
      ? [
        { value: 'me', label: labels.searchPickMe },
        { value: 'none', label: labels.searchPickUnassigned },
      ]
      : [];

    return (
      <View testID={id('picker')}>
        <View style={styles.pickHead}>
          <Pressable
            role="button"
            onPress={props.onPickerClose}
            style={styles.pickBack}
            testID={id('pick-back')}
          >
            <Text style={styles.pickBackText}>{props.icon('fas fa-arrow-left')}</Text>
            <Text style={styles.pickBackText} testID={id('pick-title')}>
              {facet === 'assignee' ? labels.assignee : labels.space}
            </Text>
          </Pressable>
        </View>

        <FieldInput
          // ⚠️ REMOUNTED WHEN THE FACET CHANGES, because the field is
          // UNCONTROLLED. Pressing Assignee and then Space without closing
          // leaves the same node in the same slot, and React does not rewrite
          // an uncontrolled box from a changed `defaultValue` — so the letters
          // typed to narrow a list of people would still be sitting in the
          // field narrowing a list of boards, against a `pickTerm` the store
          // has already cleared. `searchModal.ts` wrote `pickFilter.value = ''`
          // in `openPicker()` for exactly this.
          key={facet}
          style={styles.pickFilter}
          accessibilityLabel={labels.searchPickFilter}
          placeholder={labels.searchPickFilter}
          placeholderTextColor={tokens.faint}
          defaultValue={props.pickTerm}
          autoComplete="off"
          spellCheck={false}
          // No debounce: this narrows a list already in the browser, so there
          // is nothing to wait for.
          onChangeText={props.onPickTermChange}
          testID={id('pick-filter')}
        />

        <View role="list" testID={id('pick-list')}>
          <PickOption
            label={facet === 'assignee' ? labels.anyAssignee : labels.anySpace}
            where=""
            person={null}
            picked={held === null}
            icon={props.icon}
            onPress={() => props.onPick(null)}
            testID={id('pick-any')}
          />

          {fixed.filter((one) => matches(one.label, '')).map((one) => (
            <PickOption
              key={one.value}
              label={one.label}
              where=""
              person={null}
              picked={String(held) === one.value}
              icon={props.icon}
              onPress={() => props.onPick(one.value)}
              testID={id(`pick-${one.value}`)}
            />
          ))}

          {among
            .filter((one) => matches(String(one.name || ''), one.workspace ? String(one.workspace) : ''))
            .map((one) => (
              <PickOption
                key={one.id}
                label={String(one.name || '')}
                where={one.workspace ? String(one.workspace) : ''}
                person={facet === 'assignee' ? one : null}
                picked={String(held) === String(one.id)}
                icon={props.icon}
                onPress={() => props.onPick(String(one.id))}
                testID={id(`pick-${one.id}`)}
              />
            ))}
        </View>

        {among.length === 0 && (
          <View style={styles.hint} testID={id('pick-empty')}>
            <Text style={styles.hintText}>
              {facet === 'assignee' ? labels.searchPickNoPeople : labels.searchPickNoSpaces}
            </Text>
          </View>
        )}
      </View>
    );
  };

  /**
   * The answer half — one box, so the picker above has one thing to hide.
   *
   * ⚠️ THE EMPTY HINT IS TWO THINGS, and the sentence is only the first of
   * them. A task that matched nothing here is either gone for good or in the
   * bin, and that is the one place left to look — so the way there is part of
   * the answer rather than something the reader has to think of.
   *
   * ⚠️ AND THE BIN IS OFFERED ONLY WHERE TASKS WERE ASKED FOR. It holds
   * deleted TASKS and nothing else, so under a notes-or-files-only search it
   * answers a question the reader did not ask and cannot contain the thing
   * they were looking for.
   */
  const palette = (): React.ReactElement => (
    <View role="listbox" testID={id('palette')}>
      {(['go', 'do'] as const).map((group) => {
        const rows = commands.filter((one) => one.group === group);

        if (rows.length === 0) return null;

        return (
          <View key={group} role="group" testID={id(`palette-${group}`)}>
            <View style={styles.paletteHead}>
              <Text style={styles.paletteHeadText}>{group === 'go' ? labels.paletteGoTo : labels.paletteDo}</Text>
            </View>

            {rows.map((one) => {
              const on = commands.indexOf(one) === selectedAt;

              return (
                <Pressable
                  key={one.id}
                  role="option"
                  accessibilityState={{ selected: on }}
                  onPress={() => props.onCommand?.(one)}
                  style={[styles.paletteRow, on && styles.paletteRowOn]}
                  testID={id(`palette-${one.id}`)}
                >
                  <Text style={styles.paletteGlyph}>
                    {props.icon(one.action === undefined ? 'fas fa-layer-group' : PALETTE_GLYPH[one.action])}
                  </Text>
                  <Text numberOfLines={1} style={styles.paletteLabel}>{one.label}</Text>
                  {one.hint !== undefined && one.hint !== '' && <Text style={styles.paletteHint}>{one.hint}</Text>}
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </View>
  );

  const answer = (): React.ReactElement => {
    if (props.state === 'idle') {
      return (
        <View style={styles.hint} testID={id('hint-idle')}>
          <Text style={styles.hintText}>{labels.searchPrompt}</Text>
        </View>
      );
    }

    if (props.state === 'empty') {
      const template = narrowed ? labels.noResultsNarrowed : labels.noResults;

      return (
        <View style={styles.hint} testID={id('hint-empty')}>
          <Text style={styles.hintText} testID={id('hint-said')}>
            {template.replace(':term', props.answeredTerm)}
          </Text>

          {kinds.indexOf('task') !== -1 && props.binHref !== null && (
            <Pressable href={props.binHref} style={styles.bin} testID={id('bin')}>
              <Text style={styles.binText}>{props.icon('fas fa-trash-can')}</Text>
              <Text style={styles.binText}>{labels.noResultsTrash}</Text>
            </Pressable>
          )}
        </View>
      );
    }

    return (
      <View>
        <View role="list" testID={id('results')}>
          {props.results.map((row) => {
            const kind = KNOWN_KINDS.indexOf(row.kind) === -1 ? 'task' : row.kind;
            const at = walked.indexOf(row);

            return (
              <ResultRow
                key={row.key ?? `${kind}:${row.id}`}
                row={row}
                kind={kind}
                // The badge. Only the two that are NOT tasks carry one: a
                // search box in a task manager answers with tasks unless it
                // says otherwise, and a chip on every row would be a column of
                // the word "Task".
                badge={props.resultKindLabels[kind] ?? null}
                menuLabel={props.rowMenuLabels[kind] ?? null}
                icon={props.icon}
                onRowMenu={props.onRowMenu}
                onOpenRow={props.onOpenRow}
                selected={at !== -1 && commands.length + at === selectedAt}
                testID={id(`row-${row.id}`)}
              />
            );
          })}
        </View>

        {props.state === 'capped' && (
          <View style={styles.hint} testID={id('hint-capped')}>
            <Text style={styles.hintText}>
              {labels.resultsCapped.replace(':limit', String(props.limit ?? ''))}
            </Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <View testID={props.testID}>
      <View style={styles.head} testID={id('head')}>
        <Text style={styles.headGlyph}>{props.icon('fas fa-magnifying-glass')}</Text>

        <TextInput
          style={styles.term}
          accessibilityLabel={labels.search}
          placeholder={labels.searchPlaceholder}
          placeholderTextColor={tokens.faint}
          defaultValue={props.term}
          // ⚠️ THE SAME BOUND THE PAGE'S FIELD CARRIES. `SpaceFilters` caps the
          // term at `MAX_SEARCH` server-side either way; without this the box
          // accepts a paste it will silently truncate, and the reader is shown
          // results for words they can still see in the field.
          maxLength={props.maxLength}
          inputMode="search"
          autoComplete="off"
          spellCheck={false}
          onChangeText={props.onTermChange}
          // Return goes to the full page, which is the one place a result set
          // can be filtered further.
          onSubmitEditing={() => {
            if (commands.length === 0 || !activate(selectedAt)) props.onSubmit();
          }}
          onKeyDown={(event) => {
            const total = commands.length + walked.length;

            if (total === 0 || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;

            event.preventDefault();
            setActive((was) => (Math.min(was, total - 1) + (event.key === 'ArrowDown' ? 1 : total - 1)) % total);
          }}
          testID={id('term')}
        />

        <Pressable
          role="button"
          accessibilityLabel={labels.close}
          onPress={props.onClose}
          style={styles.close}
          testID={id('close')}
        >
          <Text style={styles.headGlyph}>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        role="group"
        accessibilityLabel={labels.searchFilters}
        style={styles.pills}
        contentContainerStyle={styles.pillsRow}
        testID={id('pills')}
      >
        {kindPill('task', labels.searchKindTasks)}
        {kindPill('note', labels.searchKindNotes)}
        {kindPill('file', labels.searchKindFiles)}

        <View aria-hidden style={styles.split} />

        {facetPill('assignee')}
        {facetPill('space')}
      </ScrollView>

      <ScrollView style={styles.body} testID={id('body')}>
        {picking === null && commands.length > 0 && palette()}
        {picking === null ? answer() : picker(picking)}
      </ScrollView>

      <View style={styles.foot} testID={id('foot')}>
        <Pressable
          // Same pairing as the result row above: presses instead of linking
          // on a host with no advanced-search page to navigate to.
          {...(props.onAdvanced === undefined ? { href: props.advancedHref } : { onPress: props.onAdvanced })}
          style={styles.footLink}
          testID={id('advanced')}
        >
          <Text style={styles.footGlyph}>{props.icon('fas fa-sliders')}</Text>
          <Text style={styles.footName}>{labels.searchAdvanced}</Text>
          {viewport.width > FOOT_HINT_FLOOR && (
            <Text style={styles.footHint} testID={id('advanced-hint')}>
              {`· ${labels.searchAdvancedHint}`}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}
