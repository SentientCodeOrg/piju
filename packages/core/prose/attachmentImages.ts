/** `/attachments/<id>/preview` — the one image address `RtfWriter` embeds; any other image is written as a link. */
const ATTACHMENT = /^<?\/attachments\/\d+\/preview(?:[?#>]|$)/;
const ALT = String.raw`((?:[^\[\]]|\[[^\]]*\])*)`;
const label = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Whether a Markdown body shows an attached image (`![alt](/attachments/N/preview)`, or an
 * `![alt][ref]` whose `[ref]: /attachments/N/preview` is defined) — what an RTF cannot carry.
 * Fenced code and inline code spans are not images; remote images do not count.
 */
export function embedsAttachmentImage(markdown: string): boolean {
  let fence = '';
  const kept = markdown.split('\n').filter((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === '') { fence = mark ?? ''; return mark === undefined; }
    if (mark !== undefined && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = '';
    return false;
  }).join('\n').replace(/(`+)[\s\S]*?\1/g, '');

  for (const m of kept.matchAll(new RegExp(String.raw`!\[${ALT}\]\(\s*([^\s)]*)`, 'g'))) {
    if (ATTACHMENT.test(m[2] ?? '')) return true;
  }

  const defined = new Set<string>();
  for (const m of kept.matchAll(/^ {0,3}\[([^\]]+)\]:\s*(\S+)/gm)) {
    if (ATTACHMENT.test(m[2] ?? '')) defined.add(label(m[1] ?? ''));
  }

  return defined.size > 0 && [...kept.matchAll(new RegExp(String.raw`!\[${ALT}\](?:\[([^\]]*)\])?`, 'g'))]
    .some((m) => defined.has(label(m[2] ? m[2] : m[1] ?? '')));
}
