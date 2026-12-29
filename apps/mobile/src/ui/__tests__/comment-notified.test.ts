/** The composer's "will be notified" rule: `TaskMentions::ids()`'s code blanking, and the line's one-pass fill. */
import { expect, it } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { mentionedIds, notifiedLine } from '../comment-notified';

it('reads <@id> outside fenced blocks, indented blocks and code spans, as the server does', () => {
  // Each answer is what `TaskMentions::ids()` returned for the same body.
  expect(mentionedIds('<@1>\n```js\n<@2>\n```\n<@3>\n~~~\n<@4>\n~~~\n    <@5>\n\t<@6>\n`<@7>` ``a ` <@8>`` <@9>')).toEqual([1, 3, 9]);
  // A fence opens only at a line start; this body blanks differently, and the same way on both.
  expect(mentionedIds('<@1> ```\n<@2>\n``` ~~~js\n<@3>\n~~~\n    <@4>\n\t<@5>\n`<@6>` ``a ` <@7>`` <@8>')).toEqual([1, 2]);
  // An unclosed fence runs to the end.
  expect(mentionedIds('<@1>\n```\n<@2>')).toEqual([1]);
});

it('fills :count before it could be read as :c, and never refills a name', () => {
  expect(notifiedLine(['A:b', 'B', 'C', 'D', 'E'], richEditorChrome.en.composer)).toBe('A:b, B and 3 others will be notified');
  expect(notifiedLine(['Ada', 'Ben', 'Cy', 'Dee'], richEditorChrome.it.composer)).toBe('Ada, Ben e altre 2 persone riceveranno una notifica');
  expect(notifiedLine([], richEditorChrome.en.composer)).toBeNull();
});
