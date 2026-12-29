import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SpaceQuickFilters, SpaceRows } from '../../components/app/SpaceNavigation';
import { spaceNavigationLabels } from '../../space-navigation-labels';

it('offers inline filters without another search field or modal', () => {
  const onChange = vi.fn();
  render(<SpaceQuickFilters selected="all" labels={spaceNavigationLabels('en')} onChange={onChange} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Recently visited' }));
  expect(onChange).toHaveBeenCalledWith('recent');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('draws a picture and distinct identity, access, pin and settings actions', () => {
  const onOpen = vi.fn(), onIdentity = vi.fn(), onAccess = vi.fn();
  const space = { key: '1:10', id: 10, tenantId: 1, name: 'Marketing', workspace: 'Studio', pinned: true, taskCount: 3,
    face: { kind: 'image' as const, class: 'fas fa-rocket', emoji: null, url: '/picture.jpg' } };
  const { container } = render(<SpaceRows spaces={[space]} labels={spaceNavigationLabels('en')} onOpen={onOpen}
    onIdentity={onIdentity} identityLabel="Edit" onAccess={onAccess} accessLabel="Access" onPin={() => {}} onSettings={() => {}} settingsLabel="Settings"
    icon={glyph => <i data-glyph={glyph} />} />);
  expect(container.querySelector('img')?.getAttribute('src')).toContain('picture.jpg');
  expect(container.querySelector('[data-glyph="fas fa-thumbtack"]')).not.toBeNull();
  expect(container.querySelector('[data-glyph="fas fa-gear"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit: Marketing' }));
  fireEvent.click(screen.getByRole('button', { name: 'Access: Marketing' }));
  expect(onIdentity).toHaveBeenCalledWith(space);
  expect(onAccess).toHaveBeenCalledWith(space);
  expect(onOpen).not.toHaveBeenCalled();
});
