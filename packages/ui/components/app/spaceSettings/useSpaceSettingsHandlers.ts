/**
 * Space settings — every DOM-free handler of the container, shared by the web
 * container (`resources/js/web/app/spaceSettings/SpaceSettingsPanes.tsx`, which
 * the desktop mounts too) and the phone's settings pages. Lifted verbatim; the
 * host injects what differs: the write (`wrote`), the question (`confirm`),
 * the toast (`flash`), the re-read (`reload`), where to go after a delete or a
 * duplicate, and how to hand focus back to a colour dot.
 *
 * ⚠️ LOCAL STATE, RE-SYNCED FROM FRESH PROPS. `sections`/`labels`/`fields`/
 * `publication` are copied into `useState` once and re-synced whenever the host
 * hands a fresh array for one of them (a RELOAD always does). Between two
 * RELOADs, a QUIET write mutates the local copy directly (optimistic on
 * success, reverted on refusal).
 *
 * ⚠️ `renderGen` — every name field is an uncontrolled `TextInput` seeded once
 * from `defaultValue`, so a revert after a REFUSED rename has nowhere to land
 * but a remount: the host wears `renderGen` as the view's `key`. It is bumped
 * after every accepted RELOAD too, deliberately, so every field comes back
 * saying what the SERVER says (see the web container's docblock for the
 * review that kept it).
 */

import { useEffect, useState } from 'react';

import type { SectionDraft } from './SectionsPane';
import type { LabelDraft } from './LabelsPane';
import type { FieldDraft } from './FieldsPane';
import type { ShareDraft } from './SharePane';
import type {
  ColourValue,
  FieldChoice,
  FieldRow,
  FieldType,
  LabelRow,
  Publication,
  SectionRow,
  SpaceDuplicateDraft,
  SpaceSettingsData,
  SpaceTemplateDraft,
} from './types';

type Json = Record<string, unknown>;

export type Wrote = { ok: true; body: Json } | { ok: false; error: string };

/** The web's `ConfirmRequest`, structurally — `confirmThen` fits it as is. */
export interface SettingsConfirm {
  title: string;
  body?: string;
  costs?: string[];
  confirm?: string;
  icon?: string;
  danger?: boolean;
  onConfirm: () => void;
  /** Fires whenever the act did not happen — a decline, or a dialog that refused to open. */
  onCancel?: () => void;
}

export interface SpaceSettingsHandlerPorts {
  /** One write; `queued` counts as accepted. */
  wrote: (path: string, body?: Json) => Promise<Wrote>;
  confirm: (request: SettingsConfirm) => void;
  flash: (message: string, status: 'success' | 'danger') => void;
  /** Ask for the data again; resolves once the fresh data has landed. */
  reload: () => Promise<void>;
  onDeleted: () => void;
  onDuplicated: (space: { id?: number; href: string }) => void;
  /** Focus a colour dot by its id after a close that restores focus. */
  focus?: (domId: string) => void;
}

/**
 * `SpacePublishController::payload()`'s own seven keys, exactly — a write
 * answer's `publication`, `lastViewedAt` included and unread.
 *
 * ⚠️ `seen` IS NOT ONE OF THEM, AND MUST NOT BE INVENTED — see `repainted()`.
 */
interface PublishPayload {
  url: string;
  view: string;
  title: string | null;
  showAssignees: boolean;
  showCompleted: boolean;
  locked: boolean;
  lastViewedAt: string | null;
}

/**
 * The Share pane's REPAINT — a write answer's `publication`, read into the
 * shape `SharePane` draws. `seen` is carried forward from the previous value:
 * the answer never sends it.
 */
function repainted(was: Publication | null, answer: PublishPayload | null, neverSeen: string): Publication | null {
  if (answer === null) return null;

  return {
    url: answer.url,
    view: answer.view,
    title: answer.title ?? '',
    showAssignees: answer.showAssignees,
    showCompleted: answer.showCompleted,
    locked: answer.locked,
    seen: was === null ? neverSeen : was.seen,
  };
}

