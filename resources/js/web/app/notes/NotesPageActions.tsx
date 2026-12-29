/**
 * The Notes page bar's own actions: a "New note" split button (the link, and a
 * chevron menu — blank note, from a template, import a file) and a ⋯ menu
 * ("Deleted notes", and "Select" where the host offers bulk select). Tier B —
 * web and desktop both mount it.
 *
 * ⚠️ IMPORT IS A `<label>` OVER A REAL `<input type="file">`, never a button
 * calling `.click()` on one: the file picker opens only from a genuine gesture,
 * and a programmatic click is what browsers refuse. Clipped by
 * `.tasks-notes-import-input`, not `hidden`, so it stays in the tab order.
 *
 * ⚠️ THE PAGE BAR IS OUTSIDE THE SCREEN ROOT'S LINK LISTENER, so the two links
 * here soft-visit through `onVisit` themselves (`handleVisit` leaves ⌘/shift
 * clicks to the browser). Without `onVisit` they are plain anchors.
 */

import React, { useEffect, useRef, useState } from 'react';

import { handleVisit } from '../../nav';

export interface NotesPageActionsLabels {
  newNote: string;
  blankNote: string;
  importFile: string;
  more: string;
  deleted: string;
  /** Only read when `onSelect` is given. */
  select?: string;
  /** Only read when `onManageTemplates` is given. */
  manageTemplates?: string;
}

export interface NotesPageActionsProps {
  /** `null` hides the whole split button — nowhere to write a note. */
  newNoteHref: string | null;
  labels: NotesPageActionsLabels;
  /** A soft visit for the two links; absent, they are plain anchors. */
  onVisit?: (href: string) => void;
  /** Drawn inside the New note menu (the host's `NoteTemplates`); `close` shuts the menu. */
  templates?: ((close: () => void) => React.ReactNode) | null;
  /** Absent, there is no Import item. */
  onImportFiles?: ((event: React.ChangeEvent<HTMLInputElement>) => void) | null;
  importAccept?: string;
  importHint?: string;
  /** "Deleted notes": a link, or a callback where the host has no URL for it. */
  deletedHref?: string | null;
  onOpenDeleted?: () => void;
  /** Bulk select; absent, the ⋯ menu offers no Select item. */
  onSelect?: () => void;
  /** "Manage templates…"; absent, the ⋯ menu offers no such item. */
  onManageTemplates?: () => void;
}

type Open = 'new' | 'more' | null;

export function NotesPageActions(props: NotesPageActionsProps): React.ReactElement {
  const { labels, newNoteHref, onVisit } = props;
  const [open, setOpen] = useState<Open>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const close = (): void => setOpen(null);

  useEffect(() => {
    if (open === null) return undefined;

    const press = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(null);
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(null);
      root.current?.querySelector<HTMLElement>(`[data-menu-toggle="${open}"]`)?.focus();
    };

    document.addEventListener('pointerdown', press, true);
    document.addEventListener('keydown', key);

    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const toggle = (which: Exclude<Open, null>): void => setOpen((was) => (was === which ? null : which));
  // A `#` href (desktop's `#compose`) is no page a new tab could open: every
  // click of it, ⌘ or not, is the host's.
  const link = (href: string) => {
    const go = onVisit === undefined ? undefined : handleVisit(href, onVisit);

    return (event: React.MouseEvent<HTMLAnchorElement>): void => {
      close();
      if (onVisit !== undefined && href.startsWith('#')) {
        event.preventDefault();
        onVisit(href);
        return;
      }
      go?.(event);
    };
  };

  return (
    <div className="notes-actions" ref={root} data-testid="notes-page-actions">
      {newNoteHref !== null && (
        <div className="notes-actions-pop notes-actions-split">
          <a className="nl-btn nl-btn-primary nl-btn-sm" href={newNoteHref} onClick={link(newNoteHref)} data-testid="notes-new">
            <i className="fas fa-plus" aria-hidden="true" />
            {labels.newNote}
          </a>
          <button
            type="button"
            className="nl-btn nl-btn-primary nl-btn-sm"
            aria-label={labels.newNote}
            aria-haspopup="menu"
            aria-expanded={open === 'new'}
            data-menu-toggle="new"
            onClick={() => toggle('new')}
            data-testid="notes-new-toggle"
          >
            <i className="fas fa-chevron-down" aria-hidden="true" />
          </button>
          {open === 'new' && (
            <div className="tasks-menu" role="menu" data-testid="notes-new-menu">
              <a className="tasks-menu-item" role="menuitem" href={newNoteHref} onClick={link(newNoteHref)} data-testid="notes-new-blank">
                <i className="fas fa-file" aria-hidden="true" />
                <span>{labels.blankNote}</span>
              </a>
              {props.templates?.(close)}
              {props.onImportFiles != null && (
                <label className="tasks-menu-item tasks-notes-import" role="menuitem" title={props.importHint} data-testid="notes-import">
                  <i className="fas fa-file-arrow-up" aria-hidden="true" />
                  <span>{labels.importFile}</span>
                  <input
                    type="file"
                    multiple
                    accept={props.importAccept}
                    className="tasks-notes-import-input"
                    onChange={(event) => {
                      props.onImportFiles?.(event);
                      close();
                    }}
                    data-testid="notes-import-input"
                  />
                </label>
              )}
            </div>
          )}
        </div>
      )}

      <div className="notes-actions-pop">
        <button
          type="button"
          className="nl-btn nl-btn-ghost nl-btn-sm"
          id="notes-more-toggle"
          aria-label={labels.more}
          title={labels.more}
          aria-haspopup="menu"
          aria-expanded={open === 'more'}
          data-menu-toggle="more"
          onClick={() => toggle('more')}
          data-testid="notes-more-toggle"
        >
          <i className="fas fa-ellipsis" aria-hidden="true" />
        </button>
        {open === 'more' && (
          <div className="tasks-menu" role="menu" data-testid="notes-more-menu">
            {props.onSelect !== undefined && (
              <button type="button" className="tasks-menu-item" role="menuitem" onClick={() => { close(); props.onSelect?.(); }} data-testid="notes-select">
                <i className="fas fa-square-check" aria-hidden="true" />
                <span>{labels.select ?? ''}</span>
              </button>
            )}
            {props.onManageTemplates !== undefined && (
              <button type="button" className="tasks-menu-item" role="menuitem" onClick={() => { close(); props.onManageTemplates?.(); }} data-testid="notes-manage-templates">
                <i className="fas fa-copy" aria-hidden="true" />
                <span>{labels.manageTemplates ?? ''}</span>
              </button>
            )}
            {props.deletedHref != null ? (
              <a className="tasks-menu-item" role="menuitem" href={props.deletedHref} onClick={close} data-testid="notes-deleted">
                <i className="fas fa-trash-can" aria-hidden="true" />
                <span>{labels.deleted}</span>
              </a>
            ) : props.onOpenDeleted !== undefined && (
              <button type="button" className="tasks-menu-item" role="menuitem" onClick={() => { close(); props.onOpenDeleted?.(); }} data-testid="notes-deleted">
                <i className="fas fa-trash-can" aria-hidden="true" />
                <span>{labels.deleted}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
