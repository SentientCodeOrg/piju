/**
 * `flashStore.ts` — the stack, the sessionStorage half, and the
 * `window.TasksFlash` shim. `FlashHost.test.tsx` covers the React side of the
 * store; this file is everything the store does on its own.
 *
 * ⚠️ THE TAKE-AND-PRINT TESTS RE-IMPORT THE MODULE, the same reason
 * `settings-dialog-entry.test.ts` does: the shim and the load-time read both
 * run as side effects of importing the file at all, and ES modules are cached
 * by resolved path — `vi.resetModules()` plus a dynamic `import()` per test is
 * what forces a fresh evaluation against that test's own `document.readyState`
 * / `sessionStorage` / `when(...)`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ MOCKED, NOT READ OFF `window`. `flashStore.ts` imports `when` directly
// from `../presented` now — see that file's own docblock for why. The default
// runs straight through, matching `presented.ts`'s own no-prerender
// behaviour; the one test below that cares about prerendering overrides it
// for itself.
const { when } = vi.hoisted(() => ({ when: vi.fn((run: () => void) => run()) }));

vi.mock('../../presented', () => ({ when }));

import {
  dismissFlash,
  forgetFlashes,
  KEY,
  parse,
  queueFlashForNextLoad,
  readFlashes,
  setFlashActionBusy,
  showFlash,
  subscribeFlash,
  type FlashLink,
  type FlashPosition,
} from '../flashStore';

/**
 * The one shape a link has to have, so that every table below varies exactly
 * one thing about it.
 */
function link(overrides: Partial<FlashLink> = {}): FlashLink {
  return { href: '/items/41/open', label: 'Open it', ...overrides };
}

/**
 * ⚠️ EVERY `href` THIS STORE MUST REFUSE, IN ONE PLACE, USED BY BOTH DOORS.
 * The rule is a SECURITY boundary rather than a robustness one: the value
 * round-trips through `sessionStorage`, which a reader can edit by hand, and
 * what the product then does with it is navigate there
 * (`chrome/FlashHost.tsx`'s own `go`). So the same list is run against `parse`
 * (the storage door) AND `showFlash` (the live door, which is where
 * `window.TasksFlash.say` arrives) — a rule enforced at one of the two would
 * be a rule a caller could pick its way around.
 */
const REFUSED_HREFS: ReadonlyArray<[string, unknown]> = [
  ['a javascript: URL', 'javascript:alert(1)'],
  ['a javascript: URL broken across a line, which a browser reassembles', 'java\nscript:alert(1)'],
  ['a protocol-relative host', '//evil.example'],
  ['a protocol-relative host with a path', '//evil.example/items/41/open'],
  // A backslash is a forward slash to every URL parser on a special scheme,
  // so this resolves off-site exactly as `//evil.example` does.
  ['a backslash standing in for the second slash', '/\\evil.example'],
  ['an absolute URL', 'https://evil.example/items/41/open'],
  ['an absolute URL on this product’s own scheme', 'http://evil.example'],
  ['a bare host', 'evil.example/items/41/open'],
  ['a relative path', 'items/41/open'],
  ['a path that climbs out of nothing', '../items/41/open'],
  ['the empty string', ''],
  ['a path carrying a newline a browser would strip', '/\n//evil.example'],
  ['a path carrying a tab a browser would strip', '/\t//evil.example'],
  ['a path with a leading space', ' /items/41/open'],
  ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
  ['a number', 41],
  ['nothing at all', undefined],
  ['null', null],
];

beforeEach(() => {
  forgetFlashes();
  window.sessionStorage.clear();
});

afterEach(() => {
  forgetFlashes();
  window.sessionStorage.clear();
  vi.useRealTimers();
});

