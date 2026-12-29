/**
 * What one rich-editor box is, and the words it is drawn with — the two
 * halves of `resources/views/app/partials/rich-editor.blade.php`'s own
 * argument list, as types.
 *
 * ⚠️ TYPES ONLY, AND THAT IS WHY THEY ARE ALLOWED TO BE TIER A. The chrome
 * itself is `resources/js/web/rich/chrome.ts` and is Tier B to its bones —
 * `contenteditable`, five of the elements `TierAStaysPortableTest` bans, and
 * seven absolutely-positioned popovers. What IS portable is the description
 * of a box: which affordances it offers, and what each of them is called. A
 * native editor would be told the same things.
 *
 * ⚠️ AND IT IS HERE BECAUSE `NotePane.tsx` HAS TO NAME THE PROP. The notes
 * pane is Tier A and draws the editor as a hole its container fills, but the
 * pane still carries `pane.editor` through its own props, so it needs the
 * shape. A Tier A file may not import from `/web/`, so the shape cannot live
 * beside the builder — it lives here and the builder imports it.
 *
 * ⚠️ NO LABEL IS EVER `t()`d. All forty words below are RESOLVED BY THE
 * SERVER and arrive as props. Every one of them is a ROOT-group key in
 * `lang/{locale}/app.php` (`md_*`, `:1292-1365`), and `PijuT` only ever sees
 * the `js` group — so asking the browser's translator for one of these
 * renders the KEY on screen, in every locale. `insertLabel` is worse than
 * cosmetic: the `/` menu matches the typed query against it, so a raw key
 * there breaks FILTERING and not only the word. This is also the house rule
 * — a screen whose sentences cannot change before the server speaks again
 * gets them from its controller.
 */

/**
 * The forty words the chrome is drawn with, resolved server-side by
 * `App\Services\RichEditorChrome::labels()`.
 *
 * ⚠️ ONE BUNDLE PER RESPONSE, NOT ONE PER BOX. A task detail draws THREE
 * editors — the description, the comment composer and the comment editor —
 * and all three say the same forty words. They ride once, beside the task,
 * and each box is handed the same object.
 */
