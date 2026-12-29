/**
 * The `.md` a note downloads as, built offline on the desktop (plan
 * 2026-09-30 D7) — the twin of `DataExport::noteMarkdown()`: `# Title`, a
 * blank line, the body with `<@id>` named, rooted links absolute on `origin`,
 * `[[wiki]]` kept. Both read `fixtures/export.json`.
 */
export function exportMarkdown(
  title: string,
  body: string,
  context: { name: (id: number) => string | null; unknown: string; origin: string },
): string {
  const named = body.replace(/<@(\d{1,18})>/g, (_, id: string) => `@${context.name(Number(id)) ?? context.unknown}`);
  return `# ${title}\n\n${named.replace(/\]\((\/(?!\/)[^)\s]*)/g, (_, path: string) => `](${context.origin}${path}`)}`;
}

/** A title as a file name — `DataExport::fileNameOf()`: no `/\:*?"<>|`, no control characters. */
export function exportFileName(title: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[/\\:*?"<>|\u0000-\u001F\u007F]+/gu, '').replace(/^[ .]+|[ .]+$/g, '');
  return clean === '' ? fallback : Array.from(clean).slice(0, 120).join('');
}
