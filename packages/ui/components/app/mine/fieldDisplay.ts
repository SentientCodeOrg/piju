/** Shared custom-field display; colours always address the stored answer. */
export interface FieldDisplayWords {
  yes: string;
  no: string;
  date: (value: string) => string;
}

export function fieldDisplay(
  type: string | undefined,
  raw: string | null | undefined,
  colours: Readonly<Record<string, string>> | undefined,
  words: FieldDisplayWords,
): { text: string; color: string | null } {
  if (raw === null || raw === undefined || raw === '') return { text: '', color: null };

  const text = type === 'checkbox'
    ? (raw === '1' ? words.yes : words.no)
    : type === 'date' ? (words.date(raw) || raw) : raw;

  return { text, color: colours?.[raw] ?? null };
}
