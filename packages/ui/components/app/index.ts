/**
 * The Stats screen's own vocabulary — one page, one leaf per shape it draws.
 * Later `App/*` screens that need the same shapes (a bar chart, a badge, a
 * two-abreast row) import from here rather than reaching into `ui/system/`,
 * the same discipline that barrel already keeps for the `/system` section.
 *
 * ⚠️ `import` THEN `export {}`, NEVER `export … from` — copied from
 * `resources/js/ui/auth/index.ts`'s own docblock, and the reason does not
 * change: `EveryViteEntryExistsTest::test_every_module_is_reached_by_some_
 * entry` walks the module graph with an edge regex anchored on `^import`,
 * and a bare `export { X } from './X'` line does not match it — this file
 * drew exactly that miss (every member here reading as unreached from any
 * entry) until it was rewritten in the shape below.
 */

import { StatsView } from './StatsView';
import type {
  StatsProps,
  StatsViewProps,
  StatsTile,
  StatsStreakTile,
  StatsBar,
  StatsShareRow,
  StatsLegendItem,
  StatsCalibrationRow,
  StatsCalibrationBreakdown,
  StatsCalibration,
  StatsNextBadge,
  StatsBadge,
  StatsBadges,
  StatsPlanBar,
  StatsPlan,
  StatsLabels,
} from './StatsView';

import { ActivityView } from './ActivityView';
import type {
  ActivityLine,
  ActivityLink,
  ActivityBundle,
  ActivityOption,
  ActivityGroup,
  ActivityFilters,
  ActivityTab,
  ActivityLabels,
  ActivityProps,
  ActivityViewProps,
} from './ActivityView';

import { ActivityRow } from './ActivityRow';
import type { ActivityRowProps } from './ActivityRow';

import { DayHeading } from './DayHeading';
import type { DayHeadingProps } from './DayHeading';

import { LensNote } from './LensNote';
import type { LensNoteProps } from './LensNote';

import { FocusView } from './FocusView';
import type {
  FocusLink,
  FocusStep,
  FocusDeferChoice,
  FocusTask,
  FocusTimer,
  FocusLabels,
  FocusProps,
  FocusViewProps,
} from './FocusView';

import { HabitsView } from './HabitsView';
import type {
  HabitFrequency,
  HabitGoalKind,
  HabitCheckMode,
  HabitDurationPreset,
  HabitWeekDay,
  HabitMonthDay,
  HabitReward,
  HabitCountProgress,
  HabitQuote,
  HabitDiaryEntry,
  HabitQuoteDraft,
  HabitQuoteCatalogueEntry,
  HabitRow,
  HabitArchived,
  HabitLedgerEntry,
  HabitsUrls,
  HabitsLabels,
  HabitsPreferences,
  HabitsProps,
  HabitDraft,
  HabitStatusPatch,
  HabitsViewProps,
} from './HabitsView';

import { StepList } from './StepList';
import type { StepListProps } from './StepList';

import { DeferChoices } from './DeferChoices';
import type { DeferChoicesProps } from './DeferChoices';

import { StatTile } from './StatTile';
import type { StatTileProps } from './StatTile';

import { CardTitle } from './CardTitle';
import type { CardTitleProps } from './CardTitle';

import { Meter } from './Meter';
import type { MeterProps } from './Meter';

import { Bars } from './Bars';
import type { BarFill, BarItem, BarsProps } from './Bars';

import { Badge } from './Badge';
import type { BadgeProps } from './Badge';

import { StatRow } from './StatRow';
import type { StatRowProps } from './StatRow';

import { MastActions, MastChips, MastHeading } from './Mast';
import type { MastAction, MastAudience, MastAudienceFace, MastBin, MastLabels, MastPersonalNote, MastPin, MastViewProps, MastWorkspace, SpaceFace } from './Mast';

import { IdentityEditor } from './IdentityEditor';
import type {
  IdentityColourChoice,
  IdentityCatalogue,
  IdentityDraft,
  IdentityEditorProps,
  IdentityEmojiGroup,
  IdentityFaceChoice,
  IdentityIconChoice,
  IdentityIconGroup,
} from './IdentityEditor';

import { FacePicker } from './FacePicker';
import type { FacePickerLabels, FacePickerProps, FaceTab } from './FacePicker';

