import { describe, expect, it } from 'vitest';
import { B64_MAX, fromPage, toPage } from '../bridge';

const say = (message: unknown) => JSON.stringify(message);

// ⚠️ THE PAGE IS NOT TRUSTED: D4's "Security" in
// `dev-docs/2026-09-23-rich-editor-on-every-client.md`.
describe('fromPage', () => {
  it('takes a message of the table, from the page\'s own document, with only its declared fields', () => {
    expect(fromPage('about:blank', say({ type: 'commit', markdown: '**x**', extra: 'dropped' }), 'ios'))
      .toEqual({ type: 'commit', markdown: '**x**' });
    expect(fromPage('about:blank', say({ type: 'upload', seq: 2, pick: 1, index: 0 }), 'android'))
      .toEqual({ type: 'upload', seq: 2, pick: 1, index: 0 });
    expect(fromPage('', say({ type: 'blur' }), 'android')).toEqual({ type: 'blur' });
    // Android's `WEB_MESSAGE_LISTENER` bridge reports the opaque origin of a string-loaded page.
    expect(fromPage('null', say({ type: 'ready', rich: true }), 'android')).toEqual({ type: 'ready', rich: true });
  });

  it('ignores any other document', () => {
    for (const url of ['https://evil.test/', 'file:///data/x.html', 'data:text/html,x', undefined]) {
      expect(fromPage(url, say({ type: 'open', href: 'https://x.test' }), 'ios')).toBeNull();
    }
    // An empty url is Android's `loadDataWithBaseURL("")` only.
    expect(fromPage('', say({ type: 'blur' }), 'ios')).toBeNull();
    expect(fromPage('null', say({ type: 'blur' }), 'ios')).toBeNull();
  });

  it('ignores an unknown type, a prototype key and anything that is not a message', () => {
    for (const data of [say({ type: 'say', message: 'x' }), say({ type: 'toString' }), say({ type: '__proto__' }), 'not json', say(null), say([1]), say({ markdown: 'x' })]) {
      expect(fromPage('about:blank', data, 'ios')).toBeNull();
    }
  });

  it('ignores a message of the wrong shape', () => {
    for (const message of [
      { type: 'commit' },
      { type: 'commit', markdown: 3 },
      { type: 'ready', rich: 'yes' },
      { type: 'height', px: '200' },
      { type: 'height', px: null },
      { type: 'caret', y: Infinity },
      { type: 'upload', seq: 1, index: 0 },
      { type: 'open', href: { toString: 'x' } },
      { type: 'flushed', seq: 1 },
    ]) {
      expect(fromPage('about:blank', say(message), 'ios')).toBeNull();
    }
  });
});

describe('the full-page editor\'s messages', () => {
  it('takes an active report naming only the closed command list', () => {
    expect(fromPage('about:blank', say({ type: 'active', formats: ['bold', 'h2', 'checklist'] }), 'ios'))
      .toEqual({ type: 'active', formats: ['bold', 'h2', 'checklist'] });
    expect(fromPage('about:blank', say({ type: 'active', formats: [] }), 'ios')).toEqual({ type: 'active', formats: [] });
    for (const formats of [['bold', 'evil'], 'bold', [1], null, { 0: 'bold', length: 1 }, Array(17).fill('bold')]) {
      expect(fromPage('about:blank', say({ type: 'active', formats }), 'ios')).toBeNull();
    }
  });

  it('refuses a command from the page: it is native → page only', () => {
    expect(fromPage('about:blank', say({ type: 'command', do: 'bold' }), 'ios')).toBeNull();
    expect(toPage({ type: 'command', do: 'h1' })).toBe('window.__piju&&window.__piju({"type":"command","do":"h1"});true;');
  });
});

describe('toPage', () => {
  it('is one call to the page\'s own handler, with the message as JSON', () => {
    expect(toPage({ type: 'flush', seq: 4 })).toBe('window.__piju&&window.__piju({"type":"flush","seq":4});true;');
    // A quote or a closing tag in prose cannot end the call.
    const script = toPage({ type: 'links', seq: 1, groups: [{ key: 'tasks', label: 'T', items: [{ title: '"); alert(1); ("</script>', url: '/items/1/open', done: false }] }] });
    const handed: unknown[] = [];
    new Function('window', script)({ __piju: (message: unknown) => handed.push(message) });
    expect(handed).toHaveLength(1);
  });
});