export interface RichEditorLabels {
  /** `app.md_bold` */
  bold: string;
  /** `app.md_italic` */
  italic: string;
  /** `app.md_underline` */
  underline: string;
  /** `app.md_highlight` */
  highlight: string;
  /** `app.md_strike` */
  strike: string;
  /** `app.md_list` */
  list: string;
  /** `app.md_numbered_list` */
  numberedList: string;
  /** `app.md_checklist` */
  checklist: string;
  /** `app.md_quote` */
  quote: string;
  /** `app.md_code` */
  code: string;
  /** `app.md_code_block` */
  codeBlock: string;
  /** `app.md_link` — the format button, and the accessible name of both link panels. */
  link: string;
  /** `app.md_format` — the bubble's own name, the `A` button's, and the popover's. */
  format: string;
  /** `app.md_subtask` */
  subtask: string;
  /** `app.md_insert` — the `+` buttons, the `/` menu's name and its heading. */
  insert: string;
  /** `app.md_move_block` */
  moveBlock: string;
  /**
   * `app.md_wiki_write` — the word in the `[[` picker's one row that is not a
   * result, "Write “Cash-up”". It travels as `data-rich-wiki-label` because
   * `web/rich/editor.ts` owns the caret and the menu but never a sentence.
   */
  wikiWrite: string;
  /** `app.md_paragraph` */
  paragraph: string;
  /** `app.md_heading_1` */
  heading1: string;
  /** `app.md_heading_2` */
  heading2: string;
  /** `app.md_heading_3` */
  heading3: string;
  /** `app.md_table` */
  table: string;
  /** `app.md_table_row_menu` */
  tableRowMenu: string;
  /** `app.md_table_col_menu` */
  tableColMenu: string;
  /** `app.md_table_row_above` */
  tableRowAbove: string;
  /** `app.md_table_row_below` */
  tableRowBelow: string;
  /** `app.md_table_col_left` */
  tableColLeft: string;
  /** `app.md_table_col_right` */
  tableColRight: string;
  /** `app.md_table_row_up` */
  tableRowUp: string;
  /** `app.md_table_row_down` */
  tableRowDown: string;
  /** `app.md_table_col_move_left` */
  tableColMoveLeft: string;
  /** `app.md_table_col_move_right` */
  tableColMoveRight: string;
  /** `app.md_table_row_delete` */
  tableRowDelete: string;
  /** `app.md_table_col_delete` */
  tableColDelete: string;
  /** `app.md_table_delete` */
  tableDelete: string;
  /** `app.md_divider` */
  divider: string;
  /** `app.md_emoji` */
  emoji: string;
  /** `app.md_image` */
  image: string;
  /** `app.md_mention` */
  mention: string;
  /** `app.md_embed_link` — the `/` menu's own word for a link, which is not the format button's. */
  embedLink: string;
  /** `app.md_link_task` */
  linkTask: string;
  /** `app.md_link_note` */
  linkNote: string;
  /** `app.md_no_matches` */
  noMatches: string;
  /** `app.md_link_text` — the first field's label AND its placeholder. */
  linkText: string;
  /** `app.md_link_url` — the second field's label AND its placeholder. */
  linkUrl: string;
  /** `app.md_unlink` — the panel's Remove, and the popover's row. */
  unlink: string;
  /** `app.md_link_apply` */
  linkApply: string;
  /** `app.md_link_edit` */
  linkEdit: string;
  /** `app.md_link_open` */
  linkOpen: string;
  /** `app.md_undo` */
  undo: string;
  /** `app.md_redo` */
  redo: string;
  /** `app.md_attach` */
  attach: string;
  /**
   * `app.note_postit` — the ONE key of the forty that exists in both groups
   * (root `:860` and `js` `:4627`). The two copies agree in all three locales
   * today and nothing keeps them in step, so this takes the prop like the
   * other thirty-nine rather than trusting the pair.
   */
  notePostIt: string;
  /** `app.md_live_offline` — the prose editor's state line, a room it lost (collaborative-editing plan §7). */
  liveOffline: string;
  /** `app.md_live_too_large` */
  liveTooLarge: string;
  /** `app.md_live_reload` — a schema the server refused. */
  liveReload: string;
  /** `app.md_live_off` — the collab switch drained the room. */
  liveOff: string;
}

/**
 * One box's own arguments — `rich-editor.blade.php`'s parameter list minus
 * the words, which are {@link RichEditorLabels}.
 *
 * Every field keeps the partial's own name, so a reader holding the Blade
 * open beside the builder is reading one vocabulary.
 */
