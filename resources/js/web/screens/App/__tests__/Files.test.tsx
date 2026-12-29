/**
 * The bits of the Files screen the server cannot decide: that a picker
 * choice, the clear link and the search submit are all `router.visit(...,
 * { preserveState: true })` — a React destination — while a file's task link
 * and a preview-less tile's save are `window.location.assign` — a Blade
 * destination; that the search form's own submit is intercepted rather than
 * left to a native GET; that a previewable tile opens the lightbox SEAM with
 * its own vocabulary while an unpreviewable one assigns the download href
 * directly; that the grid/rows toggle round-trips through
 * `localStorage['app.files.layout']` and survives a refused write; and that a
 * picker stays open across the very navigation its own choice causes —
 * `toolbar-picker.js`'s "books itself back open", reproduced here for free by
 * `preserveState: true` keeping this container mounted rather than a
 * `sessionStorage` trick.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Activity.test.tsx`
 * does — `AppBarPage` portals into them.
 *
 * ⚠️ `MastHost` IS MOCKED. Its own contract — every write, the popovers'
 * placement and focus rules — has its own test file
 * (`web/app/board/__tests__/MastHost.test.tsx`); here it is a stand-in this
 * file drives directly, so a test can assert it was wired with the container's
 * `mast`/`access`/`identityCatalogue`/`countChip`/`totalChip` props without
 * dragging that whole subtree's async popovers into every test in this file.
 *
 * ⚠️ `FilesView`/`FileGrid`/`FileRow` ARE **NOT** MOCKED — the lightbox and
 * the Blade-destination tests go through the real tree so the wiring between
 * `FileRow`'s own `onOpen`/`onNavigate` and this container's callbacks is
 * what is actually proved.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const { filePreview } = vi.hoisted(() => ({ filePreview: vi.fn() }));

vi.mock('../../../seams', () => ({ filePreview, flash: vi.fn() }));

vi.mock('../../../app/board/MastHost', () => ({
  MastHost: (props: { mast: { name: string }; countChip: string; totalChip: string | null }) => (
    <div data-testid="mast-host-stub" data-count-chip={props.countChip} data-total-chip={props.totalChip ?? ''}>
      {props.mast.name}
    </div>
  ),
}));

import Files from '../Files';
import { forgetHere, readHere } from '../../../chrome/here';
import type { ActivityTab, FilesLabels, FilesRow, IdentityCatalogue } from '@piju/ui/components/app/index';
import type { AccessWire, MastWire } from '../../../app/board/MastHost';

const MAST: MastWire = {
  spaceId: 3,
  spaceUrl: '/spaces/3-demo',
  name: 'Demo',
  description: '',
  face: { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null },
  color: null,
  personal: false,
  personalMine: false,
  canManage: true,
  // F2 — `SpaceMast::for()`'s two new keys. `MastHost` is mocked in this file
  // (see its own docblock), so nothing here draws them; they are on the
  // fixture because the wire really carries them.
  workspace: null,
  bin: { href: '/spaces/3-demo?view=trash', label: 'Trash', glyph: 'fas fa-trash-can' },
  audience: null,
  personalNote: null,
  pin: null,
  settingsHref: '/spaces/3-demo/settings',
  back: { href: '/spaces', label: 'Spaces' },
  quickAdd: null,
  writes: {
    update: '/spaces/3/update',
    icon: '/spaces/3/icon',
    iconRemove: '/spaces/3/icon/remove',
    visibility: '/spaces/3/visibility',
    members: '/spaces/3/members',
    membersRemove: '/spaces/3/members/remove',
    teams: '/spaces/3/teams',
    teamsRemove: '/spaces/3/teams/remove',
  },
  labels: {
    iconAndColour: 'Icon and colour',
    spaceName: 'Name',
    spaceDescription: 'Description',
    descriptionPlaceholder: 'Add a description',
    colour: 'Colour',
    colourCustom: 'Custom',
    icon: 'Icon',
    faceIcon: 'Icon',
    faceEmoji: 'Emoji',
    facePicture: 'Picture',
    emojiOwn: 'Your own',
    emojiNone: 'No emoji',
    search: 'Search',
    searchNone: 'Nothing matches that.',
    pictureChoose: 'Choose a picture',
    pictureRemove: 'Remove picture',
    save: 'Save',
    access: 'Access',
    whoCanSee: 'Who can see',
    members: 'Members',
    teams: 'Teams',
    copyLink: 'Copy link',
    publishManage: 'Publish & manage',
    settings: 'Settings',
    spaces: 'Spaces',
    pin: 'Pin',
    unpin: 'Unpin',
    saveFailed: 'Something went wrong.',
  },
};

const ACCESS: AccessWire | undefined = undefined;
const IDENTITY_CATALOGUE: IdentityCatalogue | undefined = undefined;

const LABELS: FilesLabels = {
  layoutGrid: 'Grid',
  layoutList: 'List',
  clear: 'Clear',
  closePanel: 'Close',
  search: 'Search files',
  download: 'Download',
  preview: 'Preview',
};

const TABS: { label: string; items: ActivityTab[] } = {
  label: 'View',
  items: [
    { key: 'board', glyph: 'fas fa-table-columns', label: 'Board', href: '/spaces/3-demo', current: false, inertia: false },
    { key: 'files', glyph: 'fas fa-paperclip', label: 'Files', href: '/spaces/3-demo?view=files', current: true, inertia: true },
  ],
};

const FILES: FilesRow[] = [
  {
    id: 1,
    name: 'design.png',
    glyph: 'fas fa-file-image',
    preview: 'image',
    thumb: false,
    thumbHref: null,
    downloadHref: '/attachments/1',
    taskHref: '/items/5/open',
    taskTitle: 'Design review',
    taskDone: false,
    uploader: 'Ada Lovelace',
    when: '01/09/2026',
    whenFull: '1 September 2026, 09:00',
    size: '1.2 MB',
    sizeBytes: 1258291,
    taskLabel: 'Open: Design review',
  },
  {
    id: 2,
    name: 'contract.docx',
    glyph: 'fas fa-file-word',
    preview: null,
    thumb: false,
    thumbHref: null,
    downloadHref: '/attachments/2',
    taskHref: '/items/6/open',
    taskTitle: 'Sign contract',
    taskDone: true,
    uploader: 'Ada Lovelace',
    when: '02/09/2026',
    whenFull: '2 September 2026, 10:00',
    size: '340 kB',
    sizeBytes: 348160,
    taskLabel: 'Open: Sign contract',
  },
];

function screenProps(search: { action: string; value: string; hidden: Array<{ name: string; value: string }> }): React.ComponentProps<typeof Files> {
  return {
    title: 'Demo · Files',
    url: '/spaces/3-demo',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    mast: MAST,
    tabs: TABS,
    pickers: {
      type: {
        label: 'All types',
        title: 'Type',
        glyph: 'fas fa-filter',
        on: false,
        choices: [
          { key: '', label: 'All types', href: '/spaces/3-demo?view=files', glyph: 'fas fa-asterisk', current: true },
          { key: 'image', label: 'Images', href: '/spaces/3-demo?view=files&ftype=image', glyph: 'fas fa-file-image', current: false },
        ],
        clearHref: null,
      },
      uploader: null,
      sort: {
        label: 'Newest first',
        title: 'Sort',
        glyph: 'fas fa-arrow-down-short-wide',
        on: false,
        choices: [
          { key: '', label: 'Newest first', href: '/spaces/3-demo?view=files', glyph: null, current: true },
          { key: 'oldest', label: 'Oldest first', href: '/spaces/3-demo?view=files&fsort=oldest', glyph: null, current: false },
        ],
        clearHref: null,
      },
    },
    clearHref: null,
    search,
    files: FILES,
    truncated: false,
    truncatedNote: null,
    empty: null,
    countChip: '2 files',
    totalChip: '1.5 MB',
    labels: LABELS,
    access: ACCESS,
    identityCatalogue: IDENTITY_CATALOGUE,
  };
}

const DEFAULT_SEARCH = { action: '/spaces/3-demo', value: '', hidden: [{ name: 'view', value: 'files' }] };

function draw(mastOverride: Partial<MastWire> = {}): ReturnType<typeof render> {
  const props = screenProps(DEFAULT_SEARCH);

  return render(<Files {...props} mast={{ ...props.mast, ...mastOverride }} />);
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  window.localStorage.clear();
  visit.mockClear();
  filePreview.mockReset();
  forgetHere();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetHere();
});

describe('useChrome', () => {
  it('names no rail key on an ordinary board, so the shell lights the board by path instead', () => {
    draw();

    expect(readHere().keys).toBeNull();
    expect(readHere().url).toBe('/spaces/3-demo');
  });

  it('names the "mine" rail key on the reader\'s own personal board, even at its numbered URL', () => {
    // ⚠️ THE REGRESSION THIS PINS. `/spaces/{personalId}?view=files` is
    // reached from `SpaceController::show()` before its own redirect to
    // `/mine` runs — see Files.tsx's own docblock — so the path alone
    // (`chrome/lights.ts`'s fallback) would read as Spaces. `mast.personalMine`
    // is what tells this screen the numbered URL it was actually given is the
    // reader's own board.
    draw({ personalMine: true });

    expect(readHere().keys).toEqual(['mine']);
  });
});

describe('the masthead', () => {
  it('wires MastHost with the mast and the cabinet\'s own chips', () => {
    draw();

    const stub = screen.getByTestId('mast-host-stub');

    expect(stub.textContent).toBe('Demo');
    expect(stub.getAttribute('data-count-chip')).toBe('2 files');
    expect(stub.getAttribute('data-total-chip')).toBe('1.5 MB');
  });
});

describe('the two destinations', () => {
  it('a picker choice visits — a React destination, preserving state so the container is not remounted', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));
    fireEvent.click(screen.getByTestId('files-choice-type-image'));

    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=files&ftype=image', { preserveState: true });
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it("a file's task link assigns — a Blade destination", () => {
    draw();

    fireEvent.click(screen.getByTestId('files-file-task-1'));

    expect(window.location.assign).toHaveBeenCalledWith('/items/5/open');
    expect(visit).not.toHaveBeenCalled();
  });
});

/**
 * ⚠️ THE PAGE-6 FIXER ROUND'S FINDING, ASSERTED HERE BECAUSE IT SHIPPED HERE.
 * All three of this toolbar's anchors — a picker's ✕, every choice inside a
 * picker panel, and the toolbar's own clear — called `preventDefault()`
 * UNCONDITIONALLY before visiting, which killed ⌘/ctrl-click (open in a new
 * tab), shift-click (new window) and alt-click on links whose whole reason for
 * being anchors is that they are URLs somebody can send. They read
 * `web/nav.ts`'s shared `handleVisit` now, which is `toolbar-picker.js:438`'s
 * own `navigates()` guard written once.
 *
 * ⚠️ AND MIDDLE-CLICK WAS NEVER AMONG THE CASUALTIES — a middle button raises
 * `auxclick`, not `click`, so a `click` handler never saw it and could not
 * have suppressed it. Nor was "copy link address", which is not a `click` at
 * all. Only the modifier clicks were lost. The button case below is asserted
 * anyway because it costs nothing and a synthesised click can carry one.
 */
