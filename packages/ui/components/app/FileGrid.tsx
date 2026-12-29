/**
 * The cabinet's list, in either of its two layouts — `.tasks-files.is-grid`
 * and `.tasks-files.is-list` in `files.blade.php` + `app.css`: one markup,
 * two classes, never two components (the Blade page's own discipline: "the
 * row that shows an uploader the tile forgot" is what two components would
 * cost). `FileRow` draws one file either way; this file owns the LIST
 * itself — the wrapping block, and the one geometry problem the grid poses
 * that the rows layout does not.
 *
 * ⚠️ THE GRID IS THE ONE REAL LAYOUT PROBLEM ON THIS PAGE. Blade's grid is
 * `display: grid; grid-template-columns: repeat(auto-fill, minmax(190px,
 * 1fr)); gap: .8rem` (`app.css:15273`) — react-native-web has no CSS Grid at
 * all (`packages/ui/style.ts`'s own `REFUSED` map), and a plain wrapped flex
 * row is not a substitute: with `flexGrow` a partial last row STRETCHES its
 * tiles to fill the width, where `auto-fill`/`minmax` leaves the empty
 * columns empty. That is visible on any cabinet whose count is not a
 * multiple of the column count, which is most of them. So this measures its
 * own width and computes the column count and the exact tile size by hand:
 *
 *   columns = max(1, floor((w + GAP) / (FLOOR + GAP)))
 *   tile    = (w - GAP * (columns - 1)) / columns
 *
 * `gridMetrics()` below is that arithmetic, exported bare so a test can call
 * it directly with a known width rather than driving a real measurement.
 *
 * ⚠️ `gap` IS NOT, IN FACT, REFUSED BY `@piju/ui`'s `Style` GUARD — checked
 * against `packages/ui/style.ts`'s own `REFUSED` map before writing this file
 * (only `gridGap` is named there, with `gap` called out by name as the
 * supported one). So the grid wraps with a real `gap: GAP`, not
 * `marginRight`/`marginBottom` on every tile — the brief's own fallback
 * instruction for a refusal that was checked and did not happen.
 *
 * ⚠️ `onLayout` NOW EXISTS — 4d's UPDATE, WHILE THIS BATCH WAS IN FLIGHT.
 * This file used to measure with a bare `.measure()` on the ref, the way
 * `StatRow.tsx` recorded for page 1's own two-abreast row, because
 * `@piju/ui`'s `View` did not forward `onLayout` at the time this file was
 * written — that was ONE measurement, on mount, and a cabinet that changed
 * column count when the rail opened or the window resized after the first
 * paint was the honest cost of it. `packages/ui/primitives.tsx` has since
 * grown `onLayout?: (event: LayoutEvent) => void`, backed by a
 * `ResizeObserver` and forwarded by `View`/`Text`/`Pressable`/`ScrollView` —
 * the orchestrator's own note calls the old behaviour "a regression against
 * the CSS grid" this batch closes. `onLayout` is what `packages/ui`'s own
 * docblock names as the one portable way a Tier A component may measure
 * itself, so this file now uses it instead of the `.measure()` workaround,
 * and the grid re-flows on every resize the same way the CSS `auto-fill`
 * grid it replaces always did.
 *
 * ⚠️ A FIRST CALL CAN CARRY WIDTH 0 (a hidden ancestor, jsdom) — guarded
 * before it can reach `gridMetrics()`, which would otherwise divide by a
 * floor of zero and draw every tile at `Infinity` columns.
 *
 * ⚠️ BEFORE THE FIRST MEASUREMENT (SSR, and the first client frame) every
 * tile draws at the approximation `{ flexBasis: FLOOR, flexGrow: 1, minWidth:
 * 0 }` instead — an SSR'd or slow first paint with a few rows of tiles a
 * shade too wide is better than the list held back a frame waiting to be
 * exactly right.
 */

import React, { useState } from 'react';
import { StyleSheet, useBreakpoint, View, type LayoutEvent } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { FileRow } from './FileRow';
import type { FilesLabels, FilesRow } from './FilesView';

/** `.8rem`. */
const GAP = 12.8;
/** `minmax(190px, …)`. */
const FLOOR = 190;

/** The grid's own arithmetic, bare so a test can call it with a known width. */
export function gridMetrics(width: number): { columns: number; tile: number } {
  const columns = Math.max(1, Math.floor((width + GAP) / (FLOOR + GAP)));
  const tile = (width - GAP * (columns - 1)) / columns;

  return { columns, tile };
}

export interface FileGridProps {
  files: FilesRow[];
  layout: 'grid' | 'list';
  labels: FilesLabels;
  icon: (glyph: string) => React.ReactNode;
  thumb?: (file: FilesRow) => React.ReactNode;
  onOpen: (file: FilesRow) => void;
  onNavigate: (href: string) => void;
  testID?: string;
}

export function FileGrid(props: FileGridProps): React.ReactElement {
  const tokens = useTokens();
  const [width, setWidth] = useState<number | null>(null);
  // ⚠️ READ ONCE, HERE — never inside `FileRow`. `useBreakpoint()` is a
  // `resize` listener and a `useState` (`packages/ui/platform.ts`); one per
  // row is 2,000 listeners and 2,000 state writes per resize tick at
  // `SpaceFileLister::CEILING`, which this list is not bounded by the way
  // `ActivityRow`/`TrashRow`'s lists are. Every row gets the same boolean.
  const compact = useBreakpoint() === 'compact';

  /** Fires on mount AND on every later resize — see this file's own docblock. */
  function onLayout(event: LayoutEvent): void {
    const measuredWidth = event.nativeEvent.layout.width;

    // A hidden ancestor or a first jsdom pass can hand back 0; keep the
    // pre-measurement approximation rather than feeding it to gridMetrics().
    if (measuredWidth > 0) {
      setWidth(measuredWidth);
    }
  }

  const styles = StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: GAP,
    },
    // `.tasks-files.is-list` (app.css:15340-ish) — one bordered block, not a
    // border per row.
    list: {
      flexDirection: 'column',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      overflow: 'hidden',
    },
  });

  const tileStyle =
    props.layout !== 'grid'
      ? undefined
      : width === null
        ? { flexBasis: FLOOR, flexGrow: 1, minWidth: 0 }
        : { width: gridMetrics(width).tile, flexGrow: 0 };

  return (
    <View
      onLayout={onLayout}
      style={props.layout === 'grid' ? styles.grid : styles.list}
      testID={props.testID ?? 'files-list'}
    >
      {props.files.map((file, index) => (
        <FileRow
          key={file.id}
          file={file}
          layout={props.layout}
          tileStyle={tileStyle}
          last={index === props.files.length - 1}
          compact={compact}
          labels={props.labels}
          icon={props.icon}
          thumb={props.thumb}
          onOpen={props.onOpen}
          onNavigate={props.onNavigate}
        />
      ))}
    </View>
  );
}
