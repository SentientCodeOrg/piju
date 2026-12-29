/**
 * `mineFilterQuery` — `ViewState::query()`'s own rule, ported. §5 defect 1 of
 * dev-docs/vanilla-maps/stage6-build-plan.md is the reason this file exists:
 * a URL that drops the reader's last filter without saying `reset=1` is
 * silently re-narrowed by the server's own remembered state on the very next
 * load. Every test below is written against that failure mode specifically —
 * a passing assertion here is "the empty state was said out loud", not
 * merely "the right keys survived".
 */

import { describe, expect, it } from 'vitest';

import { mineFilterQuery, VIEW_STATE_PARAMS } from '../mineFilterQuery';

describe('mineFilterQuery', () => {
  it('says the empty state out loud when clearing the only filter leaves nothing', () => {
    // The plan's own worked example: a list with no other state, one filter
    // just cleared to null. `view` is context, not state, so its presence
    // must not stop `reset=1` from being added.
    expect(mineFilterQuery('/mine', { view: 'list', assignee: null })).toBe('/mine?view=list&reset=1');
  });

  it('adds no reset when a real filter survives', () => {
    expect(mineFilterQuery('/mine', { view: 'list', assignee: 'me' })).toBe('/mine?view=list&assignee=me');
  });

  it('drops null, undefined and empty-string values, keeping everything else', () => {
    const href = mineFilterQuery('/mine', {
      view: 'list',
      assignee: null,
      creator: undefined,
      label: '',
      priority: 'urgent',
    });

    expect(href).toBe('/mine?view=list&priority=urgent');
  });

  it('keeps a numeric zero, unlike a naive falsy check', () => {
    // ViewState::query()'s own filter is `$value !== null && $value !== ''`
    // — 0 is neither, so PHP keeps it. A `value || fallback` style filter in
    // JS would drop it, which is the exact class of bug this test pins.
    expect(mineFilterQuery('/mine', { view: 'list', space: 0 })).toBe('/mine?view=list&space=0');
  });

  it('drops a non-scalar value rather than serialising it', () => {
    const href = mineFilterQuery('/mine', {
      view: 'list',
      // @ts-expect-error deliberately passing a shape the type forbids, to
      // prove the runtime guard holds even if a caller's typing slips.
      fieldIds: [1, 2, 3],
    });

    expect(href).toBe('/mine?view=list&reset=1');
  });

  it('does not count view or scope toward the reset decision, only the 18 ViewState::PARAMS names', () => {
    // Both are present in the output, but neither is "state" — clearing
    // every real filter while view AND scope both survive still resets.
    const href = mineFilterQuery('/mine', { view: 'board', scope: 'assigned' });

    expect(href).toBe('/mine?view=board&scope=assigned&reset=1');
  });

  it('treats kind as state', () => {
    expect(mineFilterQuery('/mine', { view: 'list', kind: 'milestone' })).toBe('/mine?view=list&kind=milestone');
  });

  it('treats sort and group as state, same as any SpaceFilters key', () => {
    expect(mineFilterQuery('/mine', { view: 'list', sort: 'due' })).toBe('/mine?view=list&sort=due');
    expect(mineFilterQuery('/mine', { view: 'list', group: 'assignee' })).toBe('/mine?view=list&group=assignee');
  });

  it('carries a calendar window through untouched, as page-level context', () => {
    const href = mineFilterQuery('/mine', { view: 'calendar', cal: 'month', month: '2026-09' });

    // Neither `cal` nor `month` is one of the 18 names, so this still resets
    // — but both still appear in the URL, exactly as `$calendarKeeps` rides
    // through `$sortHref`/`$groupHref` unfiltered in Blade.
    expect(href).toBe('/mine?view=calendar&cal=month&month=2026-09&reset=1');
  });

  it('names exactly the same 18 params ViewState::PARAMS does', () => {
    // The PHP guard (MineFilterQueryNamesEveryViewStateParamTest) re-reads
    // this array from source and compares it to the real constant; this is
    // the same list, asserted once here for a fast, in-repo signal.
    expect([...VIEW_STATE_PARAMS].sort()).toEqual(
      [
        'assignee',
        'creator',
        'priority',
        'kind',
        'label',
        'q',
        'done',
        'due',
        'created',
        'modified',
        'completed',
        'space',
        'workspace',
        'field',
        'fvop',
        'fv',
        'pinned',
        'held',
        'sort',
        'group',
      ].sort()
    );
  });
});
