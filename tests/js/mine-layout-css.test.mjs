import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

// `app.css` imports `shared/mine.css` first; read the two as the cascade does.
const css = (readFileSync('resources/css/shared/mine.css', 'utf8') + readFileSync('resources/css/app.css', 'utf8'));

it('desktop metadata caps leave task names uncapped and reserve the header gutter', () => {
  // jsdom has no media evaluation: apply the actual matching desktop block.
  const desktop = css.match(/@media \(min-width: 1280px\) \{([\s\S]*?)\n\}/)[1];
  const gutter = css.match(/\.tasks-mine-list \[data-mine-column-add-gutter\] \[data-task-row\] \{[^}]+\}/)[0];
  const dom = new JSDOM(`<style>${desktop + gutter}</style><div class="tasks-mine-list"><div data-mine-column-add-gutter><div data-task-row>
    ${['label', 'due', 'priority', 'assignee', 'title'].map(key => `<div data-mine-list-column="${key}"></div>`).join('')}
  </div></div></div>`);
  const style = selector => dom.window.getComputedStyle(dom.window.document.querySelector(selector));
  for (const [key, width] of [['label', '160px'], ['due', '128px'], ['priority', '104px'], ['assignee', '144px']]) {
    assert.equal(style(`[data-mine-list-column="${key}"]`).maxWidth, width);
  }
  assert.equal(style('[data-task-row]').paddingRight, '38px');
  assert.equal(style('[data-mine-list-column="title"]').maxWidth, 'none');
  dom.window.close();
});

// ── Toolbar pickers anchor as popovers (toolbar-popovers plan, dev-docs/2026-
// 09-26-toolbar-popovers.md, decision A, step 2). Replaces the two slot-only
// tests these two blocks used to be: the four React pickers plus the board's
// and calendar's details all anchor now, not just the two that used to live
// in the view-tool slot. Loads the WHOLE cascade in the real import order
// (unlike this file's other tests' regex-filtered fixtures) because the
// thing under test — Saved's `left: 0` in `app.css` beating the partial's own
// `right: 0` at equal specificity — depends on `app.css` coming AFTER
// `shared/mine.css` in source order.
function toolbarFixture() {
  return new JSDOM(`<style>${css}</style>
    <div class="tasks-toolbar">
      <div class="tasks-picker tasks-saved-menu" data-picker-anchor="tasks-saved-btn"><button data-picker-toggle="tasks-saved-btn">Saved</button></div>
      <div class="tasks-picker tasks-filter-menu" data-picker-anchor="tasks-filters-btn"><button data-picker-toggle="tasks-filters-btn">Filter</button></div>
      <div class="tasks-picker tasks-sort-menu" data-picker-anchor="tasks-sort-btn"><button data-picker-toggle="tasks-sort-btn">Sort</button></div>
      <div class="tasks-picker tasks-group-menu" data-picker-anchor="tasks-group-btn"><button data-picker-toggle="tasks-group-btn">Group</button></div>
      <div data-mine-view-tool-slot="">
        <div role="group" data-mine-calendar-modes="">Modes</div>
        <div class="tasks-picker" data-picker-anchor="tasks-calendar-details"><button data-picker-toggle="tasks-calendar-details">Details</button></div>
        <div class="tasks-picker" data-picker-anchor="tasks-card-details"><button data-picker-toggle="tasks-card-details">Details</button></div>
        <div data-mine-agenda-zoom-group="">+</div>
        <div data-mine-board-hint="">?</div>
      </div>
    </div>`);
}

// The board's own details wrapper (`tasks-card-details`) is one of the six
// anchored pickers (plan §4) and used to be missing from this fixture
// (step 8, finding 8a) — added alongside its calendar twin, both inside the
// slot, purely for CSS coverage; the two are never open in the same real page.
const ANCHOR_IDS = ['tasks-saved-btn', 'tasks-filters-btn', 'tasks-sort-btn', 'tasks-group-btn', 'tasks-calendar-details', 'tasks-card-details'];
const WRAPPER_ORDER = { 'tasks-saved-btn': '0', 'tasks-filters-btn': '4', 'tasks-sort-btn': '5', 'tasks-group-btn': '6', 'tasks-calendar-details': '2', 'tasks-card-details': '2' };

