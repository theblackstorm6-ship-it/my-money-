import type { SalarySnapshot } from "../../features/salary-planner/model";
import { lastPaymentDate } from "./recorded-order";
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
  const monthly = [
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
      .map((i) => ({
        id:
          i.id ?? `${i.card_id}:${i.title}:${i.due_date}:${i.plan_month ?? ""}`,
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
  ].filter((i) => i.date?.slice(0, 7) === data.month.slice(0, 7));
  const overdue = (data.overdue ?? [])
    .filter((i) => BigInt(i.remaining_minor) > 0n)
    .map((i) => ({
      id: i.series_id ?? i.id ?? `${i.card_id}:${i.title}:${i.due_date}`,
      title: i.title,
      date: i.due_date,
      amount: i.remaining_minor,
    }));
  return [
    ...new Map(
      [...monthly, ...overdue].map((i) => [`${i.id}:${i.date}`, i]),
    ).values(),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** Paid occurrences, newest first, never a recurring-series state or a deletion of history. */
export function completedCommitments(data: SalarySnapshot) {
  return [
    ...data.items
      .filter(
        (i) =>
          i.kind !== "income" &&
          i.method === "cash" &&
          !i.cancelled &&
          BigInt(i.remaining_minor) <= 0n,
      )
      .map((i) => ({
        id: `item:${i.series_id}`,
        title: i.title,
        date: i.due_date,
        paidOn: lastPaymentDate(data.payments, i.series_id),
        amount: i.amount_minor,
      })),
    ...data.credit_dues
      .filter((i) => BigInt(i.remaining_minor) <= 0n)
      .map((i) => ({
        paidOn: undefined,
        id: `credit:${i.id ?? `${i.card_id}:${i.title}:${i.due_date}:${i.plan_month ?? ""}`}`,
        title: i.title,
        date: i.due_date,
        amount: i.gross_minor,
      })),
    ...(data.legacy_schedules ?? [])
      .filter((i) => i.direction === "pay" && BigInt(i.remaining_minor) <= 0n)
      .map((i) => ({
        id: `legacy:${i.id}`,
        paidOn: undefined,
        title: i.title,
        date: i.due_date,
        amount: i.amount_minor,
      })),
  ]
    .filter((i) => i.date?.slice(0, 7) === data.month.slice(0, 7))
    .sort(
      (a, b) =>
        (b.paidOn ?? b.date).localeCompare(a.paidOn ?? a.date) ||
        a.id.localeCompare(b.id),
    );
}
