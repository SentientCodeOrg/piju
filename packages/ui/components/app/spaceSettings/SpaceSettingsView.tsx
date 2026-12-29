/**
 * The Space settings screen's whole Tier A tree: the tab strip and the six
 * panes it switches between. The React reading of `space-settings-body.
 * blade.php`'s `[data-settings-tabs]` wrapper (`:53-106` for the strip,
 * `:108-766` for the six `<section data-settings-pane>` blocks) — the
 * container (`resources/js/web/screens/App/SpaceSettings.tsx`, Tier B)
 * supplies every prop below from one read and reports every press back
 * through the flat callback list.
 *
 * ⚠️ ALL SIX PANES ARE ALWAYS MOUNTED; ONLY THE ACTIVE ONE LACKS
 * `display: 'none'` (checklist item 22). `list.blade.php:769` links straight
 * at `space_path($space, '/settings#tasks-field-list')`, and the container's
 * own hash lookup (`document.querySelector(hash + ', [id="…"]')`) only finds
 * an id that is actually IN the document — a pane rendered only when active
 * would make that link land nowhere the moment it opens on any tab but
 * Fields. `style={{display:'none'}}`, never a `hidden` prop: `ViewProps`
 * carries no such prop at all (`packages/ui/primitives.tsx`), so this is the
 * only way to hide one.
 *
 * ⚠️ ONLY ONE COLOUR POPOVER, ACROSS EVERY PANE. `openColour` is a single
 * slot the container owns and every pane's dots share — `SectionsPane.tsx`'s
 * own docblock says opening a second closes the first "by construction",
 * which is only true because there is nowhere else for a second key to live.
 * This file is the one place that hands the SAME `openColour`/
 * `onColourOpen`/`onColourClose` triple to all four panes that have dots
 * (Sections, Labels, Fields' choice editors) — nothing here decides which
 * dot wins, that is still each dot's own key comparison.
 *
 * ⚠️ FIVE OF SIX DRAFTS AND ONE BUSY FLAG ARE ALSO PASSED THROUGH, NEVER
 * OWNED. `sectionsDraft`/`labelsDraft`/`fieldsDraft`/`shareDraft`/
 * `editingNote`/`shareBusy` are the container's own state (what a reader has
 * typed into an add-form that has not been submitted yet, which section's
 * description is open, whether a publish request is in flight) — this file
 * only threads them to the one pane that reads each.
 *
 * ⚠️ SO ARE THE THREE DRAFT `resetKey`s. `sectionsDraftResetKey`/
 * `labelsDraftResetKey`/`fieldsDraftResetKey` are the container's own
 * counters, bumped after a successful add so each pane's uncontrolled name
 * field remounts empty — see `SectionsPane.tsx`'s/`LabelsPane.tsx`'s/
 * `FieldsPane.tsx`'s own docblocks. This file only forwards each to its own
 * pane as that pane's `resetKey`/`draftResetKey` prop.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp } from '@piju/ui';

import { SettingsTabStrip } from '../../../../../resources/js/ui/app/spaceSettings/SettingsTabStrip';
import { SectionsPane, type SectionDraft } from './SectionsPane';
import { LabelsPane, type LabelDraft } from './LabelsPane';
import { FieldsPane, type FieldDraft } from './FieldsPane';
import { ViewTabsPane } from './ViewTabsPane';
import { SharePane, type ShareDraft } from './SharePane';
import { SpacePane } from './SpacePane';
import type { ColourValue, FieldChoice, SpaceDuplicateDraft, SpaceSettingsData, SpaceSettingsTabKey, SpaceTemplateDraft } from './types';

export interface SpaceSettingsViewProps {
  data: SpaceSettingsData;
  active: SpaceSettingsTabKey;
  icon: (glyph: string) => React.ReactNode;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  onSelectTab: (key: SpaceSettingsTabKey, moveFocus: boolean) => void;

  /** The shared colour-popover slot's key, or null when none is open — one slot for every dot on the screen. */
  openColour: string | null;
  onColourOpen: (key: string, domId: string) => void;
  onColourClose: (domId: string, restoreFocus: boolean) => void;

  /* ── Sections ────────────────────────────────────────────────────── */
  sectionsDraft: SectionDraft;
  /** Bumped by the container after a successful section add — see `SectionsPane.tsx`'s own docblock. */
  sectionsDraftResetKey?: number;
  /** Which section's description is being written, by id, or null. */
  editingNote: number | null;
  onSectionMove: (id: number, direction: -1 | 1) => void;
  onSectionRename: (id: number, name: string) => void;
  onSectionColour: (id: number, value: ColourValue) => void;
  onSectionToggleDone: (id: number) => void;
  onSectionDelete: (id: number) => void;
  onSectionNoteOpen: (id: number) => void;
  onSectionNoteSave: (id: number, next: string) => void;
  onSectionNoteCancel: (id: number) => void;
  onSectionsDraft: (patch: Partial<SectionDraft>) => void;
  onSectionAdd: () => void;

  /* ── Labels ──────────────────────────────────────────────────────── */
  labelsDraft: LabelDraft;
  /** Bumped by the container after a successful label add — see `LabelsPane.tsx`'s own docblock. */
  labelsDraftResetKey?: number;
  onLabelRename: (id: number, name: string) => void;
  onLabelColour: (id: number, value: ColourValue) => void;
  onLabelDelete: (id: number) => void;
  onLabelsDraft: (patch: Partial<LabelDraft>) => void;
  onLabelAdd: () => void;

  /* ── Fields ──────────────────────────────────────────────────────── */
  fieldsDraft: FieldDraft;
  /** Bumped by the container after a successful field add — see `FieldsPane.tsx`'s own docblock. */
  fieldsDraftResetKey?: number;
  /** Per field id, bumped by the container to put a field's choice labels back — see `ChoiceEditor.tsx`'s own `resetKey` docblock. */
  fieldChoicesResetKeys?: Record<number, number>;
  onFieldRename: (id: number, name: string) => void;
  onFieldChoices: (id: number, choices: FieldChoice[]) => void;
  onFieldDelete: (id: number) => void;
  onFieldTemplate: (key: string) => void;
  onFieldsDraft: (patch: Partial<FieldDraft>) => void;
  onFieldAdd: () => void;

  /* ── Tabs ────────────────────────────────────────────────────────── */
  onViewTabToggle: (key: string) => void;

  /* ── Share ───────────────────────────────────────────────────────── */
  shareDraft: ShareDraft;
  shareBusy: boolean;
  /** The address input's own DOM id — see `SharePane.tsx`'s own docblock. */
  shareUrlDomId: string;
  /** Bumped by the container after every save attempt — see `SharePane.tsx`'s own docblock. */
  sharePassphraseResetKey?: number;
  onShareDraft: (patch: Partial<ShareDraft>) => void;
  onShareSave: () => void;
  onShareCopy: () => void;
  onShareRegenerate: () => void;
  onShareRevoke: () => void;
  /** `SharePane`'s `addressElsewhere` — a host whose read withholds the address (the desktop). */
  shareAddressElsewhere?: { label: string; onPress: () => void };

  /* ── Space ───────────────────────────────────────────────────────── */
  onSpaceArchive: () => void;
  onSpaceRestore: () => void;
  onSpaceDelete: () => void;
  onSpaceDuplicate: (draft: SpaceDuplicateDraft) => void;
  onSpaceSaveTemplate: (draft: SpaceTemplateDraft) => void;

  testID?: string;
}