it('every anchored wrapper stays a position: relative box, never contents, at its own order', () => {
  const dom = toolbarFixture();
  const style = selector => dom.window.getComputedStyle(dom.window.document.querySelector(selector));
  for (const id of ANCHOR_IDS) {
    const wrapper = style(`[data-picker-anchor="${id}"]`);
    assert.notEqual(wrapper.display, 'contents', `${id} wrapper must not collapse to contents`);
    assert.equal(wrapper.position, 'relative', `${id} wrapper is its panel's own anchor`);
    assert.equal(wrapper.order, WRAPPER_ORDER[id], `${id} wrapper order`);
  }
  assert.equal(style('[data-mine-calendar-modes]').order, '2');
  assert.equal(style('[data-mine-agenda-zoom-group]').order, '2');
  assert.equal(style('[data-mine-board-hint]').order, '8');
  assert.equal(style('[data-mine-view-tool-slot]').display, 'contents');
  dom.window.close();
});

it('an open panel is absolute, right-anchored except Saved (left), and never falls back to the old order: 11 in-flow band', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  for (const id of ANCHOR_IDS) {
    const wrapper = document.querySelector(`[data-picker-anchor="${id}"]`);
    const panel = document.createElement('div');
    panel.dataset.pickerPanel = id;
    wrapper.append(panel);

    const panelStyle = dom.window.getComputedStyle(panel);
    assert.equal(panelStyle.position, 'absolute', `${id} panel position`);
    assert.equal(panelStyle.left, id === 'tasks-saved-btn' ? '0px' : 'auto', `${id} panel left`);
    assert.equal(panelStyle.right, id === 'tasks-saved-btn' ? 'auto' : '0px', `${id} panel right`);
    // ⚠️ THE MUTATION THIS TEST CATCHES — restoring `order: 11` (the old
    // in-flow band placement) on an anchored panel, or dropping `position:
    // absolute`, both fail the two assertions above without touching this
    // one: an `order` alone is invisible on a node that is no longer a flex
    // item of anything (its wrapper is `position: relative`, not `contents`),
    // so this suite does not assert `order` on the panel at all — asserting
    // `position: absolute` is what actually distinguishes a floating card
    // from a row back in the toolbar's own flow.
    assert.notEqual(panelStyle.position, 'static', `${id} panel must not fall back into the row`);

    wrapper.removeChild(panel);
  }
  dom.window.close();
});

it('an open panel raises the toolbar to z-index 999, over the docked split task panel', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  const toolbar = document.querySelector('.tasks-toolbar');
  assert.notEqual(dom.window.getComputedStyle(toolbar).zIndex, '999');

  const panel = document.createElement('div');
  panel.dataset.pickerPanel = 'tasks-filters-btn';
  document.querySelector('[data-picker-anchor="tasks-filters-btn"]').append(panel);
  assert.equal(dom.window.getComputedStyle(toolbar).zIndex, '999');

  panel.remove();
  assert.notEqual(dom.window.getComputedStyle(toolbar).zIndex, '999');
  dom.window.close();
});

// Step 8, finding 2: inside an anchor box there is no `--toolbar-gap` between
// the trigger and the ✕ (unlike the band), so the weld must restate at a
// bare -1px rather than `-1px - var(--toolbar-gap)`.
it('the ✕ welds to the trigger at -1px inside an anchor box, not -1px minus the toolbar gap', () => {
  const dom = new JSDOM(`<style>${css}</style>
    <div class="tasks-toolbar"><div class="tasks-picker tasks-sort-menu" data-picker-anchor="tasks-sort-btn">
      <button data-picker-toggle="tasks-sort-btn">Sort</button><button data-picker-off></button>
    </div></div>`);
  const off = dom.window.document.querySelector('[data-picker-off]');
  assert.equal(dom.window.getComputedStyle(off).marginLeft, '-1px');
  dom.window.close();
});

// Step 8, finding 5: an open panel needs its own z-index above `auto`, or a
// later `position: relative` toolbar sibling (the search box, another
// anchor wrapper on a wrapped row) paints over its corner despite the
// toolbar's own raised z-index — that only wins the TOOLBAR's stacking
// context, not ordering among its own positioned children.
it('an open panel carries z-index: 1, above a later position: relative sibling with z-index: auto', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  const panel = document.createElement('div');
  panel.dataset.pickerPanel = 'tasks-filters-btn';
  document.querySelector('[data-picker-anchor="tasks-filters-btn"]').append(panel);
  assert.equal(dom.window.getComputedStyle(panel).zIndex, '1');
  dom.window.close();
});

