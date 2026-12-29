/**
 * The shared rail: what it draws from one prop shape, what it refuses to draw
 * when a host cannot answer, and the two things it decides for itself — the
 * Alt+arrow reorder and which panel is open.
 *
 * ⚠️ THIS SUITE IS ABOUT THE CONTRACT, NOT THE WEB. The web's own questions —
 * the POST behind the ✕, the unseen count, the pointer drag, the
 * Inertia visit — live in `resources/js/web/chrome/__tests__/Rail.test.tsx`,
 * because every one of them is the HOST's half. What is asked here is the half
 * the desktop and a phone get for free by mounting this component: that an
 * absent capability is an undrawn control, and that what the host does supply
 * reaches the element.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Rail, carried, type RailLink, type RailPin, type RailProps } from '../components/app/chrome/Rail';
import { railPalette, mix } from '../components/app/chrome/railPalette';
import { light } from '../palette';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} />;
}

function link(key: string, label: string, over: Partial<RailLink> = {}): RailLink {
  return { key, label, icon: `fas fa-${key}`, href: `/${key}`, ...over };
}

function pin(id: number, name: string, over: Partial<RailPin> = {}): RailPin {
  return { id, name, href: `/spaces/${String(id)}`, ...over };
}

function draw(over: Partial<RailProps> = {}): ReturnType<typeof render> {
  const props: RailProps = {
    brand: <img className="mark" src="/logo.svg" alt="" />,
    icon,
    primary: [link('home', 'Home'), link('mine', 'My tasks')],
    lit: { keys: new Set<string>(), pins: new Set<number>(), more: false },
    collapsed: false,
    onToggle: () => undefined,
    labels: {
      collapse: 'Collapse sidebar',
      expand: 'Expand sidebar',
      pinned: 'Pinned',
      pinnedEmpty: 'Nothing pinned yet.',
      unpin: 'Take this board out',
      reorderHint: 'Drag, or Alt + ↑ ↓, to reorder',
    },
    ...over,
  };

  return render(<Rail {...props} />);
}

describe('what the rail draws', () => {
  it('draws the host mark, the destinations and the glyph the host renders', () => {
    const { container } = draw();

    expect(container.querySelector('[data-rail-head] img.mark')).not.toBeNull();
    expect(container.querySelector('[data-nav-key="home"]')?.textContent).toBe('Home');
    expect(container.querySelector('[data-nav-key="home"] i.fa-home')).not.toBeNull();
    expect(container.querySelector('[data-nav-key="home"]')?.getAttribute('href')).toBe('/home');
  });

  it('names the toggle for the state it would move to', () => {
    const open = draw();

    expect(open.container.querySelector('[data-rail-toggle]')?.getAttribute('aria-label')).toBe('Collapse sidebar');
    expect(open.container.querySelector('[data-rail-toggle]')?.getAttribute('aria-expanded')).toBe('true');
    open.unmount();

    const { container } = draw({ collapsed: true });

    expect(container.querySelector('[data-rail-toggle]')?.getAttribute('aria-label')).toBe('Expand sidebar');
    expect(container.querySelector('[data-rail-toggle]')?.getAttribute('aria-expanded')).toBe('false');
  });

  /**
   * ⚠️ THE COLLAPSED RAIL IS THE COMPONENT'S OWN ANSWER NOW, WHERE IT USED TO
   * BE A CASCADE. `.is-rail-collapsed .app-sidebar-link span { display: none }`
   * and its six siblings cannot be written in React Native — there is no
   * descendant selector — so a shut rail does not RENDER the label, the
   * workspace line, the heading, the hint or the ✕. A reader still reaches
   * every one of them by opening the rail; a screen reader reaches the row
   * through the accessible name the component puts on it instead.
   */
  it('draws a shut rail as glyphs, and still names every row', () => {
    const { container } = draw({
      collapsed: true,
      pins: [pin(13, 'Marketing site', { workspace: 'Alpha Org', onUnpin: () => undefined })],
      onReorder: () => undefined,
    });

    expect(container.querySelector('[data-nav-key="home"]')?.textContent).toBe('');
    expect(container.querySelector('[data-nav-key="home"]')?.getAttribute('aria-label')).toBe('Home');
    expect(container.querySelector('[data-rail-pins-head]')).toBeNull();
    expect(container.querySelector('[data-rail-pin-org]')).toBeNull();
    expect(container.querySelector('[data-rail-unpin]')).toBeNull();
    expect(container.querySelector('[data-rail-pin-link]')?.getAttribute('aria-label')).toBe('Marketing site');
  });

  it('lights what the host says is lit, and nothing else', () => {
    const { container } = draw({
      pins: [pin(13, 'Marketing site'), pin(2, 'Product')],
      lit: { keys: new Set(['mine']), pins: new Set([13]), more: false },
    });
    const rows = container.querySelectorAll<HTMLElement>('[data-rail-pin-link]');

    expect(container.querySelector<HTMLElement>('[data-nav-key="mine"]')?.style.backgroundColor).not.toBe('');
    expect(container.querySelector('[data-nav-key="mine"]')?.getAttribute('aria-current')).toBe('page');
    expect(container.querySelector<HTMLElement>('[data-nav-key="home"]')?.style.backgroundColor).toBe('');
    expect(rows[0]?.style.backgroundColor).not.toBe('');
    expect(rows[1]?.style.backgroundColor).toBe('');
  });

  it('draws one face per board — the picture, else the emoji, else the glyph', () => {
    const { container } = draw({
      pins: [
        pin(1, 'Pictured', { image: '/marks/a.png', emoji: '🚀', icon: 'fas fa-star' }),
        pin(2, 'Emojied', { emoji: '🚀', icon: 'fas fa-star' }),
        pin(3, 'Glyphed', { icon: 'fas fa-star' }),
        pin(4, 'Bare'),
      ],
    });
    const rows = container.querySelectorAll<HTMLElement>('[data-rail-pin]');

    expect(rows[0]?.querySelector('img')?.getAttribute('src')).toBe('/marks/a.png');
    expect(rows[0]?.querySelector('[data-rail-pin-face]')).toBeNull();

    expect(rows[1]?.querySelector('[data-rail-pin-face="emoji"]')?.textContent).toBe('🚀');
    expect(rows[2]?.querySelector('[data-rail-pin-face="class"] i.fa-star')).not.toBeNull();
    // A board with no face of its own still gets the boards glyph.
    expect(rows[3]?.querySelector('[data-rail-pin-face="class"] i.fa-table-columns')).not.toBeNull();
  });

  it('paints a board\'s glyph in the board\'s own colour, and the rail\'s inks otherwise', () => {
    const { container } = draw({
      pins: [pin(1, 'Coloured', { icon: 'fas fa-star', color: '#123456' }), pin(2, 'Plain', { icon: 'fas fa-star' })],
    });
    const faces = container.querySelectorAll<HTMLElement>('[data-rail-pin-face="class"]');
    const rail = railPalette(light);

    expect(faces[0]?.style.color).toBe('rgb(18, 52, 86)');
    expect(faces[1]?.style.color).not.toBe('rgb(18, 52, 86)');
    expect(faces[1]?.style.color).not.toBe('');
    // ⚠️ AND IT IS THE PALETTE'S OWN ICON INK, not merely "something else": the
    // rail's colours are `color-mix()` in the stylesheet and arithmetic here,
    // and a wrong mix would be invisible to a "not empty" check.
    expect(faces[1]?.style.color).toBe(`rgb(${[80, 94, 116].join(', ')})`);
    expect(rail.inkIcon).toBe(light.muted);
  });

  it('draws the badge the host counted, and none when it counted nothing', () => {
    const { container } = draw({
      primary: [link('activity', 'Activity', { badge: { text: '9+', title: 'New since you last looked: 9+' } })],
    });

    expect(container.querySelector('[data-rail-badge]')?.textContent).toBe('9+');
    expect(container.querySelector('[data-rail-badge]')?.getAttribute('title')).toBe(
      'New since you last looked: 9+'
    );

    const bare = draw({ primary: [link('activity', 'Activity')] });

    expect(bare.container.querySelector('[data-rail-badge]')).toBeNull();
  });

  it('draws the shut rail\'s badge as a dot with no number in it', () => {
    const { container } = draw({
      collapsed: true,
      primary: [link('activity', 'Activity', { badge: { text: '3', title: 'three' } })],
    });

    expect(container.querySelector('[data-rail-badge]')?.textContent).toBe('');
    expect(container.querySelector<HTMLElement>('[data-rail-badge]')?.style.position).toBe('absolute');
  });
});