export interface RichEditorSpec {
  /**
   * The wrapper's `id`, and what `TasksRichEditor.fill()` takes.
   *
   * ⚠️ REQUIRED. Every entry point into the editor resolves the box by it.
   */
  box: string;
  /**
   * The id of the hidden field carrying the Markdown — `data-rich-value`.
   *
   * ⚠️ THE CHROME NAMES THE FIELD AND DOES NOT DRAW IT, exactly as the
   * partial does not. Each host draws its own, and with no field the box
   * paints, the toolbar works, Bold bolds, and nothing is ever saved.
   */
  value: string;
  /** Shown while the box is empty. Read by CSS alone, through `data-placeholder`. */
  placeholder: string;
  /** The contenteditable's accessible name. */
  label: string;
  /**
   * Hold the box open at this many rows of text, with the toolbar's own row
   * reserved above them. Omit (or `0`) and the box is as tall as its
   * contents.
   */
  rows?: number;
  /** The comment-sized bar: five controls, with the formats behind the `A`. */
  compact?: boolean;
  /**
   * The note-sized chrome: no bar at all. The formats arrive on a selection,
   * the blocks stay behind `+` and `/`. Mutually exclusive with `compact`.
   */
  bubble?: boolean;
  /**
   * The margin's `+` and drag handle. Defaults to `true`, and is IGNORED
   * without `bubble` — set it `false` for paper too narrow to spend 3rem on a
   * margin, which is the post-it.
   */
  gutter?: boolean;
  /** Offer the `@` picker. Comments and notes only. */
  mentions?: boolean;
  /** Offer tasks and notes inside the `/` menu. */
  taskLinks?: boolean;
  /**
   * Offer Image in the `/` menu and, on a compact bar, the paperclip.
   * `'inline'` (a note): no files block — every file goes into the prose, an
   * image inline and anything else as a link, with "Attach a file" in the `/` menu.
   */
  uploads?: boolean | 'inline';
  /** Offer the sub-task button, which turns a selection into a piece of work. */
  subtasks?: boolean;
  /**
   * The renderer's HTML for what the box starts with, written into the
   * contenteditable.
   *
   * ⚠️ THE NAME IS THE PARTIAL'S, AND SO IS THE RULE: the ONLY string that
   * may be passed is `TaskMarkdown`'s output, which is produced with
   * `html_input: strip` and `allow_unsafe_links: false`. Never anything a
   * reader typed.
   *
   * ⚠️ AND IT HAS ITS FIRST CALLER SINCE THE POST-IT PORT, WHICH IS WHEN THE
   * RULE ABOVE STOPPED BEING THEORETICAL. `web/notePostIt/chrome.ts:536` passes
   * `spec.noteHtml`, which travels down `/notes/{id}/card` from
   * `NoteController::card()` and is `TaskMarkdown::render()`'s output — the one
   * string this field may carry. `web/rich/chrome.ts:822` writes it straight
   * into the contenteditable with `innerHTML`, so it is still the only
   * unescaped string in this whole spec and the warning above is now
   * load-bearing rather than a note about a field nothing used.
   *
   * The other three hosts seed through `fill()` instead, which is why every one
   * of them ships an empty box; the post-it cannot, because it is the page that
   * IS the note and a reader is owed the prose the moment the panel opens.
   */
  richHtml?: string;
}

/**
 * One `App\Services\RichEditorChrome::spec()` kind — every `RichEditorSpec`
 * field except `box` and `value`, which are per-instance and never travel in
 * `packages/ui/generated/rich-editor.ts` (see that file's own docblock).
 */
export type RichEditorSpecKind = Omit<RichEditorSpec, 'box' | 'value'>;

/**
 * `packages/ui/generated/rich-editor.ts`'s bundle, one per locale — the
 * whole `App\Services\RichEditorChrome` surface a native host needs to build
 * a box with no server to ask: the forty words, a `spec()` per kind, and the
 * five words `spec()` and `labels()` do not carry — `mentionUnknown` and the
 * `/` menu's two group names are ROOT-level `lang/{locale}/app.php` keys
 * (read by full path, never `PijuT`, which only reaches the `js` group);
 * `subtaskNeedsSelection` and `saveFailed` are the two `js`-group words this
 * file's own docblock names.
 */
export interface RichEditorChromeBundle {
  labels: RichEditorLabels;
  specs: {
    description: RichEditorSpecKind;
    comment: RichEditorSpecKind;
    commentEdit: RichEditorSpecKind;
    note: RichEditorSpecKind;
  };
  /** `app.mention_unknown` — an `<@id>` mention nobody can resolve. */
  mentionUnknown: string;
  /** `app.md_live_update` — a schema the server refused, said for a phone: it needs the app update, not a reload. */
  liveUpdate: string;
  /** `app.note_link_tasks` / `app.note_link_notes` — the `/` picker's two group names. */
  linkGroups: { tasks: string; notes: string };
  /** `app.js.md_subtask_needs_selection` */
  subtaskNeedsSelection: string;
  /** `app.js.save_failed` */
  saveFailed: string;
  /** `app.js.md_page_*` — the phone's full-page description editor. */
  page: { cancel: string; save: string; discardTitle: string; discard: string; keepEditing: string; hideKeyboard: string; shared: string };
  /**
   * The drawer's comment composer: `app.js.md_comment_placeholder`, `md_notified_*` (`:a`, `:b`, `:c`, `:count`),
   * Send (`post_comment`), the photo/file buttons, a chip's remove (`ai_extract_remove_file`, `:name`) and the file cap (`:count`).
   */
  composer: {
    placeholder: string; notifiedOne: string; notifiedTwo: string; notifiedThree: string; notifiedMany: string;
    send: string; photo: string; file: string; removeFile: string; filesMax: string;
  };
}
