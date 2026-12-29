/**
 * `SectionSidebar.tsx`'s markup with no Inertia in it — the desktop's
 * workspace section draws this same column (`apps/desktop/src/screens/
 * SettingsWorkspace.tsx`'s `WorkspaceSection`). Every class, row and order
 * note is `SectionSidebar.tsx`'s own docblock; this file only takes as props
 * what that one imports: the link element, the identity card, and — for a
 * host with no GET to follow — the picker's choice.
 */

import React from 'react';

import type { ChromeBrand, ChromeSection, ChromeSectionItem, ChromeSectionPicker, Lit } from './types';

export interface SectionLinkProps {
  href: string;
  className: string;
  /** The item's own flag (`SectionSidebar.tsx`'s docblock); the brand and the way out are always `false`. */
  inertia: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-current'?: 'page';
  'data-label'?: string;
  'data-tip'?: string;
  children: React.ReactNode;
}

export interface SectionSidebarViewProps {
  section: ChromeSection;
  brand: ChromeBrand;
  lit: Lit;
  /** The work rail's shut state. Labels are hidden, so each icon names itself. */
  collapsed?: boolean;
  /** Every link in the column. */
  Link: (props: SectionLinkProps) => React.ReactElement;
  /** The identity card at the foot. */
  account: React.ReactNode;
  /** A host with no GET to follow: the picker's choice, instead of the form's own submit. */
  onPick?(workspaceId: number): void;
  pickerDisabled?: boolean;
}

/** The tooltip, only while the sidebar is shut — open, the label is already on screen. */
function shutTip(label: string, collapsed: boolean): { 'data-tip'?: string } {
  return collapsed ? { 'data-tip': label } : {};
}

function SectionItemLink({
  item,
  lit,
  collapsed,
  Link,
}: {
  item: ChromeSectionItem;
  lit: Lit;
  collapsed: boolean;
  Link: SectionSidebarViewProps['Link'];
}): React.ReactElement {
  const active = lit.keys.has(item.key);

  return (
    <Link
      inertia={item.inertia}
      className={active ? 'app-sidebar-link active' : 'app-sidebar-link'}
      href={item.href}
      id={item.id}
      data-label={item.label}
      aria-current={active ? 'page' : undefined}
      {...shutTip(item.label, collapsed)}
    >
      <i className={item.icon} />
      <span>{item.label}</span>
    </Link>
  );
}

export interface SectionPickerProps {
  picker: ChromeSectionPicker;
  /** The `<select>`'s id. Two copies on one page — the column's and the phone's strip's — must differ. */
  id: string;
  /** A host with no GET to follow: the choice, instead of the form's own submit. */
  onPick?(workspaceId: number): void;
  disabled?: boolean;
}

/**
 * The workspace picker, class for class with `app/workspace/picker.blade.php`.
 *
 * ⚠️ THE SELECTED OPTION IS SET THROUGH `defaultValue`, NEVER `selected` ON AN
 * OPTION. React refuses the second, and the first reaches the same DOM state:
 * the provisional row can be both the one on show and disabled, which is the
 * whole mechanism — see `SectionSidebar.tsx`'s docblock.
 *
 * ⚠️ AND `onChange` SUBMITS, MIRRORING THE BLADE'S `onchange="this.form.submit()"`.
 * It saves the second click; the Show button is what works with JavaScript off,
 * and it is also the only way to submit while the disabled row is selected —
 * a disabled option cannot be chosen, so `onChange` cannot fire for it.
 * With `onPick` both hand the choice over instead.
 */
