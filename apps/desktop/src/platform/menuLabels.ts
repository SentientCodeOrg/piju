/**
 * The host's app menu, in the loaded locale (B3 of
 * `dev-docs/2026-09-24-desktop-settings-and-language.md`). Keyed by Rust's own
 * item ids (`lib.rs`'s `install_menu`), which keep their English
 * until main answers. The predefined items (Undo, Copy, Hide, Minimize…) are
 * muda's own English titles, which AppKit does not translate: they are
 * relabelled too, under the stable keys Rust keeps their handles by.
 */
import { invoke } from '@tauri-apps/api/core';
import { t } from '../../../../resources/js/lang/store.js';

/** The version main's quiet check found, if any: "Check for Updates…" then reads "Update to PiJu X…". Set with `relabelMenus`. */
let updateVersion: string | null = null;
export function setMenuUpdateVersion(version: string | null): boolean {
  const changed = version !== updateVersion;
  updateVersion = version;
  return changed;
}

export function menuLabels(): Record<string, string> {
  const app = { app: 'PiJu' };
  return {
    'piju-menu-file': t('desktop_menu_file'),
    'piju-menu-edit': t('desktop_menu_edit'),
    'piju-menu-format': t('desktop_menu_format'),
    'piju-menu-go': t('desktop_menu_go'),
    'piju-menu-window': t('desktop_menu_window'),
    'piju-menu-help': t('desktop_menu_help'),
    'piju-about': t('desktop_menu_about', app),
    'piju-check-updates': updateVersion ? t('desktop_menu_update_to', { app: 'PiJu', version: updateVersion }) : t('desktop_menu_check_updates'),
    'piju-export-diagnostics': t('desktop_menu_export_diagnostics'),
    'piju-new-task': t('desktop_menu_new_task'),
    'piju-new-note': t('desktop_menu_new_note'),
    'piju-find': t('desktop_menu_find'),
    'piju-shortcuts': t('desktop_menu_shortcuts'),
    'piju-guide': t('desktop_menu_guide'),
    'piju-format-bold': t('md_bold'),
    'piju-format-italic': t('md_italic'),
    'piju-format-underline': t('md_underline'),
    'piju-format-highlight': t('md_highlight'),
    'piju-format-strikeThrough': t('md_strike'),
    'piju-format-p': t('md_paragraph'),
    'piju-format-h1': t('md_heading_1'),
    'piju-format-h2': t('md_heading_2'),
    'piju-format-h3': t('md_heading_3'),
    'piju-format-insertOrderedList': t('md_numbered_list'),
    'piju-format-insertUnorderedList': t('md_list'),
    'piju-format-checklist': t('md_checklist'),
    'piju-format-quote': t('md_quote'),
    'piju-format-code': t('md_code'),
    'piju-format-pre': t('md_code_block'),
    'piju-format-link': t('md_link'),
    'piju-settings': t('desktop_menu_settings'),
    'piju-back': t('menu_back'),
    'piju-forward': t('desktop_menu_forward'),
    // The Go screens say what the rail says (`workLabels.ts`).
    'piju-go-home': t('desktop_home'),
    'piju-go-mine': t('mobile_my_tasks'),
    'piju-go-notes': t('notes_index_title'),
    'piju-go-boards': t('boards'),
    'piju-go-plan': t('desktop_plan_title'),
    'piju-go-focus': t('focus_timer_focus_phase'),
    'piju-go-habits': t('habits'),
    'piju-close-window': t('desktop_menu_close_window'),
    'piju-autostart': t('desktop_menu_open_at_login'),
    'piju-quit': t('desktop_menu_quit', app),
    'piju-undo': t('desktop_menu_undo'),
    'piju-redo': t('desktop_menu_redo'),
    'piju-cut': t('desktop_menu_cut'),
    'piju-copy': t('desktop_menu_copy'),
    'piju-paste': t('desktop_menu_paste'),
    'piju-select-all': t('desktop_menu_select_all'),
    'piju-minimize': t('desktop_menu_minimize'),
    'piju-hide': t('desktop_menu_hide', app),
    'piju-hide-others': t('desktop_menu_hide_others'),
    'piju-show-all': t('desktop_menu_show_all'),
  };
}

/** Main's alone (`set_menu_labels` is granted to no other window); outside the host it answers nothing. */
export function relabelMenus(): Promise<void> {
  return invoke('set_menu_labels', { labels: menuLabels() }).then(() => undefined, () => undefined);
}