// The hardening table, reproduced exactly — `flash-ref/SPEC.md`'s own rows.
describe('parse', () => {
  it.each([
    [null, null],
    ['', null],
    ['{not json', null],
    ['{"status":"success"}', null],
    ['{"message":"","status":"success"}', null],
    ['{"message":"m","status":"chartreuse"}', { message: 'm', status: 'primary' }],
    ['{"message":"m"}', { message: 'm', status: 'primary' }],
    ['{"message":"m","status":"danger"}', { message: 'm', status: 'danger' }],
  ])('parse(%j) is %j', (input, expected) => {
    expect(parse(input)).toEqual(expected);
  });

  /**
   * The link half of that same table — see `REFUSED_HREFS` above for why this
   * one is a security boundary and the rows above it are not.
   */
  describe('the link it reads back', () => {
    function stored(value: unknown): string {
      return JSON.stringify({ message: 'Follow-up created.', status: 'success', link: value });
    }

    it('keeps a same-origin absolute path, with its label', () => {
      expect(parse(stored(link()))).toEqual({
        message: 'Follow-up created.',
        status: 'success',
        link: { href: '/items/41/open', label: 'Open it' },
      });
    });

    it('keeps the bare root, which is a path like any other', () => {
      expect(parse(stored(link({ href: '/' })))?.link).toEqual({ href: '/', label: 'Open it' });
    });

    it('keeps a path carrying a query and a fragment', () => {
      expect(parse(stored(link({ href: '/spaces/13-marketing-site?tab=done#row-9' })))?.link?.href).toBe(
        '/spaces/13-marketing-site?tab=done#row-9'
      );
    });

    // ⚠️ THE MESSAGE SURVIVES EVERY REFUSAL. What goes is the pressable word;
    // the sentence is still true and still worth reading, and `parse`'s whole
    // contract is that a page must not fail to draw because a notification
    // could not be read.
    it.each(REFUSED_HREFS)('drops the link for %s, and still draws the message', (_name, href) => {
      const read = parse(stored({ href, label: 'Open it' }));

      expect(read?.message).toBe('Follow-up created.');
      expect(read?.link).toBeUndefined();
    });

    it.each([
      ['no label at all', { href: '/items/41/open' }],
      ['an empty label', { href: '/items/41/open', label: '' }],
      ['a label that is not a string', { href: '/items/41/open', label: 41 }],
      ['a link that is a string', '/items/41/open'],
      ['a link that is null', null],
      ['a link that is a number', 41],
      ['a link that is an array', ['/items/41/open', 'Open it']],
    ])('drops the link for %s', (_name, value) => {
      expect(parse(stored(value))?.link).toBeUndefined();
    });

    it('draws no link at all when the stored value never had one', () => {
      expect(parse(JSON.stringify({ message: 'm', status: 'success' }))?.link).toBeUndefined();
    });
  });
});

