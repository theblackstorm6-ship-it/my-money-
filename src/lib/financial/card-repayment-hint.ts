import type { SalarySnapshot } from "../../features/salary-planner/model";

// Words that, together with a "repay" word, describe paying a card bill.
const PAY = /(سداد|تسديد|دفع|pay(ment)?|repay)/i;
const CARD = /(فيزا|كريدت|كريديت|بطاق|كارت|visa|credit|card)/i;

/**
 * A heuristic only: flags budget obligations whose name looks like a credit
 * card repayment while card dues are already counted in the same month.
 * It never changes data or totals; the user decides.
 */
export function looksLikeCardRepayment(
  item: Pick<
    SalarySnapshot["items"][number],
    "title" | "kind" | "method" | "cancelled"
  >,
  data: Pick<SalarySnapshot, "profiles" | "card_commitment_minor">,
) {
  if (item.kind === "income" || item.cancelled || item.method !== "cash")
    return false;
  if (!data.profiles.length || BigInt(data.card_commitment_minor) <= 0n)
    return false;
  return PAY.test(item.title) && CARD.test(item.title);
}
