/**
 * A labelled `<input type="time">` — the notifications tab's own quiet-hours
 * boxes, class for class with `notifications-body.blade.php:101-111`'s own
 * markup so the existing stylesheet draws it identically. Tier B: Tier A has
 * no time picker and `@piju/ui` wraps `react-native-web`, which has none
 * either — see `resources/js/web/screens/System/Usage.tsx`'s own docblock for
 * the same reasoning applied to a `<select>`.
 *
 * ⚠️ THIS FIELD STAYS LIVE WHILE QUIET HOURS ARE OFF. The Blade original never
 * disables it (`notifications-body.blade.php:96-100`'s own comment: turning
 * the switch off must not lose a typed window), and this component has no
 * `disabled` prop at all for that reason — the container renders it exactly
 * the same whether `quietOn` is true or false.
 *
 * ⚠️ CONTROLLED, UNLIKE TIER A'S `Field`. A native `<input type="time">`'s own
 * value is a small, well-behaved string (`HH:MM`) with no risk of the caret
 * jumping the way a controlled text field can misbehave, so this reads
 * `value` back on every render rather than going uncontrolled — the container
 * holds the source of truth through `useSettingsForm`.
 */

import React from 'react';

export interface TimeFieldProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  testID?: string;
}

export function TimeField(props: TimeFieldProps): React.ReactElement {
  const id = props.testID !== undefined ? `${props.testID}-input` : undefined;

  return (
    <>
      <label className="tasks-drawer-label" htmlFor={id}>
        {props.label}
      </label>
      <input
        className="uk-input uk-form-small tasks-quiet-time"
        id={id}
        type="time"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        data-testid={props.testID}
      />
    </>
  );
}
