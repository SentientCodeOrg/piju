/**
 * The backlog row menu, driven through the REAL `web/menu/row.ts` — the one test
 * on this seam that could have caught what the unit tests could not.
 *
 * ⚠️ WHY IT EXISTS. Every piece of this handshake was individually correct and
 * the whole thing never fired. `Plan.tsx` called `openRowMenu` (the TASK
 * menu's opener, which returns having drawn nothing when an element has no
 * `data-task-id` — `web/menu/row.ts`) instead of the backlog's own
 * `openPlanMenu`, and `openPlanMenu` was not exported at all, so no seam could
 * have reached it. A suite that mocks `seams.ts` proves the call was made; it
 * cannot prove a panel appeared. This one loads the module against a real
 * document and asserts the rows, the press, and what the press handed over.
 *
 * The harness is `web/app/mine/__tests__/boardDeletionMenu.test.ts`'s:
 * `?raw` + `new Function('window', 'document', source)` against a document of
 * its own. `t()` falls back to the identity function when `PijuT` is absent
 * (`web/menu/row.ts:126`), so the labels below are the keys.
 *
 * ⚠️ EVERY TEST IN THE MIDDLE OF THIS FILE OPENS THE MENU BY CALLING
 * `openPlanMenu` DIRECTLY — the ⋯ button's own path, never a `contextmenu`.
 * The right-click door is `usePlanRowContextMenu.ts`, a document-level
 * listener this file never mounted and never fired an event through, so a
 * regression there (the exact shape `usePlanRowContextMenu.ts`'s own
 * `standsDownFor` docblock warns about — a title that becomes a real `<a>`
 * with no `data-menu-through` stands the whole row down again) could not
 * have failed anything here. The second-to-last test closes that gap: it
 * mounts the REAL hook and dispatches a REAL `contextmenu` at the row's own
 * name — no mock of `seams.ts` can stand in, because a mocked
 * `openPlanRowMenu` proves only that it was CALLED, never that a panel
 * appeared, which is this whole file's own reason to exist.
 *
 * ⚠️ AND EVERY FIXTURE EXCEPT THE LAST ONE IS THIS FILE'S OWN IDEA OF THE
 * ROW, WHICH IS ITS REMAINING WEAKNESS AND THE REASON THE LAST TEST EXISTS.
 * `pageWithRow()` writes the markup by hand; if `PlanBacklogRow.tsx` ever
 * spells a marker differently, every test here stays green over a menu that
 * is short again. The final test renders the REAL component into the REAL
 * document and drives the REAL module against the node React produced, so
 * the component and the module are checked against each other rather than
 * both against a fixture.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import menuSource from '../../../menu/row.ts?raw';
import overlayInertSource from '../../../chrome/overlayInert.ts?raw';
import { browserScript, preludeOf } from '../../../../../../tests/js/helpers/typescript.mjs';
import { PlanBacklogRow } from '@piju/ui/components/app/plan/PlanBacklogRow';
import { _resetForTests, readPlanAtOpen } from '../planAtStore';
import { _resetPlanBookForTests } from '../planBook';

import { usePlanRowContextMenu } from '../usePlanRowContextMenu';
import { usePlanRowMenuSeams, type PlanRowMenuFacts } from '../usePlanRowMenuSeams';

/**
 * `web/menu/row.ts` imports two names from `web/chrome/overlayInert.ts` —
 * `closeOverlayAround`, which `leaveModal()` calls, and `OVERLAY_ROOTS`,
 * which `openMenu()` resolves `current.modal` with. `browserScript()` BLANKS
 * a value import rather than resolving it, so without this prelude the very
 * first `openMenu()` is a `ReferenceError` under `'use strict'`. See
 * `preludeOf()`'s own docblock for why it is an IIFE around the real module
 * and not a stub.
 */
const overlayPrelude = (): string =>
  preludeOf(overlayInertSource, ['closeOverlayAround', 'OVERLAY_ROOTS']);

const FACTS: PlanRowMenuFacts = {
  day: '2026-09-15',
  dayLabel: 'Tuesday 15 September 2026',
  titles: { 42: 'Write the handover note' },
  estimates: { 42: 120 },
  planned: { 42: 40 },
  newTaskMinutes: 60,
};

function Probe({ facts }: { facts: PlanRowMenuFacts }): null {
  usePlanRowMenuSeams(facts);

  return null;
}