export function SpaceSettingsView(props: SpaceSettingsViewProps): React.ReactElement {
  const drawn = new Set(props.data.tabs.map((tab) => tab.key));

  const styles = StyleSheet.create({
    // ⚠️ NO WIDTH CAP ON THE ROOT, AND `--tasks-settings-form` IS NOT ONE.
    // `.tasks-shell--page { --tasks-settings-form: 30rem }` (`app.css:10767`)
    // declares a token that exactly two rules read — `.tasks-field`
    // (`:10769`) and `.tasks-shell--page .tasks-settings-hint` (`:10771`). It
    // caps a form field and a hint paragraph, never the pane: the shell itself
    // is `max-width: none` (`app.css:38-41`). Wearing 480 here drew the whole
    // screen as a quarter-width column inside a 919px pane, where the Blade
    // page's section list spanned ~1125px at 1440. The per-pane hint and field
    // widths carry the token themselves.
    root: {
      width: '100%',
    },
    // `.tasks-settings-tablist`'s own row lives in `SettingsTabStrip.tsx`;
    // this is `.tasks-settings-tabs` itself — the popover's positioning
    // anchor (`app.css:18375` `position: relative`).
    tabs: {
      position: 'relative',
    },
    // `role="tabpanel"` gets no geometry of its own beyond what each pane
    // draws — `.tasks-settings-pane` carries none in `app.css` beyond the
    // `.is-tabbed` rules already reproduced per-pane (`FieldsPane.tsx`'s own
    // docblock).
    pane: {
      marginTop: 16,
    },
    paneHidden: {
      display: 'none',
    },
  });

  function paneStyle(key: SpaceSettingsTabKey): StyleProp {
    return [styles.pane, props.active !== key && styles.paneHidden];
  }

  return (
    <View style={styles.root} testID={props.testID}>
      <View style={styles.tabs}>
        <SettingsTabStrip
          tabs={props.data.tabs}
          active={props.active}
          label={props.data.text.page.settings}
          icon={props.icon}
          onSelect={props.onSelectTab}
          testID={props.testID === undefined ? undefined : `${props.testID}-tabs`}
        />

        {drawn.has('sections') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'sections' }}
            style={paneStyle('sections')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-sections`}
          >
            <SectionsPane
              rows={props.data.sections}
              canEdit={props.data.canEdit}
              text={props.data.text.sections}
              colourText={props.data.text.colour}
              palette={props.data.palette}
              defaultColour={props.data.defaultColour}
              caps={props.data.caps}
              openColour={props.openColour}
              editingNote={props.editingNote}
              draft={props.sectionsDraft}
              resetKey={props.sectionsDraftResetKey}
              icon={props.icon}
              renderCustom={props.renderCustom}
              onMove={props.onSectionMove}
              onRename={props.onSectionRename}
              onColour={props.onSectionColour}
              onToggleDone={props.onSectionToggleDone}
              onDelete={props.onSectionDelete}
              onNoteOpen={props.onSectionNoteOpen}
              onNoteSave={props.onSectionNoteSave}
              onNoteCancel={props.onSectionNoteCancel}
              onDraft={props.onSectionsDraft}
              onAdd={props.onSectionAdd}
              onColourOpen={props.onColourOpen}
              onColourClose={props.onColourClose}
              testID={props.testID === undefined ? undefined : `${props.testID}-sections`}
            />
          </View>
        )}

        {drawn.has('labels') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'labels' }}
            style={paneStyle('labels')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-labels`}
          >
            <LabelsPane
              rows={props.data.labels}
              canEdit={props.data.canEdit}
              text={props.data.text.labels}
              colourText={props.data.text.colour}
              palette={props.data.palette}
              defaultColour={props.data.defaultColour}
              caps={props.data.caps}
              openColour={props.openColour}
              draft={props.labelsDraft}
              resetKey={props.labelsDraftResetKey}
              icon={props.icon}
              renderCustom={props.renderCustom}
              onRename={props.onLabelRename}
              onColour={props.onLabelColour}
              onDelete={props.onLabelDelete}
              onDraft={props.onLabelsDraft}
              onAdd={props.onLabelAdd}
              onColourOpen={props.onColourOpen}
              onColourClose={props.onColourClose}
              testID={props.testID === undefined ? undefined : `${props.testID}-labels`}
            />
          </View>
        )}

        {drawn.has('fields') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'fields' }}
            style={paneStyle('fields')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-fields`}
          >
            <FieldsPane
              rows={props.data.fields}
              templates={props.data.fieldTemplates}
              fieldTypes={props.data.fieldTypes}
              canEdit={props.data.canEdit}
              draft={props.fieldsDraft}
              text={props.data.text.fields}
              colourText={props.data.text.colour}
              palette={props.data.palette}
              defaultColour={props.data.defaultColour}
              caps={props.data.caps}
              openColour={props.openColour}
              needsChoicesText={props.data.text.warn.needsChoices}
              draftResetKey={props.fieldsDraftResetKey}
              choicesResetKeys={props.fieldChoicesResetKeys}
              icon={props.icon}
              renderCustom={props.renderCustom}
              onRename={props.onFieldRename}
              onChoices={props.onFieldChoices}
              onDelete={props.onFieldDelete}
              onTemplate={props.onFieldTemplate}
              onDraft={props.onFieldsDraft}
              onAdd={props.onFieldAdd}
              onColourOpen={props.onColourOpen}
              onColourClose={props.onColourClose}
              testID={props.testID === undefined ? undefined : `${props.testID}-fields`}
            />
          </View>
        )}

        {drawn.has('tabs') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'tabs' }}
            style={paneStyle('tabs')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-tabs`}
          >
            <ViewTabsPane
              rows={props.data.viewTabs}
              text={props.data.text.viewTabs}
              icon={props.icon}
              onToggle={props.onViewTabToggle}
              testID={props.testID === undefined ? undefined : `${props.testID}-viewtabs`}
            />
          </View>
        )}

        {drawn.has('share') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'share' }}
            style={paneStyle('share')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-share`}
          >
            <SharePane
              publication={props.data.publication}
              views={props.data.publishViews}
              draft={props.shareDraft}
              busy={props.shareBusy}
              text={props.data.text.share}
              titlePlaceholder={props.data.space.name}
              caps={props.data.caps}
              urlDomId={props.shareUrlDomId}
              passphraseResetKey={props.sharePassphraseResetKey}
              icon={props.icon}
              onDraft={props.onShareDraft}
              onSave={props.onShareSave}
              onCopy={props.onShareCopy}
              onRegenerate={props.onShareRegenerate}
              onRevoke={props.onShareRevoke}
              addressElsewhere={props.shareAddressElsewhere}
              testID={props.testID === undefined ? undefined : `${props.testID}-share`}
            />
          </View>
        )}

        {drawn.has('space') && (
          <View
            role="tabpanel"
            dataSet={{ settingsPane: 'space' }}
            style={paneStyle('space')}
            testID={props.testID === undefined ? undefined : `${props.testID}-pane-space`}
          >
            <SpacePane
              archived={props.data.space.archived}
              canSeed={props.data.canManage && !props.data.space.isPersonal && !props.data.space.isDemo && !props.data.space.archived}
              text={props.data.text.space}
              icon={props.icon}
              onArchive={props.onSpaceArchive}
              onRestore={props.onSpaceRestore}
              onDelete={props.onSpaceDelete}
              onDuplicate={props.onSpaceDuplicate}
              onSaveTemplate={props.onSpaceSaveTemplate}
              testID={props.testID === undefined ? undefined : `${props.testID}-space`}
            />
          </View>
        )}
      </View>
    </View>
  );
}