/**
 * ⚠️ THE WHOLE POINT OF THE RECONCILED CONTRACT. The desktop's chrome has no
 * lens, no More panel, no ✕ and nowhere to save an order; every one of those is
 * optional here, and "optional" has to mean the control is not drawn rather
 * than drawn and inert.
 */
describe('what a host cannot answer is not drawn', () => {
  it('draws no lens, no More row and no identity slot when the host supplies none', () => {
    const { container } = draw();

    expect(container.querySelector('[data-rail-lens]')).toBeNull();
    expect(container.querySelector('[data-rail-more]')).toBeNull();
    expect(container.querySelector('[data-rail-user-slot]')).toBeNull();
    expect(container.querySelector('[data-rail-foot]')).toBeNull();
  });

  it('draws no ✕ on a board the host will not let go of', () => {
    const { container } = draw({ pins: [pin(13, 'Marketing site'), pin(2, 'Product', { onUnpin: () => undefined })] });
    const rows = container.querySelectorAll('[data-rail-pin]');

    expect(rows[0]?.querySelector('[data-rail-unpin]')).toBeNull();
    expect(rows[1]?.querySelector('[data-rail-unpin]')).not.toBeNull();
  });

  it('offers no reorder, and no hint about one, when the host cannot save it', () => {
    const still = draw({ pins: [pin(1, 'A'), pin(2, 'B')] });

    expect(still.container.querySelector('[data-rail-pins-hint]')).toBeNull();
    expect(still.container.querySelector('[data-rail-pin-reorder]')).toBeNull();
    still.unmount();

    const { container } = draw({ pins: [pin(1, 'A'), pin(2, 'B')], onReorder: () => undefined });

    expect(container.querySelector('[data-rail-pins-hint]')?.textContent).toBe('Drag, or Alt + ↑ ↓, to reorder');
    expect(container.querySelectorAll('[data-rail-pin-reorder]')).toHaveLength(2);
  });

  it('does not advertise a reorder one row cannot do', () => {
    const { container } = draw({ pins: [pin(1, 'A')], onReorder: () => undefined });

    expect(container.querySelector('[data-rail-pins-hint]')).toBeNull();
  });

  it('keeps the pinned heading over an empty list, and drops the block when there is nothing to say', () => {
    const { container } = draw({ pins: [] });

    expect(container.querySelector('[data-rail-pins-head]')?.textContent).toBe('Pinned');
    expect(container.querySelector('[data-rail-pins-empty]')?.textContent).toBe('Nothing pinned yet.');

    const silent = draw({
      pins: [],
      labels: {
        collapse: 'c',
        expand: 'e',
        pinned: 'Pinned',
        pinnedEmpty: '',
        unpin: 'u',
        reorderHint: 'r',
      },
    });

    expect(silent.container.querySelector('[data-rail-pins-head]')).toBeNull();
    expect(silent.container.querySelector('[data-rail-pins-empty]')).toBeNull();
  });
});

