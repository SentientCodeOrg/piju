/**
 * The bar's edit page (D19): what is in it, in what order, and how many slots.
 *
 * ⚠️ iOS DRAWS THE SYSTEM'S OWN EDITABLE LIST — SwiftUI `List` › `ForEach` in
 * edit mode, so dragging a row and the red ⊖ are the ones Settings uses.
 * Android has no such list (and drag reorder is out of scope), so its rows
 * carry ↑ ↓ ⊖ ⊕ buttons instead.
 *
 * ⚠️ EVERY CHANGE GOES THROUGH `nav.ts` (`move`/`remove`/`add`/`setMax`), which
 * re-normalises — Home first, at most `max - 1` slots — so neither branch here
 * keeps a rule of its own.
 */

import React from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { SectionHeading } from '../parts';
import { Glyph, ICON } from '../icons';
import { activeScheme, colour, space, text, themed } from '../theme';
import { add, CATALOGUE, hiddenDests, MIN_SLOTS, move, remove, setMax, type Bar, type Dest } from '../nav';
import { useApp } from '../state';
import { useSheet } from '../sheets/host';
import type { ChoiceSheetProps } from '../sheets/ChoiceSheet';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { taskDetailStrings } from '@piju/ui/generated/task-detail';

/** The SF Symbol each slot wears — the bar's (Shell) and this page's. */
export const TAB_SYMBOL: Record<Dest | 'more', string> = {
  home: 'house', mine: 'checklist', inbox: 'tray', search: 'magnifyingglass', boards: 'square.grid.2x2',
  focus: 'target', settings: 'gearshape', more: 'ellipsis',
  notes: 'note.text', habits: 'calendar.badge.checkmark', stats: 'chart.bar',
  calendar: 'calendar', plan: 'checklist',
};

/** ⚠️ LAZY, INSIDE A `try` (D12): a native module absent from the runtime must not take the app down. */
const ui = (() => {
  if (Platform.OS !== 'ios') return null;

  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    return {
      views: require('@expo/ui/swift-ui') as typeof import('@expo/ui/swift-ui'),
      mods: require('@expo/ui/swift-ui/modifiers') as typeof import('@expo/ui/swift-ui/modifiers'),
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    return null;
  }
})();

