/** Pure input guards; importing these never installs a host's shortcuts. */
export function isTyping(target: unknown): boolean {
  const el = target as { tagName?: unknown; isContentEditable?: unknown } | null | undefined;
  if (!el?.tagName) return false;
  return ['input', 'textarea', 'select'].includes(String(el.tagName).toLowerCase()) || el.isContentEditable === true;
}

/** Bare keys leave operating-system modifier combinations alone. */
export function isPlain(event: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey;
}
