/**
 * The "Today" home-screen widget on Android — `TodayWidget.tsx`'s SwiftUI
 * layout redrawn in `@expo/ui/jetpack-compose` over the SAME
 * {@link WidgetSnapshot} props; Metro picks this file on Android.
 *
 * ⚠️ THE `'widget'` FUNCTION IS STRINGIFIED (as the iOS one): it references
 * nothing declared outside it. expo-widgets turns the tree into Glance nodes
 * (`ExpoWidgetEmittableTree.kt:140-158`): Box/Column/Row/LazyColumn, Text,
 * Image, Spacer, the five Buttons, Checkbox/Switch/RadioButton and the
 * progress indicators — any other view draws "View not found". Of the
 * modifiers it keeps only padding, size/width/height, wrapContent*, fillMax*,
 * background and cornerRadius (`:402-424`); every other one (weight,
 * clickable…) is dropped without a word.
 *
 * ⚠️ TOMORROW RIDES ALONG AS `next` (host.ts): Android has no timeline, so the
 * layout itself switches to tomorrow's entry once `Date.now()` passes
 * `next.at`, and `modules/today-widget` redraws it then. `ticked` stays at the
 * top level, where the tick's return is merged.
 *
 * ⚠️ A TAP OPENS HOME, NEVER A TASK. expo-widgets gives a layout no launch
 * action (a Button only broadcasts back to the widget's own receiver), so the
 * whole-widget `piju://home` click is added under the layout, in Kotlin, by
 * `plugins/with-expo-widgets-open-home.js`; the tick buttons keep their own.
 * ⚠️ NO SIZE: the environment carries no family and no size, so one layout of
 * three rows. It needs about 137dp of height (12 + 19 title + 3 × 26 rows,
 * then the 16dp "more" line pinned to the bottom, + 12), so `app.json` asks
 * minHeight 140 over two target cells and allows only a horizontal resize.
 * "More" sits at the bottom as on iOS through a Box's bottom alignment — there
 * is no `weight` to push it. The late word goes BEFORE the title: with no
 * `weight` a long title would push it out of the row.
 * ⚠️ `target` IS PASSED, as on iOS: the runtime's auto-targets are positional (a row's key
 * never reaches its Button), so a redraw between draw and tap would tick the
 * wrong row.
 */
import { Box, Button, Column, Image, Row, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, padding, paddingAll, size } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetSnapshot } from './today';

/** What the Android host stores: today's entry, with tomorrow's as `next`. */
export type AndroidSnapshot = WidgetSnapshot & { next?: Omit<WidgetSnapshot, 'ticked'> };

const TodayWidget = (props: AndroidSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const late = dark ? '#ff8a80' : '#d93025';
  const paper = dark ? '#171b24' : '#ffffff';
  const entry = props?.next && Date.now() >= props.next.at ? props.next : props;
  const kind = entry?.kinds?.today;
  const ticked = props?.ticked ?? [];
  const carried = kind?.rows ?? [];
  const open = carried.filter((row) => !ticked.includes(`${row.tenantId}:${row.id}`));
  const rows = open.slice(0, 3);
  const left = (kind?.total ?? 0) - (carried.length - open.length);
  const rest = left - rows.length;
  const more = kind && rest > 0 ? (rest === 1 ? kind.more.one : kind.more.many).replace(':count', String(rest)) : null;

  return (
    <Box contentAlignment="bottomStart" modifiers={[fillMaxSize(), background(paper), cornerRadius(16), paddingAll(12)]}>
      <Column modifiers={[fillMaxSize()]}>
        <Text color={accent} maxLines={1} style={{ typography: 'titleSmall', fontWeight: 'bold' }}>{kind?.title ?? 'PiJu'}</Text>
        {kind && left <= 0 ? (
          <Text color={muted} style={{ typography: 'bodySmall' }} modifiers={[padding(0, 4, 0, 0)]}>{kind.empty}</Text>
        ) : null}
        {rows.map((row) => {
          const key = `${row.tenantId}:${row.id}`;

          return (
            <Row key={key} verticalAlignment="center" modifiers={[fillMaxWidth(), padding(0, 6, 0, 0)]}>
              <Button
                // @ts-expect-error `target` is the widget runtime's prop, not in ButtonProps; the native props carry it through.
                target={`tick-${key}`}
                onClick={() => ({ ticked: [...ticked, key] })}
                modifiers={[padding(0, 0, 8, 0)]}
              >
                <Image
                  source={{ uri: 'piju_widget_tick' }}
                  tint={row.late ? late : accent}
                  contentDescription={`${kind!.tick}: ${row.title}`}
                  modifiers={[size(20, 20)]}
                />
              </Button>
              {row.late ? (
                <Text color={late} maxLines={1} style={{ typography: 'labelSmall' }} modifiers={[padding(0, 0, 6, 0)]}>{kind!.late}</Text>
              ) : null}
              <Text color={ink} maxLines={1} style={{ typography: 'bodyMedium' }}>{row.title}</Text>
            </Row>
          );
        })}
      </Column>
      {more ? <Text color={muted} style={{ typography: 'labelMedium' }}>{more}</Text> : null}
    </Box>
  );
};

export default createWidget('Today', TodayWidget);