describe('a modified click on one of the toolbar’s anchors', () => {
  it('leaves a ⌘-click on a picker choice to the browser', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));

    const choice = screen.getByTestId('files-choice-type-image');
    expect(choice.getAttribute('href')).toBe('/spaces/3-demo?view=files&ftype=image');

    const event = fireEvent.click(choice, { metaKey: true });

    expect(visit).not.toHaveBeenCalled();
    // `fireEvent` answers `true` when nothing called `preventDefault` — the
    // anchor's own navigation is what opens the new tab.
    expect(event).toBe(true);
  });

  it('leaves a ctrl-click and a shift-click on a picker choice alone too', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));

    fireEvent.click(screen.getByTestId('files-choice-type-image'), { ctrlKey: true });
    fireEvent.click(screen.getByTestId('files-choice-type-image'), { shiftKey: true });

    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves a ⌘-click on a picker’s own ✕ alone', () => {
    const props = screenProps(DEFAULT_SEARCH);

    render(
      <Files
        {...props}
        pickers={{ ...props.pickers, sort: { ...props.pickers.sort, on: true, clearHref: '/spaces/3-demo?view=files&ftype=image' } }}
      />
    );

    fireEvent.click(screen.getByTestId('files-picker-off-sort'), { metaKey: true });

    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves a ⌘-click on the toolbar’s own clear alone, and still visits on a plain one', () => {
    const props = screenProps(DEFAULT_SEARCH);

    render(<Files {...props} clearHref="/spaces/3-demo?view=files" />);

    const clear = screen.getByTestId('files-clear');
    expect(clear.getAttribute('href')).toBe('/spaces/3-demo?view=files');

    fireEvent.click(clear, { metaKey: true });
    expect(visit).not.toHaveBeenCalled();

    const event = fireEvent.click(clear);
    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=files', { preserveState: true });
    expect(event).toBe(false);
  });
});

