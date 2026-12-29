import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ProseHtml } from '../ProseHtml';
import { follow, routeInApp } from '../links';
import '../../../../../resources/js/lang/en.js';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); });

// The main window has no Rust navigation guard: this is the only one (D3).
describe('prose links', () => {
  it('opens only http(s), mailto and tel in the browser, and routes the two in-app shapes', () => {
    const inApp = vi.fn();
    const stop = routeInApp(inApp);
    for (const href of ['https://x.test/a', 'mailto:a@x.test', 'tel:123', 'javascript:alert(1)', 'java\tscript:alert(1)', 'file:///etc', 'data:text/html,x']) follow(href);
    follow('/items/7/open');
    follow('/notes/9/open');
    stop();

    expect(vi.mocked(openUrl).mock.calls.map(([url]) => url)).toEqual(['https://x.test/a', 'mailto:a@x.test', 'tel:123']);
    expect(inApp.mock.calls).toEqual([['task', 7], ['note', 9]]);
  });

  it('never lets a click in read-only prose navigate the window', () => {
    const view = render(<ProseHtml markdown="[site](https://x.test) and [task](/items/3/open)" prose={null} />);
    const [site, task] = Array.from(view.container.querySelectorAll('a'));
    const inApp = vi.fn();
    const stop = routeInApp(inApp);

    expect(fireEvent.click(site)).toBe(false);
    expect(fireEvent.click(task)).toBe(false);
    stop();

    expect(vi.mocked(openUrl).mock.calls).toEqual([['https://x.test']]);
    expect(inApp.mock.calls).toEqual([['task', 3]]);
  });

  it('guards a middle click too, which fires auxclick and no click', () => {
    const view = render(<ProseHtml markdown="[site](https://x.test)" prose={null} />);
    const site = view.container.querySelector('a')!;

    expect(fireEvent(site, new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }))).toBe(false);

    expect(vi.mocked(openUrl).mock.calls).toEqual([['https://x.test']]);
  });

  it('inside an editing box a plain click only places the caret, and a cmd/ctrl-click opens', () => {
    const view = render(<ProseHtml markdown="[site](https://x.test)" prose={null} />);
    (view.container.firstChild as HTMLElement).setAttribute('contenteditable', 'true');
    const site = view.container.querySelector('a')!;

    expect(fireEvent.click(site)).toBe(false);
    expect(openUrl).not.toHaveBeenCalled();
    expect(fireEvent.click(site, { metaKey: true })).toBe(false);
    expect(fireEvent.click(site, { ctrlKey: true })).toBe(false);

    expect(vi.mocked(openUrl).mock.calls).toEqual([['https://x.test'], ['https://x.test']]);
  });

  it('routes note and task links on the paired server in-app, and the rest to the browser', async () => {
    const held = new Set(['task:7', 'note:9']);
    const inApp = vi.fn(async (kind: string, id: number) => held.has(`${kind}:${id}`));
    const stop = routeInApp(inApp);
    follow('/notes/9/open?x=1');
    follow('/t/7');
    follow('https://web.piju.app/tasks/items/7/open#c');
    follow('https://other.test/t/7');
    follow('/t/8');
    await new Promise(r => setTimeout(r, 0));
    stop();

    expect(inApp.mock.calls).toEqual([['note', 9], ['task', 7], ['task', 7], ['task', 8]]);
    expect(vi.mocked(openUrl).mock.calls.map(([url]) => url)).toEqual(['https://other.test/t/7', 'https://web.piju.app/t/8']);
  });

  it("a plain click on a note link asks first — Open follows it, ⌘-click opens at once — and the link's address is left as it was", async () => {
    const view = render(<ProseHtml markdown="[note](https://web.piju.app/notes/9/open) and [same](/notes/9/open)" prose={null} />);
    const [absolute, relative] = Array.from(view.container.querySelectorAll('a'));
    const inApp = vi.fn(async () => true);
    const stop = routeInApp(inApp);

    expect(fireEvent.click(absolute)).toBe(false);
    const menu = document.querySelector('[data-note-link-menu]')!;
    expect(menu).not.toBeNull();
    expect(inApp).not.toHaveBeenCalled();
    // The paired server's own address is a note link (`noteIdOf`'s origin), and the row says what it does here.
    expect(menu.querySelector('button')!.textContent).toBe('Open note');
    fireEvent.click(menu.querySelector('button')!);
    expect(document.querySelector('[data-note-link-menu]')).toBeNull();

    fireEvent.click(relative, { metaKey: true });
    expect(document.querySelector('[data-note-link-menu]')).toBeNull();
    await new Promise(r => setTimeout(r, 0));
    stop();

    expect(inApp.mock.calls).toEqual([['note', 9], ['note', 9]]);
    expect(openUrl).not.toHaveBeenCalled();
  });
});
