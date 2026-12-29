/**
 * One team's card — `settings/partials/teams-body.blade.php:138-228`'s
 * `<section class="tasks-team-card">`: the rename-in-place name, the
 * archive/restore/delete actions, the member/space chips, the roster with
 * a remove per member, and the add-member picker.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * `ChipRow` only.
 *
 * ⚠️ RENAMED IN PLACE, NOT THROUGH A DIALOG — Blade's own comment
 * (`teams-body.blade.php:142-148`) states why: a dialog would cover the
 * roster and the space count that say which team this is. `onRename` fires
 * on blur/submit, not on every keystroke — `team-admin.js`'s own split is
 * "optimistic and quiet" (plan §1.5), so the field holds its own typed text
 * between keystrokes (a plain ref, since `TextInput` is uncontrolled — see
 * `@piju/ui`'s own docblock) and only reports the finished string.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — EMPTY AND UNCHANGED ARE BOTH
 * REFUSED, MATCHING `team-admin.js`'s OWN `renamed()` (deleted by the flip,
 * read at `git show HEAD:resources/js/app/team-admin.js`): *"An empty name
 * is not a rename, it is a slip. The old one goes back."* and *"The
 * unchanged name is not a write."* `commitRename()` below is the same
 * shape `Mast.tsx`'s `MastNameField.commit()` already uses for the same
 * problem: `committedNameRef` holds the last name this card actually
 * reported (starting at `props.name`, and never re-seeded from it again,
 * because `Teams.tsx`'s rename is quiet-on-success — `props.name` stays
 * stale after a successful rename, so reverting to it rather than to the
 * last commit would put the OLD name back over a newly-saved one).
 * `nameFieldKey` remounts the field against a fresh `defaultValue` on a
 * revert, since `TextInput` is uncontrolled and cannot be written through a
 * ref (`TierAStaysPortableTest` forbids a DOM handle) — the same mechanism
 * `Mast.tsx`'s own `revertKey` uses and for the same reason.
 *
 * ⚠️ ADDING A MEMBER FIRES ON CHOICE, NOT ON A SEPARATE SAVE — Blade's
 * `<select data-team-action="add-member">` (`:219-226`) has no button
 * beside it; `team-admin.js` adds on `change`. This mirrors that: choosing
 * a name in the disclosure calls `onAddMember` immediately and the control
 * resets to its own placeholder, exactly as a native `<select>` reset to
 * its blank first `<option>` would need a script to do and this one does
 * itself. Contrast `PeopleRow`'s role select, which Blade pairs with an
 * explicit "Save" instead — two different controls in two different Blade
 * files, kept different here rather than forced to share a "does it
 * auto-apply" flag.
 *
 * ⚠️ THE ADD-MEMBER DROPDOWN RAISES THIS CARD'S OWN `zIndex` WHILE OPEN,
 * THE SAME COUNTERMEASURE `PeopleRow`'s role select uses — see that file's
 * own docblock and plan §7 R8. It is kept, and it is not sufficient on its
 * own: the OPEN STATE IS THE CALLER'S (`addOpen`/`onAddOpenChange`), because
 * the caller is what has to raise the wrapper this card sits in as well.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — READ THIS BEFORE "SIMPLIFYING" THE
 * OPEN STATE BACK INSIDE THIS FILE. Found in a real browser, then measured
 * with `getComputedStyle` up the live chain of the open panel:
 *
 *     the panel                        absolute  z 31
 *     the trigger's wrapper (`anchor`) relative  z 0
 *     THIS CARD'S ROOT                 relative  z 30   ✓
 *     `TeamsView`'s grid item          relative  z 0    ← trapped it
 *
 * A react-native-web `View` is `position: relative; z-index: 0` by default,
 * which is a STACKING CONTEXT — so this card's 30 competes only inside its
 * own grid item, and between grid items every card is 0 and DOM order
 * decides: the next card in the grid painted over the open panel. (It reads
 * on screen as clipping; it is not. No ancestor has `overflow: hidden` but
 * the panel itself, for its own corners — never "fix" this with overflow.)
 * Raising a row is not enough when the row sits inside another `View`:
 * every ancestor up to the common stacking parent has to be raised too,
 * which only the list laying the rows out can do. Hence the controlled
 * `open`, exactly as `PeopleView`'s own `RoleDropdown` states it: "the
 * caller is what has to raise a SIBLING row's `zIndex` while this is open".
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — ARCHIVE/RESTORE/DELETE NOW DRAW A
 * REAL FONT AWESOME GLYPH AND A REAL UIKIT TOOLTIP, NEITHER OF WHICH THIS
 * FILE CAN BUILD ITSELF. The glyph comes from `props.icon(glyph)`, the same
 * factory `AccessRoster.tsx`/`FacePicker.tsx`/`SpaceCard.tsx` already take —
 * Tier A cannot write `<i className="fas …">`. The tooltip is
 * `dataSet={{ tip: text }}`, `SpaceCard.tsx`'s own seam for
 * the same reason: `dataSet` is on react-native-web's allowlist and reaches
 * the DOM as `data-tip`, which `web/tooltip.ts` reads. Neither seam needed a DOM
 * class or an attribute literal inside this file — the frame itself
 * (26×26, transparent, `--faint`, hover `--surface-2`/`--line`, danger hover
 * `--brick`/`--brick-tint`) is drawn with tokens, matching
 * `.tasks-icon-button` (`app.css:4485-4506`) without reusing its class name.
 *
 * ⚠️ THE ADD-MEMBER LIST IS NOW SEARCHABLE — type to filter
 * `props.assignable` by name, case-insensitively. None of the four
 * candidate pickers fit: `AccessRoster`'s own add row and `InlineSelect`
 * are both bare, non-searchable disclosures (the same shape this file
 * already had); `FacePicker`'s search filters an icon/emoji catalogue, a
 * different shape entirely; `ZonePicker` is Tier B (plain DOM, no
 * `@piju/ui`) and built for ~400 grouped identifiers with truncation and
 * roving-tabindex keyboard nav — machinery this card's own handful of
 * teammates does not need and Tier A could not import anyway. So the
 * existing disclosure keeps its shape and gains one `TextInput` at the top
 * of its popover, filtering the same list it already drew.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { ChipRow } from './ChipRow';

export interface TeamCardMember {
  id: number;
  name: string;
}

export interface TeamCardAssignable {
  id: number;
  name: string;
}

export interface TeamCardProps {
  id: number;
  name: string;
  description: string | null;
  archived: boolean;
  /** Finished, pluralised — `trans_choice('app.member_count', …)`. */
  memberCountLine: string;
  /** Finished, pluralised — `trans_choice('app.space_count', …)`. */
  spaceCountLine: string;
  archivedLabel: string;
  members: TeamCardMember[];
  /** This team's own workspace's pool — already scoped, not the whole `assignable` map. */
  assignable: TeamCardAssignable[];
  canEdit: boolean;
  teamNameLabel: string;
  addMemberLabel: string;
  removeMemberLabel: string;
  noMembersLabel: string;
  archiveLabel: string;
  restoreLabel: string;
  deleteLabel: string;
  deleteHint: string;
  /** The add-member popover's search field placeholder — `// TODO(lang): app.team_member_search`, see `Teams.tsx`. */
  addMemberSearchPlaceholder: string;
  /** Drawn in the popover when a search matches nothing — `// TODO(lang): app.team_member_no_matches`. */
  addMemberNoMatches: string;
  /**
   * Whether this card's add-member picker is open — CONTROLLED, owned by
   * `TeamsView`. See this file's own docblock: the grid item around this
   * card has to be raised at the same moment, and only the view that draws
   * the grid can do that. It also means one picker at a time across the
   * whole grid, which a native `<select>` would have given for free.
   */
  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
  onRename: (next: string) => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
  onAddMember: (userId: number) => void;
  onRemoveMember: (userId: number) => void;
  /** A Font Awesome node from the web container — Tier A does not know Font Awesome. See this file's own docblock. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function TeamCard(props: TeamCardProps): React.ReactElement {
  const tokens = useTokens();
  const draftNameRef = useRef(props.name);
  // The last name this card actually reported — see this file's own
  // docblock on why a revert targets this, not `props.name`.
  const committedNameRef = useRef(props.name);
  // Bumped to remount the (uncontrolled) name field against a fresh
  // `defaultValue` on a revert — see this file's own docblock.
  const [nameFieldKey, setNameFieldKey] = useState(0);
  // `addOpen` is the CALLER's — see this file's own docblock. Only the
  // search text is this card's own.
  const [addQuery, setAddQuery] = useState('');
  /** Which of the two header actions is hovered, if any — drives the icon's
      own colour change on hover, since that colour sits on a sibling `Text`
      the Pressable's own `({hovered}) => …` style callback cannot reach.
      Same pattern `SettingsTabStrip.tsx` uses for its own tab labels. */
  const [hoveredAction, setHoveredAction] = useState<'toggle' | 'delete' | null>(null);

  // The search text is cleared whenever the picker is not open — an effect
  // rather than a line inside a press handler, because the close is not
  // always this card's own press any more: `TeamsView` closes this picker
  // when another card's is opened, and a query left behind by that close
  // would filter the list the next time this one opened.
  useEffect(() => {
    if (!props.addOpen) setAddQuery('');
  }, [props.addOpen]);

  // See this file's own docblock — mirrors `Mast.tsx`'s `MastNameField.commit()`.
  function commitRename(): void {
    const trimmed = draftNameRef.current.trim();

    // An empty name is not a rename, it is a slip. The old one goes back.
    if (trimmed === '') {
      draftNameRef.current = committedNameRef.current;
      setNameFieldKey((key) => key + 1);

      return;
    }

    // The unchanged name is not a write. A reader who clicked into the
    // field to read it and tabbed out would otherwise store what was
    // already there.
    if (trimmed === committedNameRef.current) {
      return;
    }

    committedNameRef.current = trimmed;
    props.onRename(trimmed);
  }

  const filteredAssignable = props.assignable.filter((admin) =>
    admin.name.toLowerCase().includes(addQuery.trim().toLowerCase())
  );

  const styles = StyleSheet.create({
    card: {
      gap: 9.6,
      padding: 14.4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      // See this file's own docblock on the R8 countermeasure — kept, and
      // paired with the grid item `TeamsView` raises at the same moment.
      zIndex: props.addOpen ? 30 : 0,
    },
    archivedCard: {
      opacity: 0.75,
    },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    nameStatic: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    nameField: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 120,
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
      paddingVertical: 3.2,
      paddingHorizontal: 6.4,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      outlineStyle: 'none',
    },
    actions: {
      flexDirection: 'row',
      gap: 6.4,
    },
    // `.tasks-icon-button` (app.css:4485-4498): 26×26, transparent by
    // default, `--faint`; hover brings `--ink-soft` on `--surface-2` with a
    // `--line` border. `.tasks-icon-button--danger:hover` (app.css:4506)
    // only changes on hover too — the delete button looks exactly like the
    // archive button until it is hovered, matching Blade.
    iconButton: {
      width: 26,
      height: 26,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
    },
    iconButtonHovered: {
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    iconButtonDangerHovered: {
      backgroundColor: tokens['brick-tint'],
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 11.52,
      color: tokens.faint,
    },
    iconGlyphHovered: {
      color: tokens['ink-soft'],
    },
    iconGlyphDangerHovered: {
      color: tokens.brick,
    },
    description: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    members: {
      gap: 4.8,
    },
    member: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingVertical: 4,
      paddingHorizontal: 9.6,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
      alignSelf: 'flex-start',
    },
    memberName: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
    },
    memberRemove: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
    },
    anchor: {
      position: 'relative',
      alignSelf: 'flex-start',
      minWidth: 160,
    },
    add: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minHeight: 30,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    addLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.muted,
    },
    // No shadow token — see `PeopleRow.tsx`'s own note on why `shadow-sm`/
    // `shadow-md` (CSS `box-shadow` strings) cannot back a Tier A popover.
    list: {
      position: 'absolute',
      top: 34,
      left: 0,
      right: 0,
      maxHeight: 220,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      zIndex: 31,
      overflow: 'hidden',
    },
    // The one control this popover adds — see this file's own docblock on
    // why a search box over the existing disclosure, not a borrowed picker.
    search: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
      paddingVertical: 6.4,
      paddingHorizontal: 10.4,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
      outlineStyle: 'none',
    },
    // Caps at `list`'s own 220 minus roughly the search field's own height,
    // so the field stays put and only the matches scroll under it.
    optionsScroll: {
      maxHeight: 178,
    },
    option: {
      paddingVertical: 6.4,
      paddingHorizontal: 10.4,
    },
    optionHovered: {
      backgroundColor: tokens.hover,
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    noMatches: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
      paddingVertical: 8,
      paddingHorizontal: 10.4,
    },
  });

  // `teams-body.blade.php:183,188` — a person glyph on the member count, a
  // columns glyph on the space count. The archived chip carries none, as
  // Blade's own `<span class="tasks-chip">{{ __('app.archived') }}</span>`
  // (`:190`) does not either.
  const chips: { label: string; icon?: React.ReactNode; tone?: 'warning' }[] = [
    { label: props.memberCountLine, icon: props.icon('fas fa-user') },
    { label: props.spaceCountLine, icon: props.icon('fas fa-table-columns') },
  ];
  if (props.archived) chips.push({ label: props.archivedLabel });

  return (
    <View style={[styles.card, props.archived && styles.archivedCard]} testID={props.testID}>
      <View style={styles.head}>
        {props.canEdit ? (
          <TextInput
            key={nameFieldKey}
            defaultValue={committedNameRef.current}
            onChangeText={(next) => {
              draftNameRef.current = next;
            }}
            onBlur={commitRename}
            onSubmitEditing={commitRename}
            maxLength={120}
            accessibilityLabel={props.teamNameLabel}
            style={styles.nameField}
          />
        ) : (
          <Text style={styles.nameStatic} role="heading" aria-level={2}>
            {props.name}
          </Text>
        )}

        {props.canEdit && (
          <View style={styles.actions}>
            <Pressable
              role="button"
              onPress={props.archived ? props.onRestore : props.onArchive}
              accessibilityLabel={props.archived ? props.restoreLabel : props.archiveLabel}
              // `dataSet` → `data-tip` — see this file's own docblock.
              dataSet={{ tip: props.archived ? props.restoreLabel : props.archiveLabel }}
              onHoverIn={() => setHoveredAction('toggle')}
              onHoverOut={() => setHoveredAction((was) => (was === 'toggle' ? null : was))}
              style={[styles.iconButton, hoveredAction === 'toggle' && styles.iconButtonHovered]}
            >
              <Text style={[styles.iconGlyph, hoveredAction === 'toggle' && styles.iconGlyphHovered]}>
                {props.icon(props.archived ? 'fas fa-box-open' : 'fas fa-box-archive')}
              </Text>
            </Pressable>

            <Pressable
              role="button"
              onPress={props.onDelete}
              accessibilityLabel={props.deleteLabel}
              // ⚠️ THE TOOLTIP IS `deleteHint` (the full sentence), THE
              // ACCESSIBLE NAME IS `deleteLabel` ("Delete") — the two Blade
              // strings stay different, on purpose (this batch's own brief).
              dataSet={{ tip: props.deleteHint }}
              onHoverIn={() => setHoveredAction('delete')}
              onHoverOut={() => setHoveredAction((was) => (was === 'delete' ? null : was))}
              style={[
                styles.iconButton,
                hoveredAction === 'delete' && styles.iconButtonHovered,
                hoveredAction === 'delete' && styles.iconButtonDangerHovered,
              ]}
            >
              <Text
                style={[
                  styles.iconGlyph,
                  hoveredAction === 'delete' && styles.iconGlyphHovered,
                  hoveredAction === 'delete' && styles.iconGlyphDangerHovered,
                ]}
              >
                {props.icon('fas fa-trash')}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <ChipRow chips={chips} />

      {props.description !== null && <Text style={styles.description}>{props.description}</Text>}

      <View style={styles.members}>
        {props.members.length === 0 ? (
          <Text style={styles.empty}>{props.noMembersLabel}</Text>
        ) : (
          props.members.map((member) => (
            <View key={member.id} style={styles.member}>
              <Text style={styles.memberName}>{member.name}</Text>
              {props.canEdit && (
                <Pressable
                  role="button"
                  onPress={() => props.onRemoveMember(member.id)}
                  accessibilityLabel={props.removeMemberLabel}
                >
                  {/* `teams-body.blade.php:206`'s `fas fa-xmark`, not a bare
                      unicode ✕ — see `AccessRoster.tsx`/`SpaceCreate.tsx`'s
                      own `removeGlyph` for the same shape. */}
                  <Text style={styles.memberRemove}>{props.icon('fas fa-xmark')}</Text>
                </Pressable>
              )}
            </View>
          ))
        )}
      </View>

      {props.canEdit && (
        <View style={styles.anchor}>
          <Pressable
            role="button"
            accessibilityLabel={props.addMemberLabel}
            accessibilityState={{ expanded: props.addOpen }}
            onPress={() => props.onAddOpenChange(!props.addOpen)}
            style={styles.add}
          >
            <Text style={styles.addLabel}>{props.addMemberLabel}</Text>
            <Text style={styles.disclosure}>{props.addOpen ? '▲' : '▼'}</Text>
          </Pressable>

          {props.addOpen && (
            <View style={styles.list}>
              {/* Unmounts (and so resets to empty) every time the popover
                  closes — the effect above clears `addQuery` to match, so
                  the field and the filter always agree on reopening,
                  however the picker came to be closed. */}
              <TextInput
                autoFocus
                onChangeText={setAddQuery}
                placeholder={props.addMemberSearchPlaceholder}
                // ⚠️ `placeholderTextColor` IS `--faint`, NOT `color` — see
                // `TaskDetailView.tsx`'s own note on the same fix.
                placeholderTextColor={tokens.faint}
                accessibilityLabel={props.addMemberSearchPlaceholder}
                style={styles.search}
                testID={props.testID === undefined ? undefined : `${props.testID}-add-search`}
              />

              <ScrollView style={styles.optionsScroll}>
                {filteredAssignable.length === 0 ? (
                  <Text style={styles.noMatches}>{props.addMemberNoMatches}</Text>
                ) : (
                  filteredAssignable.map((admin) => (
                    <Pressable
                      key={admin.id}
                      role="button"
                      onPress={() => {
                        props.onAddOpenChange(false);
                        props.onAddMember(admin.id);
                      }}
                      style={({ hovered }) => [styles.option, hovered && styles.optionHovered]}
                    >
                      <Text style={styles.optionText}>{admin.name}</Text>
                    </Pressable>
                  ))
                )}
              </ScrollView>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
