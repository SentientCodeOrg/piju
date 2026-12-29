const installed = new WeakMap<Document, () => void>();

function targetOf(document: Document, button: Element): HTMLElement | null {
  return document.getElementById(button.getAttribute('aria-controls') ?? '');
}

function draw(document: Document, button: Element, expanded: boolean): void {
  const target = targetOf(document, button);

  if (target !== null) target.hidden = !expanded;

  button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  const label = button.getAttribute(expanded ? 'data-hint-hide' : 'data-hint-show') ?? '';

  if (label !== '') {
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
  }
}

/** Install the layout's delegated hint disclosure once for this document. */
export function installHint(document: Document = window.document): () => void {
  const existing = installed.get(document);
  if (existing !== undefined) return existing;

  const onClick = (event: MouseEvent): void => {
    const origin = event.target;
    const button = origin instanceof Element ? origin.closest('[data-hint-toggle]') : null;
    if (button === null) return;

    event.preventDefault();
    draw(document, button, button.getAttribute('aria-expanded') !== 'true');
  };
  const stop = (): void => {
    document.removeEventListener('click', onClick);
    installed.delete(document);
  };

  document.addEventListener('click', onClick);
  installed.set(document, stop);

  return stop;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') installHint(document);