describe('the picker reopen rule', () => {
  /**
   * ⚠️ OPEN IS AN ATTRIBUTE NOW, NOT A PRESENCE. The panel is always in the
   * document and carries `hidden` when shut — the shape `files.blade.php` had,
   * and the shape `app.css`'s
   * `.tasks-toolbar > .tasks-picker:has(> [data-picker-panel])` rule needs to
   * make the picker `display: contents`. Without that the three pickers keep
   * boxes of their own, fall to `order: 0`, and draw in front of the tab
   * strip. `Picker`'s own comment carries the measurement.
   */
  const shut = (id: string): boolean => screen.getByTestId(`files-picker-panel-${id}`).hasAttribute('hidden');

  /**
   * ⚠️ AND CHOOSING SHUTS IT, which the first port of this file had backwards.
   * It reasoned that `preserveState: true` means the container never unmounts,
   * so the panel "is simply still open — no sessionStorage bookkeeping needed",
   * and asserted that as the behaviour. It is what the code did; it is not what
   * the page did. On Blade every entry in this panel is a LINK, so picking one
   * loaded a new document and no panel survived it. Keeping it open leaves a
   * 300px card sitting over the list the reader has just narrowed, hiding the
   * answer to the question they asked — which is what the smoke test caught.
   * `toolbar-picker.js` states the rule in its own words: `data-picker-closes`,
   * "except where picking is the whole errand".
   */
  it('shuts the panel the choice was made in — the visit keeps this screen mounted, so nothing else would', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));
    expect(shut('type')).toBe(false);

    fireEvent.click(screen.getByTestId('files-choice-type-image'));

    expect(shut('type')).toBe(true);
    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=files&ftype=image', { preserveState: true });
  });

  it('closes on an outside press', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));
    expect(shut('type')).toBe(false);

    fireEvent.pointerDown(document.body);

    expect(shut('type')).toBe(true);
  });

  it('closes on Escape', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-sort'));
    expect(shut('sort')).toBe(false);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shut('sort')).toBe(true);
  });

  it('only one picker is open at a time', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));
    fireEvent.click(screen.getByTestId('files-picker-sort'));

    expect(shut('type')).toBe(true);
    expect(shut('sort')).toBe(false);
  });

  it('leaves every panel in the document, attributed, so the toolbar can make the picker `display: contents`', () => {
    draw();

    for (const id of ['type', 'sort']) {
      const panel = screen.getByTestId(`files-picker-panel-${id}`);

      expect(panel.getAttribute('data-picker-panel')).toBe(`tasks-files-${id}-btn`);
      expect(panel.parentElement?.className).toContain('tasks-files-picker');
    }
  });
});

