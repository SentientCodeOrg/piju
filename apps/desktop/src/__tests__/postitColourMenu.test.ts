import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { notePostItLabels } from '@piju/ui/generated/note-postit';
import { buildNotePostIt } from '../../../../resources/js/web/notePostIt/chrome';
import { richWords } from '../rich/ProseHtml';

/**
 * The post-it's colour menu under `shared/postit.css`: the option in effect is
 * `aria-pressed`, which is what `chrome.ts` writes. (The menu drawn shut is the
 * same file's `[hidden]` rule; jsdom lets `hidden` win whatever the sheet
 * says, so that half is proved in Chrome, not here.)
 */
const css = readFileSync(resolve(__dirname, '../../../../resources/css/shared/postit.css'), 'utf8');

afterEach(() => { document.head.innerHTML = ''; document.body.innerHTML = ''; });

async function postIt(): Promise<HTMLElement> {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  const box = await buildNotePostIt({
    id: 700, title: 'Running order', body: 'Doors at eight.', noteHtml: '<p>Doors at eight.</p>', canWrite: true, postitColour: 'blue',
    defaultPostitColour: 'yellow', openUrl: '/notes/700/open', spaceName: 'Gala', saveUrl: '', richLabels: richWords().labels,
  } as never, notePostItLabels.en);
  document.body.appendChild(box);
  return box;
}

it('marks the colour in effect, and only that one', async () => {
  const options = [...(await postIt()).querySelectorAll<HTMLElement>('[data-postit-colour-option]')];
  const weights = Object.fromEntries(options.map(option => [option.getAttribute('data-value'), getComputedStyle(option).fontWeight]));
  expect(weights.blue).toBe('600');
  expect(Object.entries(weights).filter(([value]) => value !== 'blue').every(([, weight]) => weight !== '600')).toBe(true);
});

/** Owner report B: in a short native window the menu stays inside it — below the palette, or above when there is more room there. */
it('fits an opened colour menu to the window, scrolled past the room it has', async () => {
  const { fitColourMenus } = await import('../postitMenu');
  const box = await postIt();
  const observer = fitColourMenus();
  const menu = box.querySelector<HTMLElement>('[data-postit-colours]')!;
  const place = (top: number) => {
    menu.parentElement!.getBoundingClientRect = () => ({ top, bottom: top + 28, left: 0, right: 0, width: 0, height: 28, x: 0, y: top, toJSON: () => null });
  };
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 260 });
  Object.defineProperty(menu, 'scrollHeight', { configurable: true, value: 240 });

  // The palette in the bar: 260 − 36 − 8 below.
  place(8);
  menu.hidden = false;
  await Promise.resolve();
  expect([menu.style.maxHeight, menu.style.overflowY, menu.style.bottom]).toEqual(['216px', 'auto', '']);

  // Low in the window: more room above, so it opens upward.
  menu.hidden = true;
  place(200);
  menu.hidden = false;
  await Promise.resolve();
  expect([menu.style.maxHeight, menu.style.bottom, menu.style.top]).toEqual(['192px', '100%', 'auto']);
  observer.disconnect();
});
