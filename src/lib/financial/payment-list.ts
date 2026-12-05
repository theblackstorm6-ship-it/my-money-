/** Presentation only: consumes backend outstanding amounts without recalculating payments. */
export function splitPayments<T>(
  items: readonly T[],
  fields: {
    remaining: (item: T) => string | number | bigint;
    date: (item: T) => string | null | undefined;
    id: (item: T) => string;
    inactive?: (item: T) => boolean;
  },
) {
  const sort = (a: T, b: T) =>
    (fields.date(a) || "9999-12-31").localeCompare(
      fields.date(b) || "9999-12-31",
    ) || fields.id(a).localeCompare(fields.id(b));
  const active = items.filter((i) => !fields.inactive?.(i));
  return {
    unpaid: active.filter((i) => BigInt(fields.remaining(i)) > 0n).sort(sort),
    completed: active
      .filter((i) => BigInt(fields.remaining(i)) <= 0n)
      .sort(sort),
    inactive: items.filter((i) => fields.inactive?.(i)).sort(sort),
  };
}
