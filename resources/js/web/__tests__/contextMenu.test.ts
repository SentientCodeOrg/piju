import { beforeAll, describe, expect, it, vi } from 'vitest';

import { RAIL_CUSTOMISE, contextLinkFor, contextTakesTyping, installContextMenu } from '../contextMenu';

describe('context menu helpers', () => {
  it('keeps browser menus in textual controls but not contenteditable=false islands', () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);
    expect(contextTakesTyping(input)).toBe(true);

    const locked = document.createElement('div');
    locked.setAttribute('contenteditable', 'false');
    document.body.appendChild(locked);
    expect(contextTakesTyping(locked)).toBe(false);
  });

  it('offers only safe, non-fragment link destinations', () => {
    const link = document.createElement('a');
    link.href = '/spaces/4';
    document.body.appendChild(link);
    expect(contextLinkFor(link)).toContain('/spaces/4');
    link.setAttribute('href', 'mailto:team@example.test');
    expect(contextLinkFor(link)).toBe('');
  });
});

describe('the right-click menu on the rail', () => {
  beforeAll(() => {
    installContextMenu();
  });

  const rail = '<aside class="app-sidebar"><a data-nav-key="plan" href="/plan">Plan</a><button data-rail-group="more">More</button></aside><a id="out" href="/x">x</a>';
  const labels = (): string[] => [...document.querySelectorAll('.tasks-link-menu .tasks-menu-item')].map((n) => n.textContent ?? '');
  const rightClick = (selector: string): void => {
    document.querySelector(selector)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  };

  it('offers "Customise sidebar…" after the link items on a rail row', () => {
    document.body.innerHTML = rail;
    rightClick('[data-nav-key="plan"]');

    // The translator is absent in jsdom, so each item reads as its key.
    expect(labels()).toEqual(['open_in_new_tab', 'open_in_new_window', 'rail_customise']);
  });

  it('opens on the More group, which has no URL, with Customise alone', () => {
    document.body.innerHTML = rail;
    rightClick('[data-rail-group="more"]');

    expect(labels()).toEqual(['rail_customise']);
  });

  it('is not offered off the rail, where a link keeps its two items and no link no menu', () => {
    document.body.innerHTML = rail;
    rightClick('#out');
    expect(labels()).toEqual(['open_in_new_tab', 'open_in_new_window']);

    rightClick('aside');
    expect(labels()).toEqual([]);
  });

  it('raises the event on document and puts the menu away when it is chosen', () => {
    document.body.innerHTML = rail;
    const heard = vi.fn();

    document.addEventListener(RAIL_CUSTOMISE, heard);
    rightClick('[data-rail-group="more"]');
    document.querySelector<HTMLElement>('.tasks-menu-item')!.click();
    document.removeEventListener(RAIL_CUSTOMISE, heard);

    expect(heard).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.tasks-link-menu')).toBeNull();
  });
});
