import { useState } from 'react';
import {
  AppearanceContrast, AppearanceDensity, AppearanceMotion, AppearanceMuteColours, AppearancePostit, AppearanceTextSize,
  AppearanceThemeAccent,
} from '@piju/ui/components/settings/AppearanceView';
import { Choice } from '@piju/ui/components/system/Choice';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { appearanceLabels } from '@piju/ui/appearance-labels';
import type { DesktopLook } from '../look';
import { resolveScheme } from '../look';
import { desktopLocale } from '../locale';
import { t } from '../../../../resources/js/lang/store.js';
import { appIconSupported, setAppIcon, storedAppIcon, type AppIconVariant } from '../platform/appIcon';

/**
 * Settings › Appearance: the web's whole `/api/v1/appearance` row, each answer
 * applied the moment it is picked (the phone's shape, `AppearanceScreen.tsx`),
 * plus this Mac's Dock icon, which is the device's alone. The frame draws the heading.
 */
export function Appearance({ look, onLook }: {
  look: DesktopLook; onLook(wanted: Partial<DesktopLook>): void;
}) {
  const content = appearanceLabels(desktopLocale(), resolveScheme(look.theme));
  const { labels } = content;
  const [icon, setIcon] = useState<AppIconVariant>(storedAppIcon);
  return <>
    <AppearanceThemeAccent
      values={look}
      labels={labels}
      themes={content.themes}
      accents={content.accents}
      onChange={(field, value) => onLook({ [field]: value })}
      black={{ value: look.pureBlack, label: labels.blackLabel, hint: labels.blackHint, onChange: pureBlack => onLook({ pureBlack }) }}
    />
    <AppearanceDensity value={look.density} labels={labels} densities={content.densities}
      onChange={density => onLook({ density: density as DesktopLook['density'] })} />
    <AppearanceContrast value={look.highContrast} labels={labels} onChange={highContrast => onLook({ highContrast })} />
    <AppearanceMuteColours value={look.muteColours} labels={labels} onChange={muteColours => onLook({ muteColours })} />
    <AppearanceTextSize value={look.textSize} labels={labels} textSizes={content.textSizes}
      onChange={textSize => onLook({ textSize: textSize as DesktopLook['textSize'] })} />
    <AppearancePostit value={look.postitColour} labels={labels} postits={content.postits}
      onChange={postitColour => onLook({ postitColour: postitColour as DesktopLook['postitColour'] })} />
    <AppearanceMotion value={look.reduceMotion} labels={labels} onChange={reduceMotion => onLook({ reduceMotion })} />
    {appIconSupported() && (
      <SettingsGroup title={labels.appIconHeading} hint={t('desktop_app_icon_hint')} testID="appearance-app-icon">
        <Choice label={labels.appIconHeading} value={icon} options={content.appIcons} testID="appearance-app-icon-choice"
          onChange={next => { setIcon(next as AppIconVariant); void setAppIcon(next as AppIconVariant).catch(() => undefined); }} />
      </SettingsGroup>
    )}
  </>;
}
