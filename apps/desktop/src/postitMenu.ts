/**
 * A native post-it's colour menu, kept inside its window (owner report B).
 * On the web the page scrolls past a tall menu; a post-it window is the box,
 * so in a short one the menu ran off its bottom edge. It opens below the
 * palette button, or above it when there is more room there, capped at the
 * room it has and scrolled past that. The web's in-page post-it is untouched.
 */

/** The gap the sheet's `margin-top: .25rem` leaves, plus as much again from the window's edge. */
const GAP = 8;

export function fitColourMenu(menu: HTMLElement): void {
  const button = menu.parentElement?.getBoundingClientRect();
  if (!button) return;
  const below = window.innerHeight - button.bottom - GAP;
  const above = button.top - GAP;
  const up = menu.scrollHeight > below && above > below;
  Object.assign(menu.style, up
    ? { top: 'auto', bottom: '100%', marginTop: '0', marginBottom: '.25rem' }
    : { top: '', bottom: '', marginTop: '', marginBottom: '' });
  // Border-box, or the sheet's padding and border hang 10px past the cap.
  menu.style.boxSizing = 'border-box';
  menu.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  menu.style.overflowY = 'auto';
}

/** Every time a colour menu opens (`hidden` comes off), it is fitted. */
export function fitColourMenus(root: Node = document.body): MutationObserver {
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const menu = record.target;
      if (menu instanceof HTMLElement && menu.hasAttribute('data-postit-colours') && !menu.hidden) fitColourMenu(menu);
    }
  });
  observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  return observer;
}
