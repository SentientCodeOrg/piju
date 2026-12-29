/**
 * "Acme invited you to join as member" — a PERSISTENT strip (not `NoticeBanner`'s
 * three-second toast) for the first invitation waiting for this account, with
 * Join, Decline and a dismiss.
 *
 * ⚠️ DISMISS HIDES ONE INVITATION ON THIS PHONE ONLY — a `marks` row, the same
 * device-local store the news badges use. It is not a decline.
 *
 * ⚠️ REFETCHED ON MOUNT AND WHENEVER `app.syncedAt` MOVES; a failed read keeps
 * what is drawn. Join re-syncs, so the new workspace's rows arrive.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { InvitationError, acceptInvitation, declineInvitation, invitations, type InvitationRow } from '@piju/core/wire/invitations';
import { readMark, writeMark } from '@piju/core/store/store';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { deviceRandomBytes } from './platform';
import { useApp } from './state';
import { Chrome } from './surface';
import { colour, space, text, themed } from './theme';

const mark = (id: number) => `invitation.dismissed.${id}`;

export function InvitationBanner({ style }: { style?: StyleProp<ViewStyle> }): React.ReactElement | null {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const [rows, setRows] = useState<InvitationRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // One idempotency key per (id, verb): a retry after a lost reply reuses it.
  const keys = useRef(new Map<string, string>());
  const { transport, db, syncedAt } = app;

  useEffect(() => {
    if (!transport) return undefined;
    let active = true;
    (async () => {
      const found = await invitations(transport);
      const kept: InvitationRow[] = [];
      for (const row of found) if (!db || (await readMark(db, mark(row.id))) === null) kept.push(row);
      if (active) setRows(kept);
    })().catch(() => {});
    return () => { active = false; };
  }, [transport, db, syncedAt]);

  const act = useCallback(async (row: InvitationRow, join: boolean) => {
    if (!transport) return;
    setBusy(true);
    setRefusal(null);
    const slot = `${row.id}:${join ? 'accept' : 'decline'}`;
    const key = keys.current.get(slot) ?? mintIdempotencyKey(deviceRandomBytes);
    keys.current.set(slot, key);
    let joined = false;
    try {
      if (join) await acceptInvitation(transport, row.id, key); else await declineInvitation(transport, row.id, key);
      joined = join;
      keys.current.delete(slot);
      setRows((was) => was.filter((one) => one.id !== row.id));
    } catch (error) {
      if (error instanceof InvitationError && error.refused) {
        keys.current.delete(slot);
        // "Already used" after a join may be our own earlier success whose reply was lost.
        if (join && error.reason === 'invitation_used') {
          setRows((was) => was.filter((one) => one.id !== row.id));
          joined = true;
        } else {
          setRefusal(error.message);
        }
      } else {
        setRefusal(words.invitationFailed);
      }
    }
    setBusy(false);
    // Outside the try: a failed refresh is not a refusal of the invitation.
    if (joined) await app.syncNow().catch(() => {});
  }, [transport, app, words]);

  const dismiss = (row: InvitationRow) => {
    setRows((was) => was.filter((one) => one.id !== row.id));
    if (db) void writeMark(db, mark(row.id), new Date().toISOString()).catch(() => {});
  };

  const row = rows[0];
  if (!row) return null;

  const role = row.role === 'admin' ? words.invitationRoleAdmin : row.role === 'member' ? words.invitationRoleMember : row.role;
  const line = words.invitationLine.replace(':workspace', () => row.tenant_name).replace(':role', () => role);

  return (
    <Chrome style={style} shape="rounded" tint={colour.ink} isInteractive={false}>
      <View testID="invitation-banner" accessibilityLiveRegion="polite" style={styles.box}>
        <Text style={[text.body, styles.line]}>{refusal ?? line}</Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(row, true)}>
            <Text style={[text.body, styles.act]}>{words.invitationJoin}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(row, false)}>
            <Text style={[text.body, styles.act]}>{words.invitationDecline}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={words.invitationDismiss} onPress={() => dismiss(row)}>
            <Text style={[text.body, styles.line]}>✕</Text>
          </Pressable>
        </View>
      </View>
    </Chrome>
  );
}

const styles = themed(() => ({
  box: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  line: { color: colour.paper },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.lg },
  act: { color: colour.accentTint, fontWeight: '600' },
}));
