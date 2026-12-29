/**
 * The Space pane — seed actions (duplicate / save as template), then archive,
 * restore, delete. Dialogs stay inline here; the container posts.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useSpaceSettingsPhone } from './phone';
import {
  SPACE_STRUCTURE_PARTS,
  type SpaceDuplicateDraft,
  type SpaceStructurePart,
  type SpaceTemplateDraft,
  type SpaceText,
} from './types';

export interface SpacePaneProps {
  archived: boolean;
  /** Owner of a non-personal, non-archived board — draws Duplicate / Save as template. */
  canSeed: boolean;
  text: SpaceText;
  icon: (glyph: string) => React.ReactNode;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
  onDuplicate: (draft: SpaceDuplicateDraft) => void;
  /** May return a Promise — the pane waits, then shows `templateSaved` inline. */
  onSaveTemplate: (draft: SpaceTemplateDraft) => void | Promise<void>;
  testID?: string;
}

type Panel = null | 'duplicate' | 'template';

function allPartsOn(): Record<SpaceStructurePart, boolean> {
  return {
    sections: true,
    labels: true,
    fields: true,
    saved_views: true,
    tabs: true,
  };
}

function chosenParts(flags: Record<SpaceStructurePart, boolean>): SpaceStructurePart[] {
  return SPACE_STRUCTURE_PARTS.filter((part) => flags[part]);
}

