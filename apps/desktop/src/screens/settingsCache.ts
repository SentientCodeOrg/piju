/**
 * `forgetSettings()` — every Settings tab's per-account cache, cleared at
 * sign-out next to `forgetPlace()` (`session/runtime.ts`). A separate file
 * from `Settings.tsx` on purpose: `SettingsMirror.tsx`/`SettingsEmail.tsx`/
 * `SettingsProfile.tsx` already import `bearerSender` FROM `Settings.tsx`,
 * so importing them back into it would be circular.
 *
 * ⚠️ M1 OF THE A3 REVIEW: `clearAllDrafts()` TOO. A half-typed subscription
 * URL — a credential — lives in `drafts.ts`'s module-level map, keyed by tab
 * name alone, never by account: signing out and into a different account used
 * to leave it right where the next account's `account-calendar-feeds:new-
 * subscription` form would read it back on mount (`useSettingsForm`'s own
 * `readDraft(tab) ?? initial` seed). `drafts.ts`'s own docblock used to say
 * "nothing in the product calls this" — that stopped being true here.
 */

import { forgetMirrorCache } from './SettingsMirror';
import { forgetEmailCache } from './SettingsEmail';
import { forgetProfileCache } from './SettingsProfile';
import { forgetCalendarFeedsCache } from './SettingsCalendarFeeds';
import { forgetWorkspaceCache } from './SettingsWorkspace';
import { forgetSpaceSettingsCache } from './SpaceSettingsHost';
import { clearAllDrafts } from '../../../../resources/js/web/settings/drafts';

export function forgetSettings(): void {
  forgetMirrorCache();
  forgetEmailCache();
  forgetProfileCache();
  forgetCalendarFeedsCache();
  forgetWorkspaceCache();
  forgetSpaceSettingsCache();
  clearAllDrafts();
}
