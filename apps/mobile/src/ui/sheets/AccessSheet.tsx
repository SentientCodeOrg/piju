/**
 * "Who can see this task" — the eye, as its own routed sheet (D20,
 * `formSheet`, `fitToContents`), hosting the shared Tier A `AccessPanel`
 * (`@piju/ui/components/app/task/TaskDetailView`) exactly as the web/desktop
 * eye's popover does: same rows, same strings, the same `access()` fetch
 * (`packages/core/wire/online.ts`, `DesktopTaskPanel.tsx`'s own
 * `onOpenAccess()`). `AccessPanel`'s new `sheet` prop swaps its baked-in
 * anchored-popover position for full-width flow; nothing else about the
 * component differs from the desktop/web eye.
 *
 * ⚠️ THE OPENER OWNS THE FETCH, LIKE `MergeSheet`. Every `access()` call
 * lives here, never in `AccessPanel` itself — Tier A has no `fetch`, no
 * database, no transport.
 *
 * ⚠️ "ADD TO SPACE" HANDS OFF TO THE OPENER, IT DOES NOT DRIVE ITS OWN
 * PICKER. `onAddToSpace` closes this sheet and lets `DrawerSheet` run its
 * own ⋯ menu's "Add to space" step (`TaskActions.tsx`'s `asking === 'spaces'`)
 * instead — transfer, subtask inclusion and make-home/remove come with it,
 * where a plain `choiceSheet` shortcut here had none of those.
 */
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccessPanel, type TaskDetailAccessSpace } from '@piju/ui/components/app/task/TaskDetailView';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { access } from '@piju/core/wire/online';

import { Glyph, ICON, type IconName } from '../icons';
import { colour, space, themed } from '../theme';
import { SharedTokens } from '../SharedTokens';
import { useApp } from '../state';
import { useSheetRoute } from './host';
import { FollowingSection, type FollowingPanel } from './FollowingSection';

export interface AccessSheetProps {
  tenantId: number;
  taskId: number;
  /** Same gate as the ⋯ menu's own "Add to space" row (`TaskActions.tsx`'s `canEdit === true`). */
  canEdit: boolean;
  /** Closes this sheet, then runs the drawer's own ⋯ "Add to space" step. */
  onAddToSpace: () => void;
  /**
   * Set by the drawer's Following control: the same panel then leads with the
   * reader's follow switch and the followers, above who can see the task.
   * `onAdd` closes the panel first, then opens the drawer's add-person picker.
   */
  following?: FollowingPanel;
  onClose: () => void;
}

/** The fa-glyph names `AccessPanel` draws (`fas fa-chevron-{down,right}`, `fas fa-link`, `fas fa-plus`), mapped onto this app's own set. */
function accessIcon(glyph: string): React.ReactNode {
  const name: IconName = glyph.includes('plus') ? 'add'
    : glyph.includes('link') ? 'link'
    : glyph.includes('chevron-down') ? 'expand'
    : 'forward';

  return <Glyph name={name} size={ICON.tiny} color={colour.faint} />;
}

