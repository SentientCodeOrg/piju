/**
 * Task — the page frame for `/t/{task}`, work surfaces page 10's own route.
 * Everything this screen draws is `TaskSurface`
 * (`resources/js/web/app/task/TaskSurface.tsx`) — that file's own docblock
 * is now the record of what the container does, why, and every reported gap
 * a reviewer checks against; this one is left with only what is true of the
 * PAGE, and never true of the panel stage 2 mounts beside it:
 *
 *   - the document's own chrome — `useChrome(url, title, null)` (the tab's
 *     name; a panel names no document) and the flash seam via `useFlash`,
 *     which reads `props.flash`, a screen-level prop a panel never receives;
 *   - `<AppBarPage>` and its board-naming `heading` — see the comment beside
 *     it below for why that prop exists instead of `title`/`chips`;
 *   - the three frame answers `TaskSurface` asks for, lifted out to here
 *     verbatim rather than inlined in its own body: `refresh` re-asks
 *     Inertia for the props a write changed
 *     (`router.visit(window.location.href, { only, preserveState: true,
 *     preserveScroll: true, preserveUrl: true })`, unchanged from before this
 *     file split in two); `onOpenTask` is a plain full navigation
 *     (`router.visit(\`/t/${id}\`)`) to another task's own page; `onLeave` is
 *     what a delete leaves this screen doing once there is nothing left to
 *     show — `window.location.assign` to the task's own board, or `/`
 *     without one.
 *
 * ⚠️ `spacePath()` LIVES IN `TaskSurface.tsx`, NOT HERE, EVEN THOUGH THIS
 * FRAME CALLS IT TWICE (the heading link below, and `onLeave`) — the survey
 * behind this split listed it as moving there unchanged alongside the rest
 * of the surface's own helpers, and the AppBarPage heading was frozen as
 * frame-only work only afterwards. Importing it back rather than forking a
 * second copy is what keeps both call sites (this one and the surface's own
 * download/board links) agreeing on the same slug rule.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import type { AppScreenProps } from '../../app/types';
import TaskSurface, { spacePath, type TaskSurfaceData } from '../../app/task/TaskSurface';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import { t } from '../../t';

interface Props extends AppScreenProps, TaskSurfaceData {}

export default function Task(props: Props): React.ReactElement {
  const { title, url, flash: flashed, appShell, bodyClass, schedule, ...screen } = props;
  const task = screen.task;

  void appShell;
  void bodyClass;

  useChrome(url, title, null);
  useFlash(flashed);

  const refresh = (only: string[]): void => {
    router.visit(window.location.href, { only, preserveState: true, preserveScroll: true, preserveUrl: true });
  };

  const onOpenTask = (id: number): void => {
    router.visit(`/t/${id}`);
  };

  const onLeave = (): void => {
    window.location.assign(task.space !== null ? spacePath(task.space.id, task.space.name) : '/');
  };

  return (
    <>
      {/*
       * ⚠️ FIXER ROUND — DEFECT 5. `git show HEAD:resources/views/app/task.
       * blade.php`, lines 42-52: "THE BAR NAMES THE BOARD AND THE PANEL
       * NAMES THE TASK, because between them they were naming the task
       * twice … a renamed task kept its old name up here until the reader
       * refreshed." `heading`, not `chips` — `chips` still portals into
       * `.app-bar-chips`, and `.app-bar-title-link` is scoped OUT of that
       * selector on purpose (`app-chrome.css:629`'s own comment: "NOT
       * `.app-bar-link`. That one is scoped to `.app-bar-chips`"). Passing
       * `heading` also means `AppBarPage` draws no `<h1>{title}</h1>` at
       * all — the task's own name is the field in the panel below, and
       * printing it twice up here is the exact bug this restores the fix
       * for. `title` still names the document tab only (`useChrome`, above).
       */}
      <AppBarPage
        title={title}
        heading={
          task.space !== null ? (
            <a className="app-bar-title-link" href={spacePath(task.space.id, task.space.name)}>
              {/* ⚠️ A GENERIC GLYPH, NOT `app.partials.space-glyph` — the
                  frozen wire's `task.space` carries only `{id, name,
                  personal}`, no icon/emoji/photo field for that partial's
                  own three-way choice to read. Reported rather than
                  invented: this is `SpaceGlyph`'s own bare fallback class,
                  drawn for every board regardless of what face it actually
                  wears. */}
              <i className="fas fa-table-columns" aria-hidden="true" />
              <span>{task.space.name}</span>
            </a>
          ) : (
            <span>{t('no_space')}</span>
          )
        }
      />

      <TaskSurface
        data={{ ...screen, schedule }}
        refresh={refresh}
        onOpenTask={onOpenTask}
        onLeave={onLeave}
        frame="page"
      />
    </>
  );
}
