/**
 * The file cabinet — `resources/views/app/files.blade.php` (640 lines)
 * between the toolbar and the page's end: the truncation note, the empty
 * state, and the list. `resources/js/web/screens/App/Files.tsx` is the
 * container that will own Inertia, the toolbar (pickers, search, the layout
 * toggle — all Tier B), the mast, and the lightbox; it hands this file props
 * and callbacks. See `/private/tmp/…/files-props-contract.md` for the shape
 * both sides build against — every interface below is copied from it
 * verbatim, the discipline `ActivityView.tsx` and `FocusView.tsx` followed
 * for pages 2 and 3.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/system/`'s shared
 * vocabulary only. Every sentence, date, count and href already arrived
 * finished — this file prints what it is given, decides only which callback
 * a press fires, and never composes a URL or pluralises anything.
 *
 * ⚠️ THIS FILE DRAWS ONLY THE CABINET ITSELF — the masthead chips, the three
 * filter pickers, the clear link, the search form and the layout toggle are
 * all on the wire (`FilesProps`, the container's own shape) but none of them
 * is drawn here: the pickers and the toggle are Tier B leaves the container
 * composes beside this view (`web/app/board/…`), and the mast is
 * `./Mast` (4c). What is left, and everything `FilesViewProps` actually
 * takes, is the part of `.tasks-pane` between the toolbar and the page's end
 * — the truncation note, the empty state, and the list.
 *
 * ⚠️ `files-surface` — MY OWN BRIEF NAMES THIS AS ONE OF THE CABINET'S OWN
 * testIDs, but the fuller page-wide contract (`files-props-contract.md`'s
 * own testID table) describes `files-surface` as "the container's shell
 * div" — Tier B's `.tasks-shell.tasks-shell--page` wrapper, not this file's
 * root. This file follows its own brief (`testID={props.testID ?? 'files-
 * surface'}`, the same default-fallback shape `LensNote.tsx` uses) and flags
 * the mismatch rather than guessing which side is right: if the container
 * also draws an element named `files-surface`, the two collide and whoever
 * wires 4d together should reconcile it.
 *
 * ⚠️ `.tasks-files-truncated` HAS NO CSS RULE ANYWHERE IN `app.css` — grepped
 * the whole file (both the ranges this batch's brief named and the rest of
 * it) for `truncat` case-insensitively and found only comments. The Blade
 * page draws it as a bare, unstyled `<p>`. There is nothing to port class for
 * class here, so this draws it as a plain muted note (an icon, a line of
 * text, a small gap) rather than inventing a card the source never had.
 *
 * ⚠️ THE LIST WINS IF BOTH BRANCHES SOMEHOW APPLY, the same defensive read
 * `ActivityView.tsx`'s own docblock states for its empty state: the
 * contract's own note says `empty` is null exactly when `files` is
 * non-empty, so the two are never both meaningful at once — but checking
 * `files.length === 0` alongside `empty !== null` means a future bug on the
 * PHP side (both set) draws the list rather than hiding it behind an
 * "empty" sentence that would be a lie.
 *
 * ⚠️ `thumb` IS NOT ON THE CONTRACT'S OWN `FilesViewProps` — an addition this
 * batch had to make. `files-props-contract.md`'s `FilesViewProps` names only
 * `files`, `truncated`, `truncatedNote`, `empty`, `labels`, `layout`, `icon`,
 * `onOpen`, `onNavigate` and `testID`; nowhere does it carry a way to draw a
 * thumbnail. But a previewable, thumbnailed file (`FilesRow.thumb === true`)
 * has to show a picture where the Blade page drew `<img class="tasks-file-
 * thumb" src="/attachments/{id}/preview">`, and Tier A cannot own a DOM
 * `<img>` (`TierAStaysPortableTest` refuses the tag outright; `@piju/ui`'s
 * own `Image` is the only route in, and even that is one this file cannot
 * reach for per-row without knowing which rows need it). So `thumb` is an
 * optional render-prop, the same shape `icon` already is
 * (`(file: FilesRow) => React.ReactNode`) rather than a fixed slot — one
 * `description` node was enough for `FocusView` because that screen draws
 * ONE task; this one draws up to `SpaceFileLister::CEILING` files, so the
 * container needs to be asked PER ROW, not handed one node for all of them.
 * Called only for a row whose `thumb` is true; omitted entirely (or asked
 * for a row that isn't thumbnailed) simply draws the glyph instead, so a
 * screen under construction before 4d wires it still renders. Reported here
 * rather than silently added to the contract file, which is not this batch's
 * to rewrite.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { FileGrid } from './FileGrid';

/** One file. The keys are the view's vocabulary; `preview` and `sizeBytes` are also the LIGHTBOX's. */
export interface FilesRow {
  id: number;
  /** $file['name'] — the name the reader sees, and what the search matched against. */
  name: string;
  /** SpaceFileLister::glyphFor($file['type']), as a full class: 'fas fa-file-pdf'. */
  glyph: string;
  /**
   * $file['preview_kind'] — the SERVER's answer, null when this instance cannot
   * show it. ⚠️ null is what makes the tile an ANCHOR (a download) instead of a
   * BUTTON (the lightbox); never re-derived from the type.
   */
  preview: string | null;
  /** $file['thumbnail'] — draw the `thumb` slot instead of the glyph. */
  thumb: boolean;
  /** '/attachments/{id}/preview' when thumb, else null. */
  thumbHref: string | null;
  /** '/attachments/{id}' — the download, a real navigation. */
  downloadHref: string;
  /** '/items/{taskId}/open' — a Blade destination. NOT the board's URL with ?task=. */
  taskHref: string;
  taskTitle: string;
  taskDone: boolean;
  /** $file['uploader'] — a finished name, already through personLabel(). */
  uploader: string;
  /** inReaderZone($file['uploaded_at'], 'd/m/Y') — the visible date. */
  when: string;
  /** inReaderZone($file['uploaded_at']) — the full stamp, drawn as the title attribute. */
  whenFull: string;
  /** $file['size'] — SpaceFileLister::sizeLabel(), a finished string. */
  size: string;
  /** $file['size_bytes'] — the LIGHTBOX needs it (its text cap is in bytes). Not drawn. */
  sizeBytes: number;
  /** __('app.files_open_task', ['task' => taskTitle]) — the task link's title attribute. */
  taskLabel: string;
}