/** `route('app.items.open', ['task' => 42])` and `route('app.focus', …)` as the server resolves them — `PlannerController::show()`'s own `planOpenHrefs`/`planFocusHrefs`, which `PlanBacklogRow.tsx` stamps verbatim. */
const OPEN_HREF = '/tasks/items/42/open';
const FOCUS_HREF = '/focus?task=42';

/**
 * A document of its own, with one backlog row on it — exactly the markup
 * `PlanBacklogRow.tsx` draws: `data-plan-task`, the two server-built URLs it
 * stamps beside it (`data-plan-open`/`data-plan-focus`) and a `[role="link"]`
 * title, and deliberately no `data-task-id`.
 *
 * ⚠️ AND THE TWO URLS ARE OPTIONAL HERE BECAUSE THEY ARE OPTIONAL ON THE ROW.
 * `PlanBacklogRow.tsx` omits a marker whose href the page did not send, and
 * `planStateOf()` reads an absent attribute as `''` — so `pageWithRow({})` is
 * the honest floor a row with neither reaches, and it is what the test below
 * measures. It is not a hypothetical shape: it is what every row drew before
 * `planOpenHrefs`/`planFocusHrefs` were threaded down to it.
 */
function pageWithRow(urls: { open?: string; focus?: string } = { open: OPEN_HREF, focus: FOCUS_HREF }): Document {
  const page = document.implementation.createHTMLDocument();
  const row = page.createElement('div');

  row.setAttribute('data-plan-task', '42');

  if (urls.open !== undefined) row.setAttribute('data-plan-open', urls.open);
  if (urls.focus !== undefined) row.setAttribute('data-plan-focus', urls.focus);

  row.innerHTML = '<span role="link">Write the handover note</span>';
  page.body.appendChild(row);

  return page;
}

/**
 * `web/menu/row.ts`'s window, proxying the two globals to the REAL one so the
 * hook's writes are what the module feature-detects. Getters, not a snapshot:
 * the module asks at menu-open time, which is after this object is built.
 */
function hostFor(page: Document): Record<string, unknown> {
  return {
    clearTimeout: window.clearTimeout.bind(window),
    setTimeout: window.setTimeout.bind(window),
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: vi.fn(),
    alert: vi.fn(),
    location: { href: '' },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    get TasksPlanAt() {
      return window.TasksPlanAt;
    },
    get TasksPlanner() {
      return window.TasksPlanner;
    },
    TasksMenu: undefined as unknown as {
      openPlanMenu: (row: Element, at: { x: number; y: number }) => void;
    },
    document: page,
  };
}

function loadMenu(page: Document): Record<string, unknown> {
  const host = hostFor(page);

  new Function('window', 'document', overlayPrelude() + browserScript(menuSource))(host, page);

  return host;
}

