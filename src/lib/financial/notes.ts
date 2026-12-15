export type NoteEntity =
  | "salary_rule"
  | "credit_event"
  | "wishlist"
  | "account"
  | "transaction"
  | "obligation"
  | "payment"
  | "legacy_payment"
  | "plan_item"
  | "schedule"
  | "buffer"
  | "statement";
export type NoteTarget = { entity: NoteEntity; id: string; month?: string };
export type FinancialNote = {
  entity: NoteEntity;
  target_id: string;
  effective_from: string;
  scope: "month" | "forward";
  notes: string;
};
export function resolveNote(
  notes: FinancialNote[],
  target: NoteTarget,
  month: string,
): string {
  const date = month.slice(0, 7) + "-01";
  return (
    notes
      .filter(
        (n) =>
          n.entity === target.entity &&
          n.target_id === target.id &&
          (n.scope === "month"
            ? n.effective_from === date
            : n.effective_from <= date),
      )
      .sort(
        (a, b) =>
          b.effective_from.localeCompare(a.effective_from) ||
          Number(b.scope === "month") - Number(a.scope === "month"),
      )[0]?.notes ?? ""
  );
}
