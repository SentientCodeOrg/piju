/**
 * The "Today" widget (D18b): overdue plus due today, a tick on
 * each row. Its props are `today.ts`'s {@link WidgetSnapshot}.
 *
 * ⚠️ THE `'widget'` FUNCTION IS STRINGIFIED and evaluated in the widget
 * extension's own JS context (as `FocusActivity.tsx`'s): it references nothing
 * declared outside it — every word arrives in props, the accent is inline.
 *
 * ⚠️ A TICK WRITES NO SERVER AND WAKES NO APP. expo-widgets runs the Button's
 * `onPress` inside the extension (its `WidgetUserInteraction` AppIntent) and
 * MERGES what it returns into the stored entry's props — so the tick is a key
 * appended to `ticked`, in the App Group, and the row hides at once. The app
 * drains `ticked` into the queue on its next launch or foreground.
 *
 * ⚠️ LINKS CARRY IDS ONLY: a row is `piju://task?t=<tenantId>&id=<id>` (plus
 * `&ct=<clientToken>` for a task made on this phone, whose local id is gone
 * once its create settles), the body `piju://home`. The small family has no per-row link (WidgetKit allows
 * only one `widgetURL`), so it opens Home.
 */
import { AccessoryWidgetBackground, Button, HStack, Image, Link, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel, buttonStyle, containerBackground, font, foregroundStyle, frame, lineLimit, padding, privacySensitive, truncationMode, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetSnapshot } from './today';

const TodayWidget = (props: WidgetSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const late = dark ? '#ff8a80' : '#d93025';
  const paper = dark ? '#171b24' : '#ffffff';
  // `props?.`: since SDK 58 a widget with no entry yet (the gallery, a fresh
  // install) is rendered with `undefined` props, not `{}`.
  const kind = props?.kinds?.today;
  const ticked = props?.ticked ?? [];
  const family = environment.widgetFamily;
  const shown = family === 'systemSmall' ? 2 : family === 'systemMedium' ? 3 : 5;
  const carried = kind?.rows ?? [];
  const open = carried.filter((row) => !ticked.includes(`${row.tenantId}:${row.id}`));
  const rows = open.slice(0, shown);
  // What is left after ticks, of every task — not only the rows carried.
  const left = (kind?.total ?? 0) - (carried.length - open.length);
  const rest = left - rows.length;
  const more = kind && rest > 0 ? (rest === 1 ? kind.more.one : kind.more.many).replace(':count', String(rest)) : null;

  // Lock Screen: read-only, opens Home. The system tints it and drops the
  // container background; titles are privacySensitive, so a locked phone
  // redacts them.
  if (family === 'accessoryInline') {
    return <Text modifiers={[widgetURL('piju://home')]}>{kind && left <= 0 ? kind.empty : `${kind?.title ?? 'PiJu'} · ${Math.max(left, 0)}`}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <ZStack modifiers={[containerBackground(paper, 'widget'), widgetURL('piju://home')]}>
        <AccessoryWidgetBackground />
        <VStack spacing={0}>
          <Image systemName="checklist" size={12} />
          <Text modifiers={[font({ size: 22, weight: 'semibold' })]}>{String(Math.max(left, 0))}</Text>
        </VStack>
      </ZStack>
    );
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack
        alignment="leading"
        spacing={1}
        modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }), containerBackground(paper, 'widget'), widgetURL('piju://home')]}
      >
        <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1)]}>{`${kind?.title ?? 'PiJu'} · ${Math.max(left, 0)}`}</Text>
        {kind && left <= 0 ? <Text modifiers={[font({ textStyle: 'footnote' }), lineLimit(1)]}>{kind.empty}</Text> : null}
        {open.slice(0, 2).map((row) => (
          <Text key={`${row.tenantId}:${row.id}`} modifiers={[font({ textStyle: 'footnote' }), lineLimit(1), truncationMode('tail'), privacySensitive()]}>
            {row.title}
          </Text>
        ))}
      </VStack>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[
        frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        containerBackground(paper, 'widget'),
        widgetURL('piju://home'),
      ]}
    >
      <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), foregroundStyle(accent)]}>{kind?.title ?? 'PiJu'}</Text>
      {kind && left <= 0 ? (
        <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(muted)]}>{kind.empty}</Text>
      ) : null}
      {rows.map((row) => {
        const key = `${row.tenantId}:${row.id}`;
        // One line per row: the late word rides on the title's line, or a medium
        // widget (three rows) runs past WidgetKit's margins and clips at both ends.
        const words = (
          <HStack spacing={6}>
            <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(ink), lineLimit(1), truncationMode('tail')]}>{row.title}</Text>
            {row.late && family !== 'systemSmall' ? (
              <Text modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(late), lineLimit(1)]}>{kind!.late}</Text>
            ) : null}
          </HStack>
        );

        return (
          <HStack key={key} spacing={8}>
            <Button
              target={`tick-${key}`}
              onPress={() => ({ ticked: [...ticked, key] })}
              modifiers={[buttonStyle('plain'), accessibilityLabel(`${kind!.tick}: ${row.title}`)]}
            >
              <Image systemName="circle" color={row.late ? late : accent} size={18} />
            </Button>
            {family === 'systemSmall' ? words : <Link destination={`piju://task?t=${row.tenantId}&id=${row.id}${row.clientToken ? `&ct=${encodeURIComponent(row.clientToken)}` : ''}`}>{words}</Link>}
            <Spacer />
          </HStack>
        );
      })}
      <Spacer />
      {more ? <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle(muted), padding({ top: 2 })]}>{more}</Text> : null}
    </VStack>
  );
};

export default createWidget('Today', TodayWidget);
