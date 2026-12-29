/**
 * The web's rich editor, mounted straight into the desktop's DOM — D3 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`. `TaskRichBox.tsx`'s
 * shape: a hidden `<textarea>` the editor mirrors into, a host `<div>`, and
 * `mountRichBox()` in a layout effect keyed on the box id alone, with every
 * port answered from this device (`useDesktopProse`, core, the flash).
 *
 * ⚠️ THE BASELINE, NOT "AN `input` FIRED". The baseline is the stored text the
 * box was filled with; since phase 1 the editor's `mirror()` hands that text
 * back verbatim while the box still spells it, so `field.value !== baseline`
 * is exactly "somebody changed it". A commit (`change`) saves only then, and a
 * save moves the baseline. Several edits commit with no `input` (a block
 * move, a link-title fill), which is why drafts are fed by `change` too.
 *
 * ⚠️ UNMOUNT SAVES EXPLICITLY, THEN UNWIRES. Chromium's blur-on-removal
 * would commit too, but WKWebView need not fire it, so it is ignored here.
 *
 * ⚠️ A FRESH PROJECTION REACHES A MOUNTED BOX ONLY WHEN the stored text
 * changed, the box is not focused and it is clean — otherwise it is left
 * alone, as the web leaves it. A `fill()` under somebody typing replaces
 * their text and their undo stack.
 */

import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from 'react';
import { toHtml } from '@piju/core/prose/html';
import { AttachmentError, type Pickable } from '@piju/core/wire/attachments';
import type { ProseBoxPorts, RoomEvent, RoomPort, StoredEvent } from '../../../../resources/js/web/proseEditor/types';
import { loadEditorModule, mountEditorBox } from '../../../../resources/js/web/editorBox';
import { flash } from '../chrome/FlashHost';
import { pickAttachmentFile } from '../platform/attachments';
import { richWords, seedContext, type DesktopProse } from './ProseHtml';
import { useLinkClicks } from './links';
import { standInImages } from './images';

export interface RichBoxHandle {
  /** What the box says now — the hidden field, read at press time. */
  value(): string;
  /** Empty it, after a send. */
  clear(): void;
  /** The caller's own button saved this text: it is the baseline now. */
  saved(markdown: string): void;
  /** The text this box was edited FROM — what a save of `value()` now sends as its base. */
  base(): string;
}

export interface RichBoxProps {
  /** `desktop-{tenant}-{id}-{field}`; `fill()` finds the box by id. */
  id: string;
  kind: 'description' | 'comment' | 'commentEdit' | 'note';
  stored: string;
  draft?: string;
  /**
   * The stored text `draft` was started from (notes D3, O1): seeded from a
   * draft, the box was edited from THAT, not from `stored` — a pull may have
   * moved it since. Absent: `stored`.
   */
  draftBase?: string;
  prose: DesktopProse;
  /** The note being written, left out of its own `/` notes. */
  exclude?: number;
  /** Every keystroke and commit; `undefined` once the box says what is stored again. `base` is what it is edited from — kept beside a draft. */
  onDraft?(markdown: string | undefined, base: string): void;
  /**
   * Absent: the caller saves with its own button, reading `handle`. `base` is
   * the text the reader edited FROM, the edit's conflict check. A `false`
   * answer (refused) puts the baseline and the draft back, so it retries.
   * `fork`: text a live room never stored, kept as a copy (§4.5).
   */
  onSave?(markdown: string, base: string, fork?: boolean): Promise<boolean | void> | void;
  onSubtask?(title: string): void;
  /** Online only; throws `AttachmentError` with the sentence to show. */
  onUpload?(file: Pickable): Promise<{ id: number; name: string }>;
  /** A task window's paperclip: main picks AND uploads (the window holds no picker); `null` when nothing was chosen. */
  onPickUpload?(image: boolean): Promise<{ id: number; name: string } | null>;
  handle?: MutableRefObject<RichBoxHandle | null>;
  /** A panel (`/` menu, emoji, link) opened or closed — `tasks:rich-popout`, so the host can raise the box's section. */
  onPopout?(open: boolean): void;
  /**
   * The live room this box may join (collaborative-editing plan §4.5, P5). The
   * ticket is asked only after a surviving draft went to the outbox as a save
   * (outbox first, then join); the host's `ticket` waits for the outbox.
   */
  collab?: RoomPort;
  /**
   * D9: a reader who may not write watches the room. Never editable, so it saves and drafts nothing (the host
   * hands no `onSave`/`onDraft`); the ticket door answers `ro`, and outside a room the stored text refills it.
   */
  readOnly?: boolean;
  /** The box joined or left its room: a bound box's host writes nothing over it (§5.6). */
  onRoom?(bound: boolean): void;
  /** A store of the room landed: the column now says `markdown`, stamped `updatedAt` by the server (the host writes its local row, §5.6). */
  onStored?(markdown: string, updatedAt: string | null): void;
  /** Bumped when the server refused this box's fork and kept its words as a comment (`onForkKept`, collab P6 G-1). */
  forkKept?: number;
}

