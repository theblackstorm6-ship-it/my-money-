/** Presentation only: consumes backend outstanding amounts without recalculating payments. */
export function splitPayments<T>(
  items: readonly T[],
  fields: {
    remaining: (item: T) => string | number | bigint;
    date: (item: T) => string | null | undefined;
    id: (item: T) => string;
    inactive?: (item: T) => boolean;
    /** Date the operation was made: lists newest operations first. */
    operation?: (item: T) => string | null | undefined;
    /** Date a completed item was paid, when known. */
    settled?: (item: T) => string | null | undefined;
  },
) {
  const sort = (a: T, b: T) =>
    (fields.date(a) || "9999-12-31").localeCompare(
      fields.date(b) || "9999-12-31",
    ) || fields.id(a).localeCompare(fields.id(b));
  const newest =
    (date: (item: T) => string | null | undefined) => (a: T, b: T) =>
      (date(b) || "").localeCompare(date(a) || "") || sort(a, b);
  const active = items.filter((i) => !fields.inactive?.(i));
  return {
    unpaid: active
      .filter((i) => BigInt(fields.remaining(i)) > 0n)
      .sort(fields.operation ? newest(fields.operation) : sort),
    completed: active
      .filter((i) => BigInt(fields.remaining(i)) <= 0n)
      .sort(
        newest(
          (i) => fields.settled?.(i) || fields.operation?.(i) || fields.date(i),
        ),
      ),
    inactive: items.filter((i) => fields.inactive?.(i)).sort(sort),
  };
}
