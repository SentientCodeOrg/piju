/**
 * The "Latest tasks" and "Spaces" home-screen widgets (H-w): Home's two cards,
 * read-only, over the SAME {@link WidgetSnapshot} the Today widget reads
 * (`today.ts`), each drawing only its own kind. No buttons.
 *
 * ⚠️ EACH `'widget'` FUNCTION IS STRINGIFIED on its own (as `TodayWidget.tsx`'s):
 * neither references anything declared outside it, not even each other.
 *
 * ⚠️ LINKS CARRY IDS ONLY: a task row is `piju://task?t=&id=(&ct=)` as Today's,
 * a space row `piju://space?t=&id=`, the body `piju://home`. The small family
 * has one `widgetURL` and no per-row link: Latest tasks opens Home, Spaces its
 * one space.
 */
import { HStack, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, frame, lineLimit, truncationMode, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetSnapshot } from './today';

const latestLayout = (props: WidgetSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const paper = dark ? '#171b24' : '#ffffff';
  const kind = props?.kinds?.latest;
  const family = environment.widgetFamily;
  const small = family === 'systemSmall';
  const rows = (kind?.rows ?? []).slice(0, small ? 2 : family === 'systemMedium' ? 3 : 5);

  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }), containerBackground(paper, 'widget'), widgetURL('piju://home')]}
    >
      <HStack spacing={6}>
        <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), foregroundStyle(accent), lineLimit(1)]}>{kind?.title ?? 'PiJu'}</Text>
        {kind && !small ? <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle(muted), lineLimit(1)]}>{kind.subtitle}</Text> : null}
      </HStack>
      {kind && rows.length === 0 ? <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(muted)]}>{kind.empty}</Text> : null}
      {rows.map((row) => {
        const words = (
          <HStack spacing={6}>
            <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(row.done ? muted : ink), lineLimit(1), truncationMode('tail')]}>{row.title}</Text>
            {small || !row.space ? null : <Text modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(muted), lineLimit(1)]}>{row.space}</Text>}
            <Spacer />
          </HStack>
        );

        return small ? <HStack key={`${row.tenantId}:${row.id}`}>{words}</HStack> : (
          <Link
            key={`${row.tenantId}:${row.id}`}
            destination={`piju://task?t=${row.tenantId}&id=${row.id}${row.clientToken ? `&ct=${encodeURIComponent(row.clientToken)}` : ''}`}
          >
            {words}
          </Link>
        );
      })}
      <Spacer />
    </VStack>
  );
};

const spacesLayout = (props: WidgetSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const accent = '#667eea';
  const ink = dark ? '#e8ebf2' : '#1b1f2a';
  const muted = dark ? '#9aa3b5' : '#5b6477';
  const paper = dark ? '#171b24' : '#ffffff';
  const kind = props?.kinds?.spaces;
  const family = environment.widgetFamily;
  const small = family === 'systemSmall';
  const rows = (kind?.rows ?? []).slice(0, small ? 1 : family === 'systemMedium' ? 2 : 3);
  const link = (row: { tenantId: number; id: number }) => `piju://space?t=${row.tenantId}&id=${row.id}`;

  return (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[
        frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        containerBackground(paper, 'widget'),
        widgetURL(small && rows[0] ? link(rows[0]) : 'piju://home'),
      ]}
    >
      <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), foregroundStyle(accent)]}>{kind?.title ?? 'PiJu'}</Text>
      {kind && rows.length === 0 ? <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(muted)]}>{kind.empty}</Text> : null}
      {rows.map((row) => {
        const words = (
          <VStack alignment="leading" spacing={1}>
            <Text modifiers={[font({ textStyle: 'subheadline', weight: 'medium' }), foregroundStyle(ink), lineLimit(1), truncationMode('tail')]}>
              {row.emoji ? `${row.emoji} ${row.name}` : row.name}
            </Text>
            <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle(muted), lineLimit(small ? 3 : 1)]}>
              {small
                ? `${kind!.open} ${row.open}\n${kind!.late} ${row.late}\n${kind!.soon} ${row.soon}`
                : `${kind!.open} ${row.open} · ${kind!.late} ${row.late} · ${kind!.soon} ${row.soon}`}
            </Text>
          </VStack>
        );

        return small ? <HStack key={`${row.tenantId}:${row.id}`}>{words}<Spacer /></HStack> : (
          <Link key={`${row.tenantId}:${row.id}`} destination={link(row)}>
            <HStack>{words}<Spacer /></HStack>
          </Link>
        );
      })}
      <Spacer />
    </VStack>
  );
};

export const LatestTasksWidget = createWidget('LatestTasks', latestLayout);
export const SpacesWidget = createWidget('Spaces', spacesLayout);
