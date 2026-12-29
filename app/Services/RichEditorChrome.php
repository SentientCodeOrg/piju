<?php

namespace App\Services;

/**
 * The rich editor's vocabulary — the forty `__()` calls
 * `resources/views/app/partials/rich-editor.blade.php` used to make for
 * itself, now that the chrome is built in the browser by
 * `resources/js/web/rich/chrome.ts`.
 *
 * ⚠️ THEY HAVE TO COME FROM HERE, AND `t()` IS NOT AN OPTION. All forty keys
 * sit at ROOT level in `lang/{locale}/app.php` (`md_*`, `:1292-1365`), while
 * `php artisan lang:js` only ever emits the `js` group (`:4004+`) and
 * `resources/js/web/t.ts` is `typeof PijuT === 'function' ? PijuT(key) : key`
 * with no fallback argument. So asking the browser's translator for one of
 * these renders the KEY — on screen, in a tooltip, in every locale. That is
 * also the house rule: a screen whose sentences cannot change before the
 * server speaks again gets them from its controller as props.
 *
 * ⚠️ AND MOVING THEM INTO THE `js` GROUP WOULD BE WORSE. It would ship forty
 * more strings to every page in the product, including the ones with no
 * editor on them, and leave two copies of each across three locales for
 * nothing. `note_postit` is the one key that already lives in BOTH groups
 * (root `:860`, `js` `:4627`); the two copies agree today and nothing keeps
 * them in step, so it takes the prop like the other thirty-nine.
 *
 * ⚠️ ONE BUNDLE PER RESPONSE, NOT ONE PER BOX — {@see ScheduleChrome}'s own
 * shape and its own reason. A task detail draws THREE editors (the
 * description, the comment composer and the comment editor) and all three say
 * the same forty words; shipping them three times is three copies that can
 * only ever agree. `TaskController::detailPayload()` sends this once beside
 * the task and hands each box the same object, exactly as it does with the
 * schedule panel's chrome.
 *
 * ⚠️ `insertLabel` IS WORSE THAN COSMETIC. The `/` menu matches the typed
 * query against `data-insert-label`, lowercased, so a raw key there breaks
 * FILTERING and not only the word: typing `/tab` would match nothing. The
 * label must be the word on screen, in the reader's own language.
 *
 * ⚠️ AND THE PARTIAL IS GONE, SO THESE KEYS ARE READ IN ONE PLACE. It resolved
 * its own copies for as long as `note-postit.blade.php` included it; both went
 * with the post-it port, and every box in the product — the drawer, the notes
 * screen and the post-it — is built by `resources/js/web/rich/chrome.ts` from
 * this bundle. A word added here reaches all three.
 *
 * @package App\Services
 */
final class RichEditorChrome
{
    /**
     * One box's own `chrome` fields — everything `TaskController::detail()`
     * (`:835-948`) and `NotesScreen::pane()` (`:1215-1232`) used to write
     * inline, minus `box` and `value` (the caller's ids) and `uploads` (the
     * caller's permission gate). Every kind returns a placeholder
     * `uploads` entry so the caller's later `$chrome['uploads'] = …` overwrites
     * it IN PLACE rather than appending a key at the end — PHP's `===`, which
     * the pinning tests use, compares array order too.
     *
     * @return array<string, string|bool|int>
     */
    public static function spec(string $kind): array
    {
        return match ($kind) {
            'description' => [
                'placeholder' => __('app.description_placeholder'),
                'label' => __('app.description'),
                'mentions' => true,
                'taskLinks' => true,
                'subtasks' => true,
                'uploads' => false,
                'rows' => 5,
            ],
            'comment' => [
                'placeholder' => __('app.write_comment'),
                'label' => __('app.comments'),
                'mentions' => true,
                'taskLinks' => true,
                'compact' => true,
                'uploads' => false,
                'rows' => 5,
            ],
            // ⚠️ `uploads` SITS AFTER `rows` HERE, UNLIKE `description` AND
            // `comment` — `TaskController.php:921-926` writes it last, and
            // the pinning test's `assertSame` checks array order.
            'commentEdit' => [
                'placeholder' => __('app.write_comment'),
                'label' => __('app.edit_comment'),
                'mentions' => true,
                'taskLinks' => true,
                'compact' => true,
                'rows' => 3,
                'uploads' => false,
            ],
            'note' => [
                'placeholder' => __('app.note_body_placeholder'),
                'label' => __('app.note_body'),
                'bubble' => true,
                'mentions' => true,
                'taskLinks' => true,
                'rows' => 16,
                // A placeholder like the others': the caller sets `'inline'`
                // for a note that exists (A1 — files go into the prose).
                'uploads' => false,
            ],
            default => throw new \InvalidArgumentException("Unknown rich editor spec kind: {$kind}"),
        };
    }

