/**
 * The web's account menu: `UserMenuView` (the whole component, and its
 * docblock) with Inertia's `<Link>` for the links that answer an Inertia
 * visit. The desktop mounts `UserMenuView` itself with a plain `<a>`, so its
 * bundle carries no `@inertiajs` module.
 */

import { Link } from '@inertiajs/react';
import React, { forwardRef } from 'react';

import { UserMenuView, type UserMenuHandle, type UserMenuProps } from './UserMenuView';

export type { UserMenuHandle, UserMenuProps } from './UserMenuView';

export const UserMenu = forwardRef<UserMenuHandle, UserMenuProps>(function UserMenu(props, ref): React.ReactElement {
  return <UserMenuView {...props} ref={ref} Link={Link} />;
});