export function TabBarScreen({ bar, onChange }: { bar: Bar; onChange: (bar: Bar) => void }): React.ReactElement {
  const app = useApp();
  const l = tabBarLabels(app.locale);
  const openChoice = useSheet<ChoiceSheetProps<number>>('choiceSheet');
  const hidden = hiddenDests(bar);
  // More takes the last slot, so the bar is full at `max - 1`.
  const full = bar.slots.length >= bar.max - 1;
  // D16: 2 destinations plus More is the floor — Home and its last companion
  // cannot be removed once the bar is down to it.
  const atMin = bar.slots.length <= MIN_SLOTS;
  const label = (dest: Dest) => CATALOGUE[dest].label(app.locale);
  const chooseMax = () => openChoice({
    title: l.tabBarMax,
    choices: [3, 4, 5].map((n) => ({ value: n, label: String(n) })),
    chosen: bar.max,
    onChoose: (n) => onChange(setMax(bar, n as 3 | 4 | 5)),
    onClose: () => {},
  });

  if (ui) {
    const { Host, List, Section, Label, LabeledContent, Button, Text: SText } = ui.views;
    const { environment, moveDisabled, deleteDisabled, disabled } = ui.mods;

    return (
      <Host style={styles.screen} colorScheme={activeScheme()}>
        <List modifiers={[environment({ key: 'editMode', value: 'active' })]}>
          <Section title={l.tabBar}>
            <List.ForEach
              // ⚠️ SwiftUI'S `destination` COUNTS THE ROW BEING MOVED, so a
              // move downwards lands one short once it is lifted out.
              onMove={([from], to) => onChange(move(bar, from, to > from ? to - 1 : to))}
              // ⚠️ GUARDED HERE TOO (D16), NOT JUST BY `deleteDisabled` BELOW:
              // `remove` itself already refuses under `MIN_SLOTS`, but a
              // no-op `onChange` still hits `changeBar`/`writeBar` for
              // nothing — this skips the round trip once the row it would
              // act on is disabled.
              onDelete={(indices) => { if (atMin) return; onChange(indices.reduce((next, i) => remove(next, bar.slots[i]), bar)); }}
            >
              {bar.slots.map((dest) => (dest === 'home' ? (
                <LabeledContent key={dest} label={<Label title={label(dest)} systemImage={TAB_SYMBOL[dest] as never} />} modifiers={[moveDisabled(), deleteDisabled()]}>
                  <SText>{l.tabBarPinned}</SText>
                </LabeledContent>
              ) : (
                <Label key={dest} title={label(dest)} systemImage={TAB_SYMBOL[dest] as never} modifiers={[deleteDisabled(atMin)]} />
              )))}
            </List.ForEach>
            <Label title={l.more} systemImage={TAB_SYMBOL.more as never} />
          </Section>
          <Section title={l.tabBarHidden} footer={full && hidden.length > 0 ? <SText>{l.tabBarFull}</SText> : undefined}>
            {hidden.map((dest) => (
              <Button key={dest} label={label(dest)} systemImage="plus.circle.fill" onPress={() => onChange(add(bar, dest))} modifiers={[disabled(full)]} />
            ))}
          </Section>
          <Section>
            <Button onPress={chooseMax}>
              <LabeledContent label={l.tabBarMax}>
                <SText>{String(bar.max)}</SText>
              </LabeledContent>
            </Button>
          </Section>
        </List>
      </Host>
    );
  }

  // Android: rows with buttons. The a11y words are borrowed from the web's
  // sort list (↑/↓) and the drawer's dependencies (⊖/⊕), which say the same thing.
  const words = mineLabels(app.locale).toolbar;
  const detail = taskDetailStrings[app.locale] ?? taskDetailStrings.en;
  const act = (glyph: 'collapse' | 'expand' | 'close' | 'add', said: string, off: boolean, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={run}
      hitSlop={space.xs}
      style={[styles.act, off ? styles.off : null]}
    >
      <Glyph name={glyph} size={ICON.inline} color={glyph === 'close' ? colour.brickInk : colour.ink} />
    </Pressable>
  );

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      <SectionHeading label={l.tabBar} />
      {bar.slots.map((dest, i) => (
        <View key={dest} style={styles.row}>
          <Glyph name={CATALOGUE[dest].icon} size={ICON.inline} color={colour.ink} />
          <Text style={[text.body, styles.name]}>{label(dest)}</Text>
          {dest === 'home' ? <Text style={text.small}>{l.tabBarPinned}</Text> : (
            <>
              {act('collapse', `${words.moveSortUp}: ${label(dest)}`, i <= 1, () => onChange(move(bar, i, i - 1)))}
              {act('expand', `${words.moveSortDown}: ${label(dest)}`, i === bar.slots.length - 1, () => onChange(move(bar, i, i + 1)))}
              {/* D16: disabled once the bar is down to Home plus one — `remove` itself refuses too. */}
              {act('close', `${detail.dependency_remove}: ${label(dest)}`, atMin, () => onChange(remove(bar, dest)))}
            </>
          )}
        </View>
      ))}
      <View style={styles.row}>
        <Glyph name="more" size={ICON.inline} color={colour.faint} />
        <Text style={[text.body, styles.name, { color: colour.faint }]}>{l.more}</Text>
      </View>

      <SectionHeading label={l.tabBarHidden} />
      {hidden.map((dest) => (
        <View key={dest} style={styles.row}>
          <Glyph name={CATALOGUE[dest].icon} size={ICON.inline} color={colour.ink} />
          <Text style={[text.body, styles.name]}>{label(dest)}</Text>
          {act('add', `${detail.dependency_add}: ${label(dest)}`, full, () => onChange(add(bar, dest)))}
        </View>
      ))}
      {full && hidden.length > 0 ? <Text style={[text.small, styles.hint]}>{l.tabBarFull}</Text> : null}

      <Pressable
        onPress={chooseMax}
        accessibilityRole="button"
        style={({ pressed }) => [styles.row, styles.maxRow, pressed ? { backgroundColor: colour.surface2 } : null]}
      >
        <Text style={[text.body, styles.name]}>{l.tabBarMax}</Text>
        <Text style={text.body}>{String(bar.max)}</Text>
        <Glyph name="forward" size={ICON.inline} color={colour.faint} />
      </Pressable>
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md,
    backgroundColor: colour.surface, borderBottomWidth: 1, borderBottomColor: colour.line,
  },
  name: { flex: 1 },
  act: { padding: space.xs },
  off: { opacity: 0.3 },
  hint: { paddingHorizontal: space.lg, paddingTop: space.sm },
  maxRow: { marginTop: space.xl },
}));
