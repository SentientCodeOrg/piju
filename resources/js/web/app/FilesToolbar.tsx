/** Shared DOM toolbar for the web and desktop file cabinets. Navigation stays with the host. */
import React, { useEffect, useState } from 'react';
import type { FilesLabels } from '@piju/ui/components/app/index';
import { handleVisit } from '../nav';

interface FilesChoice {
  key: string;
  label: string;
  href: string;
  glyph: string | null;
  current: boolean;
}

export interface FilesPicker {
  label: string;
  title: string;
  glyph: string;
  on: boolean;
  choices: FilesChoice[];
  /** This one control's own ✕, null while it sits at its default — see `FilesController::pickers()`. Not the toolbar's `clearHref`, which empties all three and the search. */
  clearHref: string | null;
}

export interface FilesSearch {
  action: string;
  value: string;
  hidden: Array<{ name: string; value: string }>;
}

type PickerKey = 'type' | 'by' | 'sort';

/**
 * One toolbar picker — a button, its own ✕, and a panel of links:
 * `toolbar-picker.js`'s own shape, including the two controls that file drew
 * and this port had lost.
 *
 * ⚠️ THE PANEL'S ✕ IS DRAWN HERE BECAUSE NOTHING INJECTS IT ANY MORE.
 * `toolbar-picker.js`'s `fitClose()` appends a `.tasks-picker-close` to the
 * `.tasks-picker-head` of every panel on a Blade page — "the right-hand end of
 * that row is where a reader's eye already goes" — and it is a page entry, so
 * it does not run on an Inertia screen. The head this file renders had the
 * title and nothing opposite it, leaving a panel a reader could shut only by
 * pressing the button again or clicking outside.
 *
 * ⚠️ AND THE ✕ BESIDE THE BUTTON IS THE OTHER ONE, on purpose. `app.css`'s own
 * comment insists on the difference: `.tasks-picker-close` "changes nothing but
 * whether the row is on screen", `.tasks-picker-off` "changes what the board
 * shows". Two ✕s a few pixels apart is exactly the arrangement the board's sort
 * menu already ships (`sort-menu.blade.php`), and the stylesheet has been
 * carrying `.tasks-toolbar > .tasks-files-picker > .tasks-picker-off` at two
 * widths for a toolbar that never drew one.
 */