describe("the picker's two ✕s", () => {
  /**
   * ⚠️ TWO DIFFERENT BUTTONS A FEW PIXELS APART, and `app.css`'s own comment is
   * the reason both have to be here: the one in the head "changes nothing but
   * whether the row is on screen", the one beside the button "changes what the
   * board shows". A port that draws one and calls it done leaves a reader who
   * picked "Images" with no way back except reopening the panel.
   */
  const shut = (id: string): boolean => screen.getByTestId(`files-picker-panel-${id}`).hasAttribute('hidden');

  it('shuts the panel from the ✕ at the right-hand end of its head', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-picker-type'));
    expect(shut('type')).toBe(false);

    fireEvent.click(screen.getByTestId('files-picker-close-type'));
    expect(shut('type')).toBe(true);
  });

  it('gives every panel that ✕ — nothing injects it here, as `toolbar-picker.js` does on a Blade page', () => {
    draw();

    for (const id of ['type', 'sort']) {
      const close = screen.getByTestId(`files-picker-close-${id}`);

      expect(close.className).toBe('tasks-picker-close');
      expect(close.getAttribute('aria-label')).toBe(LABELS.closePanel);
      expect(close.parentElement?.className).toBe('tasks-picker-head');
    }
  });

  it('draws no ✕ beside a picker resting at its default, and one beside a picker that is on', () => {
    draw();

    expect(screen.queryByTestId('files-picker-off-type')).toBeNull();

    const props = screenProps(DEFAULT_SEARCH);

    render(
      <Files
        {...props}
        pickers={{ ...props.pickers, type: { ...props.pickers.type, on: true, clearHref: '/spaces/3-demo?view=files&fq=x' } }}
      />
    );

    const off = screen.getByTestId('files-picker-off-type');

    expect(off.className).toBe('tasks-picker-off');
    expect(off.getAttribute('href')).toBe('/spaces/3-demo?view=files&fq=x');
    expect(off.getAttribute('aria-label')).toBe(LABELS.clear);
  });

  it('clears that one control with a preserveState visit rather than a full page load', () => {
    const props = screenProps(DEFAULT_SEARCH);

    render(
      <Files
        {...props}
        pickers={{ ...props.pickers, sort: { ...props.pickers.sort, on: true, clearHref: '/spaces/3-demo?view=files&ftype=image' } }}
      />
    );

    fireEvent.click(screen.getByTestId('files-picker-off-sort'));

    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=files&ftype=image', { preserveState: true });
  });
});

