/**
 * The product's tooltip: one document listener set, no dependency, for the web
 * AND the desktop (`apps/desktop/src/main.tsx` installs it too).
 *
 * An element asks for one with `data-tip="plain text"` — a Tier A component
 * writes `dataSet={{ tip }}`, which react-native-web renders as `data-tip` and
 * a phone ignores. `data-tip-pos` (`top` default, `bottom`, `left`, `right`)
 * and `data-tip-delay` (ms, default 0) are optional. The text is set as
 * `textContent`, never HTML, so it needs no escaping.
 *
 * UIkit's tooltip, redrawn: its default delay (0), position (top), 10px offset,
 * 10px viewport margin, flip to the other side when there is no room, and its
 * scale-up fade (`tooltip.css`). Hides on leave, Escape, scroll and
 * pointerdown. Never on touch. Keyboard focus shows it, as UIkit's did.
 */
import './tooltip.css';

const GAP = 10;
const EDGE = 10;
const OPPOSITE: Record<string, string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

let installed = false;
let keyboard = false;
let anchor: HTMLElement | null = null;
let bubble: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let frame = 0;
let shown = '';

const said = (el: HTMLElement): string => (el.dataset.tip ?? '').replace(/\s+/g, ' ').trim();

/** Take the tooltip down now — for a caller removing its anchor from under the pointer. */
export function hideTip(): void {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  if (anchor && bubble && anchor.getAttribute('aria-describedby') === bubble.id) anchor.removeAttribute('aria-describedby');
  anchor = null;
  bubble?.remove();
  bubble = null;
}

function tipOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
}

/**
 * While shown, each frame: the anchor gone (no pointerout fires for a node
 * removed under a still pointer), its text changed, or the bubble removed
 * from outside — any of them takes the tooltip down.
 */
function watch(): void {
  frame = requestAnimationFrame(() => {
    if (anchor === null || bubble === null) return;
    if (!anchor.isConnected || !bubble.isConnected || said(anchor) !== shown) hideTip();
    else watch();
  });
}

function show(el: HTMLElement): void {
  const text = said(el);
  // Pending, or on screen: nothing to do. A bubble removed from outside is neither.
  if (el === anchor && bubble?.isConnected !== false) return;
  hideTip();
  if (text === '') return;
  anchor = el;
  timer = setTimeout(() => {
    if (!el.isConnected) return;
    bubble = document.createElement('div');
    bubble.className = 'piju-tip';
    bubble.id = 'piju-tip';
    bubble.setAttribute('role', 'tooltip');
    bubble.textContent = text;
    // Inside an open modal `<dialog>`, or the top layer paints over it.
    (el.closest('dialog[open]') ?? document.body).append(bubble);
    if (!el.hasAttribute('aria-describedby')) el.setAttribute('aria-describedby', bubble.id);
    place(el, bubble, el.dataset.tipPos ?? 'top');
    shown = text;
    watch();
  }, Number(el.dataset.tipDelay ?? 0));
}

function place(el: HTMLElement, tip: HTMLElement, pos: string): void {
  const a = el.getBoundingClientRect();
  // offset*, not the rect: the scale-up animation starts at .9.
  const t = { width: tip.offsetWidth, height: tip.offsetHeight };
  const room: Record<string, number> = { top: a.top, bottom: innerHeight - a.bottom, left: a.left, right: innerWidth - a.right };
  let side = pos in OPPOSITE ? pos : 'top';
  const need = (side === 'top' || side === 'bottom' ? t.height : t.width) + GAP + EDGE;
  if (room[side] < need && room[OPPOSITE[side]] > room[side]) side = OPPOSITE[side];
  const across = side === 'top' || side === 'bottom';
  let x = across ? a.left + (a.width - t.width) / 2 : side === 'left' ? a.left - GAP - t.width : a.right + GAP;
  let y = across ? (side === 'top' ? a.top - GAP - t.height : a.bottom + GAP) : a.top + (a.height - t.height) / 2;
  x = Math.max(EDGE, Math.min(x, innerWidth - EDGE - t.width));
  y = Math.max(EDGE, Math.min(y, innerHeight - EDGE - t.height));
  tip.dataset.side = side;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

/** Idempotent. Covers every `[data-tip]`, including ones rendered after this runs. */
export function installTooltips(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const el = tipOf(event.target);
    if (el) show(el);
    else if (anchor) hideTip();
  });
  document.addEventListener('pointerout', (event) => {
    if (anchor && !(event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) hideTip();
  });
  document.addEventListener('pointerdown', () => { keyboard = false; hideTip(); }, true);
  document.addEventListener('keydown', (event) => {
    keyboard = true;
    if (event.key === 'Escape') hideTip();
  }, true);
  document.addEventListener('focusin', (event) => {
    const el = keyboard ? tipOf(event.target) : null;
    if (el) show(el);
  });
  document.addEventListener('focusout', (event) => {
    if (anchor && tipOf(event.target) === anchor) hideTip();
  });
  document.addEventListener('scroll', hideTip, { capture: true, passive: true });
}
