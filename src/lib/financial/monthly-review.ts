import type { SalarySnapshot } from "../../features/salary-planner/model";
/** Presentation of server totals only; never a source of account balances. */
export function reviewSummary(data: SalarySnapshot) {
  return {
    commitments:
      BigInt(data.essential_minor) +
      BigInt(data.optional_minor) +
      BigInt(data.card_commitment_minor),
    paid: data.payments
      .filter(
        (p) =>
          !p.reversed &&
          !p.income &&
          !(p.source === "salary" && p.card_event_id),
      )
      .reduce((sum, p) => sum + BigInt(p.amount_minor), 0n),
    received: data.payments
      .filter((p) => !p.reversed && p.income)
      .reduce((sum, p) => sum + BigInt(p.amount_minor), 0n),
  };
}

export function upcomingCommitments(data: SalarySnapshot) {
  return [
    ...data.items
      .filter(
        (i) =>
          i.kind !== "income" &&
          i.method === "cash" &&
          !i.closed &&
          !i.cancelled &&
          BigInt(i.remaining_minor) > 0n,
      )
      .map((i) => ({
        id: i.series_id,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
    ...data.credit_dues
      .filter((i) => BigInt(i.remaining_minor) > 0n)
      .map((i, n) => ({
        id: i.id ?? `card-${n}`,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
    ...(data.legacy_schedules ?? [])
      .filter((i) => i.direction === "pay" && BigInt(i.remaining_minor) > 0n)
      .map((i) => ({
        id: i.id,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
  ]
    .filter((i) => i.date?.slice(0, 7) === data.month.slice(0, 7))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