function Picker({
  id,
  picker,
  open,
  labels,
  onToggle,
  onChoose,
}: {
  id: PickerKey;
  picker: FilesPicker;
  open: boolean;
  labels: FilesLabels;
  onToggle: () => void;
  onChoose: (href: string) => void;
}): React.ReactElement {
  return (
    <div className="tasks-picker tasks-files-picker">
      <button
        className={`tasks-picker-btn${picker.on ? ' is-on' : ''}`}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={onToggle}
        data-testid={`files-picker-${id}`}
      >
        <i className={picker.glyph} aria-hidden="true" />
        <span className="tasks-picker-label">{picker.label}</span>
      </button>

      {/*
        ⚠️ OUTSIDE THE BUTTON, which is `sort-menu.blade.php`'s own reason:
        "a link inside a button is markup no browser agrees about — and this has
        to be reachable by keyboard without opening the panel first". A real
        `href` for the same reason every choice in the panel has one — it is a
        URL somebody can send, and it works with the keyboard's own open-in-new.
      */}
      {picker.clearHref !== null && (
        <a
          className="tasks-picker-off"
          href={picker.clearHref}
          aria-label={labels.clear}
          title={labels.clear}
          onClick={handleVisit(picker.clearHref, onChoose)}
          data-testid={`files-picker-off-${id}`}
        >
          <i className="fas fa-xmark" aria-hidden="true" />
        </a>
      )}

      {/*
        ⚠️ THE PANEL IS ALWAYS IN THE DOCUMENT, AND `hidden` WHEN SHUT — the
        shape `files.blade.php` had, restored. It is not a rendering
        preference: `app.css`'s toolbar rule is
        `.tasks-toolbar > .tasks-picker:has(> [data-picker-panel]) { display: contents }`,
        so a picker whose panel is absent — or present without the attribute —
        never becomes `display: contents`, stays a flex item of its own, and
        falls to the default `order: 0` while `.tasks-segmented` sits at 1.
        That stylesheet's own comment describes exactly what then happens:
        "all three fell to the default 0 and dealt themselves in front of the
        tab strip". Measured before this: the tab strip started at x=379.1
        against Blade's 258, with the three pickers left of it instead of
        right.
      */}
      <div className="tasks-picker-panel" data-picker-panel={`tasks-files-${id}-btn`} hidden={!open} data-testid={`files-picker-panel-${id}`}>
        <div className="tasks-picker-head">
          <span className="tasks-picker-title">{picker.title}</span>

          <button
            className="tasks-picker-close"
            type="button"
            aria-label={labels.closePanel}
            title={labels.closePanel}
            onClick={onToggle}
            data-testid={`files-picker-close-${id}`}
          >
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </div>

        {picker.choices.map((choice) => (
          <div key={choice.key} className={`tasks-group-row${choice.current ? ' is-current' : ''}`}>
            <a
              className="tasks-group-option"
              href={choice.href}
              aria-current={choice.current ? 'true' : undefined}
              onClick={handleVisit(choice.href, onChoose)}
              data-testid={`files-choice-${id}-${choice.key}`}
            >
              {choice.glyph !== null && <i className={choice.glyph} aria-hidden="true" />}
              {choice.label}
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}

/** `new FormData(form)` read as a query string, without leaning on a `URLSearchParams(FormData)` overload the DOM types do not carry. */
function formToQuery(form: HTMLFormElement): string {
  const params = new URLSearchParams();

  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string') {
      params.append(key, value);
    }
  });

  return params.toString();
}

export function FilesToolbar({ tabs, pickers, clearHref, search, labels, layout, chooseLayout, onNavigate }: {
  tabs: React.ReactNode;
  pickers: { type: FilesPicker; uploader: FilesPicker | null; sort: FilesPicker };
  clearHref: string | null;
  search: FilesSearch;
  labels: FilesLabels;
  layout: 'grid' | 'list';
  chooseLayout(layout: 'grid' | 'list'): void;
  onNavigate(href: string): void;
}) {
  const [openPicker, setOpenPicker] = useState<PickerKey | null>(null);

  /**
   * ⚠️ PICKING SHUTS THE PANEL, which is what a Blade page got for free and an
   * Inertia one does not. Every choice here used to navigate — a whole new
   * document, and no panel survives that. These visits keep the screen mounted
   * (`preserveState`, so the open dialog and the scroll survive a filter), so
   * the panel a reader has just finished with stays on screen sitting over the
   * list it was narrowing. `toolbar-picker.js` says the same thing in its own
   * `data-picker-closes`: "except where picking is the whole errand".
   */
  const choose = (href: string): void => {
    setOpenPicker(null);
    onNavigate(href);
  };
  const [searchValue, setSearchValue] = useState(search.value);

  // A picker or the clear link can change `search.value` (a filter change
  // rides the same query string) while this container stays mounted — see
  // this file's own docblock on `preserveState`. Re-sync the field from the
  // fresh prop rather than the `defaultValue` a remount would need instead.
  useEffect(() => {
    setSearchValue(search.value);
  }, [search.value]);

  // One open at a time, closed on an outside press and on Escape —
  // page 3's `DeferChoices` lesson, restated for this toolbar's own three
  // pickers. Unlike the mast's popovers (`MastHost.tsx`) no focus is
  // returned on either path, matching `DeferChoices`'s own precedent.
  useEffect(() => {
    if (openPicker === null) {
      return undefined;
    }

    function inside(target: EventTarget | null): boolean {
      return target instanceof Element && target.closest('[data-testid^="files-picker"]') !== null;
    }

    function onPointerDown(event: PointerEvent): void {
      if (!inside(event.target)) {
        setOpenPicker(null);
      }
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setOpenPicker(null);
      }
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openPicker]);

  return (
        <div className="tasks-toolbar" data-testid="files-toolbar">
          {tabs}

          <span className="tasks-toolbar-break" aria-hidden="true" />

          <Picker
            id="type"
            picker={pickers.type}
            open={openPicker === 'type'}
            labels={labels}
            onToggle={() => setOpenPicker((was) => (was === 'type' ? null : 'type'))}
            onChoose={choose}
          />

          {pickers.uploader !== null && (
            <Picker
              id="by"
              picker={pickers.uploader}
              open={openPicker === 'by'}
              labels={labels}
              onToggle={() => setOpenPicker((was) => (was === 'by' ? null : 'by'))}
              onChoose={choose}
            />
          )}

          <Picker
            id="sort"
            picker={pickers.sort}
            open={openPicker === 'sort'}
            labels={labels}
            onToggle={() => setOpenPicker((was) => (was === 'sort' ? null : 'sort'))}
            onChoose={choose}
          />

          {clearHref !== null && (
            <a
              className="tasks-files-clear"
              href={clearHref}
              data-testid="files-clear"
              onClick={handleVisit(clearHref, onNavigate)}
            >
              <i className="fas fa-xmark" aria-hidden="true" />
              {labels.clear}
            </a>
          )}

          <div className="tasks-toolbar-group">
            <form
              className="tasks-files-search"
              method="get"
              action={search.action}
              data-testid="files-search"
              onSubmit={(event) => {
                event.preventDefault();
                onNavigate(`${search.action}?${formToQuery(event.currentTarget)}`);
              }}
            >
              {search.hidden.map((field, index) => (
                <input key={index} type="hidden" name={field.name} value={field.value} />
              ))}

              <i className="fas fa-magnifying-glass" aria-hidden="true" />
              <input
                className="tasks-files-search-input"
                type="search"
                name="fq"
                value={searchValue}
                placeholder={labels.search}
                aria-label={labels.search}
                onChange={(event) => setSearchValue(event.target.value)}
                data-testid="files-search-input"
              />
              <button className="tasks-files-search-go" type="submit" aria-label={labels.search} data-testid="files-search-go">
                <i className="fas fa-arrow-right" aria-hidden="true" />
              </button>
            </form>

            <div className="tasks-files-layout" role="group" aria-label={labels.layoutGrid} data-testid="files-layout">
              <button
                className={`tasks-files-layout-btn${layout === 'grid' ? ' is-on' : ''}`}
                type="button"
                aria-pressed={layout === 'grid'}
                aria-label={labels.layoutGrid}
                onClick={() => chooseLayout('grid')}
                data-testid="files-layout-grid"
              >
                <i className="fas fa-grip" aria-hidden="true" />
              </button>
              <button
                className={`tasks-files-layout-btn${layout === 'list' ? ' is-on' : ''}`}
                type="button"
                aria-pressed={layout === 'list'}
                aria-label={labels.layoutList}
                onClick={() => chooseLayout('list')}
                data-testid="files-layout-list"
              >
                <i className="fas fa-list" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
  );
}
