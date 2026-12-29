/**
 * The settings dialog's own Tier A vocabulary, built once in step 0 of
 * `dev-docs/2026-09-05-react-settings-dialog.md` so four later batches do
 * not each invent a toggle row or a rail. Import from here, not from an
 * individual file — see `resources/js/ui/system/index.ts` for the same rule
 * stated of the `/system` vocabulary.
 *
 * ⚠️ `import` THEN `export {}`, NEVER `export … from`. `EveryViteEntryExists
 * Test::test_every_module_is_reached_by_some_entry` walks the module graph
 * with an edge regex anchored on `^import` (`:429`); a bare
 * `export { X } from './X'` line does not match it, so `X.ts` would read as
 * unreached until some other file happened to import it directly. This
 * barrel earns every file below its own edge by importing it before
 * re-exporting, whether or not the settings-dialog entry that reaches this
 * barrel ever destructures that particular name.
 */

import { SettingsDialog, type SettingsDialogHead, type SettingsDialogLabels, type SettingsDialogProps, type SettingsDialogState } from './SettingsDialog';
import { SettingsRail, type SettingsRailProps, type SettingsRailSearch, type SettingsRailSection, type SettingsRailTab } from './SettingsRail';
import { SettingsGroup, type SettingsGroupProps } from '@piju/ui/components/settings/SettingsGroup';
import { switchColours, Toggle, type ToggleProps } from '@piju/ui/components/settings/Toggle';
import { Select, type SelectOption, type SelectProps } from './Select';
import { Matrix, type MatrixColumn, type MatrixProps, type MatrixRow } from './Matrix';
import { SecretLine, type SecretLineProps } from './SecretLine';
import { SettingsList, type SettingsListAction, type SettingsListProps, type SettingsListRow } from './SettingsList';

export { SettingsDialog };
export type { SettingsDialogHead, SettingsDialogLabels, SettingsDialogProps, SettingsDialogState };

export { SettingsRail };
export type { SettingsRailProps, SettingsRailSearch, SettingsRailSection, SettingsRailTab };

export { SettingsGroup };
export type { SettingsGroupProps };

export { switchColours, Toggle };
export type { ToggleProps };

export { Select };
export type { SelectOption, SelectProps };

export { Matrix };
export type { MatrixColumn, MatrixProps, MatrixRow };

export { SecretLine };
export type { SecretLineProps };

export { SettingsList };
export type { SettingsListAction, SettingsListProps, SettingsListRow };