describe('the pane', () => {
  it('is a stack, which is the only rule that gives it a top gutter under the app shell', () => {
    const { container } = draw();

    const pane = container.querySelector('.tasks-pane');

    expect(pane?.className).toContain('tasks-pane--stack');
  });
});

describe('the search form', () => {
  it('intercepts the submit into a preserveState visit rather than a native GET', () => {
    draw();

    fireEvent.change(screen.getByTestId('files-search-input'), { target: { value: 'contract' } });
    fireEvent.submit(screen.getByTestId('files-search'));

    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=files&fq=contract', { preserveState: true });
  });

  it('re-syncs the field from a fresh search.value prop rather than going stale — `defaultValue` would not survive a preserveState re-render', () => {
    const { rerender } = draw();

    const input = screen.getByTestId('files-search-input') as HTMLInputElement;

    expect(input.value).toBe('');

    // `preserveState: true` means a picker/clear/search visit re-renders THIS
    // SAME component with fresh props rather than remounting it — exactly
    // what this rerender stands in for.
    rerender(<Files {...screenProps({ ...DEFAULT_SEARCH, value: 'contract' })} />);

    expect(input.value).toBe('contract');
  });
});

describe('the layout toggle', () => {
  it('starts on grid, the first paint the markup ships', () => {
    draw();

    expect(screen.getByTestId('files-layout-grid').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('files-layout-list').getAttribute('aria-pressed')).toBe('false');
  });

  it('round-trips through localStorage[\'app.files.layout\']', () => {
    draw();

    fireEvent.click(screen.getByTestId('files-layout-list'));

    expect(screen.getByTestId('files-layout-list').getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('app.files.layout')).toBe('list');
  });

  it('survives a refused localStorage write — the choice still applies for this page', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    draw();

    fireEvent.click(screen.getByTestId('files-layout-list'));

    expect(screen.getByTestId('files-layout-list').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the lightbox seam', () => {
  it('opens a previewable row through filePreview().show(), in the lightbox\'s own vocabulary', () => {
    const show = vi.fn();

    filePreview.mockReturnValue({ show });

    draw();

    fireEvent.click(screen.getByTestId('files-file-open-1'));

    expect(show).toHaveBeenCalledWith(
      [
        { id: 1, original_name: 'design.png', preview_kind: 'image', size_bytes: 1258291 },
        { id: 2, original_name: 'contract.docx', preview_kind: null, size_bytes: 348160 },
      ],
      '1'
    );
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('assigns the download href directly for a preview-less row, never asking the seam', () => {
    const show = vi.fn();

    filePreview.mockReturnValue({ show });

    draw();

    fireEvent.click(screen.getByTestId('files-file-open-2'));

    expect(window.location.assign).toHaveBeenCalledWith('/attachments/2');
    expect(show).not.toHaveBeenCalled();
  });

  it('does not throw when the seam is absent — a page shipped without the module', () => {
    filePreview.mockReturnValue(undefined);

    draw();

    expect(() => fireEvent.click(screen.getByTestId('files-file-open-1'))).not.toThrow();
  });
});
