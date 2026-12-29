/**
 * The bulk bar's deadline control — `MineBulkBar`'s `deadlineSlot`, Tier B
 * because a date needs a real `<input type="date">`. The desktop mounts it
 * too; each host decides what `onPick` writes.
 *
 * ⚠️ THE INPUT IS NEVER TYPED INTO. A date field fires `change` for every
 * complete-looking value while the year is typed digit by digit (0002, 0020,
 * 0202…), and each one here would be a bulk write. The button opens the
 * browser's own picker (`showPicker`), which fires once, on the day chosen.
 */

import React, { useRef } from 'react';

import { t } from '../../t';

export interface BulkDeadlineProps {
  disabled: boolean;
  /** `Y-m-d`, or `null` for "No deadline". */
  onPick: (day: string | null) => void;
  icon: (glyph: string) => React.ReactNode;
}

const button: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 30,
  padding: '5px 10px',
  border: '1px solid var(--line)',
  backgroundColor: 'var(--surface-2)',
  color: 'var(--ink)',
  font: 'inherit',
  fontSize: '0.8rem',
  lineHeight: '1.125rem',
  cursor: 'pointer',
};

export function BulkDeadline(props: BulkDeadlineProps): React.ReactElement {
  const field = useRef<HTMLInputElement | null>(null);
  const shut: React.CSSProperties = props.disabled ? { opacity: 0.55, cursor: 'default' } : {};

  function open(): void {
    const node = field.current;

    if (node === null) return;

    node.value = '';

    try {
      node.showPicker();
    } catch {
      // No picker API: a click on the field opens it where the browser can.
      node.click();
    }
  }

  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} data-testid="mine-bulk-bar-deadline">
      <button
        type="button"
        disabled={props.disabled}
        aria-label={t('bulk_deadline')}
        title={t('bulk_deadline')}
        onClick={open}
        style={{ ...button, borderRadius: '6px 0 0 6px', ...shut }}
      >
        <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{props.icon('fas fa-calendar-day')}</span>
        {t('bulk_deadline')}…
      </button>
      <button
        type="button"
        disabled={props.disabled}
        aria-label={t('bulk_no_deadline')}
        title={t('bulk_no_deadline')}
        onClick={() => props.onPick(null)}
        style={{ ...button, borderLeft: 0, borderRadius: '0 6px 6px 0', color: 'var(--muted)', ...shut }}
        data-testid="mine-bulk-bar-deadline-clear"
      >
        {props.icon('fas fa-calendar-xmark')}
      </button>
      <input
        ref={field}
        type="date"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          if (event.target.value !== '') props.onPick(event.target.value);
        }}
        style={{ position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, pointerEvents: 'none' }}
        data-testid="mine-bulk-bar-deadline-input"
      />
    </span>
  );
}