// Step 8, finding 6: opening the Add-filter menu must not drop the toolbar
// back to z-index 40 — that used to tie the open-toolbar rule (999) at equal
// specificity and come later, so it always won, sinking the popover under
// the docked split task panel (998) for as long as the Add menu stayed open.
it('the Add-filter menu open does not drop the toolbar off its z-index: 999', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  const toolbar = document.querySelector('.tasks-toolbar');
  const panel = document.createElement('div');
  panel.dataset.pickerPanel = 'tasks-filters-btn';
  panel.innerHTML = '<div data-filter-add><div role="menu"></div></div>';
  document.querySelector('[data-picker-anchor="tasks-filters-btn"]').append(panel);
  assert.equal(dom.window.getComputedStyle(toolbar).zIndex, '999');
  dom.window.close();
});

// Step 9 (toolbar-popovers plan): Filter's Add-filter menu and inline
// listboxes are hoisted out of the panel (`FilterPicker.tsx`'s
// `renderFloating`), so it can finally join the scroll-box rule every other
// anchored panel already has — no more `:not([data-picker-anchor="tasks-filters-btn"])` exception.
it('every anchored panel scrolls past 560px/70vh, Filter included', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  for (const id of ANCHOR_IDS) {
    const wrapper = document.querySelector(`[data-picker-anchor="${id}"]`);
    const panel = document.createElement('div');
    panel.dataset.pickerPanel = id;
    wrapper.append(panel);

    const style = dom.window.getComputedStyle(panel);
    // jsdom resolves `min()` to a pixel value against its own default
    // viewport (768px tall, i.e. 70vh = 537.6px) rather than echoing the
    // function back.
    assert.equal(style.maxHeight, '537.6px', `${id} panel max-height`);
    assert.equal(style.overflowY, 'auto', `${id} panel overflow-y`);

    wrapper.removeChild(panel);
  }
  dom.window.close();
});

// Step 8, finding 7 (F14 plan deviation): a filter GROUP's own grid must be
// forced to one column inside the anchor box (560px is wide enough for
// `auto-fill`'s 200px tracks to give two), but the custom-field trio's own
// nested grid — two levels deeper, inside its own field wrapper — must keep
// its side-by-side controls.
it('a filter section grid is forced to one column; the trio\'s own nested grid is untouched', () => {
  const dom = toolbarFixture();
  const { document } = dom.window;
  const panel = document.createElement('div');
  panel.dataset.pickerPanel = 'tasks-filters-btn';
  panel.innerHTML = `
    <div data-filter-group="due"><div data-filter-grid><div>a</div><div>b</div></div></div>
    <div data-filter-group="custom"><div data-filter-grid>
      <div data-filter-trio><div data-filter-grid><div>x</div><div>y</div><div>z</div></div></div>
    </div></div>`;
  document.querySelector('[data-picker-anchor="tasks-filters-btn"]').append(panel);

  const sectionGrid = panel.querySelector('[data-filter-group="due"] > [data-filter-grid]');
  const trioGrid = panel.querySelector('[data-filter-trio] > [data-filter-grid]');
  assert.equal(dom.window.getComputedStyle(sectionGrid).gridTemplateColumns, 'minmax(0, 1fr)', 'section grid: one column');
  assert.notEqual(dom.window.getComputedStyle(trioGrid).gridTemplateColumns, 'minmax(0, 1fr)', 'trio grid keeps its side-by-side controls');
  dom.window.close();
});

// Non-goal regression (§1): Search and Files keep the band — their own
// pickers carry no `data-picker-anchor`, so `shared/mine.css`'s `:has()` rule
// still turns their wrapper to `contents` and their panel still lands at
// `order: 11`, in flow, exactly as before this plan.
it('Search and Files pickers — no data-picker-anchor — still collapse to the band, panel at order: 11', () => {
  const dom = new JSDOM(`<style>${css}</style>
    <div class="tasks-toolbar">
      <div class="tasks-picker"><button data-picker-toggle="tasks-search-filter-btn">Filter</button></div>
    </div>`);
  const { document } = dom.window;
  const wrapper = document.querySelector('.tasks-picker');
  const panel = document.createElement('div');
  panel.dataset.pickerPanel = 'tasks-search-filter-btn';
  wrapper.append(panel);

  assert.equal(dom.window.getComputedStyle(wrapper).display, 'contents');
  assert.equal(dom.window.getComputedStyle(panel).order, '11');
  dom.window.close();
});

