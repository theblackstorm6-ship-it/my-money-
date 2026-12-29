import type { FinancialNote, NoteTarget } from "../../lib/financial/notes";
import { t as tr } from "../../lib/i18n";
import type { Transaction } from "../../types";
import { money } from "../../lib/financial/money";
export const displayMoney = (
  value: string | number | bigint | null | undefined,
) => (value == null ? "—" : money(BigInt(value)));
export type BudgetItem = {
  recurring_series?: boolean;
  category?: string | null;
  id: string;
  series_id: string;
  month: string;
  title: string;
  kind: "income" | "obligation" | "optional";
  income_type: string;
  legacy_plan_id?: string | null;
  cancelled?: boolean;
  stopped_from?: string | null;
  original_amount_minor?: string;
  planned_minor?: string;
  amount_minor: string;
  paid_minor: string;
  settled_minor: string;
  remaining_minor: string;
  effective_income_minor: string;
  essential: boolean;
  emoji: string;
  payment_channel?: "cash" | "debit" | "bank" | "split";
  cash_share_minor?: string | number;
  method: "cash" | "visa" | "credit";
  card_id: string | null;
  periods: number;
  due_day: number;
  due_date: string;
  recurring: boolean;
  closed: boolean;
};
export type CreditProfile = {
  card_id: string;
  name: string;
  bank: string;
  limit_minor: number;
  available_minor: string;
  balance_minor: string;
  statement_day: number;
  due_day: number;
  due_offset: number;
  opening_minor: number;
  opening_due: string;
  unallocated_gross_minor: string;
  unallocated_remaining_minor: string;
  advance_fee_minor: number;
  advance_fee_bps: number;
  advance_interest_minor: number;
};
export type CreditEvent = {
  created_at?: string | null;
  updated_at?: string | null;
  purchase_date?: string | null;
  allocation_mode?: "selected" | null;
  audit_data?: unknown;
  category?: string | null;
  id: string;
  card_id: string;
  kind: string;
  title: string;
  amount_minor: number;
  original_minor: number;
  fee_minor: number;
  event_date: string;
  first_due: string;
  periods: number;
  cancelled: boolean;
  reference_id: string | null;
};
export type DueRow = {
  id?: string;
  event_id?: string;
  card_id?: string;
  title: string;
  due_date: string;
  gross_minor: string;
  remaining_minor: string;
  source: string;
  plan_month?: string;
  type?: string;
  series_id?: string;
  amount_minor?: string;
};
export type PaidRow = {
  card_id?: string;
  created_at?: string | null;
  payment_date?: string;
  payment_channel?: "cash" | "debit" | "bank";
  id: string;
  title: string;
  amount_minor: string | number;
  reversed: boolean;
  income?: boolean;
  account_id?: string;
  source: "salary" | "legacy" | "credit";
  card_event_id?: string | null;
  series_id?: string;
  transaction_id: string | null;
};
export type SalarySnapshot = {
  home_summary?: {
    version: number;
    cash_minor: string;
    debit_minor: string;
    credit_minor: string;
    credit_cash_minor: string;
    credit_debit_minor: string;
    commitments_minor: string;
    remaining_minor: string;
  };
  recurring_edit_version?: number;
  planner_version?: number;
  /** 16: a receipt can leave the rest of the income expected. */
  income_receipt_version?: number;
  notes_version?: number;
  credit_workflow_version?: number;
  notes?: FinancialNote[];
  allocation?: {
    cash_planned_minor: string;
    cash_paid_minor: string;
    cash_required_minor: string;
    debit_planned_minor: string;
    debit_paid_minor: string;
    debit_required_minor: string;
    bank_planned_minor: string;
    bank_paid_minor: string;
    bank_required_minor: string;
    total_planned_minor: string;
    projected_income_minor: string;
    projected_remaining_minor: string;
    lines: {
      series_id: string;
      title: string;
      channel: string;
      cash_minor: string;
      debit_minor: string;
      bank_minor: string;
      remaining_minor: string;
    }[];
  };
  legacy_contracts?: LegacyContract[];
  reversed_journal_ids?: string[];
  linked_journal_ids?: string[];
  ux_version?: number;
  cards_hidden?: boolean;
  archived_card_ids?: string[];
  credit_account_review?: {
    id: string;
    name: string;
    balance_minor: string;
    opening_minor: string;
    configured: boolean;
    archived: boolean;
    created_at: string;
  }[];
  income_history?: {
    id?: string;
    created_at?: string | null;
    series_id: string;
    title: string;
    effective_from: string;
    effective_to?: string;
    amount_minor?: number;
    archived?: boolean;
    history_type: string;
    action?: string;
    scope?: string;
    month?: string;
    patch?: {
      amount_minor?: number;
      skip?: boolean;
      allow_stopped_occurrence?: boolean;
    };
  }[];
  income_breakdown?: {
    base_minor: string;
    adjustments_minor: string;
    bonuses_minor: string;
    additional_minor: string;
    collections_minor: string;
    total_minor: string;
    effective_total_minor: string;
    components: {
      series_id?: string;
      title: string;
      type: string;
      expected_minor: string;
      confirmed_minor: string;
      effective_minor: string;
      month: string;
      source: string;
      recurring?: boolean;
    }[];
  };
  month: string;
  estimated_income_minor: string;
  effective_income_minor: string;
  essential_minor: string;
  optional_minor: string;
  repayment_version?: number;
  credit_reconciliation?: {
    scheduled_minor: string;
    allocated_to_month_minor: string;
    remaining_planned_minor: string;
    actual_paid_this_month_minor: string;
    total_debt_minor: string;
    unallocated_payment_minor: string;
  };
  card_commitment_minor: string;
  card_outstanding_minor: string;
  remaining_minor: string;
  safe_minor: string | null;
  buffer_minor: string;
  unconfigured_card_minor: string;
  overdue_minor: string;
  items: BudgetItem[];
  credit_dues: DueRow[];
  profiles: CreditProfile[];
  payments: PaidRow[];
  overdue: DueRow[];
  notifications: DueRow[];
  scenario_effects: { month: string; amount_minor: string }[];
  unlinked_credit_events?: CreditEvent[];
  existing_installments?: {
    id: string;
    title: string;
    outstanding_minor: string;
  }[];
  legacy_schedules?: {
    id: string;
    payment_channel?: "cash" | "debit" | "bank";
    obligation_id?: string;
    kind?: string;
    title: string;
    due_date: string;
    amount_minor: number;
    remaining_minor: string;
    direction: string;
  }[];
};
export type WishlistItem = {
  id: string;
  title: string;
  emoji: string;
  amount_minor: number;
  payment_channel?: "cash" | "debit" | "bank" | "split";
  cash_share_minor?: string | number;
  method: "cash" | "visa" | "credit";
  card_id: string | null;
  periods: number;
  created_at?: string | null;
  approved_series_id: string | null;
  approved_month: string | null;
  deleted_at?: string | null;
  cancelled_at?: string | null;
};
export type LegacyContract = {
  id: string;
  title: string;
  kind: string;
  amount_minor: number;
  periods: number;
  start_date: string;
  payout_period?: number;
};
export type SmartIntent = {
  dueIds?: string[];
  /** Open the allocation form on an already-recorded, unallocated repayment. */
  allocateExisting?: boolean;
  /** Repay part of one due: open with an empty amount for the user to type. */
  partial?: boolean;
  noteTarget?: NoteTarget;
  contract?: LegacyContract;
  transaction?: Transaction;
  type: string;
  correctionAmount?: number;
  deleting?: boolean;
  item?: BudgetItem;
  profile?: CreditProfile;
  event?: CreditEvent;
  wish?: WishlistItem;
  payment?: PaidRow;
  schedule?: {
    id: string;
    title: string;
    remaining_minor: string;
    payment_channel?: "cash" | "debit" | "bank";
  };
  accountId?: string;
};
export const methodName = (method: string, channel?: string) =>
  method === "cash"
    ? channel === "debit"
      ? tr("debit")
      : channel === "bank"
        ? tr("bank")
        : channel === "split"
          ? tr("split")
          : tr("cash")
    : method === "visa"
      ? tr("creditSingle")
      : tr("creditInstallments");