describe('showFlash', () => {
  it('adds a record and notifies subscribers', () => {
    const listener = vi.fn();

    subscribeFlash(listener);
    showFlash('Task restored.', 'success');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(readFlashes()).toEqual([
      { id: expect.any(Number), message: 'Task restored.', status: 'success', position: 'bottom-center' },
    ]);
  });

  it('normalises an unknown status to primary, same as parse()', () => {
    showFlash('m', 'chartreuse');

    expect(readFlashes()[0].status).toBe('primary');
  });

  it('defaults to primary when no status is given at all', () => {
    showFlash('m');

    expect(readFlashes()[0].status).toBe('primary');
  });

  it('stacks in call order, oldest first', () => {
    showFlash('First.');
    showFlash('Second.');

    expect(readFlashes().map((flash) => flash.message)).toEqual(['First.', 'Second.']);
  });

  it('auto-dismisses after 6 seconds, not before', () => {
    vi.useFakeTimers();

    showFlash('Gone soon.');
    expect(readFlashes()).toHaveLength(1);

    vi.advanceTimersByTime(5999);
    expect(readFlashes()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(readFlashes()).toHaveLength(0);
  });

  /**
   * The corner, which every record carries and no record leaves unset — see
   * `FlashRecord.position`'s own docblock for why it is not optional, and
   * `FlashPosition`'s for where the three values were counted.
   */
  describe('position', () => {
    it('defaults to bottom-centre when no options are passed at all', () => {
      showFlash('Task restored.', 'success');

      expect(readFlashes()[0].position).toBe('bottom-center');
    });

    it('defaults to bottom-centre when options are passed but say nothing about it', () => {
      showFlash('Task restored.', 'success', undefined, { durationMs: 9000 });

      expect(readFlashes()[0].position).toBe('bottom-center');
    });

    it.each<FlashPosition>(['bottom-center', 'bottom-right', 'top-center'])('keeps %s as asked', (position) => {
      showFlash('m', 'danger', undefined, { position });

      expect(readFlashes()[0].position).toBe(position);
    });

    /**
     * ⚠️ THE CAST IS THE POINT, NOT A CONVENIENCE. `FlashOptions.position` is
     * a `FlashPosition`, so TypeScript refuses this call — and TypeScript's
     * promise stops at the module boundary, which is exactly the boundary
     * `window.TasksFlash.say` sits on. The store normalises whatever door the
     * value came through, the same way `normalizeStatus` does, so this pins
     * the store's own guarantee rather than the shim's forwarding of it.
     */
    it('normalises a corner it has never heard of, the same way an unknown status is normalised', () => {
      showFlash('m', 'danger', undefined, { position: 'over-there' as FlashPosition });

      expect(readFlashes()[0].position).toBe('bottom-center');
    });

    it('does not throw on one', () => {
      expect(() => showFlash('m', 'danger', undefined, { position: 'top-left' as FlashPosition })).not.toThrow();
    });

    // Two corners at once is the state `FlashHost` draws two wrappers for, and
    // the array itself is still one stack in call order — the corner sorts
    // nothing.
    it('leaves the stack in call order regardless of which corners are in it', () => {
      showFlash('First.', 'primary', undefined, { position: 'top-center' });
      showFlash('Second.', 'primary', undefined, { position: 'bottom-center' });
      showFlash('Third.', 'primary', undefined, { position: 'top-center' });

      expect(readFlashes().map((flash) => [flash.message, flash.position])).toEqual([
        ['First.', 'top-center'],
        ['Second.', 'bottom-center'],
        ['Third.', 'top-center'],
      ]);
    });
  });

  /**
   * `web/taskUndo.ts:546`'s own 9000 is the only measured caller that asks for
   * anything but the default — a toast that must be READ and then ACTED ON.
   */
  describe('durationMs', () => {
    it('dismisses at the duration asked for, and not at the default', () => {
      vi.useFakeTimers();

      showFlash('Undo me.', 'primary', undefined, { durationMs: 9000 });

      // The store's own default would have taken it here. It must not.
      vi.advanceTimersByTime(6000);
      expect(readFlashes()).toHaveLength(1);

      vi.advanceTimersByTime(2999);
      expect(readFlashes()).toHaveLength(1);

      vi.advanceTimersByTime(1);
      expect(readFlashes()).toHaveLength(0);
    });

    it('dismisses earlier than the default when asked for less — UIkit’s own 5000', () => {
      vi.useFakeTimers();

      showFlash('Gone sooner.', 'danger', undefined, { durationMs: 5000 });

      vi.advanceTimersByTime(4999);
      expect(readFlashes()).toHaveLength(1);

      vi.advanceTimersByTime(1);
      expect(readFlashes()).toHaveLength(0);
    });

    it('falls back to the store’s own 6000 when options say nothing about it', () => {
      vi.useFakeTimers();

      showFlash('Gone soon.', 'primary', undefined, { position: 'bottom-right' });

      vi.advanceTimersByTime(5999);
      expect(readFlashes()).toHaveLength(1);

      vi.advanceTimersByTime(1);
      expect(readFlashes()).toHaveLength(0);
    });

    // One duration per record, not one for the store: two toasts raised
    // together with different durations go separately, in duration order
    // rather than in call order.
    it('gives each record its own timer', () => {
      vi.useFakeTimers();

      showFlash('Long.', 'primary', undefined, { durationMs: 9000 });
      showFlash('Short.', 'primary', undefined, { durationMs: 5000 });

      vi.advanceTimersByTime(5000);
      expect(readFlashes().map((flash) => flash.message)).toEqual(['Long.']);

      vi.advanceTimersByTime(4000);
      expect(readFlashes()).toHaveLength(0);
    });
  });

  // ⚠️ THE WHOLE REASON THIS RETURNS ANYTHING AT ALL NOW — `web/app/mine/
  // childMoveUndo.ts` reads this back to dismiss its OWN toast later, when a
  // newer offer supersedes it. It used to be `void`; nothing read the return.
  it('returns the new record’s own id', () => {
    const returned = showFlash('First.');

    expect(returned).toBe(readFlashes()[0].id);

    const second = showFlash('Second.');

    expect(second).toBe(readFlashes()[1].id);
    expect(second).not.toBe(returned);
  });

  it('carries an action through to the record, untouched', () => {
    const onPress = vi.fn();

    showFlash('Moved.', 'primary', { label: 'Undo', onPress });

    expect(readFlashes()[0].action).toEqual({ label: 'Undo', onPress });
  });

  it('carries no action at all when none is given', () => {
    showFlash('Task restored.', 'success');

    expect(readFlashes()[0].action).toBeUndefined();
  });

  /**
   * ⚠️ THE LIVE DOOR IS HARDENED TOO, NOT ONLY THE STORAGE ONE. This is where
   * `window.TasksFlash.say` arrives — a door TypeScript never compiled — so
   * the same list `parse` is held to runs here. A store that trusted its typed
   * signature would be trusting a promise that stops at the module boundary.
   */
  describe('link', () => {
    it('carries a same-origin absolute path through to the record', () => {
      showFlash('Follow-up created.', 'success', undefined, { link: link() });

      expect(readFlashes()[0].link).toEqual({ href: '/items/41/open', label: 'Open it' });
    });

    it.each(REFUSED_HREFS)('draws the message and no link for %s', (_name, href) => {
      showFlash('Follow-up created.', 'success', undefined, { link: { href, label: 'Open it' } as FlashLink });

      expect(readFlashes()[0].message).toBe('Follow-up created.');
      expect(readFlashes()[0].link).toBeUndefined();
    });

    it('does not throw on one', () => {
      expect(() =>
        showFlash('m', 'success', undefined, { link: { href: 'javascript:alert(1)', label: 'x' } as FlashLink })
      ).not.toThrow();
    });

    it('carries no link at all when none is given', () => {
      showFlash('Task restored.', 'success');

      expect(readFlashes()[0].link).toBeUndefined();
    });

    // A link and an action are independent things a toast may carry, and
    // nothing in this store makes one exclude the other.
    it('carries a link and an action together', () => {
      const onPress = vi.fn();

      showFlash('Moved.', 'primary', { label: 'Undo', onPress }, { link: link() });

      const [record] = readFlashes();

      expect(record.action).toEqual({ label: 'Undo', onPress });
      expect(record.link).toEqual({ href: '/items/41/open', label: 'Open it' });
    });
  });
});

describe('dismissFlash', () => {
  it('removes one by id, leaving the rest untouched', () => {
    showFlash('First.');
    showFlash('Second.');
    const [first, second] = readFlashes();

    dismissFlash(first.id);

    expect(readFlashes()).toEqual([second]);
  });

  it('does nothing, and does not notify, for an id already gone', () => {
    const listener = vi.fn();

    showFlash('Only one.');
    const [only] = readFlashes();
    dismissFlash(only.id);

    subscribeFlash(listener);
    dismissFlash(only.id);

    expect(listener).not.toHaveBeenCalled();
  });
});

/**
 * The in-flight affordance `.tasks-undo-press[disabled]` (`app.css:24486`)
 * painted, restored as a flag on the record — see `ui/app/Flash.tsx`'s own
 * `busy` docblock for what the box does with it.
 */
describe('setFlashActionBusy', () => {
  function raise(): number {
    return showFlash('Move done.', 'primary', { label: 'Undo', onPress: vi.fn() });
  }

  it('flips the flag on the named record only, and notifies', () => {
    const listener = vi.fn();
    const first = raise();

    raise();
    subscribeFlash(listener);

    setFlashActionBusy(first, true);

    const [one, two] = readFlashes();

    expect(one.action?.busy).toBe(true);
    expect(two.action?.busy).toBeUndefined();
    expect(listener).toHaveBeenCalledOnce();
  });

  it('clears it again', () => {
    const id = raise();

    setFlashActionBusy(id, true);
    setFlashActionBusy(id, false);

    expect(readFlashes()[0].action?.busy).toBe(false);
  });

  /**
   * ⚠️ A NEW RECORD, NOT A MUTATED ONE. `FlashHost` subscribes through
   * `useSyncExternalStore(subscribeFlash, readFlashes)`, which compares what
   * `readFlashes` hands back BY IDENTITY — writing `action.busy` in place
   * would change what the box should draw and leave React with nothing to
   * notice.
   */
  it('replaces the array and the record rather than writing through them', () => {
    const before = readFlashes();
    const id = raise();
    const raised = readFlashes();

    setFlashActionBusy(id, true);

    expect(readFlashes()).not.toBe(before);
    expect(readFlashes()).not.toBe(raised);
    expect(readFlashes()[0]).not.toBe(raised[0]);
  });

  it('does nothing, and does not notify, for an id already gone', () => {
    const listener = vi.fn();
    const id = raise();

    dismissFlash(id);
    subscribeFlash(listener);
    setFlashActionBusy(id, true);

    expect(listener).not.toHaveBeenCalled();
  });

  it('does nothing, and does not notify, for a toast that carries no action', () => {
    const listener = vi.fn();
    const id = showFlash('Task restored.', 'success');

    subscribeFlash(listener);
    setFlashActionBusy(id, true);

    expect(listener).not.toHaveBeenCalled();
  });

  // The flag is ABSENT on a fresh action, not `false` — clearing one that was
  // never set must stay a no-op rather than wake every subscriber.
  it('does not notify when the flag is already what it is being set to', () => {
    const listener = vi.fn();
    const id = raise();

    subscribeFlash(listener);
    setFlashActionBusy(id, false);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('queueFlashForNextLoad', () => {
  it('writes the message and status to sessionStorage under the one key', () => {
    expect(queueFlashForNextLoad('4 updated.', 'success')).toBe(true);

    expect(JSON.parse(window.sessionStorage.getItem(KEY) as string)).toEqual({
      message: '4 updated.',
      status: 'success',
    });
  });

  it('normalises status the same way parse() reads it back', () => {
    queueFlashForNextLoad('m', 'chartreuse');

    expect(JSON.parse(window.sessionStorage.getItem(KEY) as string).status).toBe('primary');
  });

  /**
   * ⚠️ WRITTEN VALIDATED AND READ VALIDATED, AND THE READ IS THE HALF THAT
   * MATTERS. Between the two the value is a string in `sessionStorage` that
   * nothing in this process wrote — see `parse`'s own link table above. The
   * write is held to the same rule so that a caller handing a path this store
   * would not navigate to is not told it queued one.
   */
  describe('link', () => {
    it('stores a same-origin absolute path, and parse() reads it back', () => {
      expect(queueFlashForNextLoad('Follow-up created.', 'success', link())).toBe(true);

      expect(JSON.parse(window.sessionStorage.getItem(KEY) as string)).toEqual({
        message: 'Follow-up created.',
        status: 'success',
        link: { href: '/items/41/open', label: 'Open it' },
      });
      expect(parse(window.sessionStorage.getItem(KEY))?.link).toEqual({
        href: '/items/41/open',
        label: 'Open it',
      });
    });

    it.each(REFUSED_HREFS)('stores the message and no link for %s', (_name, href) => {
      queueFlashForNextLoad('Follow-up created.', 'success', { href, label: 'Open it' } as FlashLink);

      expect(JSON.parse(window.sessionStorage.getItem(KEY) as string)).toEqual({
        message: 'Follow-up created.',
        status: 'success',
      });
    });

    // ⚠️ THE KEY IS ABSENT, NOT `null` — which is what keeps a sentence with
    // no link byte-identical to what every previous deploy wrote, and
    // therefore readable by a page still running the previous build.
    it('writes exactly the shape it always did when there is no link', () => {
      queueFlashForNextLoad('4 updated.', 'success');

      expect(window.sessionStorage.getItem(KEY)).toBe('{"message":"4 updated.","status":"success"}');
    });
  });

  it('answers false when storage refuses the write, rather than throwing', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() => queueFlashForNextLoad('m', 'danger')).not.toThrow();
    expect(queueFlashForNextLoad('m', 'danger')).toBe(false);

    setItem.mockRestore();
  });
});

// ⚠️ `window.TasksFlash` IS PUBLISHED AT IMPORT TIME, NOT HERE — this module
// was already imported at the top of this file, which is the whole point:
// by the time any test below runs, the shim is already there.
describe('the window.TasksFlash shim', () => {
  it('publishes KEY, parse, set, say, dismiss and busy', () => {
    const flash = (window as unknown as { TasksFlash: Record<string, unknown> }).TasksFlash;

    expect(flash.KEY).toBe(KEY);
    expect(flash.parse).toBe(parse);
    expect(flash.set).toBe(queueFlashForNextLoad);
    expect(typeof flash.say).toBe('function');
    // ⚠️ THE TWO PART 3 ADDED, AND THEY ARE THE EXPORTS THEMSELVES RATHER THAN
    // WRAPPERS. `say` has to wrap because it translates UIkit's `pos`/`timeout`
    // into this store's words; these two take an id and say what to do with
    // it, which is the same sentence in both vocabularies.
    expect(flash.dismiss).toBe(dismissFlash);
    expect(flash.busy).toBe(setFlashActionBusy);
  });

  /**
   * ⚠️ TYPED HERE, NOT EXPORTED FROM `flashStore.ts`. The shim's own options
   * interface is deliberately module-private: `pos`/`timeout` are UIkit's
   * words, kept at this one boundary so part 2's fourteen diffs read as
   * swaps, and no TypeScript caller should be able to reach for them —
   * `web/seams.ts`'s `flashSay` takes `FlashOptions` instead. Restating the
   * shape in the cast is what a vanilla caller effectively does anyway.
   */
  interface SayOptions {
    pos?: string;
    timeout?: number;
    action?: { label: string; onPress: () => void };
    link?: { href: unknown; label: unknown };
  }

  interface Shim {
    say: (m: string, s?: string, o?: SayOptions) => number;
    dismiss: (id: number) => void;
    busy: (id: number, busy: boolean) => void;
  }

  function shim(): Shim {
    return (window as unknown as { TasksFlash: Shim }).TasksFlash;
  }

  it('say() prints into the store, at the store’s own defaults, and hands back the id', () => {
    const returned = shim().say('Converted to a note.', 'success');

    expect(readFlashes()).toEqual([
      { id: expect.any(Number), message: 'Converted to a note.', status: 'success', position: 'bottom-center' },
    ]);
    // ⚠️ THE ID, NOT `true` — see the shim's own docblock. `web/taskUndo.ts`
    // needs it to dismiss its own Undo toast once the press has landed.
    expect(returned).toBe(readFlashes()[0].id);
  });

  /**
   * ⚠️ THE DEFAULTS ARE THE STORE'S, NOT UIKIT'S, AND THIS IS THE TEST THAT
   * SAYS SO OUT LOUD. `UIkit.notification` with neither `pos` nor `timeout`
   * is `top-center` at 5000 (`public/assets/js/uikit.min.js`). `say` with
   * neither is `bottom-center` at 6000. Part 2 therefore states both at every
   * one of the fourteen call sites — including the three passing neither
   * today — so that no call site depends on which of the two default tables
   * is in force. If someone later "fixes" this shim to inherit UIkit's
   * defaults, this test is what stops it silently relocating every toast that
   * has already been swapped.
   */
  it('does NOT inherit UIkit’s own top-centre/5000 defaults', () => {
    vi.useFakeTimers();

    shim().say('Nothing stated.', 'success');

    expect(readFlashes()[0].position).toBe('bottom-center');

    vi.advanceTimersByTime(5000);
    expect(readFlashes()).toHaveLength(1);

    vi.advanceTimersByTime(1000);
    expect(readFlashes()).toHaveLength(0);
  });

  it.each([
    ['bottom-center' as const],
    ['bottom-right' as const],
    ['top-center' as const],
  ])('say() translates pos: %s onto the record', (pos) => {
    shim().say('m', 'danger', { pos });

    expect(readFlashes()[0].position).toBe(pos);
  });

  it('say() translates timeout onto the record’s own dismissal', () => {
    vi.useFakeTimers();

    // `web/taskUndo.ts:545-546`'s own pair, verbatim — the one caller of the
    // fourteen that passes a timeout at all.
    shim().say('Task deleted.', 'primary', { pos: 'bottom-center', timeout: 9000 });

    vi.advanceTimersByTime(8999);
    expect(readFlashes()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(readFlashes()).toHaveLength(0);
  });

  // The untyped door is the whole reason `normalizePosition` widens its
  // parameter to `string`: a vanilla module can pass anything at all.
  it('say() falls back to bottom-centre for a pos it has never heard of, rather than throwing', () => {
    expect(() => shim().say('m', 'danger', { pos: 'top-left' })).not.toThrow();

    expect(readFlashes()[0].position).toBe('bottom-center');
  });

  /**
   * ⚠️ THE ONE WORD IN THE OPTIONS BAG THAT IS NOT UIKIT'S. The undo offer
   * built `<button class="tasks-undo-press" id="…">` into its `message` and
   * found it by id afterwards — a trick that worked only because UIkit
   * rendered `message` as HTML and `ui/app/Flash.tsx` refuses to. Part 2
   * rewrote that caller onto a real action (`web/taskUndo.ts:547`); this is the
   * door it arrives through, so the record has to carry it untouched.
   */
  it('say() carries an action straight through to the record', () => {
    const onPress = vi.fn();

    shim().say('Task deleted.', 'primary', { pos: 'bottom-center', timeout: 9000, action: { label: 'Undo', onPress } });

    const [record] = readFlashes();

    expect(record.action).toEqual({ label: 'Undo', onPress });
    expect(record.position).toBe('bottom-center');

    record.action?.onPress();
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('say() carries no action when the options say nothing about one', () => {
    shim().say('m', 'success', { pos: 'bottom-right' });

    expect(readFlashes()[0].action).toBeUndefined();
  });

  /**
   * ⚠️ THE OTHER WORD THAT IS NOT UIKIT'S, AND THE REASON PART 3 EXISTS.
   * `web/menu/row.ts`'s `madeSaid()` built `<a href="…">Open it</a>` into its
   * `message` because `UIkit.notification` rendered that message as HTML;
   * `ui/app/Flash.tsx` refuses to, so a reader duplicating a task has been
   * seeing the tag spelled out. The way in comes through this door as data
   * now — and through `set` for the half of `thenReload()` that throws the
   * document away.
   */
  describe('say() and the link', () => {
    it('carries a same-origin absolute path straight through to the record', () => {
      shim().say('Follow-up created.', 'success', { pos: 'bottom-center', timeout: 5000, link: link() });

      expect(readFlashes()[0].link).toEqual({ href: '/items/41/open', label: 'Open it' });
    });

    // The untyped door is the whole reason the rule lives in the store: a
    // vanilla module can pass anything at all, and a `javascript:` href
    // reaching a control the product draws is not a robustness problem.
    it.each(REFUSED_HREFS)('says the sentence and draws no link for %s', (_name, href) => {
      shim().say('Follow-up created.', 'success', { pos: 'bottom-center', link: { href, label: 'Open it' } });

      expect(readFlashes()[0].message).toBe('Follow-up created.');
      expect(readFlashes()[0].link).toBeUndefined();
    });

    it('does not throw on one', () => {
      expect(() =>
        shim().say('m', 'success', { link: { href: '//evil.example', label: 'Open it' } })
      ).not.toThrow();
    });

    it('carries no link when the options say nothing about one', () => {
      shim().say('m', 'success', { pos: 'bottom-right' });

      expect(readFlashes()[0].link).toBeUndefined();
    });
  });

  /**
   * ⚠️ WHAT `web/taskUndo.ts` COULD NOT DO BEFORE PART 3. `UIkit.notification`
   * closed on ANY click inside itself, so a pressed "Undo" took its own toast
   * away; `ui/app/Flash.tsx` contains a press on the action by construction,
   * and the vanilla had no door to `dismissFlash` — so the spent offer sat out
   * the rest of its nine seconds with a live control on it.
   */
  describe('dismiss()', () => {
    it('takes the toast the id names off the stack, and leaves the rest', () => {
      const first = shim().say('Moved to the bin.', 'primary', { pos: 'bottom-center', timeout: 9000 });

      shim().say('Something else.', 'success', { pos: 'bottom-center' });

      shim().dismiss(first);

      expect(readFlashes().map((flash) => flash.message)).toEqual(['Something else.']);
    });

    it('is silent for an id whose toast the timer already took', () => {
      vi.useFakeTimers();

      const id = shim().say('Moved to the bin.', 'primary', { pos: 'bottom-center', timeout: 9000 });

      vi.advanceTimersByTime(9000);

      expect(() => shim().dismiss(id)).not.toThrow();
      expect(readFlashes()).toHaveLength(0);
    });
  });

  /**
   * ⚠️ AND THE PAINT THE PORT DROPPED. `web/taskUndo.ts` set `press.disabled =
   * true` on its own `<button>` for the round trip, which
   * `.tasks-undo-press[disabled] { opacity: .6 }` painted; the rewrite kept
   * the guard and lost the half the reader could see, because the flag lives
   * on a record only this module holds.
   */
  describe('busy()', () => {
    it('stands the named toast’s action down, and puts it back', () => {
      const id = shim().say('Moved to the bin.', 'primary', {
        pos: 'bottom-center',
        timeout: 9000,
        action: { label: 'Undo', onPress: vi.fn() },
      });

      shim().busy(id, true);
      expect(readFlashes()[0].action?.busy).toBe(true);

      shim().busy(id, false);
      expect(readFlashes()[0].action?.busy).toBe(false);
    });

    it('is silent for an id already gone, and for a toast with no action', () => {
      const withNoAction = shim().say('Converted to a note.', 'success', { pos: 'bottom-center' });

      expect(() => shim().busy(withNoAction, true)).not.toThrow();
      expect(readFlashes()[0].action).toBeUndefined();

      shim().dismiss(withNoAction);
      expect(() => shim().busy(withNoAction, true)).not.toThrow();
    });
  });
});

describe('take-and-print on load', () => {
  const ORIGINAL_READY_STATE = Object.getOwnPropertyDescriptor(Document.prototype, 'readyState');

  function setReadyState(value: DocumentReadyState): void {
    Object.defineProperty(document, 'readyState', { value, configurable: true });
  }

  afterEach(() => {
    if (ORIGINAL_READY_STATE) {
      Object.defineProperty(Document.prototype, 'readyState', ORIGINAL_READY_STATE);
    }
    when.mockClear();
    vi.resetModules();
  });

  it('prints immediately when the document has already finished loading', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ message: 'Restored.', status: 'success' }));
    setReadyState('complete');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toEqual([
      { id: expect.any(Number), message: 'Restored.', status: 'success', position: 'bottom-center' },
    ]);
    // ⚠️ THE KEY IS GONE. Taken, not merely read — a second load must not
    // repeat it.
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('removes the key even when there is nothing valid to show', async () => {
    window.sessionStorage.setItem(KEY, 'not json');
    setReadyState('complete');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toEqual([]);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('holds until window "load" when the document is still loading', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ message: 'Restored.', status: 'success' }));
    setReadyState('loading');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toEqual([]);

    window.dispatchEvent(new Event('load'));

    expect(fresh.readFlashes()).toEqual([
      { id: expect.any(Number), message: 'Restored.', status: 'success', position: 'bottom-center' },
    ]);
  });

  it('holds behind when() when a prerender is in flight, and runs on activation', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ message: 'Restored.', status: 'success' }));
    setReadyState('complete');

    let activate: (() => void) | undefined;
    when.mockImplementationOnce((fn: () => void) => {
      activate = fn;
    });

    vi.resetModules();
    const fresh = await import('../flashStore');

    // Held: `when` captured the callback but nothing has run it yet — and the
    // READ has not run either, not only the print. flash.js's own note is
    // why: running the take in a document the reader may never see (an
    // unactivated prerender) would eat the notification the next REAL load
    // was supposed to print, so the whole `takeAndShow`, not merely its final
    // `print()`, is what waits for `when(...)`.
    expect(fresh.readFlashes()).toEqual([]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();

    activate?.();

    expect(fresh.readFlashes()).toEqual([
      { id: expect.any(Number), message: 'Restored.', status: 'success', position: 'bottom-center' },
    ]);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  /**
   * ⚠️ THE WHOLE REASON THE LINK IS DATA AND NOT A CALLBACK. This is the half
   * of `web/menu/row.ts`'s `thenReload()` that throws the document away: the
   * sentence and its way in are written to `sessionStorage` here and drawn by
   * the NEXT document's own copy of this module. A `FlashAction` could not
   * make that crossing at all.
   */
  it('prints a queued link on the next load, validated on the way back in', async () => {
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({ message: 'Follow-up created.', status: 'success', link: link() })
    );
    setReadyState('complete');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toEqual([
      {
        id: expect.any(Number),
        message: 'Follow-up created.',
        status: 'success',
        position: 'bottom-center',
        link: { href: '/items/41/open', label: 'Open it' },
      },
    ]);
  });

  // ⚠️ THE ONE A READER COULD HAVE EDITED BY HAND — the key is theirs to
  // write, and the next load is where a crafted value would have become a
  // control the product draws.
  it('prints the sentence and no link when the stored href is not a same-origin path', async () => {
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({
        message: 'Follow-up created.',
        status: 'success',
        link: { href: 'javascript:alert(1)', label: 'Open it' },
      })
    );
    setReadyState('complete');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toHaveLength(1);
    expect(fresh.readFlashes()[0].message).toBe('Follow-up created.');
    expect(fresh.readFlashes()[0].link).toBeUndefined();
  });

  it('does nothing when there is no stored message at all', async () => {
    setReadyState('complete');

    vi.resetModules();
    const fresh = await import('../flashStore');

    expect(fresh.readFlashes()).toEqual([]);
  });
});
