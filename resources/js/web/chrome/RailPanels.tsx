/**
 * The panels the rail's rows open, and the workspace lens's own list — moved
 * out of `Rail.tsx` unchanged so the desktop's rail host mounts the same list
 * the web does. Nothing here imports Inertia.
 */

import React, { useEffect, useState } from 'react';

import { Flyout } from './Flyout';
import type { ChromeLensOption } from './types';

/**
 * The panel a rail row opens, hung off the row the portable component drew.
 *
 * ⚠️ THE ANCHOR IS FOUND BY ITS MARK RATHER THAN HELD AS A REF, because the
 * row belongs to a component that has no DOM node to hand out — `@piju/ui`'s
 * `Pressable` forwards one, but a Tier A component may not name the type. The
 * mark is the component's own (`data-rail-more`, `data-rail-lens-btn`), stated
 * in its docblock as a handle rather than a test hook, and the lookup is
 * scoped to this rail's own `<aside>` so a second rail on the page could not be
 * measured against.
 */
export function PanelHost({
  band,
  mark,
  open,
  onClose,
  className,
  children,
}: {
  band: React.RefObject<HTMLElement | null>;
  mark: string;
  open: boolean;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement | null {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setAnchor(band.current?.querySelector<HTMLElement>(`[${mark}]`) ?? null);
  }, [band, mark, open]);

  return (
    <Flyout open={open} anchor={anchor} onClose={onClose} className={className}>
      {children}
    </Flyout>
  );
}

/**
 * A workspace's mark, wherever one is named beside a glyph inside a panel.
 *
 * ⚠️ `aria-hidden`, AND AN EMPTY `alt`. The mark sits beside the workspace's
 * NAME everywhere it is drawn, so a screen reader announcing it says the same
 * thing twice — and "image" for a logo is worse than silence.
 */
export function WorkspaceMark({ image, fallback }: { image: string | null; fallback: string }): React.ReactElement {
  if (image !== null) {
    return (
      <img
        className="app-workspace-mark"
        src={image}
        width={20}
        height={20}
        loading="lazy"
        decoding="async"
        alt=""
        aria-hidden="true"
      />
    );
  }

  return <i className={fallback} aria-hidden="true" />;
}

/**
 * The lens's list of workspaces, `All workspaces` first.
 *
 * ⚠️ `onChoose` IS FOR A HOST WITH NO SERVER TO ASK. Absent, every option is a
 * full load of its `href` — the web's rule: the pages that narrow answer
 * `?workspace=` on the server. The desktop passes it, and the press stays in
 * the page.
 */
export function LensPanel({
  band,
  open,
  onClose,
  options,
  onChoose,
}: {
  band: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  options: ChromeLensOption[];
  onChoose?: (id: number | null) => void;
}): React.ReactElement {
  return (
    <PanelHost band={band} mark="data-rail-lens-btn" open={open} onClose={onClose} className="app-rail-lens-drop">
      <ul className="uk-nav uk-dropdown-nav app-rail-lens-menu">
        {options.map((option) => (
          <li key={option.id ?? 'all'} className={option.current ? 'uk-active' : undefined}>
            {/* ⚠️ A FULL LOAD, ALWAYS, ON THE WEB. Every option is this page
                again under a different `?workspace=`, which is the server's
                answer to give. */}
            <a
              href={option.href}
              aria-current={option.current ? 'true' : undefined}
              onClick={
                onChoose === undefined
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      onClose();
                      onChoose(option.id);
                    }
              }
            >
              <WorkspaceMark
                image={option.image}
                fallback={option.id === null ? 'fas fa-city' : 'fas fa-building'}
              />{' '}
              {option.name}
            </a>
          </li>
        ))}
      </ul>
    </PanelHost>
  );
}
