/**
 * B6 (collaborative-editing plan §7 P1): F1 (uploads) and F2 (the image node
 * view). `rich/editor.ts` `:2693-3040`; the answer to `tasks:rich-upload` is
 * `mount.ts`'s (`answerUploads` over `ports.upload`).
 *
 * ⚠️ AN EVENT, NOT A FETCH: only the page knows which task a file belongs to.
 * This module owns the picker, the chips and the caret; the page owns the request.
 *
 * ⚠️ AN IMAGE OR FILE INSERT IS A COMMIT MOMENT (C2): the page used to reload
 * after an upload and overwrite the box with a description that had no image yet.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { NodeView } from 'prosemirror-view';

import { serverHref } from '@piju/core/prose/html';
import { safeHref } from '../rich/text';
import { schema } from './schema';
import type { BoxContext, ChromeHandlersOf, PluginsOf } from './types';

interface Stored {
  id: number;
  name: string;
  url: string;
}

const tray = (ctx: BoxContext): HTMLElement | null => ctx.box.querySelector<HTMLElement>('[data-rich-files]');

/** Show the tray when it holds something, hide it when it does not. */
function showFiles(ctx: BoxContext): void {
  const el = tray(ctx);

  if (el) {
    el.hidden = !el.querySelector('.tasks-rich-file');
  }
}

/** A chip for a file the composer is carrying; `id` is null while it uploads. */
function addFileChip(ctx: BoxContext, name: string, id: number | null): HTMLElement | null {
  const el = tray(ctx);

  if (!el) {
    return null;
  }

  const doc = ctx.box.ownerDocument;
  const chip = doc.createElement('span');
  const label = doc.createElement('span');
  const drop = doc.createElement('button');

  chip.className = 'tasks-rich-file' + (id === null ? ' is-working' : '');

  if (id !== null) {
    chip.setAttribute('data-attachment-id', String(id));
  }

  label.className = 'tasks-rich-file-name';
  // textContent: a filename is somebody's, and it reaches the panel.
  label.textContent = name || '';
  chip.appendChild(label);

  drop.type = 'button';
  drop.className = 'tasks-rich-file-drop';
  drop.setAttribute('data-rich-file-drop', '');
  drop.setAttribute('aria-label', String(name || ''));
  drop.innerHTML = '<i class="fas fa-xmark"></i>';
  chip.appendChild(drop);

  el.appendChild(chip);
  showFiles(ctx);

  return chip;
}

/** The roster's `files(boxId)`: the ids in this box's chip tray (F1). Already stored, not yet tied to a post. */
export function files(ctx: BoxContext): number[] {
  return Array.from(ctx.box.querySelectorAll('[data-attachment-id]'))
    .map((chip) => Number(chip.getAttribute('data-attachment-id')))
    .filter((id) => id > 0);
}

/** The roster's `filesPending(boxId)`: whether a chip is still uploading (posting now would lose it). */
export function filesPending(ctx: BoxContext): boolean {
  return ctx.box.querySelector('.tasks-rich-file.is-working') !== null;
}

/** The roster's `clearFiles(boxId)`: empty the tray after a post. */
export function clearFiles(ctx: BoxContext): void {
  const el = tray(ctx);

  if (el) {
    el.textContent = '';
    el.hidden = true;
  }
}

/** An uploaded image, in the prose: an ordinary `image`, which the serialiser writes as `![name](url)`. */
function insertImage(ctx: BoxContext, stored: Stored): void {
  const href = safeHref(stored.url);

  if (href === '' || ctx.view.isDestroyed) {
    return;
  }

  ctx.view.focus();
  ctx.view.dispatch(ctx.view.state.tr.replaceSelectionWith(schema.nodes.image.create({ src: href, alt: stored.name || '' }), false).scrollIntoView());
  ctx.commit();
}

/** An uploaded file, in the prose, as a link to its preview. */
function insertFileLink(ctx: BoxContext, stored: Stored): void {
  const href = safeHref(stored.url);

  if (href === '' || ctx.view.isDestroyed) {
    return;
  }

  const { view } = ctx;
  const text = stored.name || href;
  const link = schema.marks.link;

  view.focus();
  view.dispatch(view.state.tr.replaceSelectionWith(
    schema.text(text, view.state.selection.$from.parent.type.allowsMarkType(link) ? [link.create({ href })] : []),
    false,
  ).scrollIntoView());
  ctx.commit();
}

