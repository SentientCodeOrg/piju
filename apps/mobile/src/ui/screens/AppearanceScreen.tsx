/** Shared supported Appearance controls; setLook still previews and saves offline. */
import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AppearanceContrast, AppearanceDensity, AppearanceMotion, AppearanceMuteColours, AppearanceTextSize, AppearanceThemeAccent,
} from '@piju/ui/components/settings/AppearanceView';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { useTokens } from '@piju/ui/tokens';
import { appearanceLabels } from '@piju/ui/appearance-labels';
import {
  APP_ICON_OPTIONS, currentAppIconVariant, setAppIconVariant, supportsAlternateIcons, type AppIconVariant,
} from '../appIcons';
import { SharedTokens } from '../SharedTokens';
import { RAIL_CLEARANCE } from '../surface';
import { activeScheme, colour, space, themed, type Density, type TextSize, type ThemeChoice } from '../theme';
import { useApp } from '../state';

export function AppearanceScreen(): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const content = appearanceLabels(app.locale, activeScheme());
  const [appIcon, setAppIcon] = useState<AppIconVariant>(() => currentAppIconVariant());

  // ⚠️ NATIVE NOW (D9, P3): this title used to be the screen's own `AppBar`.
  useEffect(() => navigation.setOptions({ title: content.title }), [navigation, content.title]);

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      <SharedTokens>
        <View style={styles.controls}>
          <AppearanceThemeAccent
            values={app.look} labels={content.labels} themes={content.themes} accents={content.accents}
            onChange={(field, value) => {
              if (field === 'theme') void app.setLook({ theme: value as ThemeChoice });
              else void app.setLook({ accent: value });
            }}
            black={{
              value: app.look.pureBlack,
              label: content.labels.blackLabel,
              hint: content.labels.blackHint,
              onChange: (value) => void app.setLook({ pureBlack: value }),
            }}
          />

          <AppearanceDensity
            value={app.look.density}
            labels={content.labels}
            densities={content.densities}
            onChange={(value) => void app.setLook({ density: value as Density })}
          />

          <AppearanceContrast
            value={app.look.highContrast}
            labels={content.labels}
            hint={content.labels.contrastHintDevice}
            onChange={(value) => void app.setLook({ highContrast: value })}
          />

          <AppearanceMuteColours
            value={app.look.muteColours}
            labels={content.labels}
            onChange={(value) => void app.setLook({ muteColours: value })}
          />

          <AppearanceTextSize
            value={app.look.textSize}
            labels={content.labels}
            textSizes={content.textSizes}
            onChange={(value) => void app.setLook({ textSize: value as TextSize })}
          />

          <AppearanceMotion
            value={app.look.reduceMotion}
            labels={content.labels}
            hint={`${content.labels.motionHint} ${content.labels.motionOsDevice}`}
            onChange={(value) => void app.setLook({ reduceMotion: value })}
          />

          {supportsAlternateIcons && (
            <AppIconSection
              value={appIcon}
              labels={content.appIcons}
              heading={content.labels.appIconHeading}
              hint={content.labels.appIconHint}
              onChange={(variant) => {
                setAppIcon(variant);
                void setAppIconVariant(variant);
              }}
            />
          )}
        </View>
      </SharedTokens>
      <View style={styles.tail} />
    </ScrollView>
  );
}
const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  controls: { padding: space.lg, gap: space.lg },
  tail: { height: RAIL_CLEARANCE },
}));

interface AppIconSectionProps {
  value: AppIconVariant;
  labels: Array<{ value: string; label: string }>;
  heading: string;
  hint: string;
  onChange: (variant: AppIconVariant) => void;
}

/** A tile per `assets/icons/*` variant — see `../appIcons.ts` for the list. */
function AppIconSection(props: AppIconSectionProps): React.ReactElement {
  const tokens = useTokens();
  const label = (variant: AppIconVariant) => props.labels.find((one) => one.value === variant)?.label ?? variant;

  return (
    <SettingsGroup title={props.heading} hint={props.hint} testID="appearance-app-icon">
      <View style={iconStyles.row}>
        {APP_ICON_OPTIONS.map((option) => {
          const active = option.variant === props.value;
          return (
            <Pressable
              key={option.variant}
              onPress={() => props.onChange(option.variant)}
              style={[iconStyles.tile, { borderColor: active ? tokens.accent : tokens.line }]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={`appearance-app-icon-${option.variant}`}
            >
              <Image source={option.preview} style={iconStyles.preview} />
              <Text style={[iconStyles.label, { color: active ? tokens.accent : tokens.ink }]}>
                {label(option.variant)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SettingsGroup>
  );
}

const iconStyles = themed(() => ({
  row: { flexDirection: 'row', gap: space.md },
  tile: {
    alignItems: 'center',
    gap: space.xs,
    padding: space.sm,
    borderRadius: 14,
    borderWidth: 2,
    borderStyle: 'solid',
  },
  preview: { width: 56, height: 56, borderRadius: 12 },
  label: { fontSize: 12.5, fontWeight: '600' },
}));