describe('the callbacks the host gave it', () => {
  it('calls onToggle, onUnpin and a link\'s own onSelect', () => {
    const onToggle = vi.fn();
    const onUnpin = vi.fn();
    const onSelect = vi.fn();
    const { container } = draw({
      // ⚠️ NO `href` ON THIS ONE, WHICH IS THE DESKTOP'S SHAPE: a host with no
      // URLs at all drives every row through its callback.
      primary: [{ key: 'home', label: 'Home', icon: 'fas fa-house', onSelect }],
      pins: [pin(13, 'Marketing site', { onUnpin })],
      onToggle,
    });

    fireEvent.click(container.querySelector('[data-rail-toggle]')!);
    expect(onToggle).toHaveBeenCalledOnce();

    fireEvent.click(container.querySelector('[data-nav-key="home"]')!);
    expect(onSelect).toHaveBeenCalledOnce();

    fireEvent.click(container.querySelector('[data-rail-unpin]')!);
    expect(onUnpin).toHaveBeenCalledOnce();
  });

  it('holds the ✕ down while the host says the write is in flight', () => {
    const { container } = draw({ pins: [pin(13, 'Marketing site', { onUnpin: () => undefined, unpinning: true })] });

    expect(container.querySelector<HTMLButtonElement>('[data-rail-unpin]')?.disabled).toBe(true);
  });

  it('opens a link away from the product where the host says so', () => {
    const { container } = draw({ primary: [link('help', 'Help', { external: true }), link('home', 'Home')] });

    expect(container.querySelector('[data-nav-key="help"]')?.getAttribute('target')).toBe('_blank');
    expect(container.querySelector('[data-nav-key="home"]')?.getAttribute('target')).toBeNull();
  });
});

