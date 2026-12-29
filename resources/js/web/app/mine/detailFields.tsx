import React from 'react';

export function detailFieldChoices<T extends { key: string; label: string }>(choices: readonly T[], fields: readonly { id: number; name: string }[]): { key: string; label: string }[] {
  return choices.flatMap(choice => choice.key === 'fields'
    ? fields.map(field => ({ key: `field.${field.id}`, label: field.name }))
    : [choice]);
}

/** Expand the old all-fields preference once; retain selections from other boards. */
export function expandFieldDetails(details: readonly string[], choices: readonly string[]): string[] {
  const fields = choices.filter(choice => choice.startsWith('field.'));
  return [...new Set(details.flatMap(key => key === 'fields' && fields.length > 0 ? fields : [key]))];
}

export function detailScopeValue(details: readonly string[]): string {
  return [...details, ...(details.some(key => key.startsWith('field.')) ? ['fields'] : [])].join(' ');
}

/** Field IDs are numeric tokens, never names interpolated into a CSS selector. */
export function DetailFieldStyles({ choices, details }: { choices: readonly string[]; details: readonly string[] }): React.ReactElement {
  const hidden = choices.filter(key => /^field\.[1-9][0-9]*$/.test(key) && !details.includes(key));
  return <style>{hidden.map(key => `[data-mine-board-scope] [data-fact-field="${key}"]{display:none!important}`).join('\n')}</style>;
}
