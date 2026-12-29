/**
 * The `/system` vocabulary, built once so eight screens do not build eight
 * tables. Every batch agent porting a Blade screen under
 * `resources/views/app/system/` imports from here rather than from an
 * individual file, so a later change to one component reaches every screen
 * that draws with it.
 *
 * See `docs/handbook/system/superadmin.md` for what `/system` is gated
 * on, and each component's own file for what Blade rule it stands in for.
 */

export { SystemTable } from './SystemTable';
export type { SystemColumn, SystemRow, SystemTableProps } from './SystemTable';

export { Pager } from './Pager';
export type { PagerProps } from './Pager';

export { SearchBar } from './SearchBar';
export type { SearchBarProps } from './SearchBar';

export { Button } from '@piju/ui/components/system/Button';
export type { ButtonProps } from '@piju/ui/components/system/Button';

export { Chip } from './Chip';
export type { ChipProps } from './Chip';

export { Hint, Detail, Heading } from './Hint';
export type { HintProps, DetailProps, HeadingProps } from './Hint';

export { StatCard, StatGrid } from './StatCard';
export type { StatCardProps, StatGridProps } from './StatCard';

export { Field } from '@piju/ui/components/system/Field';
export type { FieldProps } from '@piju/ui/components/system/Field';

export { RowMenu } from './RowMenu';
export type { RowMenuItem, RowMenuProps } from './RowMenu';

export { TextLink } from './TextLink';
export type { TextLinkProps } from './TextLink';

export { ConfirmPanel } from './ConfirmPanel';
export type { ConfirmPanelProps } from './ConfirmPanel';

export { Choice } from '@piju/ui/components/system/Choice';
export type { ChoiceProps, ChoiceOption } from '@piju/ui/components/system/Choice';

export { Notice } from '@piju/ui/components/system/Notice';
export type { NoticeProps } from '@piju/ui/components/system/Notice';
