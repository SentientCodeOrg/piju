import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ THE ONE DEPENDENCY THIS FILE MOCKS, AND FOR A NAMED REASON — the board-
// change confirmation tests below (ported from the retired vanilla suite)
// need `askConfirm` under their own control rather than a real pending
// question nothing in this file ever answers. `seams.ts`'s `confirmThen` is
// left real; it is a thin, un-mocked wrapper over this store, the same
// precedent `screens/App/__tests__/SpaceSettings.test.tsx` set.
vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { armShortcutSeams, disarmFences, press } from '../../../chrome/__tests__/fences';
import { askConfirm } from '../../../chrome/confirmStore';
import planWithAiHostSource from '../PlanWithAiHost.tsx?raw';
import { PlanWithAiHost } from '../PlanWithAiHost';
import { _resetForTests, closePlanWithAi, openPlanWithAi } from '../openStore';

describe('PlanWithAiHost', () => {
  beforeEach(() => {
    _resetForTests();

    // Mock PijuT translator
    (window as unknown as { PijuT: unknown }).PijuT = (
      key: string,
      params?: Record<string, string | number>,
    ) => {
      let str = key;
      if (key === 'ai_extract_accept_count') str = 'Add :count tasks';
      if (key === 'ai_extract_note') str = 'Nothing is created yet.';
      if (key === 'ai_extract_added') str = ':count tasks added.';
      if (key === 'ai_extract_added_one') str = '1 task added.';
      if (params) {
        Object.entries(params).forEach(([k, v]) => {
          str = str.replace(`:${k}`, String(v));
        });
      }
      return str;
    };

    // ⚠️ MOCKED AT `fetch`, WHICH IS WHERE `web/write.ts` MAKES ITS CALL. The
    // host's three requests go through `read()`, `upload()` and `post()`; all
    // three end in one `fetch`, so stubbing the global still answers them.
    //
    // ⚠️ AND EVERY ANSWER CARRIES `success: true`, WHICH THE BOARDS FIXTURE
    // USED NOT TO. `write.ts` requires `response.ok` AND `payload.success ===
    // true` before it reports `ok` — a 200 carrying `success: false` is how
    // this product refuses a write — and the real route answers through
    // `ResolvesTaskAccess::ok()`, which puts `success: true` on every payload
    // (`SpaceController::quickAddBoards()` returns `$this->ok([...])`). The
    // fixture without it was not a smaller answer, it was a shape the server
    // never sends.
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/quick-add/boards')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              personals: [
                { id: 1, name: 'Personal Tasks', workspace: null, tenant_id: 99, default: true },
              ],
              boards: [
                { id: 2, name: 'Marketing', workspace: 'Acme', tenant_id: 20 },
              ],
              preferred: 10,
            }),
        });
      }

      if (url.includes('/plan/extract')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              space_id: 1,
              sections: [{ id: 10, name: 'To Do' }],
              labels: [{ id: 100, name: 'Urgent' }],
              tasks: [
                { title: 'First Task', description: 'Some details', keep: true },
                { title: 'Second Task', description: 'Other details', keep: true },
              ],
            }),
        });
      }

      if (url.includes('/items')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, task_id: 999 }),
        });
      }

      return Promise.reject(new Error(`Unhandled request: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    _resetForTests();
    vi.restoreAllMocks();
  });

  it('opens when an element with [data-plan-ai-open] is clicked', async () => {
    render(
      <div>
        <button type="button" data-plan-ai-open>
          Open Planner
        </button>
        <PlanWithAiHost />
      </div>,
    );

    const button = screen.getByText('Open Planner');
    fireEvent.click(button);

    expect(await screen.findByTestId('plan-with-ai-modal')).toBeTruthy();
  });

  it('opens seeded with a note\'s text and its board (D6 "Make tasks")', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi(2, { text: 'Book the hall.', spaceId: 2 });
    });

    expect(((await screen.findByTestId('plan-with-ai-notes')) as HTMLTextAreaElement).value).toBe('Book the hall.');

    act(() => {
      closePlanWithAi();
    });
    act(() => {
      openPlanWithAi();
    });

    await waitFor(() => expect((screen.getByTestId('plan-with-ai-notes') as HTMLTextAreaElement).value).toBe(''));
  });

  it('renders nothing when closed', () => {
    render(<PlanWithAiHost />);
    expect(screen.queryByTestId('plan-with-ai-modal')).toBeNull();
  });

  it('opens and loads boards when openPlanWithAi() is called', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    expect(await screen.findByTestId('plan-with-ai-modal')).toBeTruthy();
    expect(await screen.findByText('Personal Tasks')).toBeTruthy();
  });

  it('adds is-open on the backdrop after open (UIkit-matching enter)', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');
    await waitFor(() => {
      expect(backdrop.className).toContain('is-open');
    });
  });

  it('closes on Escape key', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    expect(await screen.findByTestId('plan-with-ai-modal')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-modal')).toBeNull();
    });
  });

  it('closes on backdrop click', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');
    fireEvent.click(backdrop);

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-modal')).toBeNull();
    });
  });

  it('executes extract flow and switches to review mode', async () => {
    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    const notesInput = await screen.findByTestId('plan-with-ai-notes');
    fireEvent.change(notesInput, { target: { value: 'Schedule meeting with stakeholders' } });

    const goBtn = screen.getByTestId('plan-with-ai-go');
    fireEvent.click(goBtn);

    // Wait for review mode
    expect(await screen.findByText('Nothing is created yet.')).toBeTruthy();
    expect(screen.getByDisplayValue('First Task')).toBeTruthy();
    expect(screen.getByDisplayValue('Second Task')).toBeTruthy();
  });

  it('accepts tasks sequentially, dispatches task-created events, and closes modal', async () => {
    const eventListener = vi.fn();
    document.addEventListener('tasks:task-created', eventListener);

    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    const notesInput = await screen.findByTestId('plan-with-ai-notes');
    fireEvent.change(notesInput, { target: { value: 'Launch project' } });

    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    const acceptBtn = await screen.findByTestId('plan-with-ai-accept');
    expect(acceptBtn.textContent).toContain('Add 2 tasks');

    fireEvent.click(acceptBtn);

    await waitFor(() => {
      expect(eventListener).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId('plan-with-ai-modal')).toBeNull();
    });

    document.removeEventListener('tasks:task-created', eventListener);
  });
});

// ---------------------------------------------------------------------------
// The overlay mark through the EXIT TRANSITION — round 5's adversarial review,
// finding 4, the smaller half.
//
// ⚠️ THIS HOST IS THE ONE IN THE PRODUCT THAT DELIBERATELY OUTLIVES ITS OWN
// OPENNESS. `mounted` is held true after `isOpen` goes false so the backdrop
// can fade (`longestTransitionMs()` + the `setTimeout` it feeds), which for
// the .3s dialog motion is ~300ms of a node on its way out. Worn
// unconditionally, `OVERLAY_ATTR` made all six fences answer "a dialog is
// drawn over the page" for that whole window — so Escape-then-`q` swallowed
// the `q`, and a reader who pressed the two quickly got nothing and no reason.
//
// ⚠️ AND jsdom REPORTS NO TRANSITION AT ALL, which is why this window does not
// exist in any other test in this file: `getComputedStyle().transitionDuration`
// is empty, `longestTransitionMs()` answers 0, and the host unmounts in the
// same tick. The stub below is what makes the real production timing
// reachable — without it this suite would pass with the bug in place.
//
// ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION. Put the mark back to an
// unconditional `{...{ [OVERLAY_ATTR]: '' }}` and the closing test must fail.
// ---------------------------------------------------------------------------

describe('PlanWithAiHost — the mark and the exit transition', () => {
  const realComputedStyle = window.getComputedStyle.bind(window);

  beforeEach(() => {
    _resetForTests();
    (window as unknown as { PijuT: unknown }).PijuT = (key: string) => key;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, personals: [], boards: [], preferred: null }),
    }));

    // A real .3s exit, the one `piju-plan-ai-backdrop`/`-stage` actually carry.
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((element: Element, pseudo?: string | null) => {
      const real = realComputedStyle(element as HTMLElement, pseudo ?? undefined);

      if (element instanceof HTMLElement && element.className.includes('piju-plan-ai-')) {
        return { ...real, transitionDuration: '0.3s' } as CSSStyleDeclaration;
      }

      return real;
    }) as typeof window.getComputedStyle);
  });

  afterEach(() => {
    _resetForTests();
    disarmFences();
    vi.restoreAllMocks();
  });

  it('wears the mark while open, and drops it the instant it is asked to close — with the node still painted', async () => {
    const opened = armShortcutSeams();

    render(<PlanWithAiHost />);

    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');

    expect(backdrop.hasAttribute('data-piju-overlay')).toBe(true);

    press('q');
    expect(opened).toEqual([]);

    act(() => {
      closePlanWithAi();
    });

    // Still on the page — this is the fade, not the unmount.
    expect(screen.getByTestId('plan-with-ai-backdrop')).toBe(backdrop);
    expect(backdrop.hasAttribute('data-piju-overlay')).toBe(false);

    // And the fence has already let go, which is the whole finding.
    press('q');
    expect(opened).toEqual(['q']);

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-backdrop')).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// Ported from the retired vanilla suite, `web/__tests__/planWithAi.test.ts`
// (Phase 8 round 6, 2026-09-18) — see that file's own docblock for the full
// per-question triage. Every test below drives a question Host itself still
// answers: the transport, the stale-answer guard, the idempotent retry, the
// board-change confirmation and the drag-and-drop listeners are all Host's
// own, not the presentational `ui/app/plan/PlanWithAiModal.tsx`'s (which
// already has its own suite, ported earlier, for the ticks/count and the
// board picker's grouping/search/selection).
//
// ⚠️ THE EQUIVALENCE CLAIM `app-layouts-admin-6.js`'s OWN RETROSPECTIVE NOTE
// MAKES, PROVEN HERE RATHER THAN ASSERTED: the deleted `web/planWithAi.ts`'s
// `groupBoards`/`filterBoards` and the maintained twin at
// `ui/app/quickAdd/quickAddCalc.ts:823,888` produced byte-identical output
// across ten `groupBoards` cases (empty boards, a null `boards` argument, a
// null/undefined workspace-and-tenant board, tied workspace names, an absent
// preferred id, `preferred` colliding with the personal group's own empty
// key, and multiple workspaces in arrival order) and six `filterBoards` cases
// (empty boards, a null `boards` argument, a case-folded match on the name
// and on the workspace, and no match). The only textual difference between
// the two copies was a type alias and one redundant, no-op re-check of a
// condition the `&&` chain had already required to be true — not a behaviour
// difference. `quickAddCalc.test.ts` already asserts both functions on their
// own; this suite does not repeat that coverage.
// ---------------------------------------------------------------------------

describe('PlanWithAiHost — ported from the retired vanilla suite', () => {
  beforeEach(() => {
    _resetForTests();
    vi.mocked(askConfirm).mockReset();

    (window as unknown as { PijuT: unknown }).PijuT = (
      key: string,
      params?: Record<string, string | number>,
    ) => {
      let str = key;
      if (params) {
        Object.entries(params).forEach(([k, v]) => {
          str = str.replace(`:${k}`, String(v));
        });
      }
      return str;
    };
  });

  afterEach(() => {
    _resetForTests();
    vi.restoreAllMocks();
  });

  it('offers the boards in server order with the default "My tasks" first, and drops one that does not exist yet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                // ⚠️ A "MY TASKS" NOBODY HAS CREATED YET CARRIES A NULL ID
                // and must be left out — the create makes it on the way
                // past, but a board that does not exist has no sections and
                // no labels to offer the model.
                personals: [
                  { id: null, name: 'Ghost tasks', default: false },
                  { id: 3, name: 'My tasks', workspace: null, default: true },
                ],
                boards: [
                  { id: 2, name: 'Fundraising', workspace: null, tenant_id: 1 },
                  { id: 9, name: 'Product', workspace: null, tenant_id: 1 },
                ],
                preferred: null,
              }),
          });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    await screen.findByText('My tasks');
    expect(screen.queryByText('Ghost tasks')).toBeNull();

    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    const panel = await screen.findByTestId('plan-with-ai-board-panel');
    const rows = Array.from(panel.querySelectorAll('[data-testid^="plan-with-ai-board-option-"]'));

    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'plan-with-ai-board-option-3',
      'plan-with-ai-board-option-2',
      'plan-with-ai-board-option-9',
    ]);
  });

  it('drops an extract answer about a board nobody is looking at any more', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                personals: [],
                boards: [{ id: 2, name: 'Marketing', workspace: 'Acme', tenant_id: 20 }],
                preferred: null,
              }),
          });
        }
        if (url.includes('/plan/extract')) {
          // Answered about a DIFFERENT board than the one asked.
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                space_id: 9,
                sections: [],
                labels: [],
                tasks: [{ title: 'Ghost task' }],
              }),
          });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const notesInput = await screen.findByTestId('plan-with-ai-notes');
    fireEvent.change(notesInput, { target: { value: 'Whatever the meeting was about' } });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-status')).toBeNull();
    });
    expect(screen.queryByTestId('plan-with-ai-tasks-list')).toBeNull();
    // Still on the compose panel, not the review list.
    expect(screen.getByTestId('plan-with-ai-notes')).toBeTruthy();
  });

  it("surfaces a refusal in the server's own words", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                personals: [],
                boards: [{ id: 2, name: 'Marketing', workspace: null, tenant_id: 20 }],
                preferred: null,
              }),
          });
        }
        if (url.includes('/plan/extract')) {
          return Promise.resolve({
            ok: false,
            json: () =>
              Promise.resolve({
                success: false,
                error: 'no_material',
                message: 'There is nothing to read yet.',
              }),
          });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const notesInput = await screen.findByTestId('plan-with-ai-notes');
    fireEvent.change(notesInput, { target: { value: 'An invoice with no work in it.' } });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    expect(await screen.findByText('There is nothing to read yet.')).toBeTruthy();
    expect(screen.queryByTestId('plan-with-ai-tasks-list')).toBeNull();
  });

  it('drops an answer about a board the reader left while it was reading', async () => {
    let answer: (value: unknown) => void = () => {};

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({
              success: true, personals: [], preferred: null,
              boards: [{ id: 2, name: 'Marketing', workspace: null, tenant_id: 20 }, { id: 3, name: 'Sales', workspace: null, tenant_id: 20 }],
            }),
          });
        }
        if (url.includes('/plan/extract')) {
          return new Promise((resolve) => { answer = resolve; });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi(2);
    });

    fireEvent.change(await screen.findByTestId('plan-with-ai-notes'), { target: { value: 'Minutes.' } });
    // The panel is open before the press, so an option stays within reach while it reads.
    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));
    fireEvent.click(await screen.findByTestId('plan-with-ai-board-option-3'));

    await act(async () => {
      answer({ ok: true, json: () => Promise.resolve({ success: true, space_id: 2, tasks: [{ title: 'Book the hall' }] }) });
    });

    expect(screen.queryByTestId('plan-with-ai-tasks-list')).toBeNull();
  });

  it('posts what is on screen, omitting blank optional fields, through the ordinary create', async () => {
    const posts: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                personals: [],
                boards: [{ id: 2, name: 'Marketing', workspace: null, tenant_id: 20 }],
                preferred: null,
              }),
          });
        }
        if (url.includes('/plan/extract')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                space_id: 2,
                sections: [{ id: 4, name: 'To do' }],
                labels: [{ id: 7, name: 'urgent' }],
                tasks: [
                  {
                    title: 'Book the hall',
                    description: 'Before the 12th.',
                    due_date: '2026-09-12',
                    priority: 'high',
                    section_id: 4,
                    label_ids: [7],
                  },
                  { title: 'Draft the sponsorship email' },
                ],
              }),
          });
        }
        if (url.includes('/spaces/2/items')) {
          posts.push(JSON.parse(String(init.body)));

          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, task_id: 100 + posts.length }),
          });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    fireEvent.change(await screen.findByTestId('plan-with-ai-notes'), { target: { value: 'Minutes of the Tuesday meeting.' } });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    const firstTitle = await screen.findByTestId('plan-with-ai-task-title-0');
    fireEvent.change(firstTitle, { target: { value: 'Book the hall for the 12th' } });
    fireEvent.change(screen.getByTestId('plan-with-ai-task-due-0'), { target: { value: '' } });

    fireEvent.click(screen.getByTestId('plan-with-ai-accept'));

    await waitFor(() => expect(posts.length).toBe(2));
    expect(posts[0].title).toBe('Book the hall for the 12th');
    expect('due_date' in posts[0]).toBe(false);
    expect(posts[0].section_id).toBe(4);
    expect(posts[0].label_ids).toEqual([7]);
    expect(posts[0].priority).toBe('high');
    expect(typeof posts[0].client_token).toBe('string');
    expect('description' in posts[1]).toBe(false);
  });

  it('a refused task stays on screen for a retry that reuses the same token, and the count at the end is true', async () => {
    let tries = 0;
    const posts: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
        if (url.includes('/quick-add/boards')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                personals: [],
                boards: [{ id: 2, name: 'Marketing', workspace: null, tenant_id: 20 }],
                preferred: null,
              }),
          });
        }
        if (url.includes('/plan/extract')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                space_id: 2,
                sections: [],
                labels: [],
                tasks: [{ title: 'Book the hall' }, { title: 'Draft the sponsorship email' }],
              }),
          });
        }
        if (url.includes('/spaces/2/items')) {
          tries += 1;
          posts.push(JSON.parse(String(init.body)));

          if (tries === 1) {
            return Promise.resolve({
              ok: false,
              json: () => Promise.resolve({ success: false, error: 'Nope' }),
            });
          }

          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, task_id: 200 + posts.length }),
          });
        }
        return Promise.reject(new Error(`Unhandled request: ${url}`));
      }),
    );

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    fireEvent.change(await screen.findByTestId('plan-with-ai-notes'), { target: { value: 'Minutes of the Tuesday meeting.' } });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));
    await screen.findByTestId('plan-with-ai-task-0');

    fireEvent.click(screen.getByTestId('plan-with-ai-accept'));
    await waitFor(() => expect(posts.length).toBe(2));

    // One failed and stayed on screen, ticked; one succeeded and is gone.
    expect(screen.getAllByTestId(/^plan-with-ai-task-\d+$/).length).toBe(1);
    expect(await screen.findByTestId('plan-with-ai-status')).toBeTruthy();

    fireEvent.click(screen.getByTestId('plan-with-ai-accept'));
    await waitFor(() => expect(posts.length).toBe(3));

    // The retry carried the SAME token as the failed attempt — not a new one.
    expect(posts[2].client_token).toBe(posts[0].client_token);
    expect(String(posts[0].client_token)).not.toBe(String(posts[1].client_token));

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-modal')).toBeNull();
    });
  });

  function twoBoardFetch(): ReturnType<typeof vi.fn> {
    return vi.fn().mockImplementation((url: string) => {
      if (url.includes('/quick-add/boards')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              personals: [],
              boards: [
                { id: 2, name: 'Marketing', workspace: null, tenant_id: 20 },
                { id: 9, name: 'Product', workspace: null, tenant_id: 20 },
              ],
              preferred: null,
            }),
        });
      }
      if (url.includes('/plan/extract')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              space_id: 2,
              sections: [],
              labels: [],
              tasks: [{ title: 'Book the hall' }, { title: 'Draft the sponsorship email' }],
            }),
        });
      }
      return Promise.reject(new Error(`Unhandled request: ${url}`));
    });
  }

  // ⚠️ SECTIONS AND LABELS ON THE LIST ARE ONE BOARD'S. Changing the
  // destination mid-review must ask before throwing them away — the same
  // safeguard the vanilla panel kept on its hidden `<select>`, now driven
  // through the board-select trigger that stays up during review.
  it('changing the board with a list on screen asks first', async () => {
    vi.mocked(askConfirm).mockResolvedValue(false);
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    await screen.findByText('Marketing');
    fireEvent.change(screen.getByTestId('plan-with-ai-notes'), {
      target: { value: 'Launch project' },
    });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    await screen.findByTestId('plan-with-ai-tasks-list');
    expect(screen.getAllByTestId(/^plan-with-ai-task-\d+$/).length).toBe(2);

    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    fireEvent.click(await screen.findByTestId('plan-with-ai-board-option-9'));

    await waitFor(() => expect(askConfirm).toHaveBeenCalledTimes(1));
    expect(screen.getAllByTestId(/^plan-with-ai-task-\d+$/).length).toBe(2);
    expect(screen.getByTestId('plan-with-ai-board-select').textContent).toContain('Marketing');
  });

  it('agreeing throws the list away and returns to the material', async () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    await screen.findByText('Marketing');
    fireEvent.change(screen.getByTestId('plan-with-ai-notes'), {
      target: { value: 'Launch project' },
    });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));

    await screen.findByTestId('plan-with-ai-tasks-list');

    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    fireEvent.click(await screen.findByTestId('plan-with-ai-board-option-9'));

    await waitFor(() => {
      expect(screen.queryByTestId('plan-with-ai-tasks-list')).toBeNull();
    });
    expect(screen.getByTestId('plan-with-ai-notes')).toBeTruthy();
    expect(screen.getByTestId('plan-with-ai-board-select').textContent).toContain('Product');
  });

  it('changing the board with nothing on screen asks nothing', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    await screen.findByText('Marketing');
    fireEvent.click(screen.getByTestId('plan-with-ai-board-select'));
    fireEvent.click(await screen.findByTestId('plan-with-ai-board-option-9'));

    expect(askConfirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('plan-with-ai-board-select').textContent).toContain('Product');
  });

  it('a file dropped anywhere over the backdrop is held, and a dragged word holds nothing', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');

    // ⚠️ A DRAGGED WORD IS NOT A FILE. Dragging text out of the notes box is
    // a drag over this backdrop too, and a zone that held it would promise
    // something the drop cannot deliver.
    fireEvent.drop(backdrop, { dataTransfer: { types: ['text/plain'], files: [] } });
    expect(screen.queryByTestId('plan-with-ai-files-list')).toBeNull();

    // ⚠️ THE WHOLE BACKDROP IS THE TARGET, not only the inner dropzone box —
    // a reader dragging a file aims at the panel, not at a box inside it.
    fireEvent.drop(backdrop, {
      dataTransfer: { types: ['Files'], files: [new File(['x'], 'brief.pdf')] },
    });

    expect(await screen.findByText('brief.pdf')).toBeTruthy();
  });

  /**
   * ⚠️ TWO QUESTIONS `tests/js/tasks-plan-with-ai.test.mjs` RETIRED ONTO A
   * COMPONENT SUITE THAT NEVER TOOK THEM. "a file dragged anywhere over the
   * dialog lights the zone" and "crossing into a child does not put the
   * highlight out" were dropped there on the reasoning that the highlight is
   * `PlanWithAiModal.tsx`'s `isDragOver` prop now, "which is that component's
   * concern" — but `grep -rn isDragOver resources/js` finds the name in
   * exactly three places: the component, this host, and that retirement note
   * itself. `ui/app/plan/__tests__/PlanWithAiModal.test.tsx` never mentions
   * it, so the questions went nowhere.
   *
   * ⚠️ AND THEY BELONG HERE, NOT THERE. Handing `PlanWithAiModal` an
   * `isDragOver` of `true` would only prove that a boolean reaches a style
   * function. WHETHER it is true is entirely this file's: the four listeners
   * are on the BACKDROP (`onDragEnter`/`onDragOver`/`onDragLeave`/`onDrop`,
   * `PlanWithAiHost.tsx:694-698`), the files-only test is theirs, and
   * `dragDepthRef` — the counter whose only purpose is keeping the highlight
   * right across a `dragenter` into a child — is a ref in this component with
   * no observable consequence anywhere else. The retirement note says as much
   * ("it has no observable consequence beyond the highlight") and then
   * retires the highlight, which left the counter covered by nothing at all.
   *
   * ⚠️ READ OFF THE INLINE STYLE, WHICH IS REAL IN JSDOM. `@piju/ui`'s `View`
   * puts a resolved `border-*-color`/`background-color` on the node (measured:
   * `rgb(213, 220, 232)`/`rgb(246, 248, 252)` at rest, `rgb(102, 126, 234)`/
   * `rgb(238, 240, 253)` lit) — the retirement note's worry that a computed
   * inline style could not be read back off an RNW node does not hold for
   * these two properties. Compared against the resting snapshot rather than
   * against literal rgb triples, so a token repaint does not rewrite this
   * test.
   */
  function dropzoneTint(): string {
    const zone = screen.getByTestId('plan-with-ai-dropzone');

    return `${zone.style.borderTopColor}/${zone.style.backgroundColor}`;
  }

  const FILES = { dataTransfer: { types: ['Files'] } };

  it('a file dragged anywhere over the dialog lights the zone — and a dragged word never does', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');
    const resting = dropzoneTint();

    // ⚠️ A DRAGGED WORD IS NOT A FILE — the same rule the drop test below
    // keeps, asked of the HIGHLIGHT: a zone that lights for text promises
    // something the drop then refuses.
    fireEvent.dragEnter(backdrop, { dataTransfer: { types: ['text/plain'] } });
    expect(dropzoneTint()).toBe(resting);

    // ⚠️ ANYWHERE OVER THE DIALOG, not only over the zone itself — the notes
    // box is as far from the dropzone as this dialog gets, and the reader
    // dragging a file aims at the panel.
    fireEvent.dragEnter(screen.getByTestId('plan-with-ai-notes'), FILES);

    // ⚠️ WATCHED RED — dropping `setIsDragOver(true)` from
    // `PlanWithAiHost.tsx`'s own `onDragEnter` (or passing a constant
    // `isDragOver={false}` to `PlanWithAiModal`) fails on this line.
    expect(dropzoneTint()).not.toBe(resting);

    fireEvent.dragLeave(screen.getByTestId('plan-with-ai-notes'), FILES);
    expect(dropzoneTint()).toBe(resting);
  });

  it('crossing into a child does not put the highlight out — what dragDepthRef is for', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');
    const notes = screen.getByTestId('plan-with-ai-notes');
    const resting = dropzoneTint();

    // The real browser order for a pointer crossing from a box into a box
    // inside it: `dragenter` on the new target first, `dragleave` on the old
    // one after — both bubbling to the backdrop's own pair of handlers, which
    // is why a naive handler sees the LEAVE and puts the light out while the
    // file is still over the dialog.
    fireEvent.dragEnter(backdrop, FILES);

    const lit = dropzoneTint();

    expect(lit).not.toBe(resting);

    fireEvent.dragEnter(notes, FILES);
    fireEvent.dragLeave(backdrop, FILES);

    // ⚠️ WATCHED RED — replacing `onDragLeave`'s depth arithmetic with a
    // plain `setIsDragOver(false)` fails on this line: the highlight goes out
    // the instant the file crosses into any child of the backdrop, which is
    // every part of the dialog.
    expect(dropzoneTint()).toBe(lit);

    // And it does come out once the file has actually left everything.
    fireEvent.dragLeave(notes, FILES);
    expect(dropzoneTint()).toBe(resting);
  });

  it('a second drop adds files rather than replacing the first', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    const backdrop = await screen.findByTestId('plan-with-ai-backdrop');

    fireEvent.drop(backdrop, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'one.pdf')] } });
    fireEvent.drop(backdrop, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'two.pdf')] } });

    expect(await screen.findByText('one.pdf')).toBeTruthy();
    expect(screen.getByText('two.pdf')).toBeTruthy();
  });

  it('a file let go over the review list is swallowed, not held', async () => {
    vi.stubGlobal('fetch', twoBoardFetch());

    render(<PlanWithAiHost />);
    act(() => {
      openPlanWithAi();
    });

    fireEvent.change(await screen.findByTestId('plan-with-ai-notes'), { target: { value: 'Minutes of the Tuesday meeting.' } });
    fireEvent.click(screen.getByTestId('plan-with-ai-go'));
    await screen.findByTestId('plan-with-ai-task-0');

    const backdrop = screen.getByTestId('plan-with-ai-backdrop');

    fireEvent.drop(backdrop, {
      dataTransfer: { types: ['Files'], files: [new File(['x'], 'late.pdf')] },
    });

    expect(screen.queryByText('late.pdf')).toBeNull();
  });

  it('carries no page reload at all', () => {
    expect(planWithAiHostSource).not.toMatch(/location\s*\.\s*reload/);
    expect(planWithAiHostSource).not.toMatch(/\breload\s*\(/);
  });
});
