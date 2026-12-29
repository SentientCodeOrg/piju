/**
 * "Recent notes" — the Tier A twin of `home-card-notes.blade.php`'s body:
 * two answers behind a tab pair ("Latest"/"Pinned"), plus one door out at
 * the foot that is outside both panels — the chips swap two lists and this
 * link leads to the same place from either of them. The fold itself is
 * `FoldCard`'s (batch 8b, drawn by `HomeView`); this file is only the tabs,
 * the two row lists, their "show more" controls and the foot link.
 *
 * ⚠️ WHICH TAB IS SHOWING IS THIS COMPONENT'S OWN STATE — `BoardsStrip.
 * tsx`'s precedent (batch 8b) and `assigned.tsx`'s own note say why. Resets
 * to `'latest'` on mount, matching Blade's default chip.
 *
 * ⚠️ `more.href` IS `/notes`, A SCREEN AND NOT A REDIRECT —
 * `HomeScreen::notesCard()` sends it as a literal string: the one screen for
 * a note now, spanning every board this reader can see rather than only
 * their own (dev-docs/2026-09-23-notes-page.md). This file draws whatever
 * `card.more.href` says; it does not special-case it.
 *
 * ⚠️ THE BADGE'S LIVE RECOUNT IS NOT REPRODUCIBLE HERE EITHER — same gap as
 * `assigned.tsx`'s own note: `home-boards.js` rewrites the fold's badge as
 * the chips are pressed (`data-filter-count`, `home-card-notes.blade.
 * php:51-52`); `CardChrome`/`FoldCard` draw that badge from the page-level
 * `card.count` alone, fixed to `$latest->count()`, and this file has no route
 * to it. Reported, not fixed silently.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { HomeNoteRow, type HomeNoteRowShape } from '../HomeNoteRow';
import { ShowMore, type ShowMoreShape } from '@piju/ui/components/app/home/ShowMore';
import { TabStrip } from '../TabStrip';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';

interface NoteListPanel {
  rows: HomeNoteRowShape[];
  empty: string;
  showMore: ShowMoreShape | null;
}

export interface NotesCardShape extends HomeCard {
  card: 'notes';
  tabs: { latest: string; pinned: string; label: string };
  latest: NoteListPanel;
  pinned: NoteListPanel;
  more: { href: string; label: string };
}

function visibleRows(panel: NoteListPanel, revealed: boolean): HomeNoteRowShape[] {
  return revealed || panel.showMore === null ? panel.rows : panel.rows.slice(0, panel.showMore.from);
}

const TAB_PREFIX = 'tasks-home-notes';

export default function NotesCardBody(props: HomeCardComponentProps): React.ReactElement {
  // ⚠️ THE ARROW LEANS IN, and the words go accent — `.tasks-home-more:hover`
  // and `.tasks-home-more:hover i` (app.css:19342, 19347), which app.css calls
  // "the one flourish on the page… on the control whose whole meaning is
  // 'there is more this way'". `BoardsStrip.tsx` carries the same three lines;
  // a Tier A control could not say any of it until `Pressable` took a style
  // function of `{hovered, pressed, focused}`.
  const [moreOn, setMoreOn] = useState(false);
  const tokens = useTokens();
  const card = props.card as NotesCardShape;
  // ⚠️ SEEDED FROM THE CONTAINER, which is the only half that may read
  // `localStorage` — `web/app/home/tabs.ts` keeps this card's answer under
  // `app.home.boards.<card>`, exactly as `home-boards.js` keyed it. Absent
  // means open on 'latest' and remember nothing.
  const [tab, setTab] = useState<'latest' | 'pinned'>(props.initialTab === 'pinned' ? 'pinned' : 'latest');
  const panel = tab === 'latest' ? card.latest : card.pinned;
  const rows = visibleRows(panel, props.revealed);

  const styles = StyleSheet.create({
    tabs: {
      marginBottom: 8,
    },
    rows: { gap: 0 },
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      marginTop: 9.6,
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    onAccent: {
      color: tokens.accent,
    },
    moreGlyphOn: {
      color: tokens.accent,
      transform: 'translateX(2px)',
    },
    moreGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 10.24,
      color: tokens.muted,
    },
  });

  return (
    <View testID={props.testID}>
      <View style={styles.tabs}>
        <TabStrip
          items={[
            { key: 'latest', label: card.tabs.latest, id: `${TAB_PREFIX}-tab-latest`, controls: `${TAB_PREFIX}-latest` },
            { key: 'pinned', label: card.tabs.pinned, id: `${TAB_PREFIX}-tab-pinned`, controls: `${TAB_PREFIX}-pinned` },
          ]}
          active={tab}
          onSelect={(key) => {
              setTab(key as 'latest' | 'pinned');
              props.onTabChange?.(key);
            }}
          ariaLabel={card.tabs.label}
          testID={props.testID === undefined ? undefined : `${props.testID}-tabs`}
        />
      </View>

      <View id={`${TAB_PREFIX}-${tab}`} role="tabpanel" aria-labelledby={`${TAB_PREFIX}-tab-${tab}`} testID={props.testID === undefined ? undefined : `${props.testID}-panel`}>
        {rows.length > 0 ? (
          <View style={styles.rows}>
            {rows.map((row) => (
              <HomeNoteRow key={row.rowKey ?? row.id} row={row} menuLabel={props.rowMenuLabel} icon={props.icon} onOpen={props.onOpenNote} onRowMenu={props.onRowMenu} testID={props.testID} />
            ))}
          </View>
        ) : (
          <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
            {panel.empty}
          </Text>
        )}

        {panel.showMore !== null && !props.revealed && (
          <ShowMore showMore={panel.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
        )}
      </View>

      <Pressable
        style={styles.more}
        onHoverIn={() => setMoreOn(true)}
        onHoverOut={() => setMoreOn(false)} href={card.more.href} testID={props.testID === undefined ? undefined : `${props.testID}-more`}>
        <Text style={moreOn ? [styles.moreText, styles.onAccent] : styles.moreText}>{card.more.label}</Text>
        <Text style={moreOn ? [styles.moreGlyph, styles.moreGlyphOn] : styles.moreGlyph} aria-hidden>
          {props.icon('fas fa-arrow-right')}
        </Text>
      </Pressable>
    </View>
  );
}