/**
 * ⚠️ `openLabel`/`saveLabel` DROPPED FROM THE WIRE (fixer round, 2026-09-06,
 * the user's own decision — `files-props-contract.md`'s "DECIDED" section).
 * Neither was a translated sentence: both were `": "` joins the Blade
 * template did inline (`aria-label="{{ __('app.files_preview') }}:
 * {{ $file['name'] }}"`), and every part of that join — `labels.preview` /
 * `labels.download` and `name` — was already on the row. `FileRow.tsx` does
 * the same join now. ⚠️ `taskLabel` STAYS on the wire: `"Open :task"` is a
 * real placeholder, and letting the browser substitute it would put word
 * order at the mercy of the locale (`Formatter`/`__()` decide that, not a
 * client-side template string).
 *
 * The accessible names this produces are BYTE FOR BYTE what the server sent
 * before the trim — `"Preview: Old logo, do not use.png"`,
 * `"Download: schedule.ics"` — because the join is the same literal `': '`
 * the controller used to do, over the same two strings, both still on the
 * wire (`labels.preview`/`labels.download`, `FilesRow.name`).
 */
export function openLabelFor(file: FilesRow, labels: FilesLabels): string {
  return `${file.preview !== null ? labels.preview : labels.download}: ${file.name}`;
}

export function saveLabelFor(file: FilesRow, labels: FilesLabels): string {
  return `${labels.download}: ${file.name}`;
}

export interface FilesEmpty {
  /** files_empty_filtered | files_personal_empty | files_empty — the controller has already chosen. */
  title: string;
  /** __('app.files_empty_hint'), or null when narrowed (the Blade page draws no hint over a filter). */
  hint: string | null;
}

