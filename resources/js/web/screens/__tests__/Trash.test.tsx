/**
 * The two decisions the bin's screen makes that the server cannot.
 *
 * ⚠️ THESE MOVED HERE FROM `tests/Tasks/TaskTrashTest.php` WHEN THE MASTHEAD
 * BECAME REACT, AND THEY MOVED RATHER THAN DYING. They were `assertSee(
 * 'tasks-trash-empty')` over rendered Blade; the button is drawn in the browser
 * now, so the server can only be held to the INPUT of the rule — a term, and a
 * list. The rule itself is here.
 *
 * ⚠️ AND IT IS A RULE ABOUT AN IRREVERSIBLE ACT. "Empty the trash" takes a
 * space id and nothing else, so over three rows narrowed out of forty it would
 * hard-delete the thirty-seven the reader cannot see, with no undo of any kind.
 * That is why it stands down under a search, and why the check is not allowed
 * to evaporate because the code changed renderer.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND. `<x-app-bar>` emits
 * them on a real page; `AppBarPage` portals into them and draws nothing when
 * they are absent, which would make every assertion below vacuously pass.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../chrome/__tests__/flashes';
import { askConfirm } from '../../chrome/confirmStore';
import Trash from '../Trash';

vi.mock('../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

/**
 * ⚠️ THE ROUTER IS STUBBED BECAUSE THERE IS NO PAGE FOR IT TO RELOAD. Inertia's
 * `router.reload()` reads the current visit off a module the app never
 * initialised here, so it throws — and it throws in a promise, which vitest
 * reports as an unhandled rejection AFTER the test that caused it has already
 * passed. Stubbing it also makes "did this act re-read the list?" assertable,
 * which is half of what distinguishes a held write from a done one.
 */
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { reload } }));

beforeAll(async () => {
  await import('../../../lang/en.js');
});

/**
 * What the product's flash was told, in order.
 *
 * ⚠️ `say`, NOT `set`. `set` writes to sessionStorage for the next DOCUMENT
 * load, which never comes on an Inertia screen — see `web/seams.ts`. Asserting
 * against the seam the screen actually calls is what makes these tests notice
 * if it ever goes back to the other one.
 */
let said: SaidFlash[];