import { AccessRoster } from './AccessRoster';
import type {
  AccessCandidate,
  AccessMember,
  AccessRoleOption,
  AccessRosterLabels,
  AccessRosterProps,
  AccessTeamCandidate,
  AccessTeamGrant,
} from './AccessRoster';

import { PersonalNote } from './PersonalNote';
import type { PersonalNotePoint, PersonalNoteProps } from './PersonalNote';

import { FilesView } from './FilesView';
import type { FilesRow, FilesEmpty, FilesLabels, FilesViewProps } from './FilesView';

import { FileGrid } from './FileGrid';
import type { FileGridProps } from './FileGrid';

import { FileRow } from './FileRow';
import type { FileRowProps } from './FileRow';

import { Avatar } from '@piju/ui/components/app/Avatar';
import type { AvatarProps } from '@piju/ui/components/app/Avatar';

import { IdentityPreview } from './IdentityPreview';
import type { IdentityPreviewProps } from './IdentityPreview';

import { SpaceCreate } from './SpaceCreate';
import type {
  SpaceCreateOption,
  SpaceCreatePersonOption,
  SpaceCreateProps,
  SpaceCreateTeamOption,
  SpaceCreateTemplateOption,
  SpaceCreateWorkspaceOption,
  SpaceDraft,
  SpaceGrant,
  SpacesCreateLabels,
  SpacesCreateOptions,
} from './SpaceCreate';

import { SpacesView, spaceGridMetrics } from './SpacesView';
import type {
  SpaceBand,
  SpaceRow,
  SpaceSort,
  SpaceSortTab,
  SpaceTeamChip,
  SpacesArchive,
  SpacesEmpty,
  SpacesLabels,
  SpacesLens,
  SpacesProps,
  SpacesViewProps,
  SpacesWrites,
} from './SpacesView';

import { SpaceCard } from './SpaceCard';
import type { SpaceCardProps } from './SpaceCard';

import { TeamFiler } from './TeamFiler';
import type { TeamFilerLabels, TeamFilerProps, TeamFilerTeam } from './TeamFiler';

import { LabelChip } from '@piju/ui/components/app/LabelChip';
import type { LabelChipShape, LabelChipProps } from '@piju/ui/components/app/LabelChip';

import { DateChip } from '@piju/ui/components/app/DateChip';
import type { DateChipTone, DateChipShape, DateChipProps } from '@piju/ui/components/app/DateChip';

import { TaskRow, type AvatarShape } from './TaskRow';
import type { TaskKind, TaskRowPerson, TaskRowTask, TaskRowProps } from './TaskRow';

import { NoteRow } from './NoteRow';
import type { ResultKind, ResultRow, NoteRowProps } from './NoteRow';

// ── Notes (work surfaces page 7) ────────────────────────────────────────────
// ⚠️ SIX MODULES ADDED IN ONE PASS, BY THE ORCHESTRATOR AND NOT BY A BATCH.
// Three of these are batch 7b's and three are 7c's, and this file is the one
// place both would have had to touch — two agents editing one barrel in a
// shared checkout is a recorded hazard, so neither was allowed to and each
// named its modules in its report instead.
import { NoteListRow } from './NoteListRow';
import type { NoteListRowLabel, NoteListRowShape, NoteListRowProps, NoteRowSelect } from './NoteListRow';

import { NoteGroup } from './NoteGroup';
import type {
  NoteGroupRename,
  NoteGroupDeleteForm,
  NoteGroupShape,
  NoteGroupProps,
} from './NoteGroup';

import { NotesView } from './NotesView';
import type {
  NotesEmpty,
  NotesDragHint,
  NotesDrag,
  NotesFolderForm,
  NotesListShape,
  NotesViewProps,
} from './NotesView';

import { NotePane } from './NotePane';
import type {
  NotePaneKind,
  NotePaneNote,
  NoteEditor,
  NotePaneCompose,
  NotePaneData,
  NotePaneLabels,
  NotePaneProps,
  NotePaneShare,
  NotePaneShareLabels,
} from './NotePane';

import { JournalHeader } from './JournalHeader';
import type { JournalHeaderLabels, JournalHeaderNav, JournalHeaderProps } from './JournalHeader';

