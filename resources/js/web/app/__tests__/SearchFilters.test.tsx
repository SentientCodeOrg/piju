/**
 * `SearchFilters` — `/search`'s filter panel. Covers: the panel is drawn OPEN,
 * with no disclosure button and no way to shut it (the page exists so the
 * filters are ready, not one press away); it keeps the `data-picker-panel`
 * attribute `app.css`'s `:has()` rule needs to give it a line of its own
 * (page 4's "dealt itself in front of the tab strip" bug, guarded against
 * here); the panel's own "Clear" is a real `<a href>` that `onVisit`s on a
 * plain click and leaves a modified one alone; a select's `onChange` and a
 * control's own remove-✕ both call `onApply` with a delta and never compose a
 * URL; the ✕ is drawn only where there is something to take back; grouped
 * options render as `<optgroup>`s; the "done" switch reads/writes the literal
 * `'hide'`/`''` pair; a lit quick chip says "on" out loud as well as in
 * colour; "+ Add filter" is drawn only for a caller that offers something and
 * REVEALS a control locally rather than asking the server to set it to
 * nothing; and there is no Apply button — a change applies immediately, per
 * the contract's §8.3.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  SearchFilters,
  type SearchFilterControl,
  type SearchFilterLabels,
  type SearchFilterOffer,
  type SearchFilterPanel,
  type SearchQuickChip,
} from '../SearchFilters';

const labels: SearchFilterLabels = {
  clear: 'Clear',
  title: 'Filter',
  quick: 'Quick filters',
  add: 'Add filter',
  empty: 'Nothing left to add',
  remove: 'Remove filter',
  closePanel: 'Close panel',
  quickOn: 'on',
};

const quick: SearchQuickChip[] = [
  { key: 'incomplete', glyph: 'far fa-circle', label: 'Incomplete', on: true, href: '/search?done=hide' },
  { key: 'mine', glyph: 'fas fa-user', label: 'Assigned to me', on: false, href: '/search?assignee=me' },
];

function priorityControl(overrides: Partial<SearchFilterControl> = {}): SearchFilterControl {
  return {
    name: 'priority',
    label: 'Priority',
    kind: 'select',
    value: 'high',
    options: [
      { value: '', label: 'Any priority', group: null },
      { value: 'urgent', label: 'Urgent', group: null },
      { value: 'high', label: 'High', group: null },
    ],
    ...overrides,
  };
}

function doneControl(overrides: Partial<SearchFilterControl> = {}): SearchFilterControl {
  return {
    name: 'done',
    label: 'Completion status',
    switchLabel: 'Hide completed',
    kind: 'switch',
    value: 'hide',
    options: [],
    ...overrides,
  };
}

function spaceControl(): SearchFilterControl {
  return {
    name: 'space',
    label: 'Space',
    kind: 'select',
    value: '',
    options: [
      { value: '', label: 'Any space', group: null },
      { value: '2', label: 'Marketing', group: 'Acme Inc' },
      { value: '3', label: 'Product', group: 'Acme Inc' },
      { value: '9', label: 'Solo board', group: null },
    ],
  };
}

/**
 * One entry in the "+ Add filter" menu, carrying what a revealed control is
 * drawn from.
 *
 * ⚠️ `kind` AND `options` ARE OPTIONAL ON THE WIRE AND ABSENT FROM IT TODAY —
 * see `SearchFilters.tsx`'s own docblock, and this batch's report. They are
 * supplied here because this file tests what the panel does with a complete
 * offer; the two tests at the end of the "+ Add filter" block pin what it does
 * with the short one the server currently sends.
 */
function assigneeOffer(overrides: Partial<SearchFilterOffer> = {}): SearchFilterOffer {
  return {
    name: 'assignee',
    label: 'Assignee',
    kind: 'select',
    options: [
      { value: '', label: 'Anyone', group: null },
      { value: '7', label: 'Ada Lovelace', group: null },
    ],
    ...overrides,
  };
}

function panel(overrides: Partial<SearchFilterPanel> = {}): SearchFilterPanel {
  return {
    label: '2 filters',
    on: true,
    clearHref: '/search?q=ledger',
    quick,
    controls: [priorityControl()],
    offer: [assigneeOffer()],
    apply: { action: '/search', hidden: [{ name: 'q', value: 'ledger' }] },
    labels,
    ...overrides,
  };
}