export function AccessSheetRoute(): React.ReactElement | null {
  const { props, settle } = useSheetRoute<AccessSheetProps>();
  const app = useApp();
  const insets = useSafeAreaInsets();
  // A number, not a percentage: inside a `fitToContents` formSheet a
  // percentage has no parent height to resolve against (`WhenSheet`'s own
  // `tall`) — a long expanded space list plus the footer needs a cap so the
  // sheet scrolls instead of running off the bottom of the screen.
  const tall = useWindowDimensions().height * 0.86;
  const labels = taskDetailLabels(app.locale);
  const t = taskDetailT(app.locale);
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'failed'; spaces: TaskDetailAccessSpace[] }>({
    status: 'loading',
    spaces: [],
  });

  const tenantId = props?.tenantId;
  const taskId = props?.taskId;

  useEffect(() => {
    if (tenantId === undefined || taskId === undefined) return undefined;

    // An offline-created task (a negative local id) has never reached the
    // server, and being offline at all means there is nothing to ask — fail
    // at once rather than waiting on a fetch that cannot answer, either way.
    if (taskId < 0 || app.offline || !app.transport) {
      setState({ status: 'failed', spaces: [] });

      return undefined;
    }

    const transport = app.transport;

    let live = true;

    setState({ status: 'loading', spaces: [] });
    void access(transport, tenantId, taskId).then((body) => {
      if (!live) return;

      const people = body.people ?? {};

      setState({
        status: 'ready',
        spaces: (body.spaces ?? []).map((row) => {
          const ids = row.readers ?? [];

          return {
            id: row.id,
            name: row.name,
            color: row.color ?? null,
            isHome: row.is_home,
            memberCountLabel: t('access_readers', { count: ids.length }),
            readerCount: ids.length,
            // An id the map does not name is dropped, never drawn blank — `accessSpaceRow()`'s own rule.
            readers: ids.map((id) => people[String(id)]).filter((person): person is TaskDetailAccessSpace['readers'][number] => person !== undefined),
          };
        }),
      });
    }, () => { if (live) setState({ status: 'failed', spaces: [] }); });

    return () => { live = false; };
    // ⚠️ NOT `t`: `taskDetailT(locale)` is a fresh closure every render, and
    // this effect re-fetching on every render (not just a real change) was
    // an infinite loop caught by this file's own test.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, taskId, app.transport, app.offline]);

  if (!props) return null;

  const onCopyLink = (): void => {
    // The same "nothing to share yet" `waitForSync` notice `TaskActions`
    // reaches for — a local id has no `/items/{id}/open` on the server to link to.
    if (props.taskId < 0) {
      Alert.alert(labels.waitForSync);

      return;
    }

    void Share.share({ message: `${app.pairing?.baseUrl ?? app.serverUrl}/items/${props.taskId}/open` });
  };

  return (
    // ⚠️ THEMED BACKGROUND, TOP CLEARANCE FOR THE GRABBER — same shape as
    // `WhenSheet`'s own `styles.sheet`/`headTop`: with no background of its
    // own this View let the system sheet's default material show through
    // (light regardless of the app's own dark mode, `SharedTokens.tsx`'s own
    // "the existing native palette remains the owner"), and with no top
    // padding the grabber sat directly on `AccessPanel`'s title.
    <View style={[styles.sheet, { maxHeight: tall }]}>
      {/* ⚠️ BOXED, OR RNS FINDS THE SCROLLER: a formSheet resizes the first
          `ScrollView` it reaches to the whole sheet at y 0 (`WhenSheet`'s own
          comment). */}
      <View collapsable={false} style={{ flexShrink: 1 }}>
        <ScrollView bounces={false} contentContainerStyle={{ paddingBottom: insets.bottom }}>
          {/* ⚠️ `AccessPanel` IS TIER A — IT READS `useTokens()`, ANSWERED
              BY THE PORTABLE CONTEXT'S OWN LIGHT DEFAULT (`tokens.tsx`'s
              `palette('light', defaultAccent)`) UNTIL SOMETHING PROVIDES
              THE APP'S PALETTE. Every other Tier A view this app hosts
              (`TaskAttachments`, `TaskComments`, `WhenSheet`'s own
              `ScheduleCalendar`/`ScheduleRepeat`) wraps in `SharedTokens`
              for exactly this reason — this sheet was the one place that
              did not, which is why its panel drew white/light no matter the
              phone's own theme. */}
          <SharedTokens>
            {props.following ? <FollowingSection following={props.following} locale={app.locale} onAdd={props.following.onAdd ? () => settle(props.following!.onAdd) : undefined} /> : null}
            <AccessPanel
              sheet
              testID="task-access-sheet"
              icon={accessIcon}
              access={{
                status: state.status,
                titleLabel: labels.accessTitle,
                spaces: state.spaces,
                homeBadgeLabel: labels.boardHome,
                loadingLabel: labels.loading,
                failedLabel: labels.accessFailed,
                emptyLabel: labels.accessNone,
                noteLabel: labels.accessPartial,
                copyLabel: labels.shareTaskLink,
                onCopyLink,
                addLabel: props.canEdit ? labels.addToBoard : null,
                onAdd: () => settle(props.onAddToSpace),
                onOpen: () => {},
              }}
            />
          </SharedTokens>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = themed(() => ({
  sheet: { backgroundColor: colour.surface, paddingTop: space.lg },
}));
