/**
 * The "Latest tasks" and "Spaces" home-screen widgets on Android —
 * `HomeWidgets.tsx`'s layouts in `@expo/ui/jetpack-compose` over the SAME
 * stored props as `TodayWidget.android.tsx` (the host writes one snapshot to
 * all three); Metro picks this file on Android. Read-only: no buttons.
 *
 * ⚠️ EACH `'widget'` FUNCTION IS STRINGIFIED on its own, and only the views and
 * modifiers `TodayWidget.android.tsx` lists survive the Glance converter.
 * ⚠️ NO ROW LINKS: a tap anywhere opens Home, where the same two cards live
 * (`plugins/with-expo-widgets-open-home.js`, which patches every kind's root).
 * ⚠️ NO SIZE: one layout each — three task rows, or three spaces of two lines;
 * `app.json` sizes the Spaces widget taller for them. Tomorrow's entry rides as
 * `next`, as Today's does.
 */
import { Box, Column, Row, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, padding, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { AndroidSnapshot } from './TodayWidget.android';

const latestLayout = (props: AndroidSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const paper = dark ? '#171b24' : '#ffffff';
  const entry = props?.next && Date.now() >= props.next.at ? props.next : props;
  const kind = entry?.kinds?.latest;
  const rows = (kind?.rows ?? []).slice(0, 3);

  return (
    <Column modifiers={[fillMaxSize(), background(paper), cornerRadius(16), paddingAll(12)]}>
      <Row verticalAlignment="center">
        <Text color={accent} maxLines={1} style={{ typography: 'titleSmall', fontWeight: 'bold' }}>{kind?.title ?? 'PiJu'}</Text>
        {kind ? <Text color={muted} maxLines={1} style={{ typography: 'labelSmall' }} modifiers={[padding(6, 0, 0, 0)]}>{kind.subtitle}</Text> : null}
      </Row>
      {kind && rows.length === 0 ? (
        <Text color={muted} style={{ typography: 'bodySmall' }} modifiers={[padding(0, 4, 0, 0)]}>{kind.empty}</Text>
      ) : null}
      {rows.map((row) => (
        <Text key={`${row.tenantId}:${row.id}`} color={row.done ? muted : ink} maxLines={1} style={{ typography: 'bodyMedium' }} modifiers={[fillMaxWidth(), padding(0, 8, 0, 0)]}>
          {row.title}
        </Text>
      ))}
    </Column>
  );
};

const spacesLayout = (props: AndroidSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const paper = dark ? '#171b24' : '#ffffff';
  const entry = props?.next && Date.now() >= props.next.at ? props.next : props;
  const kind = entry?.kinds?.spaces;
  const rows = (kind?.rows ?? []).slice(0, 3);

  return (
    <Box contentAlignment="topStart" modifiers={[fillMaxSize(), background(paper), cornerRadius(16), paddingAll(12)]}>
      <Column modifiers={[fillMaxSize()]}>
        <Text color={accent} maxLines={1} style={{ typography: 'titleSmall', fontWeight: 'bold' }}>{kind?.title ?? 'PiJu'}</Text>
        {kind && rows.length === 0 ? (
          <Text color={muted} style={{ typography: 'bodySmall' }} modifiers={[padding(0, 4, 0, 0)]}>{kind.empty}</Text>
        ) : null}
        {rows.map((row) => (
          <Column key={`${row.tenantId}:${row.id}`} modifiers={[fillMaxWidth(), padding(0, 6, 0, 0)]}>
            <Text color={ink} maxLines={1} style={{ typography: 'bodyMedium' }}>{row.emoji ? `${row.emoji} ${row.name}` : row.name}</Text>
            <Text color={muted} maxLines={1} style={{ typography: 'labelSmall' }}>
              {`${kind!.open} ${row.open} · ${kind!.late} ${row.late} · ${kind!.soon} ${row.soon}`}
            </Text>
          </Column>
        ))}
      </Column>
    </Box>
  );
};

export const LatestTasksWidget = createWidget('LatestTasks', latestLayout);
export const SpacesWidget = createWidget('Spaces', spacesLayout);
