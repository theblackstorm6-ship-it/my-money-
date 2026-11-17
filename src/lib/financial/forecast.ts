export type CardOperation = {
  id: string;
  cardId: string;
  title: string;
  amountMinor: number;
  date: string;
  type: "purchase" | "cash_advance" | "installment" | "repayment";
  periods: number;
  firstDueMonth?: string;
};
export type CardConfig = {
  id: string;
  name: string;
  limitMinor: number;
  openingAvailableMinor: number;
  statementDay: number;
  dueDay: number;
  dueMonthOffset: number;
};
export type ForecastPlan = {
  id: string;
  series_id?: string;
  title: string;
  month: string;
  due_date: string;
  kind: string;
  amount_minor: number;
  priority: number;
  recurring: boolean;
  closed: boolean;
};
export type ForecastSchedule = {
  id: string;
  due_date: string;
  direction: string;
  remaining_minor: string;
};
export function nextMonth(month: string, offset = 1): string {
  const [year, part] = month.split("-").map(Number);
  const d = new Date(Date.UTC(year, part - 1 + offset, 1));
  return d.toISOString().slice(0, 7);
}
const minor = (value: number) => {
  if (!Number.isSafeInteger(value)) throw Error("Invalid minor-unit value");
  return value;
};
export function statementDueMonth(
  date: string,
  statementDay: number,
  dueMonthOffset: number,
): string {
  const day = Number(date.slice(8, 10));
  const month = date.slice(0, 7);
  return nextMonth(month, (day > statementDay ? 1 : 0) + dueMonthOffset);
}
export function operationDueInMonth(
  op: CardOperation,
  card: CardConfig,
  month: string,
): number {
  if (op.type === "repayment")
    return op.firstDueMonth === month ? -op.amountMinor : 0;
  if (op.type === "installment") {
    const first =
      op.firstDueMonth ||
      statementDueMonth(op.date, card.statementDay, card.dueMonthOffset);
    const periods = Math.max(1, Math.trunc(op.periods));
    const index =
      (Number(month.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
      Number(month.slice(5, 7)) -
      Number(first.slice(5, 7));
    if (index < 0 || index >= periods) return 0;
    const base = Math.floor(op.amountMinor / periods);
    return index === periods - 1 ? op.amountMinor - base * (periods - 1) : base;
  }
  if (op.type === "cash_advance") {
    // Cash advances have bank-specific fees and interest; assume immediate
    // liability until user has entered the bank's actual statement due month.
    return (op.firstDueMonth || op.date.slice(0, 7)) === month
      ? op.amountMinor
      : 0;
  }
  return (op.firstDueMonth ||
    statementDueMonth(op.date, card.statementDay, card.dueMonthOffset)) ===
    month
    ? op.amountMinor
    : 0;
}
export function cardAvailable(card: CardConfig, ops: CardOperation[]): number {
  return minor(
    card.openingAvailableMinor +
      ops
        .filter((x) => x.cardId === card.id)
        .reduce(
          (sum, x) =>
            sum + (x.type === "repayment" ? x.amountMinor : -x.amountMinor),
          0,
        ),
  );
}
export function forecastMonth(
  month: string,
  plans: ForecastPlan[],
  schedules: ForecastSchedule[],
  cards: CardConfig[],
  operations: CardOperation[],
  salaryMinor: number,
) {
  const byTitle = new Map<string, ForecastPlan>();
  // An explicitly created monthly record overrides a recurring template.
  for (const p of plans
    .filter((x) => !x.closed)
    .sort((a, b) => a.month.localeCompare(b.month))) {
    if (p.month.slice(0, 7) === month) byTitle.set(p.series_id ?? p.id, p);
  }
  for (const p of plans
    .filter((x) => x.recurring && !x.closed && x.month.slice(0, 7) <= month)
    .sort((a, b) => b.month.localeCompare(a.month))) {
    const key = p.series_id ?? p.id;
    if (!byTitle.has(key)) byTitle.set(key, p);
  }
  let income = Math.max(0, minor(salaryMinor));
  let required = 0,
    optional = 0;
  for (const p of byTitle.values()) {
    if (p.kind === "income") income += p.amount_minor;
    else if (p.priority >= 3 || p.kind === "purchase")
      optional += p.amount_minor;
    else required += p.amount_minor;
  }
  const scheduled = schedules
    .filter((s) => s.direction === "pay" && s.due_date.slice(0, 7) === month)
    .reduce((sum, s) => sum + Math.max(0, Number(s.remaining_minor) || 0), 0);
  const cardDue = operations
    .filter((op) => op.type !== "repayment")
    .reduce((sum, op) => {
      const card = cards.find((c) => c.id === op.cardId);
      return sum + (card ? operationDueInMonth(op, card, month) : 0);
    }, 0);
  return {
    income: minor(income),
    required: minor(required),
    optional: minor(optional),
    scheduled: minor(scheduled),
    cardDue: Math.max(0, minor(cardDue)),
    cardOutstanding: Math.max(
      0,
      minor(
        cardDue -
          operations
            .filter(
              (op) => op.type === "repayment" && op.firstDueMonth === month,
            )
            .reduce((n, op) => n + op.amountMinor, 0),
      ),
    ),
    remaining: minor(
      income - required - optional - scheduled - Math.max(0, cardDue),
    ),
  };
}