export function SpacePane(props: SpacePaneProps): React.ReactElement {
  const onPhone = useSpaceSettingsPhone() !== null;
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const [hoveredPrimary, setHoveredPrimary] = useState(false);
  const [hoveredDelete, setHoveredDelete] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [dupName, setDupName] = useState(props.text.copyName);
  const [dupParts, setDupParts] = useState(allPartsOn);
  const [copyAccess, setCopyAccess] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDescription, setTplDescription] = useState('');
  const [tplParts, setTplParts] = useState(allPartsOn);
  const [tplBusy, setTplBusy] = useState(false);
  const [tplSaved, setTplSaved] = useState(false);

  const styles = StyleSheet.create({
    heading: {
      display: 'none',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      marginTop: 4,
      fontSize: 13,
      lineHeight: 18,
      color: tokens.muted,
    },
    seed: {
      marginTop: 16,
      gap: 8,
    },
    savedNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
      fontWeight: 600,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7.2,
    },
    ghostButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    ghostButtonHovered: {
      borderColor: tokens.faint,
    },
    ghostButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens.ink,
    },
    panel: {
      marginTop: 8,
      padding: 12.8,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      gap: 8,
    },
    fieldLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 600,
      color: tokens.muted,
      marginBottom: 4,
    },
    input: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
      paddingVertical: 7,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 2,
    },
    checkLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
    danger: {
      marginTop: 16,
      padding: 12.8,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['brick-tint'],
      backgroundColor: tokens['brick-tint'],
    },
    dangerHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      marginBottom: 4.8,
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 800,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: tokens.brick,
    },
    dangerHint: {
      marginBottom: 8.8,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.muted,
    },
    deleteButtonText: {
      color: tokens.brick,
    },
    deleteButtonHovered: {
      borderColor: tokens.brick,
      backgroundColor: tokens['brick-tint'],
    },
  });

  function openDuplicate(): void {
    setDupName(props.text.copyName);
    setDupParts(allPartsOn());
    setCopyAccess(false);
    setPanel('duplicate');
  }

  function openTemplate(): void {
    setTplName('');
    setTplDescription('');
    setTplParts(allPartsOn());
    setTplSaved(false);
    setTplBusy(false);
    setPanel('template');
  }

  function togglePart(
    which: 'dup' | 'tpl',
    part: SpaceStructurePart,
  ): void {
    if (which === 'dup') {
      setDupParts((was) => ({ ...was, [part]: !was[part] }));
    } else {
      setTplParts((was) => ({ ...was, [part]: !was[part] }));
    }
  }

  function submitDuplicate(): void {
    const name = dupName.trim();
    const parts = chosenParts(dupParts);

    if (name === '' || parts.length === 0) return;

    props.onDuplicate({ name, parts, copyAccess });
    setPanel(null);
  }

  function submitTemplate(): void {
    const name = tplName.trim();
    const parts = chosenParts(tplParts);

    if (name === '' || parts.length === 0 || tplBusy) return;

    setTplBusy(true);
    setTplSaved(false);

    void Promise.resolve(
      props.onSaveTemplate({
        name,
        description: tplDescription.trim(),
        parts,
      }),
    )
      .then(() => {
        setTplSaved(true);
        setTplBusy(false);
        setPanel(null);
      })
      .catch(() => {
        setTplBusy(false);
      });
  }

  function partsChecks(which: 'dup' | 'tpl', flags: Record<SpaceStructurePart, boolean>): React.ReactNode {
    return SPACE_STRUCTURE_PARTS.map((part) => (
      <Pressable
        key={part}
        role="checkbox"
        accessibilityState={{ checked: flags[part] }}
        accessibilityLabel={props.text.parts[part]}
        onPress={() => togglePart(which, part)}
        style={styles.checkRow}
        testID={props.testID === undefined ? undefined : `${props.testID}-part-${which}-${part}`}
      >
        <Text style={styles.checkLabel}>
          {flags[part] ? '☑' : '☐'} {props.text.parts[part]}
        </Text>
      </Pressable>
    ));
  }

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {onPhone ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-sliders')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      {props.canSeed && (
        <View style={styles.seed} testID={props.testID === undefined ? undefined : `${props.testID}-seed`}>
          {tplSaved && (
            <Text style={styles.savedNote} testID={props.testID === undefined ? undefined : `${props.testID}-template-saved`}>
              {props.text.templateSaved}
            </Text>
          )}
          <View style={styles.row}>
            <Pressable
              role="button"
              accessibilityLabel={props.text.duplicate}
              style={styles.ghostButton}
              onPress={openDuplicate}
              testID={props.testID === undefined ? undefined : `${props.testID}-duplicate`}
            >
              <Text style={styles.ghostButtonText}>
                {props.icon('fa-copy')}
                {props.text.duplicate}
              </Text>
            </Pressable>
            <Pressable
              role="button"
              accessibilityLabel={props.text.saveAsTemplate}
              style={styles.ghostButton}
              onPress={openTemplate}
              testID={props.testID === undefined ? undefined : `${props.testID}-save-template`}
            >
              <Text style={styles.ghostButtonText}>
                {props.icon('fa-bookmark')}
                {props.text.saveAsTemplate}
              </Text>
            </Pressable>
          </View>

          {panel === 'duplicate' && (
            <View style={styles.panel} testID={props.testID === undefined ? undefined : `${props.testID}-duplicate-panel`}>
              <Text style={styles.fieldLabel}>{props.text.duplicate}</Text>
              <TextInput
                defaultValue={dupName}
                onChangeText={setDupName}
                style={styles.input}
                testID={props.testID === undefined ? undefined : `${props.testID}-duplicate-name`}
              />
              {partsChecks('dup', dupParts)}
              <Pressable
                role="checkbox"
                accessibilityState={{ checked: copyAccess }}
                accessibilityLabel={props.text.copyAccess}
                onPress={() => setCopyAccess((was) => !was)}
                style={styles.checkRow}
                testID={props.testID === undefined ? undefined : `${props.testID}-copy-access`}
              >
                <Text style={styles.checkLabel}>
                  {copyAccess ? '☑' : '☐'} {props.text.copyAccess}
                </Text>
              </Pressable>
              <View style={styles.row}>
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.duplicateGo}
                  style={styles.ghostButton}
                  onPress={submitDuplicate}
                  testID={props.testID === undefined ? undefined : `${props.testID}-duplicate-go`}
                >
                  <Text style={styles.ghostButtonText}>{props.text.duplicateGo}</Text>
                </Pressable>
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.cancel}
                  style={styles.ghostButton}
                  onPress={() => setPanel(null)}
                >
                  <Text style={styles.ghostButtonText}>{props.text.cancel}</Text>
                </Pressable>
              </View>
            </View>
          )}

          {panel === 'template' && (
            <View style={styles.panel} testID={props.testID === undefined ? undefined : `${props.testID}-template-panel`}>
              <Text style={styles.fieldLabel}>{props.text.templateName}</Text>
              <TextInput
                defaultValue={tplName}
                onChangeText={setTplName}
                style={styles.input}
                testID={props.testID === undefined ? undefined : `${props.testID}-template-name`}
              />
              <Text style={styles.fieldLabel}>{props.text.templateDescription}</Text>
              <TextInput
                defaultValue={tplDescription}
                onChangeText={setTplDescription}
                style={styles.input}
                testID={props.testID === undefined ? undefined : `${props.testID}-template-description`}
              />
              {partsChecks('tpl', tplParts)}
              <View style={styles.row}>
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.saveTemplateGo}
                  style={styles.ghostButton}
                  onPress={submitTemplate}
                  disabled={tplBusy}
                  accessibilityState={{ disabled: tplBusy }}
                  testID={props.testID === undefined ? undefined : `${props.testID}-template-go`}
                >
                  <Text style={styles.ghostButtonText}>{props.text.saveTemplateGo}</Text>
                </Pressable>
                <Pressable
                  role="button"
                  accessibilityLabel={props.text.cancel}
                  style={styles.ghostButton}
                  onPress={() => setPanel(null)}
                >
                  <Text style={styles.ghostButtonText}>{props.text.cancel}</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}

      <View style={styles.danger} testID={props.testID === undefined ? undefined : `${props.testID}-danger`}>
        <Text style={styles.dangerHeading}>
          {props.icon('fa-triangle-exclamation')}
          {props.text.dangerZone}
        </Text>
        <Text style={styles.dangerHint}>{props.text.archiveHint}</Text>

        <View style={styles.row}>
          {props.archived ? (
            <Pressable
              role="button"
              accessibilityLabel={props.text.restore}
              onHoverIn={() => setHoveredPrimary(true)}
              onHoverOut={() => setHoveredPrimary(false)}
              style={[styles.ghostButton, hoveredPrimary && styles.ghostButtonHovered]}
              onPress={props.onRestore}
              testID={props.testID === undefined ? undefined : `${props.testID}-restore`}
            >
              <Text style={styles.ghostButtonText}>
                {props.icon('fa-box-open')}
                {props.text.restore}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              role="button"
              accessibilityLabel={props.text.archive}
              onHoverIn={() => setHoveredPrimary(true)}
              onHoverOut={() => setHoveredPrimary(false)}
              style={[styles.ghostButton, hoveredPrimary && styles.ghostButtonHovered]}
              onPress={props.onArchive}
              testID={props.testID === undefined ? undefined : `${props.testID}-archive`}
            >
              <Text style={styles.ghostButtonText}>
                {props.icon('fa-box-archive')}
                {props.text.archive}
              </Text>
            </Pressable>
          )}

          <Pressable
            role="button"
            accessibilityLabel={props.text.delete}
            onHoverIn={() => setHoveredDelete(true)}
            onHoverOut={() => setHoveredDelete(false)}
            style={[styles.ghostButton, hoveredDelete && styles.deleteButtonHovered]}
            onPress={props.onDelete}
            testID={props.testID === undefined ? undefined : `${props.testID}-delete`}
          >
            <Text style={[styles.ghostButtonText, styles.deleteButtonText]}>
              {props.icon('fa-trash')}
              {props.text.delete}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