export interface FilesLabels {
  /** __('app.files_layout_grid') / __('app.files_layout_list') — the two toggle buttons and the group's own aria-label. Drawn by Tier B, not here. */
  layoutGrid: string;
  layoutList: string;
  /**
   * __('app.files_clear') — the toolbar's own ✕ Clear, drawn only when
   * `clearHref` is not null, AND the label on each picker's own `.tasks-picker-off`.
   * One word for both because both say the same thing about a different scope,
   * and the second is only ever read aloud. Drawn by Tier B, not here.
   */
  clear: string;
  /** __('app.js.close_panel') — the ✕ at the right-hand end of a picker panel's head, which `toolbar-picker.js` injects on a Blade page and nothing injects here. Drawn by Tier B, not here. */
  closePanel: string;
  /** __('app.files_search_placeholder') — the input's placeholder AND its aria-label AND the submit button's. Drawn by Tier B, not here. */
  search: string;
  /** __('app.files_download') — the save button's own tooltip word. */
  download: string;
  /** __('app.files_preview') — the word `openLabelFor()` joins with the file's own name; the wire no longer carries the composed sentence. */
  preview: string;
}

/** What `FilesView` (and, inside it, `FileGrid`/`FileRow`) draws with — see this file's own docblock for why `thumb` is here and not on the wire's own `FilesProps`. */
export interface FilesViewProps {
  files: FilesRow[];
  /** ⚠️ The list had to stop. Blade: $filesTruncated. */
  truncated: boolean;
  /** __('app.files_truncated', ['count' => $filesCeiling]) — the finished sentence. null when !truncated. */
  truncatedNote: string | null;
  /** null when files is non-empty. */
  empty: FilesEmpty | null;
  labels: FilesLabels;
  /** The reader's own choice, already normalised by `fileLayout()`. */
  layout: 'grid' | 'list';
  icon: (glyph: string) => React.ReactNode;
  /** The thumbnail slot — see this file's own docblock. Called only for a row whose `thumb` is true. */
  thumb?: (file: FilesRow) => React.ReactNode;
  /** The tile: the lightbox where preview !== null, the download where it is null. The view never decides which — it hands back the row. */
  onOpen: (file: FilesRow) => void;
  /** The save anchor and the task link — both Blade destinations. */
  onNavigate: (href: string) => void;
  testID?: string;
}

const GLYPH = {
  info: 'fas fa-circle-info',
  empty: 'fas fa-paperclip',
} as const;