/** What the confirmation dialog was asked, and what it answers next. */
const askedWith: Array<Record<string, unknown>> = [];
let agreed = true;

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>' +
    '<meta name="csrf-token" content="test-token">';

  said = captureFlashes();
  reload.mockClear();

  agreed = true;
  askedWith.length = 0;

  // ⚠️ SHAPED LIKE THE REAL `chrome/confirmStore.ts`: it RESOLVES A BOOLEAN and
  // takes no callback. A stub shaped like the seam's own idea of the dialog is
  // what let every destructive act on this screen ship dead — see seams.test.ts.
  vi.mocked(askConfirm).mockReset();
  vi.mocked(askConfirm).mockImplementation((options) => {
    askedWith.push(options as Record<string, unknown>);

    return Promise.resolve(agreed);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Answer the next `fetch` with this status and body, and report what was sent. */
function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/** Put a row in the bulk selection and hand back the bar it opens. */
function select(): void {
  fireEvent.click(screen.getByLabelText('Select Send Q3 receipts'));
}

/** The bulk bar's own buttons, scoped away from the identically-labelled row ones. */
function bulkBar(): ReturnType<typeof within> {
  return within(screen.getByTestId('trash-bulk-bar'));
}

const item = {
  kind: 'task' as const,
  id: 1,
  title: 'Send Q3 receipts',
  space_name: 'Product',
  subtask_count: 0,
  deleted_by: null,
  deleted_by_you: true,
  days_left: 6,
  viewer_can_restore: true,
};

function draw(over: Partial<React.ComponentProps<typeof Trash>> = {}) {
  return render(
    <Trash
      items={[item]}
      space={null}
      term={null}
      retentionDays={90}
      maxSearch={100}
      url="/trash"
      {...over}
    />
  );
}

describe('emptying the bin', () => {
  it('is offered over a whole bin the reader may act on', () => {
    draw();

    expect(screen.getByText('Empty the trash')).toBeDefined();
  });

  it('stands down while a search is on, because the endpoint cannot see the search', () => {
    draw({ term: 'receipts' });

    expect(screen.queryByText('Empty the trash')).toBeNull();
  });

  it('is not offered to a reader who may act on nothing', () => {
    draw({ items: [{ ...item, viewer_can_restore: false }] });

    expect(screen.queryByText('Empty the trash')).toBeNull();
  });
});

describe('the count in the masthead', () => {
  it('counts tasks over the bin', () => {
    draw();

    expect(screen.getByText('task')).toBeDefined();
  });

  it('counts matches under a search, which is a claim about the answer and not the bin', () => {
    draw({ term: 'receipts' });

    expect(screen.getByText('matching')).toBeDefined();
  });

  it('is drawn from the list it labels, so it cannot drift from it', () => {
    draw({ items: [item, { ...item, id: 2, title: 'Book the venue' }] });

    expect(screen.getByText('2')).toBeDefined();
    expect(screen.getByText('tasks')).toBeDefined();
  });

  it('counts items, not tasks, once the bin holds a note', () => {
    draw({ items: [{ ...item, kind: 'task' }, { ...item, kind: 'note', id: 2, title: 'Rota' }] });

    expect(screen.getByText('items')).toBeDefined();
    expect(screen.queryByText('tasks')).toBeNull();
  });
});


/**
 * ⚠️ FOUR OUTCOMES, AND THREE OF THEM USED TO READ AS ONE. A refusal printed
 * `save_failed` over the server's own sentence, a write the offline outbox had
 * ACCEPTED printed "Nothing could be done." in danger red, and a bulk act that
 * did nothing cleared the selection the reader needed to try again. All three
 * are 2xx-or-not decisions made in `act()`, and none of them was covered.
 */
describe('what an act says came of it', () => {
  it('prints the server s own reason for a refusal, not a network sentence', async () => {
    answering(422, { success: false, error: 'This task has live sub-tasks.' });
    draw();

    fireEvent.click(screen.getByLabelText('Restore'));

    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]).toEqual({ message: 'This task has live sub-tasks.', status: 'danger' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('falls back to save_failed when a refusal carries no reason', async () => {
    // A lapsed session answers with HTML, so there is no `error` to print.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 500 })));
    draw();

    fireEvent.click(screen.getByLabelText('Restore'));

    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]).toEqual({ message: 'Could not save', status: 'danger' });
  });

  /**
   * ⚠️ THE ONE THAT SHIPPED BROKEN. `transport-interceptor.js` fabricates
   * `202 {"success":true,"queued":true}` for a write it has put in the outbox.
   * Read as a tally that has no counts in it, `reportOn` says `done === 0` and
   * the reader is told in red that nothing could be done — about a write that
   * was accepted and will be sent.
   */
  it('says a held write is held, rather than saying it failed', async () => {
    answering(202, { success: true, queued: true });
    draw();

    select();
    fireEvent.click(bulkBar().getByText('Restore'));

    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]?.message).toBe('Saved on this device, waiting for the network.');
    expect(said[0]?.status).not.toBe('danger');
    // Nothing on the server moved, so there is nothing to re-read.
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the selection when a bulk act was accepted and did nothing', async () => {
    answering(200, { success: true, restored: 0, skipped: 2, reason: 'Two boards refused.' });
    draw({ items: [item, { ...item, id: 2, title: 'Book the venue' }] });

    select();
    expect(screen.getByText('1')).toBeDefined();

    fireEvent.click(bulkBar().getByText('Restore'));

    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]?.status).toBe('danger');
    // The bar is still open on the row the reader picked: clearing it here is
    // taking their aim away over a shot that missed.
    expect(screen.getByLabelText('Select Send Q3 receipts').getAttribute('aria-checked')).toBe('true');
    expect(reload).not.toHaveBeenCalled();
  });

  it('clears the selection when the act actually did something', async () => {
    answering(200, { success: true, restored: 1 });
    draw();

    select();
    fireEvent.click(bulkBar().getByText('Restore'));

    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]?.status).toBe('success');
    await waitFor(() =>
      expect(screen.getByLabelText('Select Send Q3 receipts').getAttribute('aria-checked')).toBe('false')
    );
    expect(reload).toHaveBeenCalledWith({ only: ['items'] });
  });
});


/**
 * ⚠️ THE PATH THAT SHIPPED DEAD, AND HAD NO TEST OF ANY KIND. Restore was
 * covered; purge was not, and purge is the half that cannot be undone. The
 * screen asked the dialog for an answer it then threw away, so pressing
 * "Delete permanently" closed the dialog and did nothing at all — no request,
 * no message, no error — from the day the screen crossed.
 */