function draw(overrides: Partial<SearchFilterPanel> = {}, onVisit = vi.fn(), onApply = vi.fn()) {
  const mounted = render(<SearchFilters filters={panel(overrides)} onVisit={onVisit} onApply={onApply} />);

  return {
    onVisit,
    onApply,
    /** Hand the same mounted panel fresh server props, as a `preserveState` visit does. */
    again: (next: Partial<SearchFilterPanel>) =>
      mounted.rerender(<SearchFilters filters={panel({ ...overrides, ...next })} onVisit={onVisit} onApply={onApply} />),
  };
}

/** Open the "+ Add filter" menu. The panel itself is open already — it always is. */
function openAdd(): void {
  fireEvent.click(screen.getByTestId('search-filter-add-btn'));
}

describe('the panel, which is always open', () => {
  /**
   * ⚠️ THE WHOLE POINT OF THE PAGE. `/search` is opened in order to filter, so
   * the eleven dimensions are on screen when it loads: no disclosure button,
   * no `hidden`, and nothing that can put them back behind a press.
   */
  it('draws no disclosure button and no close ✕, and the panel is not hidden', () => {
    draw();

    expect(screen.queryByTestId('search-filters-btn')).toBeNull();
    expect(screen.queryByTestId('search-filters-close')).toBeNull();
    expect(screen.queryByTestId('search-filters-off')).toBeNull();
    expect(screen.getByTestId('search-filters-panel').hasAttribute('hidden')).toBe(false);
  });

  /**
   * ⚠️ THIS IS THE PAGE-4 REGRESSION GUARD. `app.css`'s `.tasks-toolbar >
   * .tasks-picker:has(> [data-picker-panel])` rule is what makes this picker
   * `display: contents`, which is what gives the panel the full-width line
   * under `.tasks-toolbar-break` instead of a slot in the toolbar's flex row.
   * A panel without the attribute never satisfies that selector.
   */
  it('keeps the data-picker-panel attribute the layout rule needs', () => {
    draw();

    expect(screen.getByTestId('search-filters-panel').getAttribute('data-picker-panel')).toBe('search-filters');
  });

  /** The count the lit button used to carry is the panel's own head now. */
  it('says the server-built label in its head', () => {
    draw({ label: '2 filters' });

    expect(screen.getByTestId('search-filters-title').textContent).toBe('2 filters');
  });
});

describe('the phone’s own fold', () => {
  /**
   * ⚠️ THE FOLD IS `app.css`'s, AND ONLY BELOW 640px. jsdom has no media
   * queries to assert against, so what is pinned here is the half this
   * component owns: the button is always rendered (the stylesheet hides it on
   * a wide screen), the controls carry `is-folded` until it is pressed, and
   * they are NEVER `hidden` — a wide screen must keep every control in the
   * accessibility tree without React knowing how wide the window is.
   */
  it('draws the fold button, starts folded, and unfolds on a press', () => {
    draw({ controls: [priorityControl()] });

    const more = screen.getByTestId('search-filters-more');
    const group = document.querySelector('[data-filter-group]');

    expect(more.textContent).toContain('Filter');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.getAttribute('aria-controls')).toBe('search-filter-controls');
    expect(group?.id).toBe('search-filter-controls');
    expect(group?.className).toContain('is-folded');
    expect(group?.hasAttribute('hidden')).toBe(false);

    fireEvent.click(more);

    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-filter-group]')?.className).not.toContain('is-folded');
  });

  it('folds the "+ Add filter" foot with the controls it belongs to', () => {
    draw({ offer: [assigneeOffer()] });

    expect(document.querySelector('.tasks-filters-foot')?.className).toContain('is-folded');

    fireEvent.click(screen.getByTestId('search-filters-more'));

    expect(document.querySelector('.tasks-filters-foot')?.className).not.toContain('is-folded');
  });
});

describe('the ✕ that clears every filter', () => {
  it('is absent when clearHref is null — nothing narrows', () => {
    draw({ clearHref: null });

    expect(screen.queryByTestId('search-filters-clear')).toBeNull();
  });

  it('the panel’s own Clear link is a real <a href> and visits on a plain click only', () => {
    const { onVisit } = draw({ clearHref: '/search?q=ledger' });

    const clear = screen.getByTestId('search-filters-clear');
    expect(clear.tagName).toBe('A');
    expect(clear.getAttribute('href')).toBe('/search?q=ledger');

    const event = fireEvent.click(clear);
    expect(onVisit).toHaveBeenCalledWith('/search?q=ledger');
    expect(event).toBe(false);
  });

  it('leaves a ⌘-click on Clear alone', () => {
    const { onVisit } = draw({ clearHref: '/search?q=ledger' });

    fireEvent.click(screen.getByTestId('search-filters-clear'), { metaKey: true });

    expect(onVisit).not.toHaveBeenCalled();
  });
});

