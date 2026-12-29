/**
 * Whether this binary is the side-loaded "PiJu Dev" variant (`app.config.js`,
 * `APP_VARIANT=dev`) rather than the release app — pairs with the release app
 * on one phone, sharing config/push.php's one APNs topic.
 *
 * ⚠️ ITS OWN FILE, NOT `push.ts`. `push.ts` pulls in `expo-notifications` and
 * `@piju/core/wire/push`; `reminder-notify.ts` needs only this one check and
 * would otherwise drag both into its test's mocks for no reason.
 */
import * as Application from 'expo-application';

export function isDevBuild(): boolean {
  return !!Application.applicationId?.endsWith('.dev');
}
