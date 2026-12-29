/**
 * "Latest files" — the Tier A twin of `home-card-files.blade.php`'s body.
 * The fold itself is `FoldCard`'s (web batch 8b, drawn by `HomeView`); this
 * file is only the row list, its empty sentence and its "show more" control.
 *
 * ⚠️ `previewKind`/`href`/`openHref`/`taskHref` ARE ALL THE SERVER'S OWN
 * ANSWERS, NEVER RE-DERIVED HERE — `HomeScreen::filesCard()`'s own comment:
 * "the server's answer about what may be shown", never a guess from the
 * filename. `HomeFileRow` already reads them as-is; this file passes the row
 * through unchanged.
 *
 * ⚠️ MOVED FROM `resources/js/ui/app/home/cards/files.tsx` (batch 1 of the
 * web-components-on-the-phone plan) AND DECOUPLED FROM `HomeView`'s wide
 * `HomeCardComponentProps`. That type (still web-only — `HomeView`/
 * `CardChrome` move in batch 2) is a bag of everything every one of the ten
 * Home cards might need; this file only ever read eight of its fields
 * (`card`, `revealed`, `onReveal`, `icon`, `rowMenuLabel`, `onOpenFile`,
 * `onRowMenu`, `testID`), and a shared package cannot import a web-only
 * type. `FilesCardBodyProps` below names exactly that subset — narrower than
 * `HomeCardComponentProps`, so the web's own registry (`import.meta.glob`,
 * an unchecked type assertion — see `today_plan.tsx`'s identical move in the
 * other direction) still resolves this file's default export as a
 * `HomeCardComponent` without a cast, and no web call site changed.
 *
 * ⚠️ TIER A.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../../../index';

import { useTokens } from '../../../../tokens';
import { HomeFileRow, type HomeFileRowShape } from '../HomeFileRow';
import { ShowMore, type ShowMoreShape } from '../ShowMore';

export interface FilesCardShape {
  rows: HomeFileRowShape[];
  empty: string;
  showMore: ShowMoreShape | null;
}

export interface FilesCardBodyProps {
  card: FilesCardShape;
  revealed: boolean;
  onReveal: () => void;
  icon: (glyph: string) => React.ReactNode;
  workspaceMark?: { glyph: React.ReactNode; label: string };
  rowMenuLabel: string | null;
  /** The pressed row's id AND its own `rowKey` — see `HomeFileRow.tsx`'s prop of the same name. The web's `HomeCardComponentProps.onOpenFile` takes the id alone and ignores the second, as JavaScript does. */
  onOpenFile: (id: number, rowKey: string) => void;
  onRowMenu: (id: number) => void;
  testID?: string;
}

function visibleRows(card: FilesCardShape, revealed: boolean): HomeFileRowShape[] {
  return revealed || card.showMore === null ? card.rows : card.rows.slice(0, card.showMore.from);
}

export function FilesCardBody(props: FilesCardBodyProps): React.ReactElement {
  const tokens = useTokens();
  const rows = visibleRows(props.card, props.revealed);

  const styles = StyleSheet.create({
    rows: { gap: 0 },
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
  });

  return (
    <View testID={props.testID}>
      {rows.length > 0 ? (
        <View style={styles.rows}>
          {rows.map((row) => (
            // ⚠️ `rowKey`, WHICH IS `row.id` UNTIL A CLIENT SAYS OTHERWISE —
            // never the array index. Both clients RE-PROJECT this list rather
            // than append to it (the web re-visits on `tasks:task-updated`,
            // `Home.tsx`'s `useLive`; the phone re-runs `homeFiles()` on every
            // `app.revision`), so a newly attached file arrives at `rows[0]`
            // and shifts every other row down. Under an index key React would
            // update each row in place and leave the keyboard focus, the
            // revealed ⋯ and the hover on whatever row now occupies that
            // position. `row.id` is unique on one web page and not across a
            // phone's aggregated workspaces, which is what `rowKey` is for.
            <HomeFileRow key={row.rowKey ?? row.id} row={row} menuLabel={props.rowMenuLabel} icon={props.icon} workspaceMark={props.workspaceMark} onOpen={props.onOpenFile} onRowMenu={props.onRowMenu} testID={props.testID} />
          ))}
        </View>
      ) : (
        <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
          {props.card.empty}
        </Text>
      )}

      {props.card.showMore !== null && !props.revealed && (
        <ShowMore showMore={props.card.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
      )}
    </View>
  );
}