describe('arranging the rail from the keyboard', () => {
  function order(container: HTMLElement): (string | undefined)[] {
    return [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')].map((row) => row.dataset.railPin);
  }

  it('hands back the order a row was nudged into', () => {
    const onReorder = vi.fn();
    const { container } = draw({ pins: [pin(13, 'A'), pin(2, 'B'), pin(7, 'C')], onReorder });

    expect(order(container)).toEqual(['13', '2', '7']);

    fireEvent.keyDown(container.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });

    // ⚠️ IT HANDS THE ORDER BACK RATHER THAN HOLDING ONE. The server's list is
    // the truth and the host owns it — a second opinion here is how a rail
    // starts lying after a refused save.
    expect(onReorder).toHaveBeenCalledWith([2, 13, 7]);
    expect(order(container)).toEqual(['13', '2', '7']);
  });

  it('does not walk a row off either end of the list', () => {
    const onReorder = vi.fn();
    const { container } = draw({ pins: [pin(13, 'A'), pin(2, 'B')], onReorder });
    const rows = container.querySelectorAll('[data-rail-pin-link]');

    fireEvent.keyDown(rows[0]!, { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(rows[1]!, { key: 'ArrowDown', altKey: true });

    expect(onReorder).not.toHaveBeenCalled();
  });

  it('leaves an arrow with no Alt, and every other key, to the host', () => {
    const onReorder = vi.fn();
    const { container } = draw({ pins: [pin(13, 'A'), pin(2, 'B')], onReorder });
    const row = container.querySelectorAll('[data-rail-pin-link]')[0]!;

    fireEvent.keyDown(row, { key: 'ArrowDown' });
    fireEvent.keyDown(row, { key: 'Enter', altKey: true });

    expect(onReorder).not.toHaveBeenCalled();
  });

  it('says nothing to a host that cannot save an order', () => {
    const { container } = draw({ pins: [pin(13, 'A'), pin(2, 'B')] });

    // No `onReorder`: the keystroke must not be swallowed either, so the host
    // keeps whatever Alt+↑ means to it.
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true });

    container.querySelectorAll('[data-rail-pin-link]')[0]!.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('fades the row the host says is in the air, and marks it', () => {
    const { container } = draw({ pins: [pin(13, 'A'), pin(2, 'B')], onReorder: () => undefined, draggingPin: 2 });

    expect(container.querySelector('[data-rail-dragging]')?.getAttribute('data-rail-pin')).toBe('2');
    expect(container.querySelector<HTMLElement>('[data-rail-dragging]')?.style.opacity).toBe('0.4');
  });
});

describe('the panels the host draws', () => {
  it('opens the More panel, says so on the row, and shuts it again', () => {
    const panel = vi.fn((open: boolean) => (open ? <div data-panel /> : null));
    const { container } = draw({ more: { label: 'More', panel } });
    const row = container.querySelector('[data-rail-more]')!;

    expect(row.getAttribute('aria-haspopup')).toBe('true');
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[data-panel]')).toBeNull();

    fireEvent.click(row);

    expect(container.querySelector('[data-rail-more]')?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-panel]')).not.toBeNull();

    fireEvent.click(container.querySelector('[data-rail-more]')!);

    expect(container.querySelector('[data-panel]')).toBeNull();
  });

  it('shuts an open panel the moment the host says something else is lit', () => {
    const panel = (open: boolean): React.ReactNode => (open ? <div data-panel /> : null);
    const { container, rerender } = render(
      <Rail
        brand={null}
        icon={icon}
        primary={[link('home', 'Home')]}
        more={{ label: 'More', panel }}
        lit={{ keys: new Set(['home']), pins: new Set<number>(), more: false }}
        collapsed={false}
        onToggle={() => undefined}
        labels={{ collapse: 'c', expand: 'e', pinned: 'p', pinnedEmpty: '', unpin: 'u', reorderHint: 'r' }}
      />
    );

    fireEvent.click(container.querySelector('[data-rail-more]')!);
    expect(container.querySelector('[data-panel]')).not.toBeNull();

    // A navigation: a new `lit` object is what every host computes per render.
    rerender(
      <Rail
        brand={null}
        icon={icon}
        primary={[link('home', 'Home')]}
        more={{ label: 'More', panel }}
        lit={{ keys: new Set(['mine']), pins: new Set<number>(), more: false }}
        collapsed={false}
        onToggle={() => undefined}
        labels={{ collapse: 'c', expand: 'e', pinned: 'p', pinnedEmpty: '', unpin: 'u', reorderHint: 'r' }}
      />
    );

    expect(container.querySelector('[data-panel]')).toBeNull();
  });

  it('says what the lens is showing, and asks the host for the list', () => {
    const panel = vi.fn(() => null);
    const { container } = draw({
      lens: {
        label: 'Showing',
        said: 'Alpha Org',
        tooltip: 'Showing: Alpha Org',
        image: null,
        narrowed: true,
        panel,
      },
    });

    expect(container.querySelector('[data-rail-lens-label]')?.textContent).toBe('Showing');
    expect(container.querySelector('[data-rail-lens-name]')?.textContent).toBe('Alpha Org');
    expect(container.querySelector('[data-rail-lens-btn] i.fa-building')).not.toBeNull();
    // Open, the label is on screen: no tooltip.
    expect(container.querySelector('[data-rail-lens-btn]')?.getAttribute('data-tip')).toBe('');

    fireEvent.click(container.querySelector('[data-rail-lens-btn]')!);

    expect(panel).toHaveBeenLastCalledWith(true, expect.any(Function));
  });

  it('names the lens in data-tip while the rail is shut', () => {
    const { container } = draw({
      collapsed: true,
      lens: { label: 'Showing', said: 'Alpha Org', tooltip: 'Showing: Alpha Org', image: null, narrowed: true, panel: () => null },
    });

    expect(container.querySelector('[data-rail-lens-btn]')?.getAttribute('data-tip')).toBe('Showing: Alpha Org');
  });

  it('draws the city for all workspaces, and a workspace\'s own mark where it has one', () => {
    const all = draw({
      lens: { label: 'S', said: 'All', tooltip: 'S: All', image: null, narrowed: false, panel: () => null },
    });

    expect(all.container.querySelector('[data-rail-lens-btn] i.fa-city')).not.toBeNull();
    all.unmount();

    const { container } = draw({
      lens: { label: 'S', said: 'Beta', tooltip: 'S: Beta', image: '/marks/beta.png', narrowed: true, panel: () => null },
    });

    expect(container.querySelector('[data-rail-lens-btn] img')?.getAttribute('src')).toBe('/marks/beta.png');
    expect(container.querySelector('[data-rail-lens-glyph]')).toBeNull();
  });
});

describe('carried', () => {
  it('lands a row after what it passed going down, and before it going up', () => {
    expect(carried([1, 2, 3], 1, 3)).toEqual([2, 3, 1]);
    expect(carried([1, 2, 3], 3, 1)).toEqual([3, 1, 2]);
  });

  it('answers a copy, untouched, when either row is not in the list', () => {
    expect(carried([1, 2, 3], 9, 1)).toEqual([1, 2, 3]);
    expect(carried([1, 2, 3], 1, 9)).toEqual([1, 2, 3]);
    expect(carried([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
  });
});

describe('the rail palette', () => {
  /**
   * ⚠️ THE ONE PLACE A `color-mix()` BECAME ARITHMETIC. `app-sidebar.css`
   * declares eleven `--rail-*` tokens on `.app-shell` and nine of them are
   * mixes of two palette tokens; a Tier A component cannot read a custom
   * property, so the same mixes are done in JavaScript. A wrong percentage
   * here is a rail that is a shade off on every page and that nothing else
   * would report.
   */
  it('mixes sRGB channel-wise, exactly as color-mix does', () => {
    expect(mix('#000000', '#ffffff', 50)).toBe('#808080');
    expect(mix('#000000', '#ffffff', 0)).toBe('#ffffff');
    expect(mix('#000000', '#ffffff', 100)).toBe('#000000');
  });

  it('hands back a colour it cannot read rather than turning it black', () => {
    expect(mix('rebeccapurple', '#ffffff', 50)).toBe('rebeccapurple');
  });

  it('reads the rail\'s inks off the palette in force', () => {
    const rail = railPalette(light);

    expect(rail.bg).toBe(mix(light.ink, light.paper, 7));
    expect(rail.divider).toBe(mix(light.ink, light.paper, 18));
    expect(rail.inkIdle).toBe(mix(light.ink, light.paper, 78));
    expect(rail.inkLabel).toBe(mix(light.ink, light.paper, 72));
    expect(rail.surface).toBe(light.surface);
    expect(rail.accent).toBe(light.accent);
    // `color-mix(in srgb, var(--surface-2) 70%, transparent)`.
    expect(rail.hover).toBe('rgba(246, 248, 252, 0.7)');
  });
});

describe('the "Customise sidebar…" row inside an open group', () => {
  const group = link('more', 'More', {
    href: undefined,
    children: [link('focus', 'Focus'), link('habits', 'Habits')],
  });
  const labels = { collapse: 'c', expand: 'e', pinned: 'p', pinnedEmpty: '', unpin: 'u', reorderHint: 'r', customise: 'Customise sidebar…' };
  const open = (over: Partial<RailProps> = {}): ReturnType<typeof render> =>
    draw({ primary: [group], openGroups: new Set(['more']), onCustomise: () => undefined, labels, ...over });

  it('is the last row of the group, and a press runs the host callback', () => {
    const onCustomise = vi.fn();
    const { container } = open({ onCustomise });
    const keys = [...container.querySelectorAll('[data-nav-key]')].map((n) => n.getAttribute('data-nav-key'));

    expect(keys).toEqual(['focus', 'habits', 'customise']);
    expect(container.querySelector('[data-nav-key="customise"] i.fa-sliders')).not.toBeNull();

    fireEvent.click(container.querySelector('[data-nav-key="customise"]')!);

    expect(onCustomise).toHaveBeenCalledTimes(1);
  });

  it('is not drawn while the group is shut', () => {
    const { container } = open({ openGroups: new Set<string>() });

    expect(container.querySelector('[data-nav-key="customise"]')).toBeNull();
  });

  it('is not drawn on a collapsed rail, which draws the children flat', () => {
    const { container } = open({ collapsed: true });

    expect(container.querySelector('[data-nav-key="customise"]')).toBeNull();
    expect(container.querySelector('[data-nav-key="focus"]')).not.toBeNull();
  });

  it('is not drawn without a callback, or without its words', () => {
    expect(open({ onCustomise: undefined }).container.querySelector('[data-nav-key="customise"]')).toBeNull();
    expect(open({ labels: { ...labels, customise: undefined } }).container.querySelector('[data-nav-key="customise"]')).toBeNull();
  });

  // Habits off with nothing saved, or More emptied: no group is drawn, and the
  // dialog must still be reachable without a right-click.
  it('stands alone after the primary rows when there is no group, but not on a collapsed rail', () => {
    const flat = { primary: [link('notes', 'Notes'), link('focus', 'Focus')] };
    const keys = [...open(flat).container.querySelectorAll('[data-nav-key]')].map((n) => n.getAttribute('data-nav-key'));

    expect(keys).toEqual(['notes', 'focus', 'customise']);
    expect(open({ ...flat, collapsed: true }).container.querySelector('[data-nav-key="customise"]')).toBeNull();
  });

  it('is drawn once, inside the group, when there is one', () => {
    const { container } = open({ openGroups: new Set<string>() });

    expect(container.querySelectorAll('[data-nav-key="customise"]').length).toBe(0);
    expect(open().container.querySelectorAll('[data-nav-key="customise"]').length).toBe(1);
  });
});