    /**
     * Every word the chrome is drawn with, keyed as
     * `resources/js/ui/app/richEditorSpec.ts`'s `RichEditorLabels` names them.
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            // The formatting row — the same twelve wherever it is drawn.
            'bold' => __('app.md_bold'),
            'italic' => __('app.md_italic'),
            'underline' => __('app.md_underline'),
            'highlight' => __('app.md_highlight'),
            'strike' => __('app.md_strike'),
            'list' => __('app.md_list'),
            'numberedList' => __('app.md_numbered_list'),
            'checklist' => __('app.md_checklist'),
            'quote' => __('app.md_quote'),
            'code' => __('app.md_code'),
            'codeBlock' => __('app.md_code_block'),
            'link' => __('app.md_link'),

            // The rows' and panels' own names.
            'format' => __('app.md_format'),
            'subtask' => __('app.md_subtask'),
            'insert' => __('app.md_insert'),
            'moveBlock' => __('app.md_move_block'),
            // ⚠️ A WORD, NOT A LABEL FOR AN ELEMENT — it travels as
            // `data-rich-wiki-label` because `web/rich/editor.ts` owns the
            // `[[` picker's caret and menu but never a sentence.
            'wikiWrite' => __('app.md_wiki_write'),

            // The `/` menu's rows, in the order it draws them.
            'paragraph' => __('app.md_paragraph'),
            'heading1' => __('app.md_heading_1'),
            'heading2' => __('app.md_heading_2'),
            'heading3' => __('app.md_heading_3'),
            'table' => __('app.md_table'),
            // The table's two menus, opened from the caret's row and column.
            'tableRowMenu' => __('app.md_table_row_menu'),
            'tableColMenu' => __('app.md_table_col_menu'),
            'tableRowAbove' => __('app.md_table_row_above'),
            'tableRowBelow' => __('app.md_table_row_below'),
            'tableColLeft' => __('app.md_table_col_left'),
            'tableColRight' => __('app.md_table_col_right'),
            'tableRowUp' => __('app.md_table_row_up'),
            'tableRowDown' => __('app.md_table_row_down'),
            'tableColMoveLeft' => __('app.md_table_col_move_left'),
            'tableColMoveRight' => __('app.md_table_col_move_right'),
            'tableRowDelete' => __('app.md_table_row_delete'),
            'tableColDelete' => __('app.md_table_col_delete'),
            'tableDelete' => __('app.md_table_delete'),
            'divider' => __('app.md_divider'),
            'emoji' => __('app.md_emoji'),
            'image' => __('app.md_image'),
            'mention' => __('app.md_mention'),
            // ⚠️ NOT `md_link` — the menu's own word for a link is not the
            // format button's, and the two are different strings on purpose.
            'embedLink' => __('app.md_embed_link'),
            'linkTask' => __('app.md_link_task'),
            'linkNote' => __('app.md_link_note'),
            'noMatches' => __('app.md_no_matches'),

            // The link panel and the link popover.
            'linkText' => __('app.md_link_text'),
            'linkUrl' => __('app.md_link_url'),
            'unlink' => __('app.md_unlink'),
            'linkApply' => __('app.md_link_apply'),
            'linkEdit' => __('app.md_link_edit'),
            'linkOpen' => __('app.md_link_open'),

            // The full bar's own two, and the compact bar's paperclip.
            'undo' => __('app.md_undo'),
            'redo' => __('app.md_redo'),
            'attach' => __('app.md_attach'),

            // ⚠️ THE ONE KEY OF THE FORTY THAT EXISTS IN BOTH GROUPS — see
            // this class's own docblock.
            'notePostIt' => __('app.note_postit'),

            // The prose editor's state line in a live room (collaborative-editing plan §7).
            'liveOffline' => __('app.md_live_offline'),
            'liveTooLarge' => __('app.md_live_too_large'),
            'liveReload' => __('app.md_live_reload'),
            'liveOff' => __('app.md_live_off'),
        ];
    }
}