describe('the plan backlog row menu, end to end through web/menu/row.ts', () => {
  beforeEach(() => {
    _resetForTests();
    _resetPlanBookForTests();
    delete (window as { TasksPlanAt?: unknown }).TasksPlanAt;
    delete (window as { TasksPlanner?: unknown }).TasksPlanner;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    _resetForTests();
    _resetPlanBookForTests();

    // ⚠️ ONLY THE REAL-DOCUMENT TEST AT THE FOOT OF THIS FILE TOUCHES ANY OF
    // THIS — every other test loads `web/menu/row.ts` against a throwaway
    // `pageWithRow()` document that is simply discarded, never the real one.
    // `window.TasksMenu` here is the bridge that test's own comment
    // describes; `.tasks-menu` is the panel `openPlanMenu` appends to the
    // real `document.body` and never removes on its own (`close()`, which
    // does, is not exported — see `web/menu/row.ts`'s own `openPlanMenu`).
    // Harmless to run for every other test: there is nothing here to delete
    // or remove.
    delete (window as { TasksMenu?: unknown }).TasksMenu;
    document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
  });

  it('draws both feature-detected rows once the page has mounted the seams', () => {
    render(<Probe facts={FACTS} />);

    const page = pageWithRow();
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    expect(page.querySelector('[data-menu-action="backlog-at"]')).not.toBeNull();
    expect(page.querySelector('[data-menu-action="backlog-slot"]')).not.toBeNull();
  });

  /**
   * ⚠️ THIS TEST USED TO PIN THE ABSENCE, AND THE ABSENCE IS NOW CLOSED. It
   * asserted `page.querySelector('[data-menu-action]')` was `null` and called
   * that "the sum of two absences… a second, separate gap this change does
   * not close": `planStateOf()` gates "Open task" on the row's own URL and
   * "Open in focus" on `data-plan-focus`, and `PlanBacklogRow.tsx` stamped
   * only `data-plan-task`, so a React backlog row lost BOTH rows
   * unconditionally where Blade drew four. It is closed by stamping the two
   * URLs the SERVER already resolved — `PlannerController::show()`'s
   * `planOpenHrefs`/`planFocusHrefs`, threaded `Plan.tsx` → `PlanBacklog` →
   * `PlanBacklogRow` and written as `data-plan-open`/`data-plan-focus`.
   *
   * ⚠️ AND AN `href` ON THE TITLE WOULD NOT HAVE DONE IT, which is what the
   * old comment's own prescription ("draw its title behind a real `href`")
   * got wrong. `planStateOf()` looks the title up BY THE CLASS
   * `.tasks-plan-row-title`, and `TierAStaysPortableTest` forbids a
   * `className` anywhere under `resources/js/ui/` — so a Tier A row can never
   * carry that class however its title is drawn, and the class arm answers
   * `''` there no matter what. `web/menu/row.ts`'s `planStateOf()` now reads the
   * anchor FIRST and the marker second, the same two-host additive shape
   * `openMenu()`'s `'#tasks-drawer, [data-task-panel]'` takes.
   *
   * ⚠️ NEITHER ROW IS FEATURE-DETECTED, WHICH IS WHY NOTHING IS MOUNTED HERE.
   * "Plan at a time…" and "Plan the next slot" ask whether
   * `usePlanRowMenuSeams` published their globals; these two ask only what the
   * row carries, so they are drawn on a page with no seams at all — exactly as
   * they were on Blade.
   */
  it('draws "Open task" and "Open in focus" off the two URLs the row now carries, with no seams mounted at all', () => {
    const page = pageWithRow();
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    expect(page.querySelector('[data-menu-action="backlog-open"]')).not.toBeNull();
    expect(page.querySelector('[data-menu-action="backlog-focus"]')).not.toBeNull();
    // And the two that ARE feature-detected stay absent, because nothing has
    // mounted the seams — the honest short menu, two rows rather than none.
    expect(page.querySelector('[data-menu-action="backlog-at"]')).toBeNull();
    expect(page.querySelector('[data-menu-action="backlog-slot"]')).toBeNull();
  });

  /**
   * ⚠️ THE HONEST FLOOR, AND IT IS WHAT THE OLD TEST WAS REALLY MEASURING.
   * A row the page sent no URL for stamps no marker for it — `rowMarkers()`
   * in `PlanBacklogRow.tsx` — so the menu loses that row exactly as a Blade
   * row drawn without an `<a href>` did, and a row with NEITHER plus no seams
   * has nothing to offer at all. `openPlanMenu()` refuses to draw an empty
   * panel ("a small blank box floating beside the pointer with no way to say
   * what it is"), so the assertion is still that no menu action exists — but
   * now because the fixture says so, not because the row could never carry
   * one.
   */
  it('still loses both rows for a row carrying neither URL — the floor, not a defect', () => {
    const page = pageWithRow({});
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    expect(page.querySelector('[data-menu-action]')).toBeNull();
  });

  it('loses only the row whose URL is missing, and keeps the other', () => {
    const page = pageWithRow({ focus: FOCUS_HREF });
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    expect(page.querySelector('[data-menu-action="backlog-open"]')).toBeNull();
    expect(page.querySelector('[data-menu-action="backlog-focus"]')).not.toBeNull();
  });

  /**
   * ⚠️ AND THE PRESS GOES WHERE THE SERVER SAID, which is the half a row-count
   * assertion cannot see. `runPlanRow`'s `backlog-open` prefers the task
   * drawer when one has loaded and falls back to the URL otherwise (phase 9c);
   * no drawer is published on this sandboxed `window`, so the fallback is what
   * runs here — and it must navigate to the row's own `data-plan-open`,
   * never to a path this file assembled out of an id.
   */
  it('navigates to the server\'s own URLs when each row is pressed', () => {
    const page = pageWithRow();
    const host = loadMenu(page);
    const location = host.location as { href: string };

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );
    (page.querySelector('[data-menu-action="backlog-open"]') as HTMLElement).click();

    expect(location.href).toBe(OPEN_HREF);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );
    (page.querySelector('[data-menu-action="backlog-focus"]') as HTMLElement).click();

    expect(location.href).toBe(FOCUS_HREF);
  });

  it('presses "Plan at a time…" and hands the ROW over, opening the window pre-answered', () => {
    render(<Probe facts={FACTS} />);

    const page = pageWithRow();
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    (page.querySelector('[data-menu-action="backlog-at"]') as HTMLElement).click();

    const open = readPlanAtOpen();

    expect(open.open).toBe(true);

    if (open.open !== true) return;

    expect(open.taskId).toBe(42);
    expect(open.title).toBe('Write the handover note');
    expect(open.day).toBe('2026-09-15');
    expect(open.dayLabel).toBe('Tuesday 15 September 2026');
    // 120 estimated − 40 already standing. NOT 5, and not the composed 60:
    // this is `wantedMinutesFor()`, and the window's own field applies the
    // five-minute default only when this is 0.
    expect(open.wantedMinutes).toBe(80);
  });

  it('presses "Plan the next slot" and asks /plan/slot for what the work still wants', async () => {
    const fetching = vi.fn(async (url: string) =>
      url.includes('/plan/slot')
        ? new Response(JSON.stringify({ success: true, day: '2026-09-15', start: 540, minutes: 80 }), { status: 200 })
        : new Response(JSON.stringify({ success: true, block: { id: 7, start_time: '09:00:00', duration_minutes: 80 } }), { status: 200 }),
    );

    vi.stubGlobal('fetch', fetching);

    const booked = vi.fn();
    document.addEventListener('tasks:block-created', booked);

    render(<Probe facts={FACTS} />);

    const page = pageWithRow();
    const host = loadMenu(page);

    (host.TasksMenu as { openPlanMenu: (row: Element, at: { x: number; y: number }) => void }).openPlanMenu(
      page.querySelector('[data-plan-task]')!,
      { x: 10, y: 10 },
    );

    (page.querySelector('[data-menu-action="backlog-slot"]') as HTMLElement).click();

    await vi.waitFor(() => expect(booked).toHaveBeenCalledTimes(1));

    // `remainingMinutesFor(120, 40, 60)` — the estimate's remainder, snapped,
    // never the composed default.
    expect(String(fetching.mock.calls[0]?.[0])).toContain('minutes=80');
    expect(String(fetching.mock.calls[0]?.[0])).toContain('day=2026-09-15');

    const detail = (booked.mock.calls[0]?.[0] as CustomEvent).detail as Record<string, unknown>;

    expect(detail.taskId).toBe(42);
    expect(detail.blockId).toBe(7);
    expect(detail.day).toBe('2026-09-15');
    expect(detail.start).toBe(540);
    expect(detail.minutes).toBe(80);

    document.removeEventListener('tasks:block-created', booked);
  });

  /**
   * ⚠️ THE ONLY TEST IN THIS FILE THAT FIRES A REAL `contextmenu` — see this
   * file's own top docblock. Every test above opens the panel by calling
   * `openPlanMenu` directly, the ⋯ button's own path; this one goes in the
   * other door, `usePlanRowContextMenu.ts`'s document-level listener, and
   * proves the whole chain a right-click on a backlog row actually walks:
   * dispatch → `standsDownFor` lets it through → `openPlanRowMenu` (`seams
   * .ts`) → the REAL `window.TasksMenu.openPlanMenu` → a REAL panel in the
   * REAL document.
   *
   * ⚠️ BOTH `web/menu/row.ts` AND THE ROW ARE LOADED AGAINST THE REAL
   * `document`, NOT `pageWithRow()`'s throwaway ONE — the one difference
   * from every test above. `usePlanRowContextMenu()` binds its listener to
   * the actual global `document` (it is a React hook mounted by `render()`,
   * not a module loaded through `new Function`), so an event dispatched
   * against `pageWithRow()`'s own, separate `Document` object would never
   * reach it: the two documents share no event-dispatch tree. `loadMenu`
   * already takes any `Document`, so passing the real one is enough to
   * bring `web/menu/row.ts`'s own DOM reads/writes (the row, and the panel it
   * appends to `<body>`) onto the same document too. The one seam
   * `loadMenu`/`hostFor` do NOT bridge is `window.TasksMenu` itself — the
   * module writes that onto the FAKE `window` object it was handed (`host`,
   * so the sandboxed tests above stay sandboxed), never onto the real
   * global `window` `seams.ts`'s own `seams()` reads from — so this test
   * bridges it by hand, the one line every other test in this file has no
   * need for.
   *
   * ⚠️ THE TARGET IS THE ROW'S OWN NAME, ON PURPOSE — `PlanBacklogRow.tsx`'s
   * title, a `<Pressable role="link">` that `usePlanRowContextMenu.ts`'s own
   * `standsDownFor` docblock now names as the exact spot a future change
   * (a real `<a>` for "Open task"/"Open in focus") can silently re-break.
   * Right-clicking anywhere else in the row would not exercise that guard
   * at all.
   */
  it('a real right-click on a real row\'s own name opens a real panel — the door usePlanRowContextMenu.ts wires, proven end to end', () => {
    function RowWithRealContextMenu(): React.ReactElement {
      usePlanRowMenuSeams(FACTS);
      usePlanRowContextMenu();

      return (
        <div data-plan-task="42" data-plan-open={OPEN_HREF} data-plan-focus={FOCUS_HREF}>
          <span role="link">Write the handover note</span>
        </div>
      );
    }

    const { getByText } = render(<RowWithRealContextMenu />);

    const host = loadMenu(document);

    (window as { TasksMenu?: unknown }).TasksMenu = host.TasksMenu;

    fireEvent.contextMenu(getByText('Write the handover note'), { clientX: 10, clientY: 10 });

    expect(document.querySelector('[data-menu-action="backlog-at"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="backlog-slot"]')).not.toBeNull();
  });

  /**
   * ⚠️ THE ONE TEST WHERE THE ROW IS THE REAL COMPONENT, NOT A HAND-WRITTEN
   * COPY OF IT. Every fixture above — `pageWithRow()` and the JSX directly
   * above — is this file's OWN idea of what `PlanBacklogRow.tsx` draws, and
   * an idea is exactly what went wrong the last time: the markup a test
   * asserts against and the markup a component emits are two different
   * artefacts, and nothing in the suite compared them. This one renders the
   * REAL `PlanBacklogRow` into the REAL document, loads the REAL
   * `web/menu/row.ts` against that same document, and opens the menu on the node
   * React actually produced — so the `dataSet`→`data-*` hyphenation
   * (react-native-web's `createDOMProps`), the marker names and
   * `planStateOf()`'s reads are all proven against each other rather than
   * against a fixture that agrees with whichever one was written second.
   *
   * ⚠️ AND ALL FOUR ROWS ARE ASSERTED HERE, which no other test in this file
   * can do: the seams are mounted (so `at`/`slot` answer) AND the row carries
   * both URLs (so `open`/`focus` answer). Four is what a Blade backlog ⋯ drew;
   * this is the assertion that says a React one draws four too.
   */
  it('renders the REAL PlanBacklogRow and gets all four rows out of the REAL web/menu/row.ts', () => {
    function RealRow(): React.ReactElement {
      usePlanRowMenuSeams(FACTS);

      return (
        <PlanBacklogRow
          task={{ id: 42, title: 'Write the handover note', spaceId: 1 }}
          rowMenuLabel="More actions"
          estimateMinutes={120}
          plannedMinutes={40}
          settled={false}
          openHref={OPEN_HREF}
          focusHref={FOCUS_HREF}
          durationWords={{ durationUnitHour: 'h', durationUnitMinute: 'm', plannedOf: ':planned of :estimate planned', plannedOnly: ':planned planned' }}
          icon={(glyph) => <i className={glyph} aria-hidden />}
          onOpenTask={vi.fn()}
          onRowMenu={vi.fn()}
          testID="real-row"
        />
      );
    }

    const { getByTestId } = render(<RealRow />);
    const row = getByTestId('real-row');

    // The hyphenation `ViewProps.dataSet` documents, read back off a node
    // React rendered rather than one this file wrote.
    expect(row.getAttribute('data-plan-task')).toBe('42');
    expect(row.getAttribute('data-plan-open')).toBe(OPEN_HREF);
    expect(row.getAttribute('data-plan-focus')).toBe(FOCUS_HREF);

    const host = loadMenu(document);

    (host.TasksMenu as { openPlanMenu: (node: Element, at: { x: number; y: number }) => void }).openPlanMenu(row, {
      x: 10,
      y: 10,
    });

    expect(document.querySelector('[data-menu-action="backlog-open"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="backlog-focus"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="backlog-slot"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="backlog-at"]')).not.toBeNull();
  });
});