export function RichBox(props: RichBoxProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const live = useRef(props);
  live.current = props;
  const baseline = useRef(props.stored);
  /** The stored text this box last took in — a baseline AHEAD of it is our own save, not yet echoed. */
  const heard = useRef(props.stored);
  /** This box's own saves the store has not echoed yet, oldest first. */
  const sent = useRef<string[]>([]);
  /** The text of this box's last fork save, until the server's answer arrives as `stored` (collab P8 review S4, B2). */
  const forked = useRef<string | null>(null);
  /** The host heard the server keep that fork as a comment. */
  const keptFork = useRef(false);
  /** The fork's answer came while the box held other words: its next save forks again, never overwriting (S4). */
  const forkOwed = useRef(false);
  const catchUp = useRef(() => {});
  const boxId = `${props.id}-box`;
  useLinkClicks(hostRef);

  useLayoutEffect(() => {
    const host = hostRef.current!;
    const field = fieldRef.current!;
    const { kind, stored, draft, draftBase, prose, onUpload, onPickUpload } = live.current;
    const seed = draft ?? stored;
    // ⚠️ `.value`, NEVER `defaultValue`: on a `textarea` React writes that as
    // TEXT CONTENT, and the prose would be on the page twice.
    field.value = seed;
    baseline.current = draft !== undefined && draftBase !== undefined ? draftBase : stored;
    heard.current = stored;
    sent.current = [];
    forked.current = null;
    forkOwed.current = false;
    let closed = false;
    /** The draft went out once, before the first ticket: a refresh or a rejoin asks again (P8 review N4). */
    let asked = false;
    /** In a live room: the room writes the body, so nothing here saves or refills it (§5.6 items 4, 5). */
    let bound = false;
    function save(markdown: string, fork = forkOwed.current) {
      const was = baseline.current;
      baseline.current = markdown;
      sent.current.push(markdown);
      if (fork) { forked.current = markdown; keptFork.current = false; forkOwed.current = false; }
      void Promise.resolve(fork ? live.current.onSave!(markdown, was, true) : live.current.onSave!(markdown, was)).then(ok => {
        // ⚠️ REFUSED (locked, busy, SQLite): dirty again, and the draft back,
        // so the next commit or unmount retries — never "clean" text unsaved.
        if (ok !== false || baseline.current !== markdown) return;
        sent.current = sent.current.filter(one => one !== markdown);
        baseline.current = was;
        if (fork) forkOwed.current = true;
        live.current.onDraft?.(field.value === was ? undefined : field.value, was);
      });
    }
    function commit(markdown: string) {
      if (closed) return;
      if (live.current.onSave && markdown !== baseline.current) save(markdown);
      live.current.onDraft?.(markdown === baseline.current ? undefined : markdown, baseline.current);
    }
    const picked = new WeakMap<File, Pickable>();
    const uploaded = new WeakMap<File, { id: number; name: string }>();
    const ports: ProseBoxPorts = {
      // The prose engine's `<@id>` names; the old one ignores it. Ids it cannot name are left out.
      names: async ids => Object.fromEntries(ids.flatMap(id => {
        const name = live.current.prose.people.find(person => person.id === id)?.name;
        return name === undefined ? [] : [[id, name]];
      })),
      people: async () => live.current.prose.people.filter(person => person.onBoard !== false).map(({ id, name }) => ({ id, name, avatar: null })),
      links: query => live.current.prose.links(query, live.current.exclude),
      subtask: title => {
        if (title.trim() === '') flash(richWords().subtaskNeedsSelection, 'danger');
        else live.current.onSubtask?.(title);
      },
      ...(onPickUpload && !onUpload ? {
        pick: async image => {
          const done = await live.current.onPickUpload?.(image).catch((error: unknown) => {
            flash(error instanceof Error && error.message ? error.message : richWords().saveFailed, 'danger');
            return null;
          }) ?? null;
          if (!done) return [];
          const stand = new File([], done.name);
          uploaded.set(stand, done);
          return [stand];
        },
        upload: async file => {
          const done = uploaded.get(file);
          return done ? { ...done, url: `/attachments/${done.id}/preview` } : null;
        },
      } : {}),
      ...(onUpload ? {
        // ⚠️ THE BYTES NEVER ENTER THE DOM: the editor gets a named stand-in,
        // and the upload port finds the picked file behind it.
        pick: async image => {
          const one = await pickAttachmentFile().catch(() => null);
          // A note's box takes any file for Image too: the editor links what is not a picture.
          if (!one || (image && kind !== 'note' && !one.type.startsWith('image/'))) return [];
          const stand = new File([], one.name);
          picked.set(stand, one);
          return [stand];
        },
        upload: async file => {
          const one = picked.get(file);
          const upload = live.current.onUpload;
          if (!one || !upload) return null;
          try {
            const stored = await upload(one);
            return { ...stored, url: `/attachments/${stored.id}/preview` };
          } catch (error) {
            flash(error instanceof AttachmentError ? error.message : richWords().saveFailed, 'danger');
            return null;
          }
        },
      } : {}),
    };
    // Drawn at build as well as by `fill()`, so the prose shows while the
    // editor's chunk is still loading.
    const seededHtml = toHtml(seed, seedContext(prose));
    const room = live.current.collab;
    const unmount = mountEditorBox(host, {
      chrome: { ...richWords().specs[kind], box: boxId, value: field.id, uploads: onUpload || onPickUpload ? (kind === 'note' ? 'inline' : true) : false, richHtml: seededHtml },
      labels: richWords().labels,
      seededHtml,
      markdown: seed,
      boxId, valueId: field.id, editable: !live.current.readOnly,
      onInput: markdown => live.current.onDraft?.(markdown === baseline.current ? undefined : markdown, baseline.current),
      onCommit: commit,
      ...(room === undefined ? {} : {
        collab: {
          ...room,
          // ⚠️ OUTBOX FIRST, THEN JOIN (A§6.6): a draft that outlived its window is edits a room
          // never had; it goes as an ordinary based save (forked if the column moved) before the
          // provider opens, and the host's ticket waits for the outbox to drain.
          ticket: async () => {
            if (!asked && draft !== undefined && live.current.onSave && field.value !== baseline.current) {
              save(field.value);
              live.current.onDraft?.(undefined, baseline.current);
            }
            asked = true;
            return room.ticket();
          },
          // P8 review S3: a box that went while connected waits for Node's answer. Clean (`stored === text`), the
          // draft is no news; else the text goes as a copy on the room's last word, as a left room's does.
          kept: (text: string, stored: string) => {
            if (text !== stored && live.current.onSave) { baseline.current = stored; save(text, true); }
            live.current.onDraft?.(undefined, stored);
          },
        },
      }),
    }, ports);
    const box = host.querySelector('[data-rich]');
    const onRoom = (event: Event) => {
      const { bound: now, stored, keep } = (event as CustomEvent<RoomEvent>).detail;
      bound = now;
      live.current.onRoom?.(now);
      if (now || stored === undefined) return;
      baseline.current = stored;
      // Left with text the server never had: a copy, on the server's last word (§4.5).
      if (keep && live.current.onSave && !closed) save(field.value, true);
    };
    const onStored = (event: Event) => {
      const { markdown, updatedAt } = (event as CustomEvent<StoredEvent>).detail;
      baseline.current = heard.current = markdown;
      live.current.onStored?.(markdown, updatedAt);
    };
    // §4.5: the draft keeps being written in a room and is cleared whenever Node has every edit,
    // so a draft that survives holds only edits Node never had.
    const onAcked = () => live.current.onDraft?.(undefined, baseline.current);
    box?.addEventListener('prose:room', onRoom);
    box?.addEventListener('prose:stored', onStored);
    box?.addEventListener('prose:acked', onAcked);
    const images = standInImages(host, id => live.current.prose.image?.(id));
    // A stored update is retried once the reader leaves the box.
    catchUp.current = () => {
      if (bound) return;
      const now = live.current.stored;
      const box = document.getElementById(boxId);
      // ⚠️ NOTHING NEW FROM THE STORE: a save of this box's own moves the
      // baseline before the store answers, and leaving the box then must not
      // fill the text it was saved over back in.
      if (!box || now === heard.current) return;
      // An older save of this box's own echoing back while a newer one is in flight: not news either.
      const mine = sent.current.indexOf(now);
      if (mine !== -1) { sent.current.splice(0, mine + 1); heard.current = now; return; }
      // A fork's answer (P8 review S4, B2). ⚠️ BASE AND BOX MOVE TOGETHER: to the server's text only where it kept
      // the fork as a comment and the box still says it. Else the base stays and the next save forks again, so a
      // conflict becomes a comment — never a silent overwrite of `now`, never a refill over words no row holds.
      if (forked.current !== null) {
        const was = forked.current;
        forked.current = null;
        heard.current = now;
        if (keptFork.current && field.value === was) {
          baseline.current = now;
          window.TasksRichEditor?.fill(boxId, toHtml(now, seedContext(live.current.prose)), now, true);
        } else forkOwed.current = true;
        keptFork.current = false;
        live.current.onDraft?.(field.value === baseline.current ? undefined : field.value, baseline.current);
        return;
      }
      // The box already says it — its own save echoed, or Save note.
      if (now === baseline.current || field.value === now) { baseline.current = heard.current = now; return; }
      if (box.contains(document.activeElement) || field.value !== baseline.current) return;
      window.TasksRichEditor?.fill(boxId, toHtml(now, seedContext(live.current.prose)), now, true);
      baseline.current = heard.current = now;
    };
    function left() { setTimeout(() => { if (!closed) catchUp.current(); }); }
    host.addEventListener('focusout', left);
    // ⚠️ A PASTE IS RENDERED HERE, never by `fetch('/markdown/preview')`,
    // which the CSP's `connect-src` refuses. The same module instance
    // `host.ts` loads. One global, so each box takes it back as it gains the
    // caret: a post-it of another board (`views/PostIts.ts`) sets its own.
    const pastes = () => void loadEditorModule()
      .then(editor => editor.renderPastesWith(markdown => toHtml(markdown, seedContext(live.current.prose))));
    pastes();
    host.addEventListener('focusin', pastes);
    if (live.current.handle) {
      live.current.handle.current = {
        value: () => field.value,
        clear: () => {
          window.TasksRichEditor?.fill(boxId, '', '', true);
          baseline.current = '';
          live.current.onDraft?.(undefined, '');
        },
        saved: markdown => { baseline.current = markdown; },
        base: () => baseline.current,
      };
    }
    return () => {
      // ⚠️ THE SAVE ONLY, NEVER THE DRAFT: a box closing after its own save
      // or a Cancel would otherwise write the draft that re-opens it. Not
      // before the editor wired either: nothing was typed, and a restored
      // draft is still in the drafts map (StrictMode's dev remount).
      // ⚠️ NOR IN A ROOM: Node has the text, and what it may not have is in the draft (§4.5).
      if (!bound && live.current.onSave && field.value !== baseline.current && host.querySelector('[data-rich-wired="1"]')) save(field.value);
      // ⚠️ AND NOT THE BLUR-ON-REMOVAL COMMIT EITHER, for the same reason.
      closed = true;
      images();
      unmount();
      box?.removeEventListener('prose:room', onRoom);
      box?.removeEventListener('prose:stored', onStored);
      box?.removeEventListener('prose:acked', onAcked);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the box id alone, as `TaskRichBox`
  }, [boxId]);

  // Before the stored text's own catch-up: one render may bring both.
  useEffect(() => { if (props.forkKept) { keptFork.current = true; catchUp.current(); } }, [props.forkKept]);
  useEffect(() => catchUp.current(), [boxId, props.stored, props.prose]);

  useEffect(() => {
    const host = hostRef.current!;
    const popout = (event: Event) => live.current.onPopout?.((event as CustomEvent<{ open?: boolean }>).detail?.open === true);
    host.addEventListener('tasks:rich-popout', popout);
    return () => host.removeEventListener('tasks:rich-popout', popout);
  }, []);

  return <>
    <textarea ref={fieldRef} id={`${props.id}-value`} hidden readOnly aria-hidden="true" tabIndex={-1} />
    <div ref={hostRef} data-testid={`${props.id}-rich`} />
  </>;
}
