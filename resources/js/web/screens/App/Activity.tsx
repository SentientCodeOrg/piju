/**
 * Activity — the container half. Everything between the app bar and the page
 * edge below the toolbar and the filter card is `ActivityView`, imported from
 * the barrel at `../../../ui/app` rather than from its own file (see that
 * barrel's own docblock for why) — a Tier A component that takes props and
 * callbacks and knows nothing below, mirroring `Stats.tsx` next door. Two Tier
 * B leaves sit beside this file under `../../app/`: `ViewSwitch` (the board's
 * tab strip, which needs a real `<Link>`) and `ActivityFilters` (the three
 * `<select>`s, which need a real DOM control `@piju/ui` does not have yet).
 * `ActivityController::index()`/`forSpace()` and `App\Services\ActivityScreen`
 * already built every sentence, date, glyph and href this screen draws — see
 * `scratchpad/activity-props-contract.md` — so this file moves no data of its
 * own, only Inertia, the "seen" mark's read side, and the handful of things a
 * Tier A view cannot resolve by itself: a glyph class, and which of two
 * transports a link uses.
 *
 * ⚠️ ONE CONTAINER, TWO ENTRY POINTS, EXACTLY AS THE CONTRACT SAYS. `space`
 * being `null` or not is the one discriminator between `/activity` (the whole
 * record) and `/spaces/{id}?view=activity` (one board's tab) — never a second
 * prop, never a route check. `tabs`/`lensNote` already arrive shaped for
 * whichever entry point sent them (`tabs` is always `null` off a board,
 * `lensNote` is always `null` on one), so this file only draws what it is
 * handed.
 *
 * ⚠️ THE MASTHEAD STAYS HERE, ON PURPOSE, THE WAY IT STAYS IN `Stats.tsx` AND
 * `Trash.tsx`. `AppBarPage` portals into anchors the shell's bar draws —
 * `ReactDOM.createPortal` has no native counterpart at all. Reproduced class
 * for class from `activity.blade.php`'s own `<x-app-bar>`: the window chip, a
 * `.dot` and the last-looked chip when `chips.lastLooked` is not null. No
 * actions — the Blade masthead had none either; "Show more" and the filters
 * are in the body, not the bar.
 *
 * ⚠️ NO RAIL KEY ON A BOARD TAB. `useChrome(url, title, space === null ?
 * 'activity' : null)` — on `/activity` this names the rail's own item; on a
 * board tab naming nothing lets the shell's path rule (`chrome/lights.ts`,
 * `lightsFor()`) light the board's own pin from `url` instead, exactly as
 * every other `?view=` tab does (Trash's board tab does the same by never
 * passing a key it does not have one for). ⚠️ Read `lights.ts` before changing
 * this: `here.keys === null` is what tells the shell "guess from the path",
 * and an explicit empty set (`[]`) would tell it "light nothing", which is not
 * this page's rule.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM THE WIRE TO THE VIEW, same as
 * `Stats.tsx`. Every glyph in `ActivityProps` (and its bundles) travels as a
 * full Font Awesome class string, because Tier A cannot draw an `<i>` itself.
 *
 * ⚠️ THE FRAME IS THE BLADE PAGE'S FRAME, CLASS FOR CLASS: `.tasks-shell
 * .tasks-shell--page`, a `.tasks-toolbar` holding the view switch only when
 * `tabs !== null`, then `.tasks-pane .tasks-pane--stack .tasks-activity`. The
 * one rule `app-activity.css` declared on that last class —
 * `--stack-gap: 14px` — travels as an inline custom property, because the
 * stylesheet declaring it is deleted at this same flip; `.tasks-pane--stack`
 * in `app-shell.css` still reads the property off whichever element sets it
 * (`margin-top: var(--stack-gap, 0)` on `* + *`), so nothing else has to move.
 *
 * ⚠️ TWO DESTINATIONS, TWO CALLBACKS, PER THE CONTRACT'S OWN SPLIT. `visit`
 * (an Inertia GET, `router.visit`) is every link that is this page under
 * another question: the lens note's clear, a filter change, an actor name, a
 * board chip, "Show everyone", "Everything". `open`
 * (`window.location.assign`) is a Blade destination — a row's subject, a task
 * or a board. Neither callback inspects an href; the view decides which one
 * fires by the link's own role, never by looking at the string.
 *
 * ⚠️ PAGING IS `router.visit`, NEVER `router.reload` — THE SYNC STREAM, NOT
 * THE ASYNC ONE. `router.reload()` is `router.ts`'s own `doReload()`, which
 * spreads `...options` and only THEN sets `async: true` after it — a caller
 * cannot opt back into the sync stream by passing `async: false`, because the
 * spread order throws that choice away. The async stream is `requestStream.ts`'s
 * `{ maxConcurrent: Infinity, interruptible: false }`: nothing about it ever
 * calls `interruptInFlight()`, so a "Show more" already in flight keeps
 * running after a filter change starts a second, unrelated visit. Worse,
 * `response.ts`'s `shouldSetPage()` — the guard deciding whether a response
 * still belongs on screen — compares `origin` and `pathname` only, never the
 * query string, so the stale filtered-OUT page's response passes the guard
 * anyway and its `Inertia::merge` appends the OLD query's rows under the NEW
 * query's list. `router.visit(window.location.href, { only: ['bundles',
 * 'cursor'], data: { cursor }, preserveUrl, preserveScroll, preserveState,
 * … })` uses the SYNC stream instead — `{ maxConcurrent: 1, interruptible:
 * true }` — and `visit()` calls `this.syncRequestStream.interruptInFlight()`
 * before every non-async visit, so a filter change cancels the in-flight page
 * rather than racing it. `preserveScroll`/`preserveState` are passed
 * explicitly here because `reload()` used to force both for free as part of
 * the same spread-after trick that broke `async`; plain `visit()` does
 * neither unless told to.
 *
 * ⚠️ A CANCELLED VISIT FIRES `onFinish`, NOT `onNetworkError` — checked
 * against `request.ts`. `Request.cancel()` (core's own method, invoked by
 * `RequestStream.interruptInFlight()`) calls `fireFinishEvents()` directly,
 * the same per-visit `onFinish` a request that actually completed gets; the
 * `HttpCancelledError` its `send()` would otherwise catch never reaches the
 * `onNetworkError` branch at all, because `cancel()` aborts the request
 * before `send()`'s promise chain gets there. So the filter change that
 * interrupts a stale "Show more" does not flash `labels.loadFailed` — only a
 * request that truly never answered does. `setLoading(false)` is therefore
 * reached on every path — finished, cancelled, or failed — and the button
 * never wedges disabled.
 *
 * ⚠️ PAGING IS STILL A PARTIAL RELOAD OF THIS SAME PAGE, NOT A FETCH OF
 * `/activity/rows` — that route is gone (see the controller and the props
 * contract). `only` names exactly the two props whose closures must run —
 * `filters`/`tabs`/`lensNote` stay unresolved, so paging never pays for the
 * board picker's query — and the server appends through `Inertia::merge`
 * rather than replacing, so this file never re-derives day headings itself;
 * `ActivityView` already holds every bundle it has drawn. `preserveUrl` is
 * what keeps the address bar on this page rather than jumping to
 * `?cursor=…`, the same way a browser back to this screen must reopen at the
 * top the record was scrolled to, not at the last cursor asked for.
 *
 * ⚠️ THE FAILURE HOOK IS `onHttpException`/`onNetworkError`, NOT
 * `router.on('exception', …)` — THAT EVENT DOES NOT EXIST. Checked against
 * `node_modules/@inertiajs/core` 3.7.0: its `GlobalEventsMap` names `before`,
 * `start`, `progress`, `finish`, `cancel`, `success`, `error`, `httpException`,
 * `networkError`, `flash`, `beforeUpdate`, `navigate`, `clientVisit`,
 * `prefetching`, `prefetched`, `location` — no `exception`, and `error` is
 * fired for a page's own *validation* errors (`page.props.errors`), which this
 * screen has none of. What a failed visit actually needs is `onHttpException`
 * (the server answered, badly — a 500) and `onNetworkError` (it never answered
 * at all), and both are ordinary TYPED per-visit callbacks on `VisitOptions`
 * itself (`VisitCallbacks` in `types.d.ts`), not a global event this file
 * would have to subscribe to and remember to unsubscribe from — passing them
 * on the `visit()` call scopes them to this one visit for free.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { ActivityView, LensNote, type ActivityProps } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { ActivityFilters } from '../../app/ActivityFilters';
import { ViewSwitch } from '../../app/ViewSwitch';
import type { AppScreenProps } from '../../app/types';
import { flash as say } from '../../seams';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps, ActivityProps {}

export default function Activity({
  title,
  url,
  flash,
  appShell,
  bodyClass,
  space,
  bundles,
  cursor,
  chips,
  narrowed,
  empty,
  filters,
  tabs,
  lensNote,
  labels,
}: Props): React.ReactElement {
  // `appShell`/`bodyClass` ride in on `AppScreenProps` and are read by the
  // layout, never by the screen — named here only so they are not silently
  // dropped from `Props` by a future edit that spreads it.
  void appShell;
  void bodyClass;

  useChrome(url, title, space === null ? 'activity' : null);
  useFlash(flash);

  const [loading, setLoading] = useState(false);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;
  const visit = (href: string): void => router.visit(href);
  const open = (href: string): void => window.location.assign(href);

  const more = (): void => {
    if (cursor === null || loading) return;

    router.visit(window.location.href, {
      only: ['bundles', 'cursor'],
      data: { cursor },
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
      onStart: () => setLoading(true),
      onFinish: () => setLoading(false),
      onHttpException: () => say(labels.loadFailed, 'danger'),
      onNetworkError: () => say(labels.loadFailed, 'danger'),
    });
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{chips.window}</span>
            {chips.lastLooked !== null && (
              <>
                <span className="dot" />
                <span>{chips.lastLooked}</span>
              </>
            )}
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        {tabs !== null && (
          <div className="tasks-toolbar">
            <ViewSwitch tabs={tabs} />
          </div>
        )}

        <div className="tasks-pane tasks-pane--stack tasks-activity" style={{ ['--stack-gap' as string]: '14px' }}>
          {lensNote !== null && (
            <LensNote
              text={lensNote.text}
              clearLabel={lensNote.clear.label}
              icon={icon('fas fa-building')}
              clearIcon={icon('fas fa-xmark')}
              onClear={() => visit(lensNote.clear.href)}
            />
          )}

          <ActivityFilters filters={filters} onVisit={visit} />

          <ActivityView
            bundles={bundles}
            cursor={cursor}
            narrowed={narrowed}
            empty={empty}
            labels={labels}
            loading={loading}
            icon={icon}
            onVisit={visit}
            onOpen={open}
            onMore={more}
          />
        </div>
      </div>
    </>
  );
}
