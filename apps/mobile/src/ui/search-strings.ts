/** Native search copy; kinds describe the locally searchable content. */
export const searchStrings = {
  tasks: 'Tasks',
  notes: 'Notes',
  files: 'Files',
  notesPlaceholder: 'Search note titles and text…',
  filesPlaceholder: 'Search file names…',
  filesHint: 'Tap a file to open its task. Open file contents in PiJu on the web.',
  notesWaiting: 'Type at least two letters or choose a space to find notes.',
  filesWaiting: 'Type at least two letters or choose a filter to find files.',
  notesEmpty: 'No notes matched on this device.',
  filesEmpty: 'No files matched on this device.',
  loading: 'Searching this device…',
  /** A11y label for one recent search's own remove control, distinct from "Clear" (all). */
  removeRecent: (q: string) => `Remove "${q}" from recent searches`,
};