describe('the quick chips', () => {
  it('draws each one, aria-current only when on', () => {
    draw();

    expect(screen.getByTestId('search-quick-incomplete').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('search-quick-mine').hasAttribute('aria-current')).toBe(false);
  });

  /**
   * ⚠️ `filters.blade.php:381-383` — the word beside the glyph, so a lit chip
   * is ANNOUNCED and not only coloured. `aria-current` is dropped by more
   * readers than it is honoured, and colour alone is the state nobody hears.
   */
  it('says the "on" word inside a lit chip, and only inside a lit one', () => {
    draw();

    expect(screen.getByTestId('search-quick-incomplete-state').textContent).toBe('on');
    expect(screen.getByTestId('search-quick-incomplete-state').className).toBe('tasks-quick-state');
    expect(screen.queryByTestId('search-quick-mine-state')).toBeNull();
  });

  /**
   * ⚠️ AND NEVER AN INVENTED ENGLISH LITERAL. `app.quick_on` exists in all
   * three locales but `SearchScreen::filterPanel()` does not yet put it in
   * `labels` (reported this round), so the span is drawn only where the
   * sentence actually arrived.
   */
  it('draws no state span at all when the server sent no word for it', () => {
    draw({ labels: { ...labels, quickOn: undefined } });

    expect(screen.queryByTestId('search-quick-incomplete-state')).toBeNull();
  });

  it('is a real <a href> and visits on a plain click, leaving a middle-click alone', () => {
    const { onVisit } = draw();

    fireEvent.click(screen.getByTestId('search-quick-mine'), { button: 1 });
    expect(onVisit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('search-quick-mine'));
    expect(onVisit).toHaveBeenCalledWith('/search?assignee=me');
  });
});

describe('a select control', () => {
  it('draws every option, flat, with the current value selected', () => {
    draw({ controls: [priorityControl()] });

    const select = screen.getByTestId('search-filter-priority-select') as HTMLSelectElement;

    expect(select.value).toBe('high');
    expect(select.querySelectorAll('option')).toHaveLength(3);
    expect(select.querySelectorAll('optgroup')).toHaveLength(0);
  });

  it('groups consecutive options sharing a group into one optgroup, and leaves the rest flat', () => {
    draw({ controls: [spaceControl()] });

    const select = screen.getByTestId('search-filter-space-select');
    const optgroups = select.querySelectorAll('optgroup');

    expect(optgroups).toHaveLength(1);
    expect(optgroups[0]?.getAttribute('label')).toBe('Acme Inc');
    expect(optgroups[0]?.querySelectorAll('option')).toHaveLength(2);

    const directOptions = Array.from(select.children).filter((child) => child.tagName === 'OPTION');
    expect(directOptions.map((option) => option.textContent)).toEqual(['Any space', 'Solo board']);
  });

  it('applies the chosen value as a delta on change, never composing a URL', () => {
    const { onApply } = draw({ controls: [priorityControl()] });

    fireEvent.change(screen.getByTestId('search-filter-priority-select'), { target: { value: 'urgent' } });

    expect(onApply).toHaveBeenCalledWith({ priority: 'urgent' });
  });

  it('the caption’s own ✕ drops the filter by applying an empty value', () => {
    const { onApply } = draw({ controls: [priorityControl()] });

    fireEvent.click(screen.getByTestId('search-filter-priority-remove'));

    expect(onApply).toHaveBeenCalledWith({ priority: '' });
  });

  /**
   * ⚠️ AND IT IS NOT DRAWN OVER A CONTROL THAT NARROWS NOTHING. Every
   * dimension is on the panel now, set or not; a ✕ over an untouched one would
   * apply `{name: ''}` to unset what is already unset — a whole visit
   * answering with the same page.
   */
  it('draws no ✕ over a control the reader has not set', () => {
    draw({ controls: [priorityControl({ value: '' })] });

    expect(screen.getByTestId('search-filter-priority')).toBeTruthy();
    expect(screen.queryByTestId('search-filter-priority-remove')).toBeNull();
  });

  it('carries the control’s own label as the caption and the select’s aria-label', () => {
    draw({ controls: [priorityControl()] });

    const field = screen.getByTestId('search-filter-priority');
    expect(field.textContent).toContain('Priority');
    expect(screen.getByTestId('search-filter-priority-select').getAttribute('aria-label')).toBe('Priority');
  });
});

