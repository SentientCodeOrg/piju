/**
 * The "Note templates" modal (D3 of dev-docs/2026-10-02-notes-bigger-items.md):
 * every template the reader can see, and for the ones they manage Edit (name,
 * title AND body), Rename and Delete. Tier B — web and desktop both mount it,
 * each handing its own rows, writes and body editor.
 *
 * ⚠️ THE FRAME IS `FolderShareDialogHost`'s, NOT A SECOND ONE: the portal, the
 * scroll lock, the `inert` page, Escape, the focus trap and the focus restore
 * are already there, and it is already spared by the confirm dialog's fences.
 *
 * ⚠️ THE BODY EDITOR IS A SLOT (`editor`), because the two hosts mount different
 * rich boxes — the web's `TaskRichBox` over a server-rendered seed, the desktop's
 * `RichBox` over `@piju/core`'s prose — and both need their hidden mirror field
 * or the box saves nothing. The slot reports each change through `onChange`;
 * Save posts only the fields that differ from the row as the form opened — a
 * stale form after a quick re-edit must not revert the previous edit — and the
 * body only if the slot reported one.
 */

import React, { useRef, useState } from 'react';

import { FolderShareDialogHost } from './FolderShareDialogHost';

export interface TemplateDialogRow {
  key: string;
  /** The workspace's name, drawn as a heading when the reader has more than one. */
  workspace: string | null;
  name: string;
  title: string;
  body: string;
  /** The body rendered — the web's seed; the desktop renders its own. */
  html?: string;
  canManage: boolean;
}

export interface TemplateFields {
  name: string;
  title: string;
  body: string;
}

export interface NoteTemplatesDialogProps {
  /** Null while the host is still reading them. */
  rows: TemplateDialogRow[] | null;
  labels: {
    title: string;
    empty: string;
    edit: string;
    rename: string;
    delete: string;
    name: string;
    titleField: string;
    body: string;
    save: string;
    cancel: string;
    close: string;
  };
  /** Writes need a connection (desktop offline); false greys Edit, Rename and Delete. */
  canWrite?: boolean;
  /** The body box for one row; call `onChange` with the Markdown on every change. `null` while its words are not here yet. */
  editor: ((row: TemplateDialogRow, onChange: (markdown: string) => void) => React.ReactNode) | null;
  /** Only what changed. True when it saved; the dialog goes back to the list. */
  onSave: (row: TemplateDialogRow, fields: Partial<TemplateFields>) => Promise<boolean>;
  onRename: (key: string) => void;
  onDelete: (key: string) => void;
  onClose: () => void;
  /** The control that opened it — where focus returns. */
  openerId: string;
}

/** `PromptDialog`'s own label and field, as inline style (a Tier B file has no RNW StyleSheet to share). */
const LABEL: React.CSSProperties = { fontSize: 11.84, fontWeight: 600, color: 'var(--muted)' };
const FIELD: React.CSSProperties = {
  boxSizing: 'border-box', width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)',
  background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13.6,
};

const TITLE_ID = 'note-templates-dialog-title';

export function NoteTemplatesDialog(props: NoteTemplatesDialogProps): React.ReactElement {
  const { rows, labels, onClose } = props;
  const canWrite = props.canWrite !== false;
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  /** Null until the body box reports a change: no box, or no edit, means no `body` on the wire. */
  const body = useRef<string | null>(null);
  const one = editing === null ? undefined : rows?.find((row) => row.key === editing);

  const start = (row: TemplateDialogRow): void => {
    body.current = null;
    setEditing(row.key);
  };
  const save = (row: TemplateDialogRow): void => {
    const name = (nameRef.current?.value ?? row.name).trim();
    const title = (titleRef.current?.value ?? row.title).trim();
    const sent: Partial<TemplateFields> = {};
    if (name !== '' && name !== row.name) sent.name = name;
    if (title !== row.title) sent.title = title;
    if (body.current !== null && body.current !== row.body) sent.body = body.current;
    if (Object.keys(sent).length === 0) { setEditing(null); return; }
    setSaving(true);
    void props.onSave(row, sent)
      .then((ok) => { if (ok) setEditing(null); })
      .finally(() => setSaving(false));
  };

  const heading = (text: string): React.ReactElement => (
    <div className="tasks-menu-item" style={{ fontWeight: 600, cursor: 'default', color: 'var(--ink)' }}>{text}</div>
  );
  const tool = (glyph: string, label: string, onClick: () => void, testid: string): React.ReactElement => (
    <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" aria-label={label} data-tip={label} disabled={!canWrite} onClick={onClick} data-testid={testid}>
      <i className={glyph} aria-hidden="true" />
    </button>
  );
  const withWorkspaces = rows !== null && new Set(rows.map((row) => row.workspace)).size > 1;

  return (
    <FolderShareDialogHost titleId={TITLE_ID} openerId={props.openerId} onClose={onClose}>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="note-templates-dialog">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 id={TITLE_ID} style={{ flex: 1, margin: 0, fontSize: 17, lineHeight: '24px', fontWeight: 700, color: 'var(--ink)' }}>{one === undefined ? labels.title : labels.edit}</h2>
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" aria-label={labels.close} data-tip={labels.close} onClick={onClose} data-testid="note-templates-close">
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </div>

        {one === undefined ? (
          <div role="list" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {rows !== null && rows.length === 0 && <p style={{ margin: 0, opacity: 0.7 }} data-testid="note-templates-empty">{labels.empty}</p>}
            {rows?.map((row, at) => (
              <React.Fragment key={row.key}>
                {withWorkspaces && row.workspace !== null && row.workspace !== rows[at - 1]?.workspace && heading(row.workspace)}
                <div role="listitem" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ flex: 1, minWidth: 0, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '6px 10px' }}>{row.name}</span>
                  {row.canManage && (
                    <>
                      {tool('fas fa-pen-to-square', labels.edit, () => start(row), `note-templates-edit-${row.key}`)}
                      {tool('fas fa-i-cursor', labels.rename, () => props.onRename(row.key), `note-templates-rename-${row.key}`)}
                      {tool('fas fa-trash', labels.delete, () => props.onDelete(row.key), `note-templates-delete-${row.key}`)}
                    </>
                  )}
                </div>
              </React.Fragment>
            ))}
          </div>
        ) : (
          // Keyed by the row, so another row's edit never inherits these fields.
          <div key={one.key} style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="note-templates-form">
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={LABEL}>{labels.name}</span>
              <input ref={nameRef} style={FIELD} defaultValue={one.name} maxLength={120} data-testid="note-templates-name" />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={LABEL}>{labels.titleField}</span>
              <input ref={titleRef} style={FIELD} defaultValue={one.title} maxLength={200} data-testid="note-templates-title" />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={LABEL}>{labels.body}</span>
              <div style={{ border: '1px solid var(--line)', borderRadius: 10, background: 'var(--surface)' }}>
                {props.editor?.(one, (markdown) => { body.current = markdown; })}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => setEditing(null)} data-testid="note-templates-cancel">{labels.cancel}</button>
              <button type="button" className="nl-btn nl-btn-primary nl-btn-sm" disabled={saving || !canWrite} onClick={() => save(one)} data-testid="note-templates-save">{labels.save}</button>
            </div>
          </div>
        )}
      </div>
    </FolderShareDialogHost>
  );
}
