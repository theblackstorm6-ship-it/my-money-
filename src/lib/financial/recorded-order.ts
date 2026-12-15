/**
 * Newest recorded operation first, using the stored creation timestamp only.
 * Rows without a stored time are never given an invented one: they keep their
 * original relative order after the timed rows.
 */
export function sortByRecorded<T extends { created_at?: string | null }>(
  rows: readonly T[],
): T[] {
  return rows
    .map((row, index) => ({
      row,
      index,
      at: row.created_at ? Date.parse(row.created_at) : NaN,
    }))
    .sort((a, b) => {
      const aTimed = !Number.isNaN(a.at),
        bTimed = !Number.isNaN(b.at);
      if (aTimed && bTimed && a.at !== b.at) return b.at - a.at;
      if (aTimed !== bTimed) return aTimed ? -1 : 1;
      return a.index - b.index;
    })
    .map(({ row }) => row);
}