describe('the done switch — the one control that is not a select', () => {
  it('is checked when the value is the literal "hide"', () => {
    draw({ controls: [doneControl({ value: 'hide' })] });

    expect((screen.getByTestId('search-filter-done-switch') as HTMLInputElement).checked).toBe(true);
  });

  /**
   * ⚠️ THE CAPTION AND THE SWITCH SAY DIFFERENT THINGS, as
   * `filters.blade.php:647-653` does: the caption names the dimension and the
   * switch names what turning it on does. One label for both drew "Completion
   * status" twice.
   */
  it('says the dimension in the caption and what the switch does beside the switch', () => {
    draw({ controls: [doneControl()] });

    const field = screen.getByTestId('search-filter-done');
    expect(field.querySelector('.tasks-filter-caption')?.textContent).toContain('Completion status');
    expect(field.querySelector('.tasks-filters-check')?.textContent).toContain('Hide completed');
  });

  it('falls back to the caption’s own word when no switch word arrived', () => {
    draw({ controls: [doneControl({ switchLabel: undefined })] });

    expect(screen.getByTestId('search-filter-done').querySelector('.tasks-filters-check')?.textContent).toContain(
      'Completion status'
    );
  });

  it('applies "hide" when checked and "" when unchecked', () => {
    const { onApply } = draw({ controls: [doneControl({ value: 'hide' })] });

    fireEvent.click(screen.getByTestId('search-filter-done-switch'));

    expect(onApply).toHaveBeenCalledWith({ done: '' });
  });
});

