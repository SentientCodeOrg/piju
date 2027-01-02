/**
 * The account menu: the avatar button, and the panel it opens.
 *
 * ⚠️ `data-chrome-react` IS WHAT KEPT `user-menu.js` OFF THIS MENU, AND THAT
 * MODULE IS NOW GONE. `resources/js/user-menu.js` was loaded on every page,
 * Blade and Inertia alike, and found a dropdown by `.user-menu-dropdown`
 * alone — it had no way to know a React tree drew this particular one. Its own
 * selector was `.user-menu-dropdown:not([data-chrome-react])`, so the attribute
 * here was the other half of that contract: without it a click on this button
 * would have toggled twice — once by this component's own state, once by the
 * vanilla script's document listener walking `.user-menu-dropdown.open` — and
 * landed wherever the last writer left it. Round 6 (2026-09-18) deleted the
 * module: every menu in the product is this component, so its selector could
 * never match anything again.
 *
 * ⚠️ THE ATTRIBUTE STAYS, AND IS NOT DECORATION. `web/settings/capture.ts`
 * still closes an open account menu from outside this tree and finds it by
 * `.user-menu-dropdown`; the mark is how anything looking at that class can
 * tell React owns the state behind it rather than a document listener.
 *
 * ⚠️ THE OPEN STATE IS THIS COMPONENT'S, PORTED FROM A DOCUMENT LISTENER TO
 * ONE OF ITS OWN. `user-menu.js` bound one delegated `click` (and one
 * `keydown`) listener for the document's whole lifetime and read classes
 * off the DOM to decide what is open; this component keeps `open` and
 * `languageOpen` in state instead and registers its own `click`/`keydown`
 * listeners only while `open` is true, removing them the moment it closes —
 * the same lifetime the vanilla script gives its own effect on the page, just
 * scoped to this instance rather than to every dropdown in the document.
 * Closing on an outside click, replicated from the same fall-through: a click
 * that is not on the button, not inside the language submenu (whose buttons
 * must post natively) and not on the language row itself closes both `open`
 * flags — including a click on `.menu-item` or the theme buttons, which is
 * the vanilla script's own behaviour, not an oversight here.
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

import { openBugReport, useBugReportAvailable } from '../bug-report/useBugReportOpen';
import { startTour, useTourAvailable } from '../tour/tourStore';
import { readSettingsOpen, subscribeSettingsOpen } from '../settings/open';
import { t } from '../t';

import type { ChromeUser } from './types';

/** How a link that answers an Inertia visit is drawn: the web passes Inertia's
    `<Link>` (`UserMenu.tsx`); the desktop, which may bundle no `@inertiajs`
    module (`apps/desktop/src/__tests__/noInertia.test.ts`), passes a plain `<a>`. */
export type UserMenuLink = React.ComponentType<{ href: string; className: string; 'aria-label'?: string; children: React.ReactNode }>;

export interface UserMenuProps {
  user: ChromeUser;
  /** Draw the trigger as the sidebar's full-width identity card (avatar +
      name + plan badge + team row) instead of the bar's small avatar button.
      The dropdown panel itself is identical either way. */
  card?: boolean;
  /** Suffix appended to this instance's element ids. Two <UserMenu> now mount
      on the same page (the bar's and the sidebar's) and duplicate DOM ids are
      invalid — defaults to '' so the bar's existing instance is unaffected. */
  idSuffix?: string;
}

/**
 * One of the three account shortcuts: an Inertia `<Link>` when its
 * destination answers an Inertia visit, a plain `<a>` otherwise —
 * `RailLink`'s rule (`Rail.tsx:279`), restated for this menu's own links.
 */
function AccountLink({
  Link,
  url,
  className,
  ariaLabel,
  children,
}: {
  Link: UserMenuLink;
  url: { href: string; inertia: boolean; external?: boolean };
  className: string;
  ariaLabel?: string;
  children: React.ReactNode;
}): React.ReactElement {
  if (url.inertia) {
    return (
      <Link href={url.href} className={className} aria-label={ariaLabel}>
        {children}
      </Link>
    );
  }

  return (
    <a href={url.href} target={url.external ? '_blank' : undefined} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  );
}

/** Imperative escape hatch for a host that must close this menu from outside
    a press this component itself would recognise as "outside" — the desktop's
    `AccountMenu.tsx` closes it after opening the language row's own URL in
    the browser, a press its own outside-click listener never sees. */
export interface UserMenuHandle {
  close(): void;
}

