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
