/**
 * `WorkspacePicker`: that it is `SectionSidebar.tsx`'s own `SectionPicker`,
 * reused rather than rewritten, wearing the phone strip's own id.
 *
 * ⚠️ THE NATIVE-FORM BEHAVIOUR (R2 of plan p14 §7) IS NOT ASSERTED HERE AS A
 * SUBMITTED VALUE. jsdom's `FormData` reads a `<select>`'s value even when the
 * selected `<option>` is `disabled` — real browsers do not, which is the
 * whole mechanism `picker.blade.php`/`SectionPicker` rely on (pressing Show
 * on `/workspace/new` with the provisional row still picked submits NOTHING,
 * landing on `/workspace` with no `?workspace=`). These tests pin the MARKUP
 * the browser rule acts on: the `disabled` attribute is present on the
 * provisional option and `defaultValue` names it. The behaviour itself is a
 * browser pass — plan §7 R2's own instruction: load `/workspace/new` in a
 * two-workspace account and press Show without touching the select.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ChromeSectionPicker } from '../../../chrome/types';
import { WORKSPACE_STRIP_PICKER_ID, WorkspacePicker } from '../WorkspacePicker';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

function picker(overrides: Partial<ChromeSectionPicker> = {}): ChromeSectionPicker {
  return {
    label: 'Workspace',
    showLabel: 'Show',
    action: 'http://piju.test/workspace/people',
    options: [
      { id: 7, name: 'Alpha Org', disabled: false, selected: true },
      { id: 9, name: 'Beta Org — you are a member', disabled: false, selected: false },
    ],
    ...overrides,
  };
}

describe('WorkspacePicker', () => {
  it('draws the SectionPicker form, carrying the picker action and every option', () => {
    const { container } = render(<WorkspacePicker picker={picker()} />);

    const form = container.querySelector('form.tasks-workspace-picker');

    expect(form?.getAttribute('action')).toBe('http://piju.test/workspace/people');
    expect(form?.getAttribute('method')).toBe('GET');

    const options = Array.from(container.querySelectorAll('option'));

    expect(options).toHaveLength(2);
    expect(options[0]?.textContent).toBe('Alpha Org');
    expect(options[1]?.textContent).toBe('Beta Org — you are a member');
  });

  it("wears the phone strip's own id, distinct from the sidebar's", () => {
    const { container } = render(<WorkspacePicker picker={picker()} />);

    const select = container.querySelector('select');

    expect(select?.id).toBe(WORKSPACE_STRIP_PICKER_ID);
    expect(select?.id).not.toBe('workspace-sidebar-pick');

    const label = container.querySelector('label.tasks-drawer-label');

    expect(label?.getAttribute('for')).toBe(WORKSPACE_STRIP_PICKER_ID);
  });

  it('marks the provisional row disabled and selects it by defaultValue — the markup R2 relies on', () => {
    const provisional = picker({
      action: 'http://piju.test/workspace',
      options: [
        { id: 7, name: 'Alpha Org', disabled: false, selected: false },
        { id: 0, name: 'Unnamed workspace', disabled: true, selected: true },
      ],
    });

    const { container } = render(<WorkspacePicker picker={provisional} />);

    const select = container.querySelector('select') as HTMLSelectElement;
    const zero = container.querySelector('option[value="0"]') as HTMLOptionElement;

    expect(zero.disabled).toBe(true);
    expect(select.value).toBe('0');
  });

  it('submits the form on change, saving the second click', () => {
    const { container } = render(<WorkspacePicker picker={picker()} />);

    const form = container.querySelector('form') as HTMLFormElement;
    const submit = vi.fn();

    form.submit = submit;

    fireEvent.change(container.querySelector('select') as HTMLSelectElement, { target: { value: '9' } });

    expect(submit).toHaveBeenCalledTimes(1);
  });
});