import { NotesToolbar } from './NotesToolbar';
import type {
  NotesPickerKey,
  NotesPickerOption,
  NotesPicker,
  NotesToolbarSearch,
  NotesToolbarPickers,
  NotesToolbarProps,
} from './NotesToolbar';

import { SearchView } from './SearchView';
import type {
  SearchKind,
  SearchChips,
  SearchKindPill,
  SearchForm,
  SearchTaskGroup,
  SearchEmpty,
  SearchLabels,
  SearchQuickChip,
  SearchFilterOption,
  SearchFilterControl,
  SearchFilterLabels,
  SearchFilterPanel,
  SearchProps,
  SearchViewProps,
} from './SearchView';

// ── My tasks list (work surfaces page 11, stage 1) ─────────────────────────
import { MineColumnHead, mineColumnGrowthFactor, mineColumnIcon } from './mine/MineColumnHead';
import type { MineColumn, MineColumnGroup, MineColumnHeadMenu, MineColumnMenuVocabulary, MineColumnSort } from './mine/MineColumnHead';

// ── My tasks list, stage 2 — column arrangement and the heading menu ───────
import { MineSectionMenu, MINE_WIP_CHOICE_VALUES } from './mine/MineSectionMenu';
import type { MineSectionMenuLabels, MineSectionMenuWipChoice } from './mine/MineSectionMenu';
import { MineBulkBar } from '@piju/ui/components/app/mine/MineBulkBar';
import type { MineBulkBarLabels, MineBulkBarProps, MineBulkOption } from '@piju/ui/components/app/mine/MineBulkBar';
import { MineColumnAddPanel } from './mine/MineColumnAddPanel';
import type { MineColumnAddPanelProps } from './mine/MineColumnAddPanel';

import {
  encodeColumns,
  MINE_COLUMN_HIDDEN_MARK,
  mineColumnMoveStates,
  moveColumn,
  setColumnHidden,
} from './mine/MineColumnArrange';
import type { MineColumnArrangementEntry, MineColumnMoveState } from './mine/MineColumnArrange';

import { MineAddTaskRow, MineComposerRow, isMineComposerSubmittable } from '../../../../resources/js/ui/app/mine/MineComposerRow';
import type { MineAddTaskRowProps, MineComposerRowProps } from '../../../../resources/js/ui/app/mine/MineComposerRow';
import { MineSectionHead } from './mine/MineSectionHead';
import type { MineSectionHeadShape, MineSectionHeadProps } from './mine/MineSectionHead';

import { MineListRow } from '../../../../resources/js/ui/app/mine/MineListRow';
import type {
  MineVisibilityShape,
  MineAssigneeShape,
  MineCollaboratorShape,
  MinePriorityShape,
  MineFieldCellShape,
  MineListChildTask,
  MineListRowTask,
  MineRowVocabulary,
  MineListRowProps,
  // Stage 2b — inline editing.
  MineOption,
  MineEditableField,
  MineRowEditResult,
  MineMoveResult,
  MineFieldSaveResult,
  MineTitlePasteResult,
  MineRowChange,
  MineDateInputOptions,
  MineRowEdit,
  MineRowEditing,
} from '../../../../resources/js/ui/app/mine/MineListRow';

import { MineListView } from './mine/MineListView';
import type { MineListGroupShape, MineListViewProps } from './mine/MineListView';

import {
  flattenMineList,
  mineItemHeight,
  mineListHeight,
  mineListHeights,
  mineListOffsets,
  mineListStarts,
  mineListWindow,
  sameMineList,
  MINE_GROUP_GAP,
  MINE_LIST_FLOW_TESTID,
  MINE_LIST_ITEM_TESTID,
  MINE_LIST_OVERSCAN,
  MINE_ROW_HEIGHT,
  MINE_SECTION_HEAD_HEIGHT,
} from './mine/MineListWindow';
import type { MineListItem, MineListWindow, MineListWindowGroup } from './mine/MineListWindow';

import { MineMastActions, MineMastChips } from './mine/MineMast';
import type { MineMastActionsProps, MineMastChipsProps, MineMastPersonalNote, MineMastSettings } from './mine/MineMast';

