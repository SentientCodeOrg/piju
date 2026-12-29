/**
 * The chord that files a composer with a body field, in this keyboard's own
 * glyphs — "⌘↵" on a Mac, "Ctrl ↵" elsewhere. The quick-add modal's Add button
 * draws it and the quick-create popover reuses it.
 *
 * ⚠️ THE SERVER CANNOT KNOW IT (one server answers a Mac and a PC) and Tier A
 * may not read a navigator, so a host asks here. THREE SOURCES IN ORDER,
 * because `navigator.platform` is deprecated and `userAgentData` is absent from
 * Safari and Firefox.
 */
export function submitChord(): string {
  const agent = (typeof navigator === 'undefined' ? {} : navigator) as Navigator & {
    userAgentData?: { platform?: string };
  };
  const named = agent.userAgentData?.platform || agent.platform || agent.userAgent || '';

  return /mac|iphone|ipad|ipod/i.test(named) ? '⌘↵' : 'Ctrl ↵';
}
