/**
 * The web's body box inside the note-templates modal: `TaskRichBox` (the hidden
 * mirror field and the mount) over a compact chrome, seeded with the HTML the
 * server rendered (`GET /notes/templates?rich=1`) and its own words.
 */

import React from 'react';

import type { RichEditorLabels } from '../../rich/chrome';
import { TaskRichBox } from '../task/TaskRichBox';

export function TemplateBodyBox(props: {
  id: string;
  label: string;
  markdown: string;
  html: string;
  labels: RichEditorLabels;
  onChange: (markdown: string) => void;
}): React.ReactElement {
  const boxId = `${props.id}-box`;
  const valueId = `${props.id}-value`;

  return (
    <TaskRichBox
      testID="note-templates-body"
      island={{
        chrome: { box: boxId, value: valueId, placeholder: '', label: props.label, rows: 8, compact: true, richHtml: props.html },
        labels: props.labels,
        seededHtml: props.html,
        markdown: props.markdown,
        boxId,
        valueId,
        editable: true,
        onInput: props.onChange,
        onCommit: props.onChange,
      }}
    />
  );
}