export { StatsView };
export type {
  StatsProps,
  StatsViewProps,
  StatsTile,
  StatsStreakTile,
  StatsBar,
  StatsShareRow,
  StatsLegendItem,
  StatsCalibrationRow,
  StatsCalibrationBreakdown,
  StatsCalibration,
  StatsNextBadge,
  StatsBadge,
  StatsBadges,
  StatsPlanBar,
  StatsPlan,
  StatsLabels,
};

export { StatTile };
export type { StatTileProps };

export { CardTitle };
export type { CardTitleProps };

export { Meter };
export type { MeterProps };

export { Bars };
export type { BarFill, BarItem, BarsProps };

export { Badge };
export type { BadgeProps };

export { StatRow };
export type { StatRowProps };

export { ActivityView };
export type {
  ActivityLine,
  ActivityLink,
  ActivityBundle,
  ActivityOption,
  ActivityGroup,
  ActivityFilters,
  ActivityTab,
  ActivityLabels,
  ActivityProps,
  ActivityViewProps,
};

export { ActivityRow };
export type { ActivityRowProps };

export { DayHeading };
export type { DayHeadingProps };

export { LensNote };
export type { LensNoteProps };

export { FocusView };
export type {
  FocusLink,
  FocusStep,
  FocusDeferChoice,
  FocusTask,
  FocusTimer,
  FocusLabels,
  FocusProps,
  FocusViewProps,
};

export { HabitsView };
export { addDraftReminder, emptyHabitDraft, habitDraftFrom, habitDraftPayload, toggleDraftDay } from './HabitsView';
export type {
  HabitFrequency,
  HabitGoalKind,
  HabitCheckMode,
  HabitDurationPreset,
  HabitWeekDay,
  HabitMonthDay,
  HabitReward,
  HabitCountProgress,
  HabitQuote,
  HabitDiaryEntry,
  HabitQuoteDraft,
  HabitQuoteCatalogueEntry,
  HabitRow,
  HabitArchived,
  HabitLedgerEntry,
  HabitsUrls,
  HabitsLabels,
  HabitsPreferences,
  HabitsProps,
  HabitDraft,
  HabitStatusPatch,
  HabitsViewProps,
};

export { StepList };
export type { StepListProps };

export { DeferChoices };
export type { DeferChoicesProps };

export { MastActions, MastChips, MastHeading };
export type { MastAction, MastAudience, MastAudienceFace, MastBin, MastLabels, MastPersonalNote, MastPin, MastViewProps, MastWorkspace, SpaceFace };

export { IdentityEditor };
export { TeamFiler };
export type { TeamFilerLabels, TeamFilerProps, TeamFilerTeam };
export type {
  IdentityColourChoice,
  IdentityCatalogue,
  IdentityDraft,
  IdentityEditorProps,
  IdentityEmojiGroup,
  IdentityFaceChoice,
  IdentityIconChoice,
  IdentityIconGroup,
};

export { FacePicker };
export type { FacePickerLabels, FacePickerProps, FaceTab };

export { AccessRoster };
export type {
  AccessCandidate,
  AccessMember,
  AccessRoleOption,
  AccessRosterLabels,
  AccessRosterProps,
  AccessTeamCandidate,
  AccessTeamGrant,
};

export { PersonalNote };
export type { PersonalNotePoint, PersonalNoteProps };

export { FilesView };
export type { FilesRow, FilesEmpty, FilesLabels, FilesViewProps };

export { FileGrid };
export type { FileGridProps };

export { FileRow };
export type { FileRowProps };

export { Avatar };
export type { AvatarProps };

export { IdentityPreview };
export type { IdentityPreviewProps };

export { SpaceCreate };
export type {
  SpaceCreateOption,
  SpaceCreatePersonOption,
  SpaceCreateProps,
  SpaceCreateTeamOption,
  SpaceCreateTemplateOption,
  SpaceCreateWorkspaceOption,
  SpaceDraft,
  SpaceGrant,
  SpacesCreateLabels,
  SpacesCreateOptions,
};

export { SpacesView, spaceGridMetrics };
export type {
  SpaceBand,
  SpaceRow,
  SpaceSort,
  SpaceSortTab,
  SpaceTeamChip,
  SpacesArchive,
  SpacesEmpty,
  SpacesLabels,
  SpacesLens,
  SpacesProps,
  SpacesViewProps,
  SpacesWrites,
};

