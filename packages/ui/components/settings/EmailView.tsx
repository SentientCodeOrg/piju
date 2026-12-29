/**
 * Account › Email: this reader's own mail-to-task address.
 *
 * See dev-docs/2026-09-05-react-settings-dialog.md, batch 6, and the Blade
 * this replaced: `resources/views/app/account/partials/email-body.blade.php`,
 * deleted by the flip.
 *
 * ⚠️ TIER A. Container/view split as `TrashView.tsx` states it:
 * `resources/js/web/settings/tabs/Email.tsx` owns `useSettingsForm`, the
 * clipboard write and the confirm's open/close state; this file owns nothing
 * but the props and callbacks it is handed.
 *
 * ⚠️ THE ADDRESS ARRIVES FINISHED, NEVER THE BARE TOKEN — the Blade
 * partial's own rule (`:11-15`), restated for a prop: the controller builds
 * `mailAddress` as a whole string with
 * `TasksMailboxSettings::addressFor()`, and nothing between here and the
 * network holds the token on its own. `SecretLine`'s `mono` clamps it to one
 * line, same reason its own docblock gives for a feed URL.
 *
 * ⚠️ AN UNCONFIGURED INSTANCE GETS ONE SENTENCE AND NO CONTROLS —
 * `email-body.blade.php:54-66`'s whole branch: no address, no copy button,
 * no regenerate, no switch. `mailConfigured` gates the entire body below the
 * intro, not just the address block.
 *
 * ⚠️ THE SWITCH AUTO-SAVES; THERE IS NO SEPARATE "SAVE" BUTTON. The Blade
 * original wrapped the checkbox in its own `<form>` with a primary button
 * because a native checkbox needs a submit to go anywhere — `Toggle` posts
 * the instant it flips (see the container), which is what "every switch"
 * becomes under dev-docs/2026-09-05-react-settings-dialog.md §3.5.
 *
 * ⚠️ `mailEnabled` IS THE LIVE VALUE, NOT THE LAST-SAVED ONE — the container
 * passes its form's own `values.enabled`, which flips the instant the switch
 * does. `enabledHint`/`pausedHint` are two whole, separately translated
 * sentences (never one with a condition inside it — the Blade docblock's own
 * rule, `:148-152`, restated here) and this file only picks between them,
 * exactly as `MailboxView.tsx` picks between `stateOn`/`stateOff`.
 *
 * ⚠️ `highlight` TONES ONE OF TWO BLOCKS, NEVER SCROLLS TO ONE — plan §8: Tier
 * A draws no ids, so a settings-search hit opens this tab and tones the
 * block instead of jumping to it. `HIGHLIGHTS` names the two anchors
 * `TasksSettingsIndex` (`app/Services/TasksSettingsIndex.php:178-179`) already
 * points at this tab: `mail-address`, `mail-switch`.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { ConfirmPanel } from '../system/ConfirmPanel';
import { Hint } from '../system/Hint';
import { Notice } from '@piju/ui/components/system/Notice';
import { SecretLine } from './SecretLine';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';

/** The two anchors `TasksSettingsIndex` points its email-tab hits at. */
export const HIGHLIGHTS = ['mail-address', 'mail-switch'] as const;

export interface EmailLabels {
  intro: string;
  addressHeading: string;
  notConfigured: string;
  secretNote: string;
  addressLabel: string;
  addressHint: string;
  copyLabel: string;
  copiedLabel: string;
  regenerateLabel: string;
  regenerateHint: string;
  regenerateConfirmBody: string;
  regenerateCancelLabel: string;
  switchHeading: string;
  enabledLabel: string;
  enabledHint: string;
  pausedHint: string;
}

export interface EmailViewProps {
  mailConfigured: boolean;
  mailAddress: string;
  /** The live value — see the file's own docblock. */
  mailEnabled: boolean;
  labels: EmailLabels;
  /** The block to tone, when a settings-search hit opened this tab on it. */
  highlight?: string;
  copied: boolean;
  onCopy: () => void;
  confirmingRegenerate: boolean;
  onRegenerateRequest: () => void;
  onRegenerateConfirm: () => void;
  onRegenerateCancel: () => void;
  regenerating?: boolean;
  onEnabledChange: (next: boolean) => void;
  savingEnabled?: boolean;
  enabledError?: string;
  introIcon?: React.ReactNode;
  secretIcon?: React.ReactNode;
  testID?: string;
}

export function EmailView(props: EmailViewProps): React.ReactElement {
  const tokens = useTokens();
  const { labels } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 20,
    },
    block: {
      borderRadius: 12,
    },
    blockHighlighted: {
      borderRadius: 12,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
      padding: 6,
    },
    body: {
      gap: 14,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      <Notice tone="info" icon={props.introIcon}>
        {labels.intro}
      </Notice>

      {!props.mailConfigured ? (
        <Notice tone="info" testID="account-email-not-configured">
          {labels.notConfigured}
        </Notice>
      ) : (
        <>
          <View
            style={[styles.block, props.highlight === 'mail-address' && styles.blockHighlighted]}
            testID="account-email-address-block"
          >
            <SettingsGroup title={labels.addressHeading}>
              <View style={styles.body}>
                <Notice tone="warning" icon={props.secretIcon} testID="account-email-secret-note">
                  {labels.secretNote}
                </Notice>

                <SecretLine
                  label={labels.addressLabel}
                  value={props.mailAddress}
                  copyLabel={labels.copyLabel}
                  copiedLabel={labels.copiedLabel}
                  onCopy={props.onCopy}
                  copied={props.copied}
                  hint={labels.addressHint}
                  mono
                  testID="account-email-address"
                />

                <View style={styles.actionRow}>
                  <Button
                    label={labels.regenerateLabel}
                    tone="ghost"
                    onPress={props.onRegenerateRequest}
                    disabled={props.regenerating}
                    testID="account-email-regenerate"
                  />
                  <Hint>{labels.regenerateHint}</Hint>
                </View>

                <ConfirmPanel
                  open={props.confirmingRegenerate}
                  title={labels.regenerateLabel}
                  body={labels.regenerateConfirmBody}
                  confirmLabel={labels.regenerateLabel}
                  cancelLabel={labels.regenerateCancelLabel}
                  danger
                  onConfirm={() => props.onRegenerateConfirm()}
                  onCancel={props.onRegenerateCancel}
                  testID="account-email-regenerate-confirm"
                />
              </View>
            </SettingsGroup>
          </View>

          <View
            style={[styles.block, props.highlight === 'mail-switch' && styles.blockHighlighted]}
            testID="account-email-switch-block"
          >
            <SettingsGroup title={labels.switchHeading}>
              <Toggle
                label={labels.enabledLabel}
                hint={props.mailEnabled ? labels.enabledHint : labels.pausedHint}
                value={props.mailEnabled}
                onChange={props.onEnabledChange}
                disabled={props.savingEnabled}
                error={props.enabledError}
                testID="account-email-enabled"
              />
            </SettingsGroup>
          </View>
        </>
      )}
    </View>
  );
}