// ⚠️ THE PROSE PAGE'S HALF OF A ROOM (phone live editing plan §4.2): every shape it may post, and what each refuses.
describe('the prose page\'s messages', () => {
  const take = (message: unknown) => fromPage('about:blank', say(message), 'ios');

  it('takes input with sent only while bound, and drops a sent of the wrong kind', () => {
    expect(take({ type: 'input', markdown: 'x' })).toEqual({ type: 'input', markdown: 'x' });
    expect(take({ type: 'input', markdown: 'x', sent: false })).toEqual({ type: 'input', markdown: 'x', sent: false });
    expect(take({ type: 'input', markdown: 'x', sent: 'no' })).toBeNull();
  });

  it('takes text, ticket, sent, acked and written, each with its declared fields only', () => {
    expect(take({ type: 'text', markdown: '# h', extra: 1 })).toEqual({ type: 'text', markdown: '# h' });
    expect(take({ type: 'ticket', seq: 3 })).toEqual({ type: 'ticket', seq: 3 });
    expect(take({ type: 'sent', sent: false })).toEqual({ type: 'sent', sent: false });
    expect(take({ type: 'acked' })).toEqual({ type: 'acked' });
    expect(take({ type: 'written', seq: 1, done: true })).toEqual({ type: 'written', seq: 1, done: true });
    for (const message of [{ type: 'text' }, { type: 'ticket', seq: 'a' }, { type: 'sent', sent: 1 }, { type: 'written', seq: 1 }]) {
      expect(take(message)).toBeNull();
    }
  });

  it('takes the socket messages, and refuses a frame past the cap or one that is not text', () => {
    expect(take({ type: 'sockOpen', id: 1, url: 'wss://web.piju.app/collab/ws' })).toEqual({ type: 'sockOpen', id: 1, url: 'wss://web.piju.app/collab/ws' });
    expect(take({ type: 'sockClose', id: 1 })).toEqual({ type: 'sockClose', id: 1 });
    expect(take({ type: 'sockSend', id: 1, b64: 'AAEC' })).toEqual({ type: 'sockSend', id: 1, b64: 'AAEC' });
    expect(take({ type: 'sockSend', id: 1, b64: 'A'.repeat(B64_MAX) })).not.toBeNull();
    expect(take({ type: 'sockSend', id: 1, b64: 'A'.repeat(B64_MAX + 1) })).toBeNull();
    for (const message of [{ type: 'sockSend', id: 1, b64: [1] }, { type: 'sockSend', id: 1 }, { type: 'sockOpen', id: 1 }, { type: 'sockClose' }, { type: 'sockOpen', id: NaN, url: 'x' }]) {
      expect(take(message)).toBeNull();
    }
  });

  it('takes room with its optional words, stored with a nullable stamp, and left with all five', () => {
    expect(take({ type: 'room', bound: true })).toEqual({ type: 'room', bound: true });
    expect(take({ type: 'room', bound: false, stored: 's', keep: true })).toEqual({ type: 'room', bound: false, stored: 's', keep: true });
    expect(take({ type: 'room', bound: false, stored: 4 })).toBeNull();
    expect(take({ type: 'room', bound: false, keep: 'yes' })).toBeNull();
    expect(take({ type: 'room' })).toBeNull();
    expect(take({ type: 'stored', markdown: 'm', updatedAt: null })).toEqual({ type: 'stored', markdown: 'm', updatedAt: null });
    expect(take({ type: 'stored', markdown: 'm', updatedAt: '2026-10-06T10:00:00Z' })).toEqual({ type: 'stored', markdown: 'm', updatedAt: '2026-10-06T10:00:00Z' });
    expect(take({ type: 'stored', markdown: 'm' })).toBeNull();
    expect(take({ type: 'stored', markdown: 'm', updatedAt: 5 })).toBeNull();

    const left = { type: 'left', seq: 2, text: 't', stored: 's', keep: true, fork: false };
    expect(take(left)).toEqual(left);
    for (const key of ['seq', 'text', 'stored', 'keep', 'fork']) expect(take({ ...left, [key]: undefined })).toBeNull();
  });

  it('keeps leave, write, ticketed and the relay\'s socket events native → page only', () => {
    for (const message of [
      { type: 'leave', seq: 1 }, { type: 'leave', seq: 1, discard: true }, { type: 'write', seq: 1, markdown: 'x', at: 'top' },
      { type: 'ticketed', seq: 1, answer: null }, { type: 'sock', id: 1, ev: 'open' },
    ]) {
      expect(take(message)).toBeNull();
    }
    expect(toPage({ type: 'sock', id: 1, ev: 'message', b64: ['AAEC'] })).toBe('window.__piju&&window.__piju({"type":"sock","id":1,"ev":"message","b64":["AAEC"]});true;');
    expect(toPage({ type: 'leave', seq: 2, discard: true })).toBe('window.__piju&&window.__piju({"type":"leave","seq":2,"discard":true});true;');
  });
});