export { SpaceCard };
export type { SpaceCardProps };

export { LabelChip };
export type { LabelChipShape, LabelChipProps };

export { DateChip };
export type { DateChipTone, DateChipShape, DateChipProps };

export { TaskRow };
export type { AvatarShape, TaskKind, TaskRowPerson, TaskRowTask, TaskRowProps };

export { NoteRow };
export type { ResultKind, ResultRow, NoteRowProps };

export { SearchView };
export type {
  SearchKind,
  SearchChips,
  SearchKindPill,
  SearchForm,
  SearchTaskGroup,
  SearchEmpty,
  SearchLabels,
  SearchQuickChip,
  SearchFilterOption,
  SearchFilterControl,
  SearchFilterLabels,
  SearchFilterPanel,
  SearchProps,
  SearchViewProps,
};


export { NoteListRow };
export type { NoteListRowLabel, NoteListRowShape, NoteListRowProps, NoteRowSelect };

export { NoteGroup };
export type { NoteGroupRename, NoteGroupDeleteForm, NoteGroupShape, NoteGroupProps };

export { NotesView };
export type {
  NotesEmpty,
  NotesDragHint,
  NotesDrag,
  NotesFolderForm,
  NotesListShape,
  NotesViewProps,
};

export { NotePane };
export type {
  NotePaneKind,
  NotePaneNote,
  NoteEditor,
  NotePaneCompose,
  NotePaneData,
  NotePaneLabels,
  NotePaneProps,
  NotePaneShare,
  NotePaneShareLabels,
};

export { JournalHeader };
export type { JournalHeaderLabels, JournalHeaderNav, JournalHeaderProps };

export { NotesToolbar };
export type {
  NotesPickerKey,
  NotesPickerOption,
  NotesPicker,
  NotesToolbarSearch,
  NotesToolbarPickers,
  NotesToolbarProps,
};

export { MineColumnHead, mineColumnGrowthFactor, mineColumnIcon };
export type { MineColumn, MineColumnGroup, MineColumnHeadMenu, MineColumnMenuVocabulary, MineColumnSort };

export { MineSectionMenu, MINE_WIP_CHOICE_VALUES };
export type { MineSectionMenuLabels, MineSectionMenuWipChoice };
export { MineBulkBar };
export type { MineBulkBarLabels, MineBulkBarProps, MineBulkOption };
export { MineColumnAddPanel };
export type { MineColumnAddPanelProps };

export { encodeColumns, MINE_COLUMN_HIDDEN_MARK, mineColumnMoveStates, moveColumn, setColumnHidden };
export type { MineColumnArrangementEntry, MineColumnMoveState };

export { MineAddTaskRow, MineComposerRow, isMineComposerSubmittable };
export type { MineAddTaskRowProps, MineComposerRowProps };
export { MineSectionHead };
export type { MineSectionHeadShape, MineSectionHeadProps };

export { MineListRow };
export type {
  MineVisibilityShape,
  MineAssigneeShape,
  MineCollaboratorShape,
  MinePriorityShape,
  MineFieldCellShape,
  MineListChildTask,
  MineListRowTask,
  MineRowVocabulary,
  MineListRowProps,
  // Stage 2b — inline editing.
  MineOption,
  MineEditableField,
  MineRowEditResult,
  MineMoveResult,
  MineFieldSaveResult,
  MineTitlePasteResult,
  MineRowChange,
  MineDateInputOptions,
  MineRowEdit,
  MineRowEditing,
};

export { MineListView };
export type { MineListGroupShape, MineListViewProps };

export {
  flattenMineList,
  mineItemHeight,
  mineListHeight,
  mineListHeights,
  mineListOffsets,
  mineListStarts,
  mineListWindow,
  sameMineList,
  MINE_GROUP_GAP,
  MINE_LIST_FLOW_TESTID,
  MINE_LIST_ITEM_TESTID,
  MINE_LIST_OVERSCAN,
  MINE_ROW_HEIGHT,
  MINE_SECTION_HEAD_HEIGHT,
};
export type { MineListItem, MineListWindow, MineListWindowGroup };

export { MineMastActions, MineMastChips };
export type { MineMastActionsProps, MineMastChipsProps, MineMastPersonalNote, MineMastSettings };