/** Hand one file to the page, and show it while it is in flight. */
function sendFile(ctx: BoxContext, file: File, asImage: boolean): void {
  // ⚠️ A NOTE HAS NO FILES BLOCK (`data-rich-uploads="inline"`): every file goes into the
  // prose — an image inline, anything else as a link — never a chip in a tray nothing posts.
  const inline = ctx.box.getAttribute('data-rich-uploads') === 'inline';
  const chip = asImage || inline ? null : addFileChip(ctx, file.name, null);

  ctx.box.dispatchEvent(new CustomEvent('tasks:rich-upload', {
    detail: {
      file,
      image: !!asImage,
      done(stored: Stored): void {
        if (!stored || !stored.id) {
          this.failed();

          return;
        }

        // In a note the FILE decides, whichever button asked: a picture inline, anything else a
        // link. By type, or by name — a native host's `new File([], name)` has no type.
        const picture = /^image\//.test(file.type) || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(stored.name || file.name);

        if (inline ? picture : asImage) {
          insertImage(ctx, stored);
        } else if (inline) {
          insertFileLink(ctx, stored);
        } else if (chip) {
          chip.classList.remove('is-working');
          chip.setAttribute('data-attachment-id', String(stored.id));
        }
      },
      failed(): void {
        chip?.remove();
        showFiles(ctx);
      },
    },
  }));
}

/**
 * Ask for files and hand each one to the page to upload. `imagesOnly`: the `/`
 * menu's Image, one file into the prose; false: the paperclip, which attaches.
 * Exported for B4's `/` menu rows `image` and `attach`.
 *
 * ⚠️ THE INPUT IS THROWN AWAY EACH TIME: a kept one fires no `change` when the
 * same file is chosen twice, which reads as an upload that silently did nothing.
 */
export function askForFiles(ctx: BoxContext, imagesOnly: boolean): void {
  if (!ctx.box.hasAttribute('data-rich-uploads')) {
    return;
  }

  if (ctx.ports.pick !== undefined) {
    // ⚠️ THE BYTES NEVER CROSS INTO THE DOM: a native host hands over `new File([], name)`
    // stand-ins; its own `upload` port answers from the files it still holds, by index.
    void ctx.ports.pick(imagesOnly)
      .then((picked) => (imagesOnly ? picked.slice(0, 1) : picked).forEach((file) => sendFile(ctx, file, imagesOnly)))
      .catch(() => {});

    return;
  }

  const picker = ctx.box.ownerDocument.createElement('input');

  picker.type = 'file';
  picker.multiple = !imagesOnly;
  picker.hidden = true;

  if (imagesOnly) {
    picker.accept = 'image/*';
  }

  picker.addEventListener('change', () => {
    Array.from(picker.files ?? []).forEach((file) => sendFile(ctx, file, imagesOnly));
    picker.remove();
  });
  // ⚠️ AND ON CANCEL, which fires no `change`: a dismissed dialog left its input in the box.
  picker.addEventListener('cancel', () => picker.remove());

  ctx.box.appendChild(picker);
  picker.click();
}

/**
 * F2: an image, drawn as `toDOM` draws it, with the desktop's stand-in hooks
 * left alone. The host puts a `srcset` (and a hover `title` marked
 * `data-title-stand-in`) on `/attachments/N/` images; PM must not read those as
 * edits, or the stand-in's hover name would be stored. `ports.image(id)` answers
 * the cached file's URL, which goes into `srcset` only — `src` is what is saved.
 */
function imageView(ctx: BoxContext, node: PMNode): NodeView {
  const dom = ctx.box.ownerDocument.createElement('img');

  // ⚠️ THE SCHEMA'S OWN RULE (`schema.ts` `kept()`): this view draws in place of
  // `toDOM`, so a `javascript:` src from a live room would otherwise reach the page.
  dom.setAttribute('src', typeof node.attrs.src === 'string' && serverHref(node.attrs.src) !== '' ? node.attrs.src : '');
  dom.setAttribute('alt', node.attrs.alt);

  if (node.attrs.dataAlt !== null) {
    dom.setAttribute('data-alt', node.attrs.dataAlt);
  }

  if (node.attrs.title) {
    dom.setAttribute('title', node.attrs.title);
  }

  const id = Number(/^\/attachments\/(\d+)\//.exec(String(node.attrs.src))?.[1]);

  if (id > 0 && ctx.ports.image !== undefined) {
    void Promise.resolve(ctx.ports.image(id)).catch(() => null).then((url) => {
      if (url) {
        dom.srcset = url;
      }
    });
  }

  return { dom, ignoreMutation: () => true };
}

export const plugins: PluginsOf = (ctx) => [
  new Plugin({ props: { nodeViews: { image: (node) => imageView(ctx, node) } } }),
];

export const chromeHandlers: ChromeHandlersOf = (ctx) => [
  { selector: '[data-rich-attach]', run: () => askForFiles(ctx, false) },
  {
    // ⚠️ THE CHIP GOES, THE FILE STAYS: it is already an attachment; deleting it is the Attachments block's job.
    selector: '[data-rich-file-drop]',
    run: (control) => {
      control.closest('.tasks-rich-file')?.remove();
      showFiles(ctx);
    },
  },
];
