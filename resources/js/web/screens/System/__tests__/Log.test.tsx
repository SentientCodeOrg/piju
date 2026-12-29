/**
 * The bits of the log screen the server cannot decide: that submitting the
 * filter form builds the right `router.get` query string — with all three
 * fields always present, matching what a native `<form method="GET">`
 * submission (and the Blade form it replaces) would have sent — that the
 * file `<select>` only appears with more than one file, that purging posts
 * the file the filter is currently showing, and that the flash prints once.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * does — see that file's own docblock for why a missing anchor would make
 * the masthead assertion pass for the wrong reason.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Log from '../Log';
import type { LogEntry, LogLabels } from '@piju/ui/components/system/LogView';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post } }));

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
  post.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ENTRY: LogEntry = {
  at: '2026-09-01 10:00:05',
  level: 'error',
  levelTone: 'error',
  message: 'Call to undefined method Foo::bar()',
  detail: '#0 /var/www/html/app/Foo.php(12): Foo->bar()',
};

const LABELS: LogLabels = {
  fileLabel: 'File',
  levelLabel: 'Level',
  levelAny: 'Any level',
  queryPlaceholder: 'A word in the message or the trace',
  filter: 'Filter',
  purge: 'Empty this log',
  purgeBody: 'Every entry in laravel.log goes. New entries keep arriving in it as usual.',
  purgeNote: 'There is no undo.',
  cancel: 'Cancel',
  empty: 'Nothing in that window matches.',
  showDetail: 'Show detail',
  hideDetail: 'Hide detail',
};

function draw(over: Partial<React.ComponentProps<typeof Log>> = {}) {
  return render(
    <Log
      title="Log"
      url="/system/log"
      flash={null}
      entries={[ENTRY]}
      files={['laravel.log']}
      file="laravel.log"
      levels={['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug']}
      level=""
      query=""
      windowNote="laravel.log is 2.0 MB; the last 2.0 MB of it were read."
      cappedNote={null}
      dateline="The last entries of the application log, newest first — superadmins only"
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Log')).toBeTruthy();
    expect(
      screen.getByText('The last entries of the application log, newest first — superadmins only')
    ).toBeTruthy();
  });
});

describe('the file select', () => {
  it('is absent when there is only one file', () => {
    draw({ files: ['laravel.log'] });

    expect(screen.queryByLabelText('File')).toBeNull();
  });

  it('is offered, with every file, once there is more than one', () => {
    draw({ files: ['laravel.log', 'laravel-2026-09-01.log'], file: 'laravel-2026-09-01.log' });

    const select = screen.getByLabelText('File') as HTMLSelectElement;
    expect(select.value).toBe('laravel-2026-09-01.log');
    expect(screen.getByText('laravel.log')).toBeTruthy();
    expect(screen.getByText('laravel-2026-09-01.log')).toBeTruthy();
  });
});

describe('the filter form', () => {
  it('does not submit on a change to either select, only on the button', () => {
    draw({ files: ['laravel.log', 'laravel-2026-09-01.log'] });

    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'warning' } });

    expect(get).not.toHaveBeenCalled();
  });

  it('sends all three fields, empty or not, exactly as a native GET form would', () => {
    draw();

    fireEvent.click(screen.getByText('Filter'));

    expect(get).toHaveBeenCalledWith('/system/log?file=laravel.log&level=&q=');
  });

  it('reads the current, uncontrolled values of the fields at submit time', () => {
    draw({ files: ['laravel.log', 'laravel-2026-09-01.log'] });

    fireEvent.change(screen.getByLabelText('File'), { target: { value: 'laravel-2026-09-01.log' } });
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'error' } });
    fireEvent.change(screen.getByLabelText('A word in the message or the trace'), {
      target: { value: 'handoff' },
    });

    fireEvent.click(screen.getByText('Filter'));

    expect(get).toHaveBeenCalledWith('/system/log?file=laravel-2026-09-01.log&level=error&q=handoff');
  });

  it('preseeds the fields from props rather than starting blank', () => {
    draw({ level: 'warning', query: 'sso' });

    expect((screen.getByLabelText('Level') as HTMLSelectElement).value).toBe('warning');
    expect((screen.getByLabelText('A word in the message or the trace') as HTMLInputElement).value).toBe('sso');
  });
});

describe('purging', () => {
  it('posts the file the filter is currently showing, preserving scroll', () => {
    draw({ file: 'laravel-2026-09-01.log', files: ['laravel.log', 'laravel-2026-09-01.log'] });

    fireEvent.click(screen.getByText('Empty this log'));
    fireEvent.click(screen.getByTestId('system-log-purge-panel').querySelectorAll('button')[1] as Element);

    expect(post).toHaveBeenCalledWith(
      '/system/log/purge',
      { file: 'laravel-2026-09-01.log' },
      { preserveScroll: true }
    );
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'laravel.log is empty.', type: 'success' } });

    expect(said).toEqual([{ message: 'laravel.log is empty.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