export function useSpaceSettingsHandlers(props: SpaceSettingsData, ports: SpaceSettingsHandlerPorts) {
  const { text } = props;
  const { wrote, confirm, flash } = ports;

  /* --------------------------------------------------------- local state */

  const [sections, setSections] = useState<SectionRow[]>(props.sections);
  const [labels, setLabels] = useState<LabelRow[]>(props.labels);
  const [fields, setFields] = useState<FieldRow[]>(props.fields);
  const [publication, setPublication] = useState<Publication | null>(props.publication);

  useEffect(() => setSections(props.sections), [props.sections]);
  useEffect(() => setLabels(props.labels), [props.labels]);
  useEffect(() => setFields(props.fields), [props.fields]);
  useEffect(() => setPublication(props.publication), [props.publication]);

  const [renderGen, setRenderGen] = useState(0);
  const bumpRenderGen = (): void => setRenderGen((g) => g + 1);

  /* ------------------------------------------------------- colour popover */

  const [openColour, setOpenColour] = useState<{ key: string; domId: string } | null>(null);

  const onColourOpen = (key: string, domId: string): void => setOpenColour({ key, domId });

  const onColourClose = (domId: string, restoreFocus: boolean): void => {
    setOpenColour(null);

    if (restoreFocus) ports.focus?.(domId);
  };

  /** Ask for this page again, after a write it answered with JSON — the host's `reload` port. */
  const reload = (after?: () => void): void => {
    void ports.reload().then(() => {
      bumpRenderGen();
      after?.();
    });
  };

  /* ------------------------------------------------------------ Sections */

  const [sectionsDraft, setSectionsDraft] = useState<SectionDraft>({ name: '', isDone: false });
  const [sectionsDraftResetKey, setSectionsDraftResetKey] = useState(0);
  const [editingNote, setEditingNote] = useState<number | null>(null);

  /** ⚠️ Reordering is QUIET, not a RELOAD: applied locally, the whole order POSTed, the old one restored on a refusal. */
  const onSectionMove = (id: number, direction: -1 | 1): void => {
    const index = sections.findIndex((s) => s.id === id);

    if (index === -1) return;

    const target = index + direction;

    if (target < 0 || target >= sections.length) return;

    const previous = sections;
    const next = sections.slice();
    const [moved] = next.splice(index, 1);

    next.splice(target, 0, moved);
    setSections(next);

    void wrote(`/spaces/${props.space.id}/sections/reorder`, { section_ids: next.map((s) => s.id) }).then((result) => {
      if (!result.ok) {
        setSections(previous);
        flash(result.error, 'danger');
      }
    });
  };

  const onSectionRename = (id: number, name: string): void => {
    const row = sections.find((s) => s.id === id);

    if (row === undefined) return;

    const previousName = row.name;

    setSections((was) => was.map((s) => (s.id === id ? { ...s, name } : s)));

    void wrote(`/sections/${id}/update`, { name, is_done_section: row.isDone }).then((result) => {
      if (!result.ok) {
        setSections((was) => was.map((s) => (s.id === id ? { ...s, name: previousName } : s)));
        flash(result.error, 'danger');
        bumpRenderGen();
      }
    });
  };

  const onSectionColour = (id: number, value: ColourValue): void => {
    const row = sections.find((s) => s.id === id);

    if (row === undefined) return;

    const previous = row.colour;

    setSections((was) => was.map((s) => (s.id === id ? { ...s, colour: value } : s)));

    void wrote(`/sections/${id}/colour`, { color: value.colored === false ? null : value.hex }).then((result) => {
      if (!result.ok) {
        setSections((was) => was.map((s) => (s.id === id ? { ...s, colour: previous } : s)));
        flash(result.error, 'danger');
      }
    });
  };

  const onSectionToggleDone = (id: number): void => {
    const row = sections.find((s) => s.id === id);

    if (row === undefined) return;

    void wrote(`/sections/${id}/update`, { name: row.name, is_done_section: !row.isDone }).then((result) => {
      if (result.ok) reload();
      else flash(result.error, 'danger');
    });
  };

  const onSectionDelete = (id: number): void => {
    confirm({
      title: text.confirm.section,
      costs: [text.confirm.sectionCost],
      confirm: text.confirm.go,
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void wrote(`/sections/${id}/delete`, {}).then((result) => {
          if (result.ok) reload();
          else flash(result.error, 'danger');
        });
      },
    });
  };

  const onSectionNoteOpen = (id: number): void => setEditingNote(id);
  const onSectionNoteCancel = (): void => setEditingNote(null);

  /**
   * ⚠️ CLOSED FIRST, AND PAINTED OPTIMISTICALLY — `section-note.js:236-250`'s
   * own words, and its reason: "a field that stayed open until the round trip
   * finished would swallow the next press on the row". A refusal puts the
   * stored description back and warns; it does NOT reopen the editor.
   */
  const onSectionNoteSave = (id: number, next: string): void => {
    const previous = sections.find((s) => s.id === id)?.description ?? '';

    setEditingNote(null);
    setSections((was) => was.map((s) => (s.id === id ? { ...s, description: next } : s)));

    void wrote(`/sections/${id}/description`, { description: next }).then((result) => {
      if (result.ok) {
        const saved = typeof result.body.description === 'string' ? result.body.description : next;

        setSections((was) => was.map((s) => (s.id === id ? { ...s, description: saved } : s)));
      } else {
        setSections((was) => was.map((s) => (s.id === id ? { ...s, description: previous } : s)));
        flash(result.error, 'danger');
      }
    });
  };

  const onSectionsDraft = (patch: Partial<SectionDraft>): void => setSectionsDraft((was) => ({ ...was, ...patch }));

  const onSectionAdd = (): void => {
    const name = sectionsDraft.name.trim();

    if (name === '') return;

    void wrote(`/spaces/${props.space.id}/sections`, { name, is_done_section: sectionsDraft.isDone }).then((result) => {
      if (result.ok) {
        reload(() => {
          setSectionsDraft({ name: '', isDone: false });
          setSectionsDraftResetKey((k) => k + 1);
        });
      } else {
        flash(result.error, 'danger');
      }
    });
  };

  /* --------------------------------------------------------------- Labels */

  const [labelsDraft, setLabelsDraft] = useState<LabelDraft>({
    name: '',
    colour: { hex: props.defaultColour, colored: null },
  });
  const [labelsDraftResetKey, setLabelsDraftResetKey] = useState(0);

  const updateLabel = (id: number, name: string, colour: ColourValue): void => {
    const row = labels.find((l) => l.id === id);

    if (row === undefined) return;

    const previous = { name: row.name, colour: row.colour };

    setLabels((was) => was.map((l) => (l.id === id ? { ...l, name, colour } : l)));

    void wrote(`/labels/${id}/update`, { name, color: colour.colored === false ? null : colour.hex }).then((result) => {
      if (!result.ok) {
        setLabels((was) => was.map((l) => (l.id === id ? { ...l, name: previous.name, colour: previous.colour } : l)));
        flash(result.error, 'danger');
        bumpRenderGen();
      }
    });
  };

  const onLabelRename = (id: number, name: string): void => {
    const row = labels.find((l) => l.id === id);

    if (row === undefined) return;

    updateLabel(id, name, row.colour);
  };

  const onLabelColour = (id: number, value: ColourValue): void => {
    const row = labels.find((l) => l.id === id);

    if (row === undefined) return;

    updateLabel(id, row.name, value);
  };

  const onLabelDelete = (id: number): void => {
    confirm({
      title: text.confirm.label,
      costs: [text.confirm.labelCost],
      confirm: text.confirm.go,
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void wrote(`/labels/${id}/delete`, {}).then((result) => {
          if (result.ok) reload();
          else flash(result.error, 'danger');
        });
      },
    });
  };

  const onLabelsDraft = (patch: Partial<LabelDraft>): void => setLabelsDraft((was) => ({ ...was, ...patch }));

  const onLabelAdd = (): void => {
    const name = labelsDraft.name.trim();

    if (name === '') return;

    void wrote(`/spaces/${props.space.id}/labels`, { name, color: labelsDraft.colour.hex }).then((result) => {
      if (result.ok) {
        reload(() => {
          setLabelsDraft({ name: '', colour: { hex: props.defaultColour, colored: null } });
          setLabelsDraftResetKey((k) => k + 1);
        });
      } else {
        flash(result.error, 'danger');
      }
    });
  };

  /* --------------------------------------------------------------- Fields */

  const [fieldsDraft, setFieldsDraft] = useState<FieldDraft>({
    name: '',
    type: (props.fieldTypes[0]?.value as FieldType | undefined) ?? 'text',
    choices: [],
  });
  const [fieldsDraftResetKey, setFieldsDraftResetKey] = useState(0);

  /**
   * One counter per field whose choice labels have to be put BACK into their
   * (uncontrolled) boxes — see `ChoiceEditor.tsx`'s own `resetKey` docblock.
   * Bumped in exactly two places, both in `onFieldChoices`/`saveFieldChoices`.
   */
  const [fieldChoicesResetKeys, setFieldChoicesResetKeys] = useState<Record<number, number>>({});
  const reseedChoices = (id: number): void =>
    setFieldChoicesResetKeys((was) => ({ ...was, [id]: (was[id] ?? 0) + 1 }));

  const onFieldRename = (id: number, name: string): void => {
    const row = fields.find((f) => f.id === id);

    if (row === undefined) return;

    const previousName = row.name;

    setFields((was) => was.map((f) => (f.id === id ? { ...f, name } : f)));

    void wrote(`/fields/${id}/update`, { name }).then((result) => {
      if (!result.ok) {
        setFields((was) => was.map((f) => (f.id === id ? { ...f, name: previousName } : f)));
        flash(result.error, 'danger');
        bumpRenderGen();
      }
    });
  };

  function saveFieldChoices(id: number, name: string, next: FieldChoice[]): void {
    setFields((was) => was.map((f) => (f.id === id ? { ...f, choices: next } : f)));
    // The boxes have to agree with the array they are drawn from — the only
    // bump on the agreeing path; the decline's restore is `onCancel`'s.
    reseedChoices(id);

    void wrote(`/fields/${id}/update`, {
      name,
      options: next.map((c) => ({ label: c.label, color: c.colour.colored === true ? c.colour.hex : null })),
    }).then((result) => {
      if (!result.ok) {
        flash(result.error, 'danger');
        // ⚠️ RELOAD, NOT A LOCAL REVERT — item 13 of the props contract. A
        // choices array is several uncontrolled fields at once; the server's
        // own truth is the simplest thing to trust back into all of them.
        reload();
      }
    });
  }

  /**
   * ⚠️ ITEM 10 OF THE PROPS CONTRACT. `next` only grows when a blank row was
   * just appended (item 11) — a local draft that saves nothing until its label
   * is typed and blurred. Otherwise, any label the server has already accepted
   * that is missing from `next` is a choice quietly going away; the reader is
   * asked before it does, and a decline (or a dialog that refused to open)
   * puts the stored labels back through `onCancel`.
   */
  const onFieldChoices = (id: number, next: FieldChoice[]): void => {
    const row = fields.find((f) => f.id === id);

    if (row === undefined) return;

    if (next.length > row.choices.length) {
      setFields((was) => was.map((f) => (f.id === id ? { ...f, choices: next } : f)));

      return;
    }

    const stillThere = new Set(next.map((c) => c.label));
    const gone = row.choices.map((c) => c.label).filter((label) => label !== '' && !stillThere.has(label));

    if (gone.length > 0) {
      confirm({
        title: text.confirm.choicesGone,
        body: text.confirm.choicesGoneBody,
        costs: gone,
        confirm: text.confirm.choicesGoneGo,
        icon: 'fa-trash',
        danger: true,
        onConfirm: () => saveFieldChoices(id, row.name, next),
        onCancel: () => reseedChoices(id),
      });

      return;
    }

    saveFieldChoices(id, row.name, next);
  };

  const onFieldDelete = (id: number): void => {
    confirm({
      title: text.confirm.field,
      costs: [text.confirm.fieldCost],
      confirm: text.confirm.go,
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void wrote(`/fields/${id}/delete`, {}).then((result) => {
          if (result.ok) reload();
          else flash(result.error, 'danger');
        });
      },
    });
  };

  const onFieldTemplate = (key: string): void => {
    void wrote(`/spaces/${props.space.id}/fields/template`, { template: key }).then((result) => {
      if (result.ok) reload();
      else flash(result.error, 'danger');
    });
  };

  const onFieldsDraft = (patch: Partial<FieldDraft>): void => setFieldsDraft((was) => ({ ...was, ...patch }));

  const onFieldAdd = (): void => {
    const name = fieldsDraft.name.trim();

    if (name === '') return;

    const realChoices = fieldsDraft.choices.filter((c) => c.label.trim() !== '');

    if (fieldsDraft.type === 'select' && realChoices.length === 0) {
      flash(text.warn.needsChoices, 'danger');

      return;
    }

    const body: Json = { name, type: fieldsDraft.type };

    if (fieldsDraft.type === 'select') {
      body.options = realChoices.map((c) => ({
        label: c.label.trim(),
        color: c.colour.colored === true ? c.colour.hex : null,
      }));
    }

    void wrote(`/spaces/${props.space.id}/fields`, body).then((result) => {
      if (result.ok) {
        reload(() => {
          setFieldsDraft({ name: '', type: (props.fieldTypes[0]?.value as FieldType | undefined) ?? 'text', choices: [] });
          setFieldsDraftResetKey((k) => k + 1);
        });
      } else {
        flash(result.error, 'danger');
      }
    });
  };

  /* ----------------------------------------------------------- View tabs */

  const onViewTabToggle = (key: string): void => {
    const nextOn = props.viewTabs.map((row) => (row.key === key ? { ...row, on: !row.on } : row)).filter((row) => row.on).map((row) => row.key);

    void wrote(`/spaces/${props.space.id}/tabs`, { tabs: nextOn }).then((result) => {
      if (result.ok) reload();
      else flash(result.error, 'danger');
    });
  };

  /* -------------------------------------------------------------- Share */

  const [shareDraft, setShareDraft] = useState<ShareDraft>({
    view: props.publication?.view ?? props.publishViews[0]?.value ?? '',
    title: props.publication?.title ?? '',
    showAssignees: props.publication?.showAssignees ?? false,
    showCompleted: props.publication?.showCompleted ?? false,
    passphrase: '',
    clearPassphrase: false,
  });
  const [shareBusy, setShareBusy] = useState(false);
  const [sharePassphraseResetKey, setSharePassphraseResetKey] = useState(0);

  const onShareDraft = (patch: Partial<ShareDraft>): void => setShareDraft((was) => ({ ...was, ...patch }));

  const onShareSave = (): void => {
    const body: Json = {
      view: shareDraft.view,
      title: shareDraft.title,
      show_assignees: shareDraft.showAssignees,
      show_completed: shareDraft.showCompleted,
      clear_passphrase: shareDraft.clearPassphrase,
    };

    // ⚠️ OMITTED ENTIRELY WHEN EMPTY, NEVER `''` — `SpacePublishController`
    // reads `$request->has('passphrase')`, so an empty string would be read
    // as "set the passphrase to nothing" rather than "leave it alone".
    if (shareDraft.passphrase !== '') body.passphrase = shareDraft.passphrase;

    setShareBusy(true);

    void wrote(`/spaces/${props.space.id}/publish`, body).then((result) => {
      setShareBusy(false);
      setSharePassphraseResetKey((k) => k + 1);
      setShareDraft((was) => ({ ...was, passphrase: '', clearPassphrase: false }));

      if (result.ok) {
        const answer = (result.body.publication as PublishPayload | null | undefined) ?? null;

        setPublication((was) => repainted(was, answer, text.share.neverSeen));
        flash(text.share.saved, 'success');
      } else {
        flash(result.error, 'danger');
      }
    });
  };

  const onShareRegenerate = (): void => {
    confirm({
      title: text.share.regenerateConfirm,
      confirm: text.share.regenerateGo,
      icon: 'fa-rotate',
      // ⚠️ `danger`, EXACTLY AS `space-publish.js:246-251` SENDS IT (checklist
      // item 51): the tone paints the agreeing button brick AND focuses the
      // way OUT — this invalidates every link already sent.
      danger: true,
      onConfirm: () => {
        setShareBusy(true);

        void wrote(`/spaces/${props.space.id}/publish/regenerate`, {}).then((result) => {
          setShareBusy(false);

          if (result.ok) {
            const answer = (result.body.publication as PublishPayload | null | undefined) ?? null;

            setPublication((was) => repainted(was, answer, text.share.neverSeen));
            flash(text.share.regenerated, 'success');
          } else {
            flash(result.error, 'danger');
          }
        });
      },
    });
  };

  const onShareRevoke = (): void => {
    confirm({
      title: text.share.revokeConfirm,
      confirm: text.share.revokeGo,
      icon: 'fa-ban',
      danger: true,
      onConfirm: () => {
        setShareBusy(true);

        void wrote(`/spaces/${props.space.id}/publish/delete`, {}).then((result) => {
          setShareBusy(false);

          if (result.ok) {
            setPublication(null);
            flash(text.share.revoked, 'success');
          } else {
            flash(result.error, 'danger');
          }
        });
      },
    });
  };

  /* --------------------------------------------------------------- Space */

  const onSpaceArchive = (): void => {
    void wrote(`/spaces/${props.space.id}/archive`, {}).then((result) => {
      if (result.ok) reload();
      else flash(result.error, 'danger');
    });
  };

  const onSpaceRestore = (): void => {
    void wrote(`/spaces/${props.space.id}/restore`, {}).then((result) => {
      if (result.ok) reload();
      else flash(result.error, 'danger');
    });
  };

  const onSpaceDelete = (): void => {
    confirm({
      title: text.confirm.space,
      body: text.confirm.spaceBody,
      confirm: text.confirm.go,
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void wrote(`/spaces/${props.space.id}/delete`, {}).then((result) => {
          if (!result.ok) flash(result.error, 'danger');
          else ports.onDeleted();
        });
      },
    });
  };

  const onSpaceDuplicate = (draft: SpaceDuplicateDraft): void => {
    void wrote(`/spaces/${props.space.id}/duplicate`, {
      name: draft.name,
      parts: draft.parts,
      copy_access: draft.copyAccess,
    }).then((result) => {
      if (!result.ok) {
        flash(result.error, 'danger');

        return;
      }

      const space = result.body.space as { id?: number; href?: string } | undefined;
      const href = typeof space?.href === 'string' ? space.href : null;

      if (href !== null) {
        ports.onDuplicated({ id: typeof space?.id === 'number' ? space.id : undefined, href });

        return;
      }

      flash(text.warn.saveFailed, 'danger');
    });
  };

  const onSpaceSaveTemplate = async (draft: SpaceTemplateDraft): Promise<void> => {
    const result = await wrote(`/spaces/${props.space.id}/template`, {
      name: draft.name,
      description: draft.description === '' ? undefined : draft.description,
      parts: draft.parts,
    });

    if (result.ok) {
      flash(text.space.templateSaved, 'success');

      return;
    }

    flash(result.error, 'danger');
    throw new Error(result.error);
  };

  const data: SpaceSettingsData = {
    space: props.space,
    backHref: props.backHref,
    crumb: props.crumb,
    visibilityLabel: props.visibilityLabel,
    canEdit: props.canEdit,
    canManage: props.canManage,
    tabs: props.tabs,
    sections,
    labels,
    fields,
    fieldTypes: props.fieldTypes,
    fieldTemplates: props.fieldTemplates,
    viewTabs: props.viewTabs,
    publication,
    publishViews: props.publishViews,
    palette: props.palette,
    defaultColour: props.defaultColour,
    caps: props.caps,
    text,
  };

  return {
    data,
    renderGen,
    /** The open dot, with its id — the web's document listener closes it. */
    openColourSlot: openColour,
    closeColour: (): void => setOpenColour(null),
    view: {
      openColour: openColour?.key ?? null,
      onColourOpen,
      onColourClose,
      sectionsDraft,
      sectionsDraftResetKey,
      editingNote,
      onSectionMove,
      onSectionRename,
      onSectionColour,
      onSectionToggleDone,
      onSectionDelete,
      onSectionNoteOpen,
      onSectionNoteSave,
      onSectionNoteCancel,
      onSectionsDraft,
      onSectionAdd,
      labelsDraft,
      labelsDraftResetKey,
      onLabelRename,
      onLabelColour,
      onLabelDelete,
      onLabelsDraft,
      onLabelAdd,
      fieldsDraft,
      fieldsDraftResetKey,
      fieldChoicesResetKeys,
      onFieldRename,
      onFieldChoices,
      onFieldDelete,
      onFieldTemplate,
      onFieldsDraft,
      onFieldAdd,
      onViewTabToggle,
      shareDraft,
      shareBusy,
      sharePassphraseResetKey,
      onShareDraft,
      onShareSave,
      onShareRegenerate,
      onShareRevoke,
      onSpaceArchive,
      onSpaceRestore,
      onSpaceDelete,
      onSpaceDuplicate,
      onSpaceSaveTemplate,
    },
  };
}