describe('deleting permanently', () => {
  it('asks first, and does not touch the server before the reader agrees', async () => {
    const fetching = answering(200, { success: true, task_id: 1 });

    agreed = false;
    draw();

    fireEvent.click(screen.getByLabelText('Delete permanently'));

    await waitFor(() => expect(askedWith).toHaveLength(1));
    await Promise.resolve();

    expect(fetching).not.toHaveBeenCalled();
    expect(said).toHaveLength(0);
  });

  it('purges the row once the reader agrees', async () => {
    const fetching = answering(200, { success: true, task_id: 1 });

    draw();
    fireEvent.click(screen.getByLabelText('Delete permanently'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(fetching.mock.calls[0]?.[0]).toBe('/items/1/purge');
    await waitFor(() => expect(said[0]?.message).toBe('Deleted permanently.'));
  });

  /**
   * ⚠️ THE COST SENTENCE IS THE QUESTION. "Delete this permanently?" over a task
   * with eleven sub-tasks and four attachments is not what the reader needs to
   * be told; what else goes is, and this string is the only place the product
   * says it. The port dropped it from all three dialogs.
   */
  it('says what the delete takes with it, and asks in the destructive tone', async () => {
    draw();
    fireEvent.click(screen.getByLabelText('Delete permanently'));

    await waitFor(() => expect(askedWith).toHaveLength(1));

    expect(askedWith[0]?.costs).toEqual([
      'Its sub-tasks and attachments go with it, and nothing can bring it back.',
    ]);
    expect(askedWith[0]?.tone).toBe('danger');
    expect(askedWith[0]?.icon).toBe('fa-trash');
  });

  it('empties the whole bin behind the same question', async () => {
    const fetching = answering(200, { success: true, purged: 3 });

    draw();
    fireEvent.click(screen.getByText('Empty the trash'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(fetching.mock.calls[0]?.[0]).toBe('/trash/empty');
    expect(askedWith[0]?.costs).toEqual([
      'Everything in it is deleted permanently, attachments and all, and nothing can bring it back.',
    ]);
  });

  it('purges a selection behind the same question', async () => {
    const fetching = answering(200, { success: true, purged: 1 });

    draw();
    select();
    fireEvent.click(bulkBar().getByText('Delete permanently'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(fetching.mock.calls[0]?.[0]).toBe('/trash/bulk');
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toMatchObject({
      action: 'purge',
      task_ids: [1],
    });
  });
});

describe('notes in the bin', () => {
  const note = { ...item, kind: 'note' as const, id: 1, title: 'Rota' };

  it('draws a note beside the task that shares its id, and restores it through its own route', async () => {
    const fetching = answering(200, { success: true });

    draw({ items: [{ ...item, kind: 'task' }, note] });

    expect(screen.getByText('Note')).toBeDefined();

    fireEvent.click(screen.getAllByLabelText('Restore')[1]!);

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(fetching.mock.calls[0]?.[0]).toBe('/notes/1/restore');
  });

  it('splits a mixed selection by kind and names the kinds', async () => {
    const fetching = answering(200, { success: true, restored: 2, skipped: 0 });

    draw({ items: [{ ...item, kind: 'task' }, note] });
    fireEvent.click(screen.getByLabelText('Select Send Q3 receipts'));
    fireEvent.click(screen.getByLabelText('Select Rota'));
    fireEvent.click(bulkBar().getByText('Restore'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      task_ids: [1],
      note_ids: [1],
      kinds: ['task', 'note'],
      action: 'restore',
    });
  });

  it('names the kinds when emptying', async () => {
    const fetching = answering(200, { success: true, purged: 1 });

    draw({ items: [note] });
    fireEvent.click(screen.getByText('Empty the trash'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ kinds: ['task', 'note'] });
  });

  describe('the kind filter', () => {
    const task = { ...item, kind: 'task' as const };

    afterEach(() => window.history.replaceState(null, '', '/'));

    it('shows one kind, keeps it in the URL, and Empty names that kind only', async () => {
      const fetching = answering(200, { success: true, purged: 1 });

      draw({ items: [task, note] });
      fireEvent.click(screen.getByTestId('trash-kind-note'));

      expect(screen.queryByText('Send Q3 receipts')).toBeNull();
      expect(screen.getByText('Rota')).toBeDefined();
      expect(window.location.search).toBe('?kind=note');

      fireEvent.click(screen.getByText('Empty the trash'));
      await waitFor(() => expect(fetching).toHaveBeenCalled());
      expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ kinds: ['note'] });
    });

    it('opens filtered from ?kind=task, and Empty names tasks only', async () => {
      window.history.replaceState(null, '', '/trash?kind=task');
      const fetching = answering(200, { success: true, purged: 1 });

      draw({ items: [task, note] });

      expect(screen.queryByText('Rota')).toBeNull();
      fireEvent.click(screen.getByText('Empty the trash'));
      await waitFor(() => expect(fetching).toHaveBeenCalled());
      expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ kinds: ['task'] });
    });

    it('All drops the parameter and shows both', () => {
      window.history.replaceState(null, '', '/trash?kind=note');
      draw({ items: [task, note] });
      fireEvent.click(screen.getByTestId('trash-kind-all'));

      expect(window.location.search).toBe('');
      expect(screen.getByText('Rota')).toBeDefined();
      expect(screen.getByText('Send Q3 receipts')).toBeDefined();
    });
  });
});
