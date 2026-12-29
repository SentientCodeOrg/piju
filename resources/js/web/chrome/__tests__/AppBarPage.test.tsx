/**
 * `AppBarPage`'s own portal: the title (or, where given, `heading`) and the
 * chips land in the shell's lead anchor; `actions` lands in its tail anchor.
 * Absent anchors draw nothing rather than throwing — `Stats.test.tsx` and
 * `Activity.test.tsx` put these anchors in the document by hand for the same
 * reason; this file does the same rather than mounting the whole shell.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { AppBarPage } from '../AppBarPage';

function withAnchors(): void {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
}

describe('AppBarPage', () => {
  it('draws the title as an <h1> when no heading is given', () => {
    withAnchors();

    render(<AppBarPage title="Files" />);

    const lead = document.getElementById('app-bar-page') as HTMLElement;
    const h1 = lead.querySelector('h1.app-bar-title');

    expect(h1?.textContent).toBe('Files');
  });

  it('draws chips beside the title', () => {
    withAnchors();

    render(<AppBarPage title="Files" chips={<span data-testid="chip">18 files</span>} />);

    const lead = document.getElementById('app-bar-page') as HTMLElement;

    expect(lead.querySelector('.app-bar-chips [data-testid="chip"]')?.textContent).toBe('18 files');
  });

  it('draws actions into the tail anchor', () => {
    withAnchors();

    render(<AppBarPage title="Files" actions={<button data-testid="save">Save</button>} />);

    const tail = document.getElementById('app-bar-page-actions') as HTMLElement;

    expect(tail.querySelector('[data-testid="save"]')).not.toBeNull();
  });

  it('draws nothing when the shell has not put the anchors in the document', () => {
    document.body.innerHTML = '';

    const { container } = render(<AppBarPage title="Files" />);

    expect(container.textContent).toBe('');
  });

  it('draws `heading` where the <h1> text would stand, and draws no <h1> at all — the Files mast', () => {
    withAnchors();

    render(<AppBarPage title="Files" heading={<div data-testid="mast">The mast</div>} />);

    const lead = document.getElementById('app-bar-page') as HTMLElement;

    expect(lead.querySelector('[data-testid="mast"]')?.textContent).toBe('The mast');
    expect(lead.querySelector('h1.app-bar-title')).toBeNull();
  });
});
