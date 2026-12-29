import { describe, expect, it } from 'vitest';
import { capTitle, isSoleUrl, parsePrefill, servicePrefill } from '../clipboardPrefill';

describe('S3a: parsing what the pasteboard held', () => {
  it('a bare http(s) address, trimmed, is a url prefill', () => {
    expect(parsePrefill('https://example.com/annual-report')).toEqual({ kind: 'url', url: 'https://example.com/annual-report' });
    expect(parsePrefill('  http://example.com/  \n')).toEqual({ kind: 'url', url: 'http://example.com/' });
  });

  it('a URL with a word beside it is text, not a url prefill', () => {
    expect(parsePrefill('see https://example.com/')).toEqual({
      kind: 'text', title: 'see https://example.com/', note: '',
    });
  });

  it('a non-http(s) scheme is never a url prefill', () => {
    expect(isSoleUrl('file:///etc/passwd')).toBe(false);
    expect(isSoleUrl('mailto:a@b.com')).toBe(false);
    expect(parsePrefill('ftp://example.com/file')).toEqual({ kind: 'text', title: 'ftp://example.com/file', note: '' });
  });

  it('plain text: the first line is the title, the rest the note', () => {
    expect(parsePrefill('Buy milk\nAnd eggs\nAnd bread')).toEqual({
      kind: 'text', title: 'Buy milk', note: 'And eggs\nAnd bread',
    });
  });

  it('a single line of text is a title with no note', () => {
    expect(parsePrefill('Buy milk')).toEqual({ kind: 'text', title: 'Buy milk', note: '' });
  });

  it('the title is trimmed to 255 characters, and the overflow moves into the note', () => {
    const long = 'x'.repeat(300);
    const prefill = parsePrefill(long);
    expect(prefill).toEqual({ kind: 'text', title: 'x'.repeat(255), note: 'x'.repeat(45) });
  });

  it('overflow from a long first line is prepended to an existing note', () => {
    const prefill = parsePrefill(`${'x'.repeat(260)}\nAnd eggs`);
    expect(prefill).toEqual({ kind: 'text', title: 'x'.repeat(255), note: `${'x'.repeat(5)}\nAnd eggs` });
  });

  it('the title is never cut inside a surrogate pair (an emoji, most non-BMP text)', () => {
    // 260 two-code-unit emoji: 255 kept whole, 5 moved to the note — never a lone surrogate either side.
    const emoji = '🎉'.repeat(260);
    const prefill = parsePrefill(emoji);
    if (prefill?.kind !== 'text') throw new Error('expected a text prefill');
    expect(Array.from(prefill.title)).toHaveLength(255);
    expect(prefill.title).toBe('🎉'.repeat(255));
    expect(prefill.note).toBe('🎉'.repeat(5));
    // No U+FFFD (replacement char) and no lone surrogate in the JSON round trip.
    expect(JSON.parse(JSON.stringify(prefill.title))).toBe(prefill.title);
  });

  it('capTitle caps a lone long URL used as the title fallback, without touching the parsed url itself', () => {
    const long = 'https://example.com/' + 'x'.repeat(300);
    const prefill = parsePrefill(long);
    expect(prefill).toEqual({ kind: 'url', url: long });
    expect(capTitle(long)).toHaveLength(255);
    expect(capTitle(long)).toBe(long.slice(0, 255));
  });

  it('empty or whitespace-only text opens quick add empty', () => {
    expect(parsePrefill('')).toBeNull();
    expect(parsePrefill('   \n  ')).toBeNull();
  });

  it('no read at all (an image, nothing on the pasteboard) opens quick add empty', () => {
    expect(parsePrefill(null)).toBeNull();
  });

  it('blank lines around the note are trimmed', () => {
    expect(parsePrefill('Title\n\n\nNote line\n')).toEqual({ kind: 'text', title: 'Title', note: 'Note line' });
  });
});

describe('S3b: what a Services "Add to PiJu" opens the box with', () => {
  const none = { text: null, url: null, files: [] as string[] };

  it('a link with its own words is that title WITH that link', () => {
    expect(servicePrefill({ ...none, text: ' Read this ', url: 'https://example.com/a' })).toEqual({ title: 'Read this', url: 'https://example.com/a' });
  });

  it("a link alone — or whose words are the address itself — is S3a's url", () => {
    expect(servicePrefill({ ...none, url: 'https://example.com/a' })).toBe('https://example.com/a');
    expect(servicePrefill({ ...none, text: 'https://example.com/a', url: 'https://example.com/a' })).toBe('https://example.com/a');
  });

  it("text alone is S3a's text; files alone are titled by the first one's name; nothing is nothing", () => {
    expect(servicePrefill({ ...none, text: 'Call the plumber' })).toBe('Call the plumber');
    expect(servicePrefill({ ...none, files: ['plan.pdf', 'b.png'] })).toBe('plan.pdf');
    expect(servicePrefill({ ...none, text: 'Sign it', files: ['plan.pdf'] })).toBe('Sign it');
    expect(servicePrefill({ ...none, text: '   ' })).toBeNull();
    expect(servicePrefill(none)).toBeNull();
  });

  it("L7: with files, text that is only their paths or file: URLs is not the title — the first file's name is", () => {
    expect(servicePrefill({ ...none, text: '/Users/me/plan.pdf\n/Users/me/b.png', files: ['plan.pdf', 'b.png'] })).toBe('plan.pdf');
    expect(servicePrefill({ ...none, text: 'file:///.file/id=6571367.539530725', files: ['plan.pdf'] })).toBe('plan.pdf');
    // Without files it is the reader's text, as S3a's.
    expect(servicePrefill({ ...none, text: '/Users/me/plan.pdf' })).toBe('/Users/me/plan.pdf');
  });
});
