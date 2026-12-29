import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Keep the panel's toggle and focus ref together while drawing it in the rail. */
function ArrangeTogglePortal({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const find = () => setSlot(document.querySelector('[data-mine-arrange-tool]'));
    find();
    const observer = new MutationObserver(find);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return slot ? createPortal(children, slot) : children;
}

export const renderArrangeToggle = (node: ReactNode) => <ArrangeTogglePortal>{node}</ArrangeTogglePortal>;
