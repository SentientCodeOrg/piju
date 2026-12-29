/**
 * The phone's own space-settings host, as the panes can read it.
 *
 * ⚠️ PRESENT ONLY UNDER THE PHONE APP (`SpaceSettingsScreen`); web and desktop
 * render no provider, so every pane draws exactly as it did. Not
 * `useCoarsePointer()`: a touch browser is coarse too, and these changes are
 * the phone's idiom (switches on the right, one-line rows, the system's own
 * menus), not a bigger target.
 *
 * `menu`, when given (iOS), turns a closed dropdown into the platform's own
 * menu: the control is drawn as it is and handed in as `children`, and the
 * host wraps it (`TitleMenu`). Absent (Android), a dropdown keeps its inline
 * list. `actions` is the same for a row's verbs: given, a row folds them behind one
 * "⋯"; absent, the row keeps its inline controls.
 */

import React, { createContext, useContext } from 'react';

export interface PhoneMenuArgs {
  /** The control's accessible name — the menu's own label. */
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (next: string) => void;
  disabled?: boolean;
  /** The closed control, drawn as it always is. */
  children: React.ReactElement;
}

export interface PhoneActionsArgs {
  label: string;
  items: { key: string; label: string; on?: boolean; danger?: boolean; disabled?: boolean; onPress: () => void }[];
  /** The "⋯" control, drawn as it always is. */
  children: React.ReactElement;
}

export interface SpaceSettingsPhone {
  /** "More actions" — read after a row's name on its ⋯. */
  moreLabel?: string;
  menu?: (args: PhoneMenuArgs) => React.ReactElement;
  /** A list of verbs behind one control (iOS: the system menu). Absent (Android), the inline controls stay. */
  actions?: (args: PhoneActionsArgs) => React.ReactElement;
}

const Context = createContext<SpaceSettingsPhone | null>(null);

export function SpaceSettingsPhoneProvider({ value, children }: { value: SpaceSettingsPhone; children: React.ReactNode }): React.ReactElement {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Null off the phone app. */
export function useSpaceSettingsPhone(): SpaceSettingsPhone | null {
  return useContext(Context);
}

/** A dropdown's closed control, wrapped in the phone's native menu when there is one; otherwise as given. */
export function PhoneMenu(props: PhoneMenuArgs): React.ReactElement {
  const phone = useSpaceSettingsPhone();

  return phone?.menu && props.disabled !== true ? phone.menu(props) : props.children;
}
