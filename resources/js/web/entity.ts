/**
 * The HTML5 entity names `@piju/core/prose`'s built-in table lacks, decoded by
 * the browser itself — `ParseOptions.entity`, passed through `HtmlContext.entity`.
 *
 * ⚠️ THE NAME IS CHECKED BEFORE IT TOUCHES `innerHTML`, and the answer is read
 * back from `.value` of a detached `<textarea>` (RCDATA: no element is ever
 * created, no script can run). An unknown name stays `&name;`, which is how we
 * tell it was not an entity.
 */

let scratch: HTMLTextAreaElement | null = null;

export function domEntity(name: string): string | null {
  if (!/^[A-Za-z][A-Za-z0-9]{1,31}$/.test(name) || typeof document === 'undefined') {
    return null;
  }

  scratch ??= document.createElement('textarea');
  scratch.innerHTML = '&' + name + ';';

  const value = scratch.value;

  return value === '&' + name + ';' ? null : value;
}