export function SectionPicker({ picker, id, onPick, disabled }: SectionPickerProps): React.ReactElement {
  const selected = picker.options.find((option) => option.selected) ?? picker.options[0];

  return (
    <form
      method="GET"
      action={picker.action}
      className="tasks-workspace-picker"
      onSubmit={onPick && ((event) => {
        event.preventDefault();
        onPick(Number((event.currentTarget.elements.namedItem('workspace') as HTMLSelectElement).value));
      })}
    >
      <label className="tasks-drawer-label" htmlFor={id}>
        {picker.label}
      </label>
      <select
        className="uk-select uk-form-small"
        id={id}
        name="workspace"
        defaultValue={selected === undefined ? '' : String(selected.id)}
        disabled={disabled}
        onChange={(event) => (onPick ? onPick(Number(event.currentTarget.value)) : event.currentTarget.form?.submit())}
      >
        {picker.options.map((option) => (
          <option key={option.id} value={option.id} disabled={option.disabled}>
            {option.name}
          </option>
        ))}
      </select>
      <button className="uk-button uk-button-link" type="submit" disabled={disabled}>
        {picker.showLabel}
      </button>
    </form>
  );
}

export function SectionSidebarView({
  section,
  brand,
  lit,
  collapsed = false,
  Link,
  account,
  onPick,
  pickerDisabled,
}: SectionSidebarViewProps): React.ReactElement {
  return (
    <aside className="app-sidebar tasks-section-sidebar" data-section={section.key}>
      <div className="app-sidebar-sticky">
        <Link inertia={false} className="app-sidebar-brand" href={brand.href} aria-label={brand.label}>
          <img className="app-sidebar-brand-wide" src={brand.wide} alt="" aria-hidden="true" />
          {brand.square !== '' && (
            <img className="app-sidebar-brand-square" src={brand.square} alt="" aria-hidden="true" />
          )}
        </Link>

        {/* ⚠️ THE WAY OUT IS THE FIRST ROW, above the section's own name — see
            the Blade component's own docblock for why. Never lit: leaving a
            section is not a row inside it. */}
        <ul className="app-sidebar-menu tasks-section-menu">
          <li>
            <Link
              inertia={false}
              className="app-sidebar-link tasks-section-back"
              href={section.backHref}
              data-label={section.backLabel}
              {...shutTip(section.backLabel, collapsed)}
            >
              <i className="fas fa-arrow-left" />
              <span>{section.backLabel}</span>
            </Link>
          </li>
        </ul>

        <div className="app-sidebar-title tasks-section-title">
          <i className={`${section.icon} app-sidebar-title-icon`} />
          <span className="app-sidebar-title-text">{section.title}</span>
        </div>

        {/* ⚠️ THE CONTEXT SLOT: which workspace all of this is about. One
            picker above the pages states it and the pages are what you do
            inside it — the same place `section-sidebar.blade.php` puts it, so
            the first paint and this render are the same column. */}
        {section.picker !== null && (
          <div className="tasks-section-picker">
            <SectionPicker picker={section.picker} id="workspace-sidebar-pick" onPick={onPick} disabled={pickerDisabled} />
          </div>
        )}

        <nav aria-label={section.title}>
          {section.rows.map((row, index) => (
            <ul className="app-sidebar-menu tasks-section-menu" key={index}>
              {row.label !== null && <li className="app-sidebar-pins-head">{row.label}</li>}
              {row.items.map((item) => (
                <li key={item.id}>
                  <SectionItemLink item={item} lit={lit} collapsed={collapsed} Link={Link} />
                </li>
              ))}
            </ul>
          ))}
        </nav>

        {/* ⚠️ BOTH HELD AGAINST THE FOOT AS ONE UNIT — see app-sidebar.css's
            `.app-sidebar-foot-group`. `section.foot` is usually null, so it
            alone cannot be trusted to carry the column's one
            `margin-top: auto`; the wrapper can, because the card after it
            always renders. The ungated page itself still sits apart from the
            rows above it — see the Blade component's own docblock for why. */}
        <div className="app-sidebar-foot-group">
          {section.foot !== null && (
            <ul className="app-sidebar-menu app-sidebar-foot tasks-section-menu">
              <li>
                <SectionItemLink item={section.foot} lit={lit} collapsed={collapsed} Link={Link} />
              </li>
            </ul>
          )}

          <div className="app-sidebar-user-slot">{account}</div>
        </div>
      </div>
    </aside>
  );
}
