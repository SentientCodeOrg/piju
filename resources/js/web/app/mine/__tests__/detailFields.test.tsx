import React from 'react';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DetailFieldStyles, detailFieldChoices, detailScopeValue, expandFieldDetails } from '../detailFields';

it('offers named fields and expands legacy selection without losing other board choices', () => {
  const choices = detailFieldChoices([{ key: 'due', label: 'Due' }, { key: 'fields', label: 'Fields' }], [{ id: 3, name: 'Stage' }, { id: 4, name: 'Estimate' }]);
  expect(choices).toEqual([{ key: 'due', label: 'Due' }, { key: 'field.3', label: 'Stage' }, { key: 'field.4', label: 'Estimate' }]);
  expect(expandFieldDetails(['due', 'fields', 'field.99'], choices.map(c => c.key))).toEqual(['due', 'field.3', 'field.4', 'field.99']);
});
it('hides individual answers and retains the shared fields row when one is selected', () => {
  const { container } = render(<><DetailFieldStyles choices={['field.3', 'field.4']} details={['field.3']} /><div data-mine-board-scope=""><span data-fact-field="field.3">Ready</span><span data-fact-field="field.4">2 hours</span></div></>);
  expect(getComputedStyle(container.querySelector('[data-fact-field="field.4"]')!).display).toBe('none');
  expect(getComputedStyle(container.querySelector('[data-fact-field="field.3"]')!).display).not.toBe('none');
  expect(detailScopeValue(['due', 'field.3'])).toBe('due field.3 fields');
});

it('keeps the legacy choice when this screen has no field switches, including year mode', () => {
  expect(expandFieldDetails(['due', 'fields', 'field.99'], [])).toEqual(['due', 'fields', 'field.99']);
});