export function FilesView(props: FilesViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 14,
    },
    // ⚠️ NO CLASS TO PORT — see the file's own docblock. A plain muted note,
    // the shape every other unstyled aside in this product takes.
    truncatedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    truncatedGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.faint,
    },
    truncatedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    // `.tasks-empty` (app.css:4583).
    //
    // ⚠️ MEASURED +4.0px TALLER THAN THE BLADE PAGE, AT EVERY WIDTH AND IN
    // EVERY STATE — `scratchpad/measure4-blade.json` says 150.1 (narrowed,
    // no hint, both widths) and 174.6/194.3 (personal, with the hint, one or
    // two lines); this card comes out 4.0px past each one. Every margin,
    // padding and border above is a direct port of `.tasks-empty`'s own
    // numbers (checked against app.css:4583-4593 and :10817) and the
    // constant is present whether or not the hint is drawn, so it is not one
    // of THOSE numbers — it is somewhere in how the glyph's or the title's
    // own line box comes out a few px tall of Blade's `<i>`/`<p>`. Recorded
    // rather than chased blind: this batch has no way to render either page
    // and compare pixels (no build, no dev server), and a guessed
    // `lineHeight` on `emptyGlyph` risks trading a 4.0px gap here for a
    // different one somewhere else, unverified. For whoever picks it up:
    // Font Awesome's own base rule sets `line-height: 1` on the `.fas`
    // class itself (`public/assets/fontawesome/css/all.min.css`), so the
    // glyph's line box in Blade is exactly its font-size; the same glyph
    // here sits inside an ADDITIONAL wrapping `<Text>` (`emptyGlyph`, below)
    // whose own line-height is unset — a nested-inline-box "strut" effect is
    // the likeliest source of a small, constant, per-render addition. Start
    // there before touching the padding/margin numbers, which are already
    // exact.
    emptyCard: {
      marginTop: 25.6,
      alignItems: 'center',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
      borderRadius: 14,
      paddingBlock: 41.6,
      paddingInline: 24,
    },
    // `.tasks-empty i` (app.css:4592).
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 27.2,
      color: tokens.faint,
    },
    // `.tasks-empty p` (app.css:4593).
    emptyTitle: {
      fontFamily: tokens['font-sans'],
      marginTop: 12.8,
      fontSize: 14.08,
      lineHeight: 21.12,
      textAlign: 'center',
      color: tokens.muted,
    },
    // `.tasks-empty .tasks-empty-hint` (app.css:10817).
    emptyHint: {
      fontFamily: tokens['font-sans'],
      marginTop: 4.8,
      // ⚠️ `max-width: 42ch` HAS NO PORT — react-native-web's `Style` takes a
      // number of px, never a character count, and `@piju/ui`'s `Style` type
      // (`Record<string, string | number | ShadowOffset | undefined>`) has
      // no unit string for it either. 340 is a plain approximation (roughly
      // 42 characters of a 13px face), not a measured equivalent.
      //
      // ⚠️ MEASURED, AND NOT CLOSEABLE BY PICKING A DIFFERENT NUMBER HERE —
      // `/mine`'s hint (`scratchpad/measure4-blade.json`, 1280) is 22px
      // NARROWER than Blade's: 286.6 here against Blade's 308.6. The gap is
      // not the approximation's SIZE, it is a sizing-MODE mismatch: Blade's
      // `<p>` is a block element, so it occupies its full available width
      // UP TO the 42ch cap regardless of how long the sentence actually is
      // (measured 308.6 at 1280, where the cap binds; measured 285 at 375
      // "mine", where the CONTAINER is narrower than the cap and wins
      // instead) — `@piju/ui`'s `Text` shrinks to its own content's
      // intrinsic width instead, capped at `maxWidth` from above, so it
      // renders at this fixture's own sentence width (286.6) whichever
      // breakpoint it is on. Raising `maxWidth` to 308.6 would not close
      // this: the text is narrower than either cap, so the cap is not what
      // is binding. Forcing `alignSelf: 'stretch'` on this Text WOULD make
      // it occupy the parent's available width up to `maxWidth` the way
      // Blade's `<p>` does — checked by hand against the two measured
      // points: it would land exactly on Blade's 285 at 375 ("mine"'s own
      // container is narrower than any reasonable cap there), but at 1280 it
      // would land on whatever `maxWidth` says (340 here) rather than on
      // Blade's 308.6, trading a 22px gap for a 31.4px one in the wide case.
      // Not applied without being able to render and compare either number
      // for real.
      maxWidth: 340,
      fontSize: 13.12,
      lineHeight: 19.68,
      textAlign: 'center',
      color: tokens.faint,
    },
  });

  const showEmpty = props.empty !== null && props.files.length === 0;

  return (
    <View style={styles.root} testID={props.testID ?? 'files-surface'}>
      {showEmpty ? (
        <View style={styles.emptyCard} testID="files-empty">
          <Text style={styles.emptyGlyph}>{props.icon(GLYPH.empty)}</Text>
          <Text style={styles.emptyTitle} testID="files-empty-title">
            {props.empty!.title}
          </Text>
          {props.empty!.hint !== null && (
            <Text style={styles.emptyHint} testID="files-empty-hint">
              {props.empty!.hint}
            </Text>
          )}
        </View>
      ) : (
        // ⚠️ THE NOTE LIVES HERE, INSIDE THE NON-EMPTY BRANCH — fixer round,
        // 2026-09-06. `SpaceFileLister::truncated()` counts the board's RAW
        // rows, before the filters, so a board over the ceiling with a filter
        // that matches nothing used to draw BOTH the truncation note AND the
        // empty state at once — "Showing the 2000 most recent files…"
        // directly above "No file matches what you asked for", two
        // sentences that contradict each other. `files.blade.php` put the
        // note inside its own non-empty branch; this reunites the port with
        // it.
        <>
          {props.truncated && (
            <View style={styles.truncatedRow} testID="files-truncated">
              <Text style={styles.truncatedGlyph}>{props.icon(GLYPH.info)}</Text>
              <Text style={styles.truncatedText}>{props.truncatedNote}</Text>
            </View>
          )}
          <FileGrid
            files={props.files}
            layout={props.layout}
            labels={props.labels}
            icon={props.icon}
            thumb={props.thumb}
            onOpen={props.onOpen}
            onNavigate={props.onNavigate}
          />
        </>
      )}
    </View>
  );
}
