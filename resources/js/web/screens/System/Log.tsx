/**
 * System › Log: the tail of the application log, rendered.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The purge panel, the entry list
 * and each entry's disclosure are `../../../ui/system/LogView`, a Tier A
 * component that takes props and callbacks and knows nothing below. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and `Trash.tsx` for the
 * container/view rule this file follows.
 *
 * ⚠️ THE FILTER FORM IS DRAWN HERE, NOT IN THE VIEW. It is real DOM — a
 * `<select>`/`<select>`/`<input type="search">` — the Tier A view may not
 * touch, class-for-class with `system-log-body.blade.php`'s own `<form
 * class="tasks-log-filter">` so `app.css` styles it identically. The file
 * `<select>` is drawn only when there is more than one file, exactly as the
 * Blade did.
 *
 * ⚠️ THE FORM DOES NOT AUTO-SUBMIT ON CHANGE, MATCHING THE BLADE. Every field
 * is read uncontrolled, from the form's own inputs, only when the Filter
 * button is pressed (or Enter is struck) — never from React state on every
 * keystroke or selection.
 *
 * ⚠️ ALL THREE FIELDS ARE ALWAYS SENT, EMPTY OR NOT — exactly what a native
 * `<form method="GET">` submission produces, and what the Blade form
 * produced. `URLSearchParams` does this on its own: it never drops an
 * empty-valued entry, so there is nothing here filtering the three out
 * before they are joined into the query string.
 */

import { router } from '@inertiajs/react';
import React, { useRef } from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';
import { LogView, type LogEntry, type LogLabels } from '@piju/ui/components/system/LogView';

interface Props extends SystemScreenProps {
  entries: LogEntry[];
  files: string[];
  file: string;
  levels: string[];
  level: string;
  query: string;
  windowNote: string;
  cappedNote: string | null;
  dateline: string;
  labels: LogLabels;
}

export default function Log({
  title,
  url,
  flash,
  entries,
  files,
  file,
  levels,
  level,
  query,
  windowNote,
  cappedNote,
  dateline,
  labels,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-log']);
  useFlash(flash);

  const fileRef = useRef<HTMLSelectElement | null>(null);
  const levelRef = useRef<HTMLSelectElement | null>(null);
  const queryRef = useRef<HTMLInputElement | null>(null);

  const onFilter = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    const params = new URLSearchParams({
      file: fileRef.current?.value ?? file,
      level: levelRef.current?.value ?? '',
      q: queryRef.current?.value ?? '',
    });

    router.get(`/system/log?${params.toString()}`);
  };

  const onPurge = (target: string): void => {
    router.post('/system/log/purge', { file: target }, { preserveScroll: true });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <form className="tasks-log-filter" onSubmit={onFilter}>
          {files.length > 1 && (
            <select
              ref={fileRef}
              className="uk-select uk-form-small"
              name="file"
              aria-label={labels.fileLabel}
              defaultValue={file}
            >
              {files.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}

          <select
            ref={levelRef}
            className="uk-select uk-form-small"
            name="level"
            aria-label={labels.levelLabel}
            defaultValue={level}
          >
            <option value="">{labels.levelAny}</option>
            {levels.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <input
            ref={queryRef}
            className="uk-input uk-form-small"
            type="search"
            name="q"
            defaultValue={query}
            placeholder={labels.queryPlaceholder}
            aria-label={labels.queryPlaceholder}
            autoComplete="off"
            spellCheck={false}
          />

          <button className="nl-btn nl-btn-primary nl-btn-sm" type="submit">
            <i className="fas fa-filter" aria-hidden="true" />
            {labels.filter}
          </button>
        </form>

        <LogView
          entries={entries}
          file={file}
          windowNote={windowNote}
          cappedNote={cappedNote}
          labels={labels}
          purgeIcon={<i className="fas fa-eraser" aria-hidden="true" />}
          noteIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
          emptyIcon={<i className="fas fa-file-lines" aria-hidden="true" />}
          onPurge={onPurge}
        />
      </div>
    </>
  );
}
