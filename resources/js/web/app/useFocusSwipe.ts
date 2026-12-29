/** Shared browser/desktop gesture. Inputs, links, brief selection and scrolling stay native. */
import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent } from 'react';
import './focus-gestures.css';

export function useFocusSwipe({ enabled, onNext, onPrevious }: {
  enabled: boolean; onNext?: () => void; onPrevious?: () => void;
}) {
  const drag = useRef<{
    x: number; y: number; card: HTMLElement; root: HTMLDivElement; original: string;
    preview: HTMLElement | null; previewOriginal: string; previewStart: string; fromPreview: boolean;
  } | null>(null);
  const suppressClickUntil = useRef(0);
  const reset = () => {
    const was = drag.current;
    if (was) {
      delete was.root.dataset.focusDragging;
      delete was.root.dataset.focusPreviewDragging;
      was.card.style.transform = was.original;
      if (was.preview) was.preview.style.transform = was.previewOriginal;
    }
    drag.current = null;
    return was;
  };
  return {
    style: { touchAction: 'pan-y' },
    'data-focus-swipe': enabled ? 'true' : undefined,
    onClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
      if (event.detail > 0 && Date.now() < suppressClickUntil.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!enabled || event.button !== 0 || !event.isPrimary) return;
      suppressClickUntil.current = 0;
      const target = event.target as HTMLElement;
      const fromPreview = target.closest<HTMLElement>('[data-testid="focus-next-preview"]');
      if (fromPreview && !onNext) return;
      if (!fromPreview && target.closest('button, a, input, textarea, select, [role="button"], [role="link"], [contenteditable], [data-testid="focus-description"]')) return;
      const card = fromPreview
        ? event.currentTarget.querySelector<HTMLElement>('[data-testid="focus-card"]')
        : target.closest<HTMLElement>('[data-testid="focus-card"]');
      if (!card || (!fromPreview && target !== card && !target.matches('[data-testid="focus-card-content"], [data-testid="focus-card-scroll"]') && !target.closest('[data-testid="focus-title"], [data-testid="focus-meta"]'))) return;
      const preview = event.currentTarget.querySelector<HTMLElement>('[data-testid="focus-next-preview"]');
      drag.current = {
        x: event.clientX, y: event.clientY, card, root: event.currentTarget, original: card.style.transform,
        preview, previewOriginal: preview?.style.transform ?? '',
        previewStart: preview ? getComputedStyle(preview).transform : '', fromPreview: !!fromPreview,
      };
      if (preview) preview.style.transform = drag.current.previewStart;
      event.currentTarget.dataset.focusDragging = 'true';
      if (fromPreview) event.currentTarget.dataset.focusPreviewDragging = 'true';
      event.currentTarget.setPointerCapture(event.pointerId);
      if (event.pointerType === 'mouse') event.preventDefault();
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const was = drag.current;
      if (!was) return;
      if (!enabled) { reset(); return; }
      const dx = event.clientX - was.x, dy = event.clientY - was.y;
      if (Math.abs(dy) > Math.abs(dx) + 10) { reset(); return; }
      const allowed = dx < 0 ? onNext : !was.fromPreview && onPrevious;
      const distance = allowed ? dx : dx / 5;
      was.card.style.transform = `translateX(${distance}px)`;
      if (was.preview && dx < 0) {
        was.root.dataset.focusPreviewDragging = 'true';
        was.preview.style.transform = `translateX(${distance}px) ${was.previewStart === 'none' ? '' : was.previewStart}`.trim();
      }
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const was = drag.current;
      if (!was) return;
      const dx = event.clientX - was.x, dy = event.clientY - was.y;
      if (Math.abs(dx) > 6) suppressClickUntil.current = Date.now() + 500;
      if (enabled && Math.abs(dx) >= 80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        // Let the swap animation capture the dragged positions before releasing them.
        (dx < 0 ? onNext : !was.fromPreview ? onPrevious : undefined)?.();
      }
      if (enabled && was.fromPreview && Math.abs(dx) <= 6 && Math.abs(dy) <= 6) {
        suppressClickUntil.current = Date.now() + 500;
        onNext?.();
      }
      reset();
    },
    onPointerCancel: reset,
    onLostPointerCapture: reset,
  };
}
