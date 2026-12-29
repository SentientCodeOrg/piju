/**
 * The forty words `App\Services\RichEditorChrome::labels()` resolves, for
 * tests that need a real bundle rather than a cast.
 *
 * ⚠️ `lang/en/app.php`'s OWN TEXT, copied. Nothing in the browser can look
 * these up — they are root-group keys, which is the whole reason they travel
 * as props — so a fixture that invented forty placeholder strings would still
 * pass while telling a reader nothing about what a row actually says. With
 * the real words, an assertion can read `data-insert-label="Table"` and mean
 * it.
 *
 * ⚠️ NOT a test file: `vitest.config.ts` collects `*.test.ts` only.
 *
 * ⚠️ AND IT IS TIER A's, not the builder's, because BOTH tiers' tests want
 * it: `NotePane.test.tsx` beside this file and `chrome.test.ts` under
 * `web/rich/`. Tier B may import from `ui/`; the other direction is what
 * `TierAStaysPortableTest` refuses.
 */

import type { RichEditorLabels } from '@piju/ui/components/app/richEditorSpec';

/**
 * A fresh bundle. Take a copy per test rather than sharing one object, so a
 * test that overrides a word cannot reach the next one.
 */
export function richLabels(): RichEditorLabels {
  return {
    bold: 'Bold',
    italic: 'Italic',
    underline: 'Underline',
    highlight: 'Highlight',
    strike: 'Strikethrough',
    list: 'Bulleted list',
    numberedList: 'Numbered list',
    checklist: 'Checklist',
    quote: 'Quote',
    code: 'Code',
    codeBlock: 'Code block',
    link: 'Link',
    format: 'Formatting',
    subtask: 'Sub-task',
    insert: 'Insert',
    moveBlock: 'Move this line',
    wikiWrite: 'Write',
    paragraph: 'Paragraph',
    heading1: 'Heading 1',
    heading2: 'Heading 2',
    heading3: 'Heading 3',
    table: 'Table',
    tableRowMenu: 'Row options',
    tableColMenu: 'Column options',
    tableRowAbove: 'Insert row above',
    tableRowBelow: 'Insert row below',
    tableColLeft: 'Insert column left',
    tableColRight: 'Insert column right',
    tableRowUp: 'Move row up',
    tableRowDown: 'Move row down',
    tableColMoveLeft: 'Move column left',
    tableColMoveRight: 'Move column right',
    tableRowDelete: 'Delete row',
    tableColDelete: 'Delete column',
    tableDelete: 'Delete table',
    divider: 'Section break',
    emoji: 'Emoji',
    image: 'Image',
    mention: 'Mention',
    embedLink: 'Embed link',
    linkTask: 'Task',
    linkNote: 'Note',
    noMatches: 'Nothing matches',
    linkText: 'Text',
    linkUrl: 'Add URL',
    unlink: 'Remove link',
    linkApply: 'Apply',
    linkEdit: 'Edit link',
    linkOpen: 'Open in new tab',
    undo: 'Undo',
    redo: 'Redo',
    attach: 'Attach a file',
    notePostIt: 'Open as post-it',
    liveOffline: 'Offline. Your changes will merge when you reconnect.',
    liveTooLarge: 'Too large to edit together.',
    liveReload: 'The editor was updated. Reload to edit together.',
    liveOff: 'Live editing is off. Your text is saved.',
  };
}