it('in days view the sticky all-day band row is offset below the dayhead', () => {
  const rules = [...css.matchAll(/\[data-mine-agenda-[^{}]*\{[^{}]*\}/g)]
    .map(match => match[0]).filter(rule => rule.includes('data-mine-agenda-dayhead') || rule.includes('data-mine-agenda-band')).join('\n');
  const dom = new JSDOM(`<style>${rules}</style><div data-mine-agenda-scope data-mine-agenda-days><div data-mine-agenda-row data-mine-agenda-dayhead></div><div data-mine-agenda-row><div data-mine-agenda-band="2026-09-12"></div></div></div>`);
  const dayhead = dom.window.document.querySelector('[data-mine-agenda-dayhead]');
  const bandRow = dom.window.document.querySelectorAll('[data-mine-agenda-row]')[1];
  assert.equal(dom.window.getComputedStyle(dayhead).height, 'var(--agenda-dayhead-h, 34px)');
  assert.equal(dom.window.getComputedStyle(bandRow).top, 'var(--agenda-dayhead-h, 34px)');
  dom.window.close();
});

it('hovering the agenda band slot reveals the add button', () => {
  const rules = [...css.matchAll(/\[data-mine-agenda-[^{}]*\{[^{}]*\}/g)]
    .map(match => match[0]).filter(rule => rule.includes('data-mine-agenda-add')).join('\n');
  assert.match(rules, /\[data-mine-agenda-slot\]:hover\s+\[data-mine-agenda-add\]/);
});

// Calendar-scroll plan, decision D, §7 Tb, step 1. jsdom does not evaluate
// `@container`; this only proves the rule text exists with the two selectors
// and the clip-not-hide technique — the real-browser check (§6) proves the
// toolbar actually holds one row at 1024/1280/1440.
it('the calendar mode picker and "Plan my day" labels clip (not hide) under 1279px', () => {
  const match = css.match(/@container \(max-width: 1279px\) \{([\s\S]*?)\n\}/);
  assert.ok(match, 'the ≤1279px calendar toolbar rule must exist');

  const rule = match[1];
  // `[data-mine-view-tool-slot]` named too — the specificity fix that beats
  // `app.css`'s own generic "label comes back at 1200px" rule (see this
  // block's own comment in `shared/mine.css`).
  assert.match(rule, /\[data-mine-view-tool-slot\] \[data-mine-calendar-modes\] \[data-picker-label\]/);
  assert.match(rule, /\[data-mine-view-tool-slot\] \[data-mine-cal-plan\] \[data-picker-label\]/);
  assert.match(rule, /clip-path: inset\(50%\)/);
  assert.doesNotMatch(rule, /display:\s*none/);
});

// Owner, 2026-09-29: the view tabs never collapse into a "View ▾" dropdown, at
// any width, on any toolbar; on a phone they drop their words to icons, clipped
// (still each tab's accessible name), never hidden.
it('the view tabs are never swapped for a dropdown, and go icons-only on a phone', () => {
  assert.doesNotMatch(css, /tasks-view-menu/);
  assert.doesNotMatch(css, /\.tasks-segmented\[data-view-switch\][^{]*\{\s*display:\s*none/);

  const phone = [...css.matchAll(/@media \(max-width: 640px\) \{([\s\S]*?)\n\}/g)].map(match => match[1])
    .find(body => body.includes('[data-view-switch] .tasks-segmented-label'));
  assert.ok(phone, 'the ≤640px icons-only rule must exist');
  const dom = new JSDOM(`<style>${phone}</style>
    <span class="tasks-segmented" data-view-switch><a title="Board"><i></i><span class="tasks-segmented-label">Board</span></a></span>`);
  const label = dom.window.getComputedStyle(dom.window.document.querySelector('.tasks-segmented-label'));
  assert.equal(label.position, 'absolute');
  assert.equal(label.clipPath, 'inset(50%)');
  assert.notEqual(label.display, 'none');
  dom.window.close();
});

// Calendar-scroll plan, decision D, §7 Tp, step 1. jsdom does not evaluate
// `@media`; apply the matched phone block directly, as the desktop-caps test
// above already does for its own `@media (min-width: 1280px)` block.
it('the nav row phone break moves the pills up and the hint/span down to their own line (§7 Tp)', () => {
  // Two `@media (max-width: 640px)` blocks exist in this file (the month/week
  // grid's, and this one) — pick the one that actually names the nav row.
  const phone = [...css.matchAll(/@media \(max-width: 640px\) \{([\s\S]*?)\n\}\n/g)]
    .map(match => match[1])
    .find(body => body.includes('data-mine-cal-nav-pills'));
  assert.ok(phone, 'the ≤640px nav row rule must exist');
  const dom = new JSDOM(`<style>${phone}</style>
    <div data-mine-cal-nav style="display:flex;flex-wrap:wrap">
      <div data-testid="label"></div>
      <div data-mine-cal-nav-gap></div>
      <div data-mine-cal-nav-break></div>
      <div data-mine-cal-nav-hint></div>
      <div data-mine-cal-nav-span></div>
      <div data-mine-cal-nav-pills></div>
    </div>`);
  const style = selector => dom.window.getComputedStyle(dom.window.document.querySelector(selector));
  assert.equal(style('[data-mine-cal-nav-pills]').order, '2');
  assert.equal(style('[data-mine-cal-nav-break]').display, 'block');
  assert.equal(style('[data-mine-cal-nav-break]').order, '3');
  assert.equal(style('[data-mine-cal-nav-break]').flexBasis, '100%');
  assert.equal(style('[data-mine-cal-nav-hint]').order, '4');
  assert.equal(style('[data-mine-cal-nav-span]').order, '5');
  dom.window.close();
});

it('shared desktop and web year styles draw square heatmap cells and scale swatches', () => {
  const shared = readFileSync('resources/css/shared/mine.css', 'utf8');
  assert.match(shared, /\[data-mine-year-day\](?:,\s*\[data-mine-year-outside\])?\s*\{[^}]*aspect-ratio:\s*1/s);
  const rules = [...shared.matchAll(/\[data-mine-year-key\][^{}]*\{[^{}]*\}/g)]
    .map(match => match[0]).join('\n');
  assert.match(rules, /\[data-mine-year-key\]\s*\{[^}]*background:\s*var\(--surface-2\)/);
  assert.match(rules, /\[data-mine-year-key\]\[data-level="1"\]\s*\{[^}]*color-mix/);
  assert.match(rules, /\[data-mine-year-key\]\[data-level="2"\]\s*\{[^}]*color-mix/);
  assert.match(rules, /\[data-mine-year-key\]\[data-level="3"\]\s*\{[^}]*var\(--accent-deep\)/);
});

// ── The Arrange panel (calendar-scroll plan, decision E, step 3) ───────────
// jsdom does not evaluate `@container` (this file's own established pattern
// above); the ≤759px assertions apply that block's own text directly.

it('the docked, open Arrange panel is a sticky 300px column outside the ≤759px scope query', () => {
  const dom = new JSDOM(`<style>${css}</style>
    <div data-mine-cal-scope><div data-mine-arrange-layout>
      <div data-mine-arrange-main></div>
      <div data-mine-arrange-panel data-open></div>
    </div></div>`);
  const panel = dom.window.document.querySelector('[data-mine-arrange-panel]');
  const style = dom.window.getComputedStyle(panel);
  assert.equal(style.width, '300px');
  assert.equal(style.position, 'sticky');
  assert.equal(style.top, 'var(--mine-cal-nav-h, 0px)');
  dom.window.close();

  // Step 5 browser QA — as tall as the PANE (a size container only here), not
  // the window, clear of the bug-report button; closed, sticky under 759px.
  assert.match(css, /\.tasks-pane:has\(\[data-mine-arrange-layout\]\)\s*\{\s*container-type:\s*size;/);
  assert.match(css, /\[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*height:\s*calc\(100cqh - var\(--mine-cal-nav-h, 0px\)\);[^}]*padding-bottom:\s*calc\(1\.25rem \+ 44px\)/);
  assert.match(css.match(/@container \(max-width: 759px\) \{([\s\S]*?)\n\}\n/)[1], /\[data-mine-arrange-panel\]:not\(\[data-open\]\)\s*\{[^}]*position:\s*sticky\s*!important/);
});

it('the closed drop strip is invisible until body.tasks-dragging, at every width', () => {
  const dom = new JSDOM(`<style>${css}</style>
    <body><div data-mine-arrange-panel><div data-mine-cal-undated data-mine-arrange-drop-strip></div></div></body>`);
  const { document } = dom.window;
  const strip = document.querySelector('[data-mine-arrange-drop-strip]');
  assert.equal(dom.window.getComputedStyle(strip).display, 'none');

  document.body.classList.add('tasks-dragging');
  assert.equal(dom.window.getComputedStyle(strip).display, 'flex');
  dom.window.close();
});

// review B1 — the container lives on the WEB-ONLY row, never the scope:
// desktop's `MineCalendar.tsx`/`MineAgenda.tsx` carry the same two scope
// attributes (this partial is shared) but render no `[data-mine-arrange-
// layout]`, so desktop's scope must gain no containment at all.
it('the arrange layout row carries container-type: inline-size and position: relative, for the panel\'s own docked/overlay query — never the scope (B1, desktop shares it and renders no row)', () => {
  const dom = new JSDOM(`<style>${css}</style><div data-mine-cal-scope><div data-mine-arrange-layout></div></div><div data-mine-agenda-scope></div>`);
  const { document } = dom.window;
  assert.equal(dom.window.getComputedStyle(document.querySelector('[data-mine-arrange-layout]')).containerType, 'inline-size');
  assert.equal(dom.window.getComputedStyle(document.querySelector('[data-mine-arrange-layout]')).position, 'relative');
  assert.notEqual(dom.window.getComputedStyle(document.querySelector('[data-mine-cal-scope]')).containerType, 'inline-size');
  assert.notEqual(dom.window.getComputedStyle(document.querySelector('[data-mine-agenda-scope]')).containerType, 'inline-size');
  dom.window.close();
});

// review B2 — absolute against the row, never `fixed` against the viewport:
// a `fixed` sheet painted over the split task panel (`.piju-task-panel-
// split`, also `position: fixed; right: 0`), which sits OUTSIDE this row.
it('below 759px of the row\'s own width, an open Arrange panel becomes a sticky, right-anchored sheet in the row (it rides the pane\'s scroll) — never `fixed` against the viewport, and never an edge-to-edge cover (a real browser check found `inset: 0` stretching the chip wrap across the whole viewport)', () => {
  const match = css.match(/@container \(max-width: 759px\) \{([\s\S]*?)\n\}\n/);
  assert.ok(match, 'the ≤759px Arrange panel rule must exist');

  const rule = match[1];
  assert.match(rule, /\[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*position:\s*sticky\s*!important/);
  assert.match(rule, /\[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*width:\s*min\(360px, 100cqi\)\s*!important/);
  assert.match(rule, /\[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*margin-left:\s*calc\(-1 \* min\(360px, 100cqi\)\)\s*!important/);
  assert.doesNotMatch(rule, /\[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*position:\s*fixed/);

  const dom = new JSDOM(`<style>${rule}</style><div data-mine-arrange-layout style="position:relative"><div data-mine-arrange-panel data-open></div></div>`);
  const style = dom.window.getComputedStyle(dom.window.document.querySelector('[data-mine-arrange-panel]'));
  assert.equal(style.position, 'sticky');
  assert.equal(style.top, 'var(--mine-cal-nav-h, 0px)');
  // jsdom does not resolve `min()` against a `<div>`'s own width the way it
  // does `max-height` above (a viewport-relative property) — the regex match
  // on the rule's own text, above, is what proves the value; this only
  // proves jsdom at least parsed it into SOME width rather than dropping it.
  assert.notEqual(style.width, '');
  dom.window.close();
});

// review M2 (decision) — the closed drop strip is a full-width TOP band
// against the row, never a right-edge column that sits on the calendar's
// own last day column.
it('the closed drop strip is a full-width band along the row\'s own top edge, absolute against the row (B2), not the right edge', () => {
  const rule = [...css.matchAll(/body\.tasks-dragging \[data-mine-arrange-drop-strip\]\s*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
  assert.match(rule, /position:\s*absolute\s*!important/);
  assert.match(rule, /left:\s*0\s*!important/);
  assert.match(rule, /right:\s*0\s*!important/);
  assert.doesNotMatch(rule, /position:\s*fixed/);

  const dom = new JSDOM(`<style>${css}</style><body class="tasks-dragging"><div data-mine-arrange-layout style="position:relative"><div data-mine-arrange-panel><div data-mine-cal-undated data-mine-arrange-drop-strip></div></div></div></body>`);
  const style = dom.window.getComputedStyle(dom.window.document.querySelector('[data-mine-arrange-drop-strip]'));
  assert.equal(style.position, 'absolute');
  assert.equal(style.left, '0px');
  assert.equal(style.right, '0px');
  dom.window.close();
});

// review M1 — a drag turns the open overlay sheet into the same full-width
// top band, instead of leaving it covering the days a panel chip needs to
// land on; its own head/segment/filter/heading hide, the "No date" zone
// keeps working as the drop target throughout.
it('a drag collapses the open overlay sheet into a full-width top band and hides its chrome above the zone (M1)', () => {
  const match = css.match(/@container \(max-width: 759px\) \{([\s\S]*?)\n\}\n/);
  const rule = match[1];

  assert.match(rule, /body\.tasks-dragging \[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*left:\s*0\s*!important/);
  assert.match(rule, /body\.tasks-dragging \[data-mine-arrange-panel\]\[data-open\]\s*\{[^}]*height:\s*44px\s*!important/);
  assert.match(rule, /\[data-mine-arrange-head\]/);
  assert.match(rule, /\[data-mine-arrange-segment\]/);
  assert.match(rule, /\[data-mine-arrange-space\]/);
  assert.match(rule, /\[data-mine-arrange-no-date-label\]/);

  const dom = new JSDOM(`<style>${rule}</style>
    <div data-mine-arrange-panel data-open style="position:relative">
      <div data-mine-arrange-head></div>
      <div data-mine-cal-undated></div>
    </div>`);
  const { document } = dom.window;
  document.body.classList.add('tasks-dragging');
  assert.equal(dom.window.getComputedStyle(document.querySelector('[data-mine-arrange-head]')).display, 'none');
  dom.window.close();
});

// m7 — the closed toggle anchors to the row's own top-right corner, absolute
// against the row (B2), never `fixed` against the viewport nor floating
// mid-height over the last day column's own chips.
it('the closed toggle sits at the row\'s own top-right corner under the ≤759px query, absolute against the row (m7)', () => {
  const match = css.match(/@container \(max-width: 759px\) \{([\s\S]*?)\n\}\n/);
  const rule = match[1];

  assert.match(rule, /\[data-mine-arrange-toggle\]\s*\{[^}]*position:\s*absolute\s*!important/);
  assert.doesNotMatch(rule, /\[data-mine-arrange-toggle\]\s*\{[^}]*position:\s*fixed/);

  const dom = new JSDOM(`<style>${rule}</style><div data-mine-arrange-layout style="position:relative"><div data-mine-arrange-panel><div data-mine-arrange-toggle></div></div></div>`);
  const style = dom.window.getComputedStyle(dom.window.document.querySelector('[data-mine-arrange-toggle]'));
  assert.equal(style.position, 'absolute');
  dom.window.close();
});

// Step 7 — the week strip (calendar-scroll plan, C): a sideways snap strip
// that never hands a swipe to the browser's Back, one pane per page, snap off
// while a drag turns it.
it('the week strip scrolls sideways only, snaps per pane, contains its overscroll, and stops snapping while dragging — a span bar drag too', () => {
  assert.match(css, /\[data-mine-cal-strip\]\s*\{[^}]*overflow-x:\s*auto;[^}]*overflow-y:\s*hidden;[^}]*scroll-snap-type:\s*x mandatory;[^}]*overscroll-behavior-x:\s*contain;/);
  assert.match(css, /\[data-mine-cal-strip\] > \[data-mine-cal-page\]\s*\{[^}]*flex:\s*0 0 100%;[^}]*scroll-snap-align:\s*start;/);
  const snapOff = /body\.tasks-dragging \[data-mine-cal-strip\],\s*\[data-mine-cal-strip\]\[data-mine-cal-span-dragging\]\s*\{\s*scroll-snap-type:\s*none;\s*\}/;

  assert.match(css, snapOff);

  const rules = css.match(/\[data-mine-cal-strip\]\s*\{[^}]*\}|\[data-mine-cal-strip\] > \[data-mine-cal-page\]\s*\{[^}]*\}/g).concat(css.match(snapOff)[0]).join('\n');
  const dom = new JSDOM(`<style>${rules}</style><div data-mine-cal-strip><div data-mine-cal-page></div></div>`);
  const { document } = dom.window;
  const strip = document.querySelector('[data-mine-cal-strip]');

  assert.equal(dom.window.getComputedStyle(strip).getPropertyValue('overscroll-behavior-x'), 'contain');
  assert.equal(dom.window.getComputedStyle(strip).getPropertyValue('scroll-snap-type'), 'x mandatory');
  document.body.classList.add('tasks-dragging');
  assert.equal(dom.window.getComputedStyle(strip).getPropertyValue('scroll-snap-type'), 'none');
  // A span bar's drag marks the strip itself (its engine is armed on it), not the body.
  document.body.classList.remove('tasks-dragging');
  strip.setAttribute('data-mine-cal-span-dragging', '');
  assert.equal(dom.window.getComputedStyle(strip).getPropertyValue('scroll-snap-type'), 'none');
  dom.window.close();
});

// Step 8 — the day/days strip (calendar-scroll plan, C): the week's strip at
// every width, snapping per COLUMN past a pinned ruler; the head and the band
// in their own sticky strip; the ≤900px sideways rule on the scope is gone.
it('day/days: the strip snaps per column past the pinned ruler, the head strip sticks, and the ≤900px scope scroller is gone', () => {
  assert.doesNotMatch(css, /\[data-mine-agenda-scope\]\[data-mine-agenda-days\]\s*\{\s*overflow-x:\s*auto;/);
  assert.match(css, /\[data-mine-agenda-strips\]\s*\{\s*--agenda-col:\s*max\(calc\(\(100cqi - var\(--agenda-gutter\)\) \/ var\(--agenda-span, 1\)\), 7\.5rem\);/);
  const dom = new JSDOM(`<style>${css}</style>
    <div data-mine-agenda-scope><div data-mine-agenda-strips>
      <div data-mine-agenda-head-strip><div data-mine-agenda-head-track>
        <div data-mine-agenda-row data-mine-agenda-dayhead><div id="dayhead-gutter"></div><div></div></div>
        <div data-mine-agenda-row><div><div id="band-gutter"></div><div data-mine-agenda-band="2026-09-27"></div></div></div>
      </div></div>
      <div data-mine-cal-strip><div data-mine-agenda-ruler-pin></div><div data-mine-cal-page><div data-mine-agenda-canvas="2026-09-27"></div></div></div>
    </div></div>`);
  const { document } = dom.window;
  const style = (selector) => dom.window.getComputedStyle(document.querySelector(selector));

  assert.equal(style('[data-mine-cal-strip]').getPropertyValue('scroll-padding-left'), 'var(--agenda-gutter)');
  assert.equal(style('[data-mine-cal-strip]').getPropertyValue('scroll-snap-type'), 'x mandatory');
  assert.equal(style('[data-mine-cal-strip]').containerType, 'inline-size');
  assert.equal(style('[data-mine-agenda-head-strip]').containerType, 'inline-size');
  assert.equal(style('[data-mine-cal-page]').getPropertyValue('scroll-snap-align'), 'none');
  assert.equal(style('[data-mine-cal-page]').flex, '0 0 calc(var(--agenda-col) * var(--agenda-page-cols, 1))');
  assert.equal(style('[data-mine-agenda-canvas]').getPropertyValue('scroll-snap-align'), 'start');
  for (const selector of ['[data-mine-agenda-ruler-pin]', '#dayhead-gutter', '#band-gutter']) {
    assert.equal(style(selector).position, 'sticky', selector);
    assert.equal(style(selector).left, '0px', selector);
  }
  assert.equal(style('[data-mine-agenda-head-strip]').position, 'sticky');
  // It sticks under the continuous month's nav row (`CalendarHost.tsx` publishes its height; 0px with none).
  assert.equal(style('[data-mine-agenda-head-strip]').top, 'var(--mine-cal-nav-h, 0px)');
  assert.equal(style('[data-mine-agenda-head-strip]').overflow, 'hidden');
  dom.window.close();
});

it('a one-day chip\'s end grip hides only where no fine pointer exists at all — an iPad with a trackpad keeps it (plan H)', () => {
  const hide = /@media ([^{]+)\{\s*\[data-mine-cal-chip\]:not\(\[data-mine-cal-span\]\) > \[data-mine-cal-span-grip\] \{ display: none; \}/.exec(css);
  assert.equal(hide?.[1].trim(), 'not all and (any-pointer: fine)');
});