describe('"+ Add filter"', () => {
  it('the menu starts hidden and opens on a press', () => {
    draw();

    expect(screen.getByTestId('search-filter-add-menu').hasAttribute('hidden')).toBe(true);

    fireEvent.click(screen.getByTestId('search-filter-add-btn'));

    expect(screen.getByTestId('search-filter-add-menu').hasAttribute('hidden')).toBe(false);
  });

  /**
   * ⚠️ THE FIXER ROUND'S CENTRAL ASSERTION, AND THE OLD ONE WAS A LIE. This
   * test used to be named "…and applying one reveals it" while asserting
   * `onApply({assignee: ''})` — a call that CANNOT reveal anything: an empty
   * string is not a value the server keeps (`SpaceFilters::readAdmin('')`,
   * `readId('')` and `readPriority('')` all answer `null`), so the dimension
   * came back unset, no control was drawn, and the menu went on offering it.
   * The button did nothing. Revealing is local now: no `onApply`, no visit,
   * and the control is on the panel before the server is asked anything.
   */
  it('reveals the dimension on the panel, shuts the menu, and asks the server nothing', () => {
    const { onApply, onVisit } = draw({ offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));

    expect(screen.getByTestId('search-filter-assignee')).toBeTruthy();
    expect((screen.getByTestId('search-filter-assignee-select') as HTMLSelectElement).value).toBe('');
    expect(screen.getByTestId('search-filter-add-menu').hasAttribute('hidden')).toBe(true);

    expect(onApply).not.toHaveBeenCalled();
    expect(onVisit).not.toHaveBeenCalled();
  });

  it('stops offering a dimension it has already drawn', () => {
    draw({ offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));

    fireEvent.click(screen.getByTestId('search-filter-add-btn'));

    expect(screen.queryByTestId('search-filter-add-assignee')).toBeNull();
    expect(screen.getByTestId('search-filter-add-empty').textContent).toBe('Nothing left to add');
  });

  it('a revealed control applies through the same onApply as any other, once a value is chosen', () => {
    const { onApply } = draw({ offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));
    fireEvent.change(screen.getByTestId('search-filter-assignee-select'), { target: { value: '7' } });

    expect(onApply).toHaveBeenCalledWith({ assignee: '7' });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ NOTHING WAS SET, SO NOTHING IS UNSET. Asking the server to clear a
   * dimension it never had would be a whole visit answering with the same
   * page.
   */
  it('a revealed control’s own ✕ takes the reveal back, with no apply and no visit', () => {
    const { onApply, onVisit } = draw({ offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));
    fireEvent.click(screen.getByTestId('search-filter-assignee-remove'));

    expect(screen.queryByTestId('search-filter-assignee')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
    expect(onVisit).not.toHaveBeenCalled();

    // And it is on offer again.
    fireEvent.click(screen.getByTestId('search-filter-add-btn'));
    expect(screen.getByTestId('search-filter-add-assignee')).toBeTruthy();
  });

  /**
   * The whole round trip: reveal, choose, and the server answers with the
   * dimension SET — drawn from `controls` now, gone from `offer`, and drawn
   * exactly once.
   */
  it('hands the dimension over to the server’s own controls once it is set, and never draws it twice', () => {
    const { again } = draw({ controls: [], offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));
    fireEvent.change(screen.getByTestId('search-filter-assignee-select'), { target: { value: '7' } });

    again({
      controls: [{ name: 'assignee', label: 'Assignee', kind: 'select', value: '7', options: assigneeOffer().options ?? [] }],
      offer: [],
    });

    expect(screen.getAllByTestId('search-filter-assignee')).toHaveLength(1);
    expect((screen.getByTestId('search-filter-assignee-select') as HTMLSelectElement).value).toBe('7');
  });

  /**
   * ⚠️ AND DROPPING IT AGAIN MUST NOT LEAVE THE OLD REVEAL BEHIND. The server
   * unsets the dimension and hands it back on `offer`; a stale name in the
   * local reveal list would redraw it as an empty control nobody asked for.
   */
  it('a dropped server control does not spring back as a revealed one', () => {
    const { onApply, again } = draw({ controls: [], offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));
    fireEvent.change(screen.getByTestId('search-filter-assignee-select'), { target: { value: '7' } });

    again({
      controls: [{ name: 'assignee', label: 'Assignee', kind: 'select', value: '7', options: assigneeOffer().options ?? [] }],
      offer: [],
    });

    fireEvent.click(screen.getByTestId('search-filter-assignee-remove'));

    expect(onApply).toHaveBeenLastCalledWith({ assignee: '' });

    again({ controls: [], offer: [assigneeOffer()] });

    expect(screen.queryByTestId('search-filter-assignee')).toBeNull();
  });

  /**
   * ⚠️ `done` IS THE ONE DIMENSION THAT NEEDS NO OPTIONS, so it reveals
   * correctly against the SHORT offer the server sends today — `{name, label}`
   * and nothing else. The other ten are `<select>`s and need `kind` +
   * `options` on the wire; see this batch's report.
   */
  it('reveals the done switch from a bare {name, label} offer, and it applies "hide"', () => {
    const { onApply } = draw({ controls: [], offer: [{ name: 'done', label: 'Hide completed' }] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-done'));

    const box = screen.getByTestId('search-filter-done-switch') as HTMLInputElement;
    expect(box.checked).toBe(false);

    fireEvent.click(box);

    expect(onApply).toHaveBeenCalledWith({ done: 'hide' });
  });

  /**
   * ⚠️ AND `/search` IS ALWAYS THAT CASE. The page's panel is sent every
   * dimension in `controls`, so `offer` arrives empty and a "+ Add filter"
   * button would open on a menu whose only content is "nothing left to add".
   * The foot is drawn for a caller with something to offer, and for nobody
   * else.
   */
  it('draws no "+ Add filter" at all when the server offers nothing', () => {
    draw({ offer: [] });

    expect(screen.queryByTestId('search-filter-add-btn')).toBeNull();
    expect(screen.queryByTestId('search-filter-add-menu')).toBeNull();
    expect(screen.queryByTestId('search-filter-add-empty')).toBeNull();
  });

  it('says so out loud when a dimension it offered has been revealed and nothing else is left', () => {
    draw({ offer: [assigneeOffer()] });

    openAdd();
    fireEvent.click(screen.getByTestId('search-filter-add-assignee'));
    fireEvent.click(screen.getByTestId('search-filter-add-btn'));

    expect(screen.getByTestId('search-filter-add-empty').textContent).toBe('Nothing left to add');
  });

  /**
   * ⚠️ §8.3'S OWN WORDS: "No Apply button — a change applies". The contract's
   * fixed testID list (§4.7) still names `search-filters-apply`, which this
   * component does not render — flagged in this batch's reply as an
   * inconsistency between §4.7 and §8.3, not built here.
   */
  it('renders no Apply button at all', () => {
    draw();

    expect(screen.queryByTestId('search-filters-apply')).toBeNull();
    expect(screen.queryByText('Apply')).toBeNull();
  });
});
