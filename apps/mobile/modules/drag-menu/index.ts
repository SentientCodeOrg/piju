/**
 * iOS's native long-press menu that turns into a drag (see the Swift docblock
 * in `ios/DragMenuModule.swift`): `DragMenuRow` round a row, `DropZone` round
 * the list it can land in.
 *
 * ⚠️ LOOKED UP, NEVER ASSUMED, as `PdfPage`'s module is: a dev client built
 * before this module has the JS and not the Swift, and `requireNativeViewManager`
 * does not throw for a missing one — it draws nothing. Null there, and off iOS.
 */
import type React from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';

export type NativeMenuGroup = {
  key: string;
  title?: string;
  items: NativeMenuItem[];
};

export type NativeMenuItem = {
  key: string; label: string; detail?: string; symbol?: string; on?: boolean; danger?: boolean; disabled?: boolean;
  /** A native submenu; its rows report `<group>/<item>/<child>`. */
  items?: NativeMenuItem[];
};

type Payload<T> = { nativeEvent: T };

export type DragMenuRowProps = {
  groups: NativeMenuGroup[];
  draggable?: boolean;
  /** `key` is `<group key>/<item key>`. */
  onAction?: (event: Payload<{ key: string }>) => void;
  onDragBegin?: () => void;
  /** Every drag ends here, a drop included. */
  onDragEnd?: () => void;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export type DropZoneProps = {
  /** `y` in the zone's own points (where its rows are measured); `windowY` in the window's. */
  onDragMove?: (event: Payload<{ y: number; windowY: number }>) => void;
  onDrop?: () => void;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

interface Core {
  requireOptionalNativeModule: (name: string) => unknown;
  requireNativeViewManager: <P>(module: string, view: string) => React.ComponentType<P>;
}

const MODULE = 'PijuDragMenu';

const views = ((): { Row: React.ComponentType<DragMenuRowProps>; Zone: React.ComponentType<DropZoneProps> } | null => {
  if (Platform.OS !== 'ios') return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as Core;

    if (core.requireOptionalNativeModule(MODULE) == null) return null;

    return {
      Row: core.requireNativeViewManager<DragMenuRowProps>(MODULE, 'DragMenuRowView'),
      Zone: core.requireNativeViewManager<DropZoneProps>(MODULE, 'DropZoneView'),
    };
  } catch {
    return null;
  }
})();

export const DragMenuRow = views?.Row ?? null;
export const DropZone = views?.Zone ?? null;
