/**
 * `revealAgendaSlot` — the walk-on's scroll: the least the pane moves to show the next slot, and not at all when it
 * is already in view. jsdom lays nothing out, so the rectangles are set by hand.
 */

import { afterEach, beforeEach, expect, it } from 'vitest';

import { revealAgendaSlot } from '../revealAgendaSlot';

let pane: HTMLElement;

const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

beforeEach(() => {
  document.body.innerHTML = '<div class="tasks-pane"><div data-mine-agenda-canvas="2026-09-14"></div></div>';
  pane = document.querySelector('.tasks-pane') as HTMLElement;
  pane.getBoundingClientRect = () => rect(0, 600);
  (document.querySelector('[data-mine-agenda-canvas]') as HTMLElement).getBoundingClientRect = () => rect(-pane.scrollTop, 1440 - pane.scrollTop);
  pane.scrollTop = 0;
});

afterEach(() => {
  document.body.innerHTML = '';
});

it('scrolls the pane to show a slot below the visible grid', () => {
  // 60 px an hour: 11:00 sits at 660, past the pane's 600.
  expect(revealAgendaSlot('2026-09-14', 660, 60, 0, 60)).toBe(true);
  expect(pane.scrollTop).toBeGreaterThan(0);
  expect(660 - pane.scrollTop + 60).toBeLessThanOrEqual(600);
});

it('scrolls up to a slot above it', () => {
  pane.scrollTop = 500;
  expect(revealAgendaSlot('2026-09-14', 240, 60, 0, 60)).toBe(true);
  expect(pane.scrollTop).toBeLessThan(500);
});

it('leaves the pane alone when the slot is already in view', () => {
  expect(revealAgendaSlot('2026-09-14', 120, 60, 0, 60)).toBe(false);
  expect(pane.scrollTop).toBe(0);
});

it('does nothing for a day with no canvas', () => {
  expect(revealAgendaSlot('2030-01-01', 900, 60, 0, 60)).toBe(false);
});