export const UserMenuView = forwardRef<UserMenuHandle, UserMenuProps & { Link: UserMenuLink }>(function UserMenuView({ user, card = false, idSuffix = '', Link }, ref): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const languageRef = useRef<HTMLFormElement>(null);

  useLayoutEffect(() => {
    if (!languageOpen) return;

    function placeLanguage(): void {
      const panel = languageRef.current;
      if (!panel?.parentElement) return;
      const anchorTop = panel.parentElement.getBoundingClientRect().top;
      const top = Math.max(8, Math.min(anchorTop, window.innerHeight - panel.offsetHeight - 8));
      panel.style.top = `${top - anchorTop}px`;
    }

    placeLanguage();
    window.addEventListener('resize', placeLanguage);
    window.addEventListener('scroll', placeLanguage, true);
    return () => {
      window.removeEventListener('resize', placeLanguage);
      window.removeEventListener('scroll', placeLanguage, true);
    };
  }, [languageOpen]);

  const closeAll = useCallback((): void => {
    setOpen(false);
    setLanguageOpen(false);
  }, []);

  useImperativeHandle(ref, () => ({ close: closeAll }), [closeAll]);

  // ⚠️ `useLayoutEffect`, NOT `useEffect`. A plain effect is scheduled after
  // paint, on its own turn of the microtask queue; a click that opens the
  // menu and a later click or keypress can both be part of the same test's
  // (or the same frame's) synchronous work, and the listener needs to be on
  // the document before either happens. A layout effect commits with the DOM
  // change that made `open` true, not after it.
  useLayoutEffect(() => {
    if (!open) return undefined;

    function onDocumentClick(event: MouseEvent): void {
      const target = event.target as HTMLElement;

      // The button toggles itself, above; nothing to do here.
      if (target.closest('.user-menu-button')) return;

      // ⚠️ THE SUBMENU IS INSIDE THE ROW THAT OPENS IT, so this test comes
      // first: without it, choosing a language would close the list that was
      // offering it before the form had a chance to submit.
      if (target.closest('.language-submenu')) return;

      // The row toggles its own submenu, above; nothing to do here.
      if (target.closest('.language-menu-item')) return;

      // A click anywhere else — including on a menu item that navigates, or
      // on one of the theme buttons — closes the panel.
      closeAll();
    }

    document.addEventListener('click', onDocumentClick);

    return () => document.removeEventListener('click', onDocumentClick);
  }, [open, closeAll]);

  useLayoutEffect(() => {
    if (!open) return undefined;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;

      // ⚠️ THIS LISTENER ONLY EXISTS WHILE THE MENU IS OPEN, so it is always
      // closing one here — `preventDefault()` stops an open task drawer
      // (`views/DrawerFrame.tsx`'s own Escape listener, which skips only
      // `defaultPrevented` events) from also closing on the same keypress.
      event.preventDefault();
      closeAll();
      buttonRef.current?.focus();
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeAll]);

  /**
   * ⚠️ THE STORE, NOT ONLY THIS COMPONENT'S OWN CLICK LISTENERS ABOVE —
   * mirrors `MoreSheet.tsx`'s own subscription to the same store, for the
   * same reason. `capture.ts` closes THIS menu by hand when it claims a click
   * on one of ITS OWN links (its own docblock: `stopPropagation()` denies the
   * `onDocumentClick` listener above the chance to run), but a settings link
   * opened from anywhere else — a phone's `MoreSheet`, another `<UserMenu>`
   * on the page, `openSettings()` called directly — never touches this
   * component's own `open` state at all, so without this it stays open behind
   * the dialog. Only the closed → open edge matters: a tab switch inside an
   * already-open dialog is not a reason to close this menu, and neither is
   * the dialog closing.
   */
  useEffect(() => {
    let wasOpen = readSettingsOpen().tab !== null;

    return subscribeSettingsOpen(() => {
      const isOpen = readSettingsOpen().tab !== null;

      if (isOpen && !wasOpen) closeAll();

      wasOpen = isOpen;
    });
  }, [closeAll]);

  const photo = user.photo;
  const ws = user.workspace ?? null;
  const reportable = useBugReportAvailable();
  const tourable = useTourAvailable();
  const wrapperClass = `user-menu-dropdown js-user-menu${open ? ' open' : ''}${card ? ' is-card' : ''}`;

  return (
    <div className={wrapperClass} data-chrome-react>
      {/* ⚠️ THE FACE, NOT A HAMBURGER — see user-menu.blade.php's own note.
          Tooltip through `data-tip` (`web/tooltip.ts`). */}
      <button
        ref={buttonRef}
        type="button"
        className="user-menu-button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={`userMenu${idSuffix}`}
        // ⚠️ CARD MODE GETS `aria-label`, NOT `data-tip`. A collapsed rail
        // hides `.app-sidebar-user-said` (user-menu.css's `.is-rail-collapsed`
        // rule), which is this button's only visible name in card mode — bar
        // mode instead relies on `RailLink`'s pattern of a tooltip that only
        // appears while collapsed, but this component has no `collapsed` prop
        // to replicate that with. `aria-label` always wins over visible text
        // in the accessibility tree, so it costs nothing while the rail is
        // open and the name is on screen too.
        aria-label={card ? user.name : undefined}
        onClick={() => setOpen((was) => !was)}
        {...(card ? {} : { 'data-tip': user.labels.account, 'data-tip-pos': 'bottom' })}
      >
        <span className={photo !== null ? 'user-avatar is-photo' : 'user-avatar'} aria-hidden="true">
          {photo !== null && <img className="user-avatar-img" src={photo} alt="" width={30} height={30} loading="lazy" />}
          <span className="user-avatar-letters">{user.initials}</span>
        </span>
        {card ? (
          <span className="app-sidebar-user-said">
            <span className="app-sidebar-user-name">{user.name}</span>
            {ws !== null && <span className="tasks-chip app-sidebar-user-plan">{ws.planLabel}</span>}
          </span>
        ) : (
          <span className="uk-hidden">{user.labels.account}</span>
        )}
      </button>

      {/* ⚠️ A SIBLING OF THE BUTTON, NOT A CHILD OF IT — and outside `.user-menu`
          below, too. An `<a>`/`<Link>` nested inside a `<button>` is invalid
          HTML; browsers resolve it by closing the button early, which breaks
          the click target. It has to sit outside the dropdown panel as well,
          since it must read without opening the menu. */}
      {/* ⚠️ `AccountLink`, NOT A HAND-ROLLED `<Link>`/`<a>` BRANCH — `ws.team`
          is already the `{href, inertia}` shape the helper wants. Same
          `aria-label` reasoning as the trigger button above: a collapsed
          rail hides this row's `<span>{label}</span>` (user-menu.css's
          `.is-rail-collapsed .app-sidebar-user-team span` rule) and it has
          no other visible name. */}
      {card && ws !== null && ws.team !== null && (
        <AccountLink Link={Link} url={ws.team} className="app-sidebar-link app-sidebar-user-team" ariaLabel={ws.team.label}>
          <i className={ws.team.icon} aria-hidden="true" />
          <span>{ws.team.label}</span>
        </AccountLink>
      )}

      <div className="user-menu" id={`userMenu${idSuffix}`}>
        {/* ⚠️ SKIPPED IN CARD MODE, NOT DELETED — the bar's panel still needs
            it: the bar's trigger is an unlabelled 30px avatar, so this header
            is the only place a bar reader ever sees their own name written
            out. In card mode the trigger itself already carries the name
            (`.app-sidebar-user-said`, just above), so repeating it here read
            as the same fact twice, ~44px apart, on a menu already narrow
            enough that the repetition was the first thing that stood out.
            ⚠️ THE LETTERS SIT UNDER THE PHOTO, NOT INSTEAD OF IT — same
            markup as the button's own avatar, and the same reason: a photo
            that 404s or is still loading leaves the fallback already drawn. */}
        {!card && (
          <div className="user-info-section">
            <span className={photo !== null ? 'user-avatar is-photo' : 'user-avatar'} aria-hidden="true">
              {photo !== null && <img className="user-avatar-img" src={photo} alt="" width={36} height={36} loading="lazy" />}
              <span className="user-avatar-letters">{user.initials}</span>
            </span>
            <span className="user-identity">
              <span className="user-name">{user.name}</span>
            </span>
          </div>
        )}

        <div className="menu-items">
          <AccountLink Link={Link} url={user.urls.profile} className="menu-item">
            <i className="fas fa-user-edit" />
            <span>{user.labels.profile}</span>
          </AccountLink>

          {user.urls.security !== null && (
            <AccountLink Link={Link} url={user.urls.security} className="menu-item">
              <i className="fas fa-shield-halved" />
              <span>{user.labels.security}</span>
            </AccountLink>
          )}

          <AccountLink Link={Link} url={user.urls.appearance} className="menu-item">
            <i className="fas fa-sliders" />
            <span>{user.labels.appearance}</span>
          </AccountLink>

          {((user.links ?? []).length > 0 || reportable || tourable) && <div className="menu-divider" />}

          {(user.links ?? []).map((link) => (
            <AccountLink Link={Link} key={link.key} url={link} className="menu-item">
              <i className={link.icon} />
              <span>{link.label}</span>
            </AccountLink>
          ))}

          {/* Drawn only while a `TourHost` can answer it, like the row below. */}
          {tourable && (
            <button type="button" className="menu-item tour-item"
              // The menu shuts under this row; the tour gives focus back to what held it.
              onClick={() => { buttonRef.current?.focus(); startTour(); }}>
              <i className="fas fa-signs-post" />
              <span>{t('tour_start')}</span>
            </button>
          )}

          {/* Where the floating bug button went: it covered row actions on
              every page. Drawn only while a `BugReportHost` can answer it;
              the click falls through to the outside-click close above. */}
          {reportable && (
            <button type="button" className="menu-item bug-report-item" onClick={() => openBugReport()}>
              <i className="fas fa-bug" />
              <span>{t('bugreport_button')}</span>
            </button>
          )}

          <div className="menu-divider" />

          {/* ⚠️ A FORM, NOT A LIST OF LINKS — changing the language is a
              write, so each answer is a submit button; the hidden token is
              what `TransportInterceptor`-free native submits need, see
              user-menu.blade.php's own note on why this one learnt that the
              hard way. */}
          <div
            className={languageOpen ? 'menu-item language-menu-item open' : 'menu-item language-menu-item'}
            role="button"
            tabIndex={0}
            aria-expanded={languageOpen}
            aria-haspopup="true"
            onClick={() => setLanguageOpen((was) => !was)}
            onKeyDown={(event) => {
              // `role="button"` gets no native activation of its own — a real
              // `<button>` answers Enter/Space for free, this div does not.
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              setLanguageOpen((was) => !was);
            }}
          >
            <span className="current-language">
              <i className="fas fa-globe" />
              <span className="language-name">{user.labels.language}</span>
            </span>
            <i className="fas fa-chevron-right language-arrow" />
            <form ref={languageRef} className="language-submenu" id={`languageSubmenu${idSuffix}`} method="POST" action={user.urls.language}>
              <input type="hidden" name="_token" value={user.csrf} />
              {user.locales.map((locale) => (
                <button
                  key={locale.code}
                  type="submit"
                  name="locale"
                  value={locale.code}
                  className={locale.current ? 'language-submenu-item active' : 'language-submenu-item'}
                  aria-current={locale.current ? 'true' : undefined}
                  disabled={locale.disabledTitle !== undefined}
                  title={locale.disabledTitle}
                >
                  <span className="language-name">{locale.name}</span>
                  {locale.current && <i className="fas fa-check language-check" />}
                </button>
              ))}
            </form>
          </div>

          {/* ⚠️ A `<form role="group">`, NOT A `.menu-item` — three answers
              fit on one line, so each is a segment rather than a row of its
              own, and `user-menu.js` (deleted in round 6, 2026-09-18) knew
              nothing about this form on purpose: it posts on its own, and
              falling through to "close the panel" is correct for the way
              out. */}
          <form
            className="theme-menu-item"
            id={`themeRow${idSuffix}`}
            role="group"
            aria-label={user.labels.theme}
            method="POST"
            action={user.urls.theme}
          >
            <input type="hidden" name="_token" value={user.csrf} />
            <span className="current-theme">
              <i className="fas fa-circle-half-stroke" />
              <span className="theme-label">{user.labels.theme}</span>
            </span>
            <span className="theme-segment">
              {user.themes.map((theme) => (
                <button
                  key={theme.value}
                  type="submit"
                  name="theme"
                  value={theme.value}
                  className={theme.current ? 'theme-segment-item active' : 'theme-segment-item'}
                  aria-current={theme.current ? 'true' : undefined}
                >
                  {theme.current && <i className="fas fa-check theme-check" />}
                  <span className="theme-name">{theme.label}</span>
                </button>
              ))}
            </span>
          </form>

          <div className="menu-divider" />

          <form method="POST" action={user.urls.logout} className="logout-form">
            <input type="hidden" name="_token" value={user.csrf} />
            <button type="submit" className="menu-item logout-item">
              <i className="fas fa-sign-out-alt" />
              <span>{user.labels.signOut}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
});
