/** The walkthrough: it starts and ends through its store, points at what is on screen, and gives the page back. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const openQuickAdd = vi.hoisted(() => vi.fn());
vi.mock('@piju/ui/components/app/quickAdd/quickAddState', () => ({ openQuickAdd }));

import { DIALOG_OVER_PAGE } from '../../chrome/overlayInert';
import { TourHost } from '../TourHost';
import { endTour, startTour } from '../tourStore';

const next = (): HTMLElement => screen.getByTestId('tour-next');

function page(desktop = false): HTMLElement {
  render(
    <main>
      <a href="/" data-nav-key="home">Home</a>
      <button type="button">opener</button>
      <TourHost desktop={desktop} />
    </main>
  );
  const home = screen.getByText('Home');
  home.getBoundingClientRect = () => new DOMRect(10, 100, 200, 40);
  screen.getByText('opener').focus();
  act(startTour);

  return home;
}

beforeEach(() => { openQuickAdd.mockClear(); });
afterEach(() => { act(endTour); });

describe('the walkthrough', () => {
  it('draws nothing until it is started, then fences the page behind it', () => {
    render(<TourHost />);
    expect(screen.queryByTestId('tour')).toBeNull();

    act(startTour);
    expect(document.querySelector(DIALOG_OVER_PAGE)).toBe(screen.getByTestId('tour'));
    expect(document.activeElement).toBe(next());
  });

  it('rings a place that is on screen, and centres the card for one that is not', () => {
    page();
    expect(screen.queryByTestId('tour-spot')).toBeNull(); // the welcome names no place

    fireEvent.click(next());
    expect(screen.getByTestId('tour-spot').style.left).toBe('6px');

    fireEvent.click(next()); // My tasks: not drawn on this page
    expect(screen.queryByTestId('tour-spot')).toBeNull();
    expect(screen.getByRole('dialog').style.left).toBe('50%');
  });

  it('rings Spaces under the desktop rail\'s own key', () => {
    render(<><button type="button" data-nav-key="boards">Spaces</button><TourHost desktop /></>);
    screen.getByText('Spaces').getBoundingClientRect = () => new DOMRect(10, 200, 200, 40);
    act(startTour);
    for (let card = 1; card < 4; card += 1) fireEvent.click(next());

    expect(screen.getByTestId('tour-spot').style.left).toBe('6px');
  });

  it('goes back, and Escape leaves with the focus and the page returned', () => {
    page();
    const opener = screen.getByText('opener');
    const behind = document.querySelector('main')?.parentElement;
    expect(behind?.hasAttribute('inert')).toBe(true);

    fireEvent.click(next());
    const title = screen.getByRole('heading').textContent;
    fireEvent.click(next());
    fireEvent.click(screen.getByTestId('tour-back'));
    expect(screen.getByRole('heading').textContent).toBe(title);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(behind?.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it.each([[false, 8], [true, 9]])('ends by opening quick add (desktop: %s, %i cards)', (desktop, cards) => {
    vi.useFakeTimers();
    page(desktop);
    for (let at = 1; at < cards; at++) fireEvent.click(next());
    expect(openQuickAdd).not.toHaveBeenCalled();

    fireEvent.click(next());
    vi.runAllTimers();
    vi.useRealTimers();
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(openQuickAdd).toHaveBeenCalledOnce();
  });
});
