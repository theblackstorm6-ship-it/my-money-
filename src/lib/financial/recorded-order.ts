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

/**
 * Newest operation first by its own financial date (the date shown to the
 * user), then by recorded time within the same day. Rows with no date go last.
 */
export function sortNewestFirst<T extends { created_at?: string | null }>(
  rows: readonly T[],
  date: (row: T) => string | null | undefined,
): T[] {
  return sortByRecorded(rows).sort((a, b) =>
    (date(b) ?? "").slice(0, 10).localeCompare((date(a) ?? "").slice(0, 10)),
  );
}

/** Date of the latest payment still in force for a planned item, if known. */
export function lastPaymentDate(
  payments: readonly {
    series_id?: string;
    reversed: boolean;
    payment_date?: string;
  }[],
  seriesId: string,
): string | undefined {
  return payments
    .filter((p) => p.series_id === seriesId && !p.reversed && p.payment_date)
    .map((p) => p.payment_date!)
    .sort()
    .at(-1);
}
