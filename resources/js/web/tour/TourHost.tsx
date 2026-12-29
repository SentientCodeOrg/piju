/**
 * The first-run walkthrough: a card beside each place it names, the rest of the
 * page dimmed. The web's `Shell` and the desktop's `DesktopWork` mount the same
 * host, and both rails carry `data-nav-key` marks (Spaces is `boards` on the desktop).
 *
 * ⚠️ A MARK THAT IS NOT ON SCREEN IS NOT AN ERROR. A reader can move a row into
 * "More", and a phone has no rail: the card is then centred, and reads the same.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { TourCard } from '@piju/ui/components/app/tour/TourCard';
import { openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';

import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from '../chrome/overlayInert';
import { t } from '../t';
import { endTour, useTourHost, useTourOpen } from './tourStore';

const CARD = 340;
const GAP = 16;
/** Over the chrome and the docked task panel. */
const LAYER = 1300;

interface Step { title: string; body: string; at?: string }

const nav = (key: string): string => `[data-nav-key="${key}"]`;

function stepsFor(desktop: boolean): Step[] {
  const app = { app: 'PiJu' };

  return [
    { title: t('tour_welcome_title', app), body: t('tour_welcome_body') },
    { title: t('tour_home_title'), body: t('tour_home_body'), at: nav('home') },
    { title: t('tour_mine_title'), body: t('tour_mine_body'), at: nav('mine') },
    { title: t('tour_spaces_title'), body: t('tour_spaces_body'), at: `${nav('spaces')}, ${nav('boards')}` },
    { title: t('tour_plan_title'), body: t('tour_plan_body'), at: nav('plan') },
    // Named by its key, and a phone (the bottom bar in place of the rail) has none.
    ...(boxOf('.app-bottom-bar') === null ? [{ title: t('tour_search_title'), body: t('tour_search_body'), at: nav('search') }] : []),
    { title: t('tour_add_title'), body: t('tour_add_body', app) },
    ...(desktop ? [{ title: t('tour_desktop_title', app), body: t('tour_desktop_body', app) }] : []),
    { title: t('tour_end_title'), body: t('tour_end_body'), at: '.user-menu-button' },
  ];
}

/** Where the first drawn match stands, or null when none is on screen. */
function boxOf(selector: string | undefined): DOMRect | null {
  if (selector === undefined) return null;

  for (const node of document.querySelectorAll<HTMLElement>(selector)) {
    if (node.getBoundingClientRect().width === 0) continue;
    node.scrollIntoView?.({ block: 'nearest' });

    return node.getBoundingClientRect();
  }

  return null;
}

/** Beside the mark when there is room, else above or below it; with no mark, the middle. */
function placeCard(box: DOMRect | null): React.CSSProperties {
  if (box === null) return { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };

  const beside = window.innerWidth - box.right >= CARD + GAP * 2;
  const lower = box.top > window.innerHeight / 2;
  const offset = Math.max(GAP, lower
    ? window.innerHeight - (beside ? box.bottom : box.top - GAP)
    : (beside ? box.top : box.bottom + GAP));

  return {
    ...(beside ? { left: box.right + GAP } : { left: '50%', transform: 'translateX(-50%)' }),
    [lower ? 'bottom' : 'top']: offset,
    // A short window scrolls the card rather than cutting its buttons off.
    maxHeight: window.innerHeight - offset - GAP,
  };
}

export function TourHost({ desktop = false }: { desktop?: boolean }): React.ReactElement | null {
  useTourHost();

  return useTourOpen() ? <Tour desktop={desktop} /> : null;
}

function Tour({ desktop }: { desktop: boolean }): React.ReactElement {
  const [steps] = useState(() => stepsFor(desktop));
  const [at, setAt] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const step = steps[at] as Step;
  const last = at === steps.length - 1;

  useLayoutEffect(() => {
    const measure = (): void => setBox(boxOf(step.at));
    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, [step]);

  // Escape, the page behind made unreachable, and focus back where it was.
  // ⚠️ The sweep is released BEFORE the focus: a node inside `inert` takes none.
  useEffect(() => {
    const opener = document.activeElement;
    const release = openOverlay(endTour, root.current);
    const inerted = sweepInert(root.current);

    return () => {
      release();
      releaseInert(inerted);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[data-testid="tour-next"]')?.focus();
  }, [at]);

  function onKeyDown(event: React.KeyboardEvent): void {
    if (event.key !== 'Tab') return;

    const buttons = Array.from(root.current?.querySelectorAll<HTMLElement>('button') ?? []);
    const to = event.shiftKey ? buttons[buttons.length - 1] : buttons[0];

    if (document.activeElement === (event.shiftKey ? buttons[0] : buttons[buttons.length - 1])) {
      event.preventDefault();
      to?.focus();
    }
  }

  function addFirst(): void {
    endTour();
    // After this card's cleanup has given the focus back, or it would take it from the box.
    setTimeout(() => { openQuickAdd(); }, 0);
  }

  return createPortal(
    <div
      ref={root}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid="tour"
      onKeyDown={onKeyDown}
      style={{ position: 'fixed', inset: 0, zIndex: LAYER, overflow: 'hidden', background: box === null ? 'color-mix(in srgb, var(--shade-deep) 55%, transparent)' : undefined }}
    >
      {box !== null && (
        <div
          aria-hidden="true"
          data-testid="tour-spot"
          style={{
            position: 'fixed', left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8,
            borderRadius: 12, outline: '2px solid var(--accent)',
            boxShadow: '0 0 0 9999px color-mix(in srgb, var(--shade-deep) 55%, transparent)',
          }}
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={{
          boxSizing: 'border-box', position: 'fixed', width: CARD, maxWidth: `calc(100vw - ${GAP * 2}px)`, maxHeight: `calc(100vh - ${GAP * 2}px)`,
          overflowY: 'auto', background: 'var(--surface)', borderRadius: 14, boxShadow: 'var(--shadow-md)', ...placeCard(box),
        }}
      >
        <div aria-live="polite">
          <TourCard
            titleId="tour-title"
            bodyId="tour-body"
            title={step.title}
            body={step.body}
            progress={t('tour_progress', { step: at + 1, total: steps.length })}
            next={last ? { label: t('tour_add_first'), onPress: addFirst } : { label: t('tour_next'), onPress: () => setAt(at + 1) }}
            back={at > 0 ? { label: t('tour_back'), onPress: () => setAt(at - 1) } : undefined}
            leave={{ label: t(last ? 'tour_finish' : 'tour_skip'), onPress: endTour }}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
