import { useEffect, useRef } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { UserMenuView, type UserMenuHandle } from '../../../../resources/js/web/chrome/UserMenuView';
import type { DesktopLook } from '../look';
import type { DesktopAccount } from './types';

/**
 * The web's own account menu (`web/chrome/UserMenu.tsx`), mounted unchanged
 * as the rail's identity card — its open state, Escape, focus return and
 * outside click are that component's.
 *
 * ⚠️ WHAT IT DRAWS ARE LINKS AND NATIVE FORMS, AND THIS WINDOW MUST NEVER
 * FOLLOW EITHER — a followed `<a href>` or a posted form navigates the whole
 * app away (`rich/links.tsx`'s own note). So one capture-phase listener here
 * claims every press first: a link opens in the browser, Profile and Appearance
 * open this app's own Settings (Security stays in the browser, decision 8), the theme segment and Sign out run this app's own writes,
 * and a language in the row's submenu runs this app's own switch (B3).
 */
// The web's Inertia `<Link>` in plain clothes: this file's capture listener answers every press on it.
function PlainLink({ href, className, 'aria-label': label, children }: { href: string; className: string; 'aria-label'?: string; children: React.ReactNode }) {
  return <a href={href} className={className} aria-label={label}>{children}</a>;
}

export function AccountMenu({ account }: { account: DesktopAccount }) {
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<UserMenuHandle>(null);
  const current = useRef(account);
  current.current = account;

  useEffect(() => {
    const root = box.current!;
    function onPress(event: MouseEvent) {
      const { user, onAppearance, onProfile, onLanguage, onOpenStats, onWorkspace, onSignOut, onTheme } = current.current;
      const target = event.target as Element;
      const link = target.closest('a[href]');
      if (link) {
        event.preventDefault();
        const href = link.getAttribute('href') ?? '';
        const statsHref = (user.links ?? []).find(row => row.key === 'stats')?.href;
        const workspaceHref = (user.links ?? []).find(row => row.key === 'workspace')?.href;
        if (href === user.urls.appearance.href && onAppearance) onAppearance();
        else if (href === user.urls.profile.href && onProfile) onProfile();
        else if (href === statsHref && onOpenStats) onOpenStats();
        else if (href === workspaceHref && onWorkspace) onWorkspace();
        else void openUrl(href).catch(() => {});
        return;
      }
      if (event.type !== 'click') return;
      // The row itself opens its submenu (`UserMenuView`); an answer in it is
      // a form submit on the web, which here would navigate the whole window.
      const language = target.closest<HTMLButtonElement>('.language-submenu-item');
      if (language) {
        event.preventDefault();
        event.stopPropagation();
        menu.current?.close();
        if (!language.disabled && !language.classList.contains('active')) onLanguage?.(language.value);
        return;
      }
      const theme = target.closest<HTMLButtonElement>('.theme-segment-item');
      if (theme) {
        event.preventDefault();
        onTheme?.(theme.value as DesktopLook['theme']);
        return;
      }
      if (target.closest('.logout-item')) {
        event.preventDefault();
        onSignOut();
      }
    }
    // `auxclick` too: a middle click fires no `click`, as `rich/links.tsx` guards it.
    root.addEventListener('click', onPress, true);
    root.addEventListener('auxclick', onPress, true);
    return () => {
      root.removeEventListener('click', onPress, true);
      root.removeEventListener('auxclick', onPress, true);
    };
  }, []);

  return <div ref={box}><UserMenuView ref={menu} user={account.user} card idSuffix="-rail" Link={PlainLink} /></div>;
}
