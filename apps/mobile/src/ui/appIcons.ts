/**
 * The phone's icon choice: per device, local, no API field.
 *
 * ⚠️ THIS LIST IS BY HAND, `apps/mobile/plugins/with-app-icons.js` IS NOT.
 * That plugin scans `assets/icons/*` at prebuild time — a new variant folder
 * needs no code there. Metro can't read the filesystem at runtime, so the
 * picker's own list of variants (and their preview `require()`s) can't
 * follow it for free.
 * ponytail: a third variant folder needs one more line below (and its own
 * `require()`), not a build step — add when `assets/icons/` grows a third
 * folder.
 *
 * `iconName` is exactly what `expo-alternate-app-icons` (native side) answers
 * from and accepts into `setAlternateAppIcon` — `null` for the primary icon,
 * the PascalCase name `with-app-icons.js` gave every other folder otherwise.
 * The type import here is deliberately loose: the library's own
 * `AlternateAppIcons` union is a file it regenerates at every prebuild
 * (`node_modules/expo-alternate-app-icons/src/AlternateAppIconsType.ts`), so
 * depending on it would make this file's types come and go with whether a
 * native build has run.
 */
import {
  getAppIconName as nativeGetAppIconName,
  setAlternateAppIcon as nativeSetAlternateAppIcon,
  supportsAlternateIcons,
} from 'expo-alternate-app-icons';
import { Platform } from 'react-native';

export type AppIconVariant = 'default' | 'mono';

export interface AppIconOption {
  variant: AppIconVariant;
  iconName: string | null;
  preview: number;
}

export const APP_ICON_OPTIONS: AppIconOption[] = [
  { variant: 'default', iconName: null, preview: require('../../assets/icons/default/ios-1024.png') },
  { variant: 'mono', iconName: 'Mono', preview: require('../../assets/icons/mono/ios-1024.png') },
];

export { supportsAlternateIcons };

const getAppIconName = nativeGetAppIconName as unknown as () => string | null;
const setAlternateAppIcon = nativeSetAlternateAppIcon as unknown as (name: string | null) => Promise<string | null>;

// ⚠️ ANDROID SWITCHES ALIASES ITSELF (`modules/app-icon`): the library disabled
// `.MainActivity`, which broke links and looped a forced theme. Every Android icon
// is an alias there, the primary one `Default`.
interface AndroidIcons { current(names: string[]): string | null; set(name: string, names: string[]): void }
const android = Platform.OS === 'android'
  ? (globalThis as { expo?: { modules?: { PijuAppIcon?: AndroidIcons } } }).expo?.modules?.PijuAppIcon ?? null
  : null;
const aliasOf = (option: AppIconOption) => option.iconName ?? 'Default';
const ALIASES = APP_ICON_OPTIONS.map(aliasOf);

/** Reads the CURRENT icon straight from the OS — nothing is cached locally. */
export function currentAppIconVariant(): AppIconVariant {
  if (android) {
    const alias = android.current(ALIASES);
    return APP_ICON_OPTIONS.find((option) => aliasOf(option) === alias)?.variant ?? 'default';
  }

  const name = getAppIconName();
  return APP_ICON_OPTIONS.find((option) => option.iconName === name)?.variant ?? 'default';
}

export function setAppIconVariant(variant: AppIconVariant): Promise<string | null> {
  const option = APP_ICON_OPTIONS.find((option) => option.variant === variant);
  if (android && option) {
    android.set(aliasOf(option), ALIASES);
    return Promise.resolve(option.iconName);
  }

  return setAlternateAppIcon(option?.iconName ?? null);
}
