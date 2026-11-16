export type Account = {
  id: string;
  name: string;
  kind: "cash" | "bank" | "credit_card";
  balance_minor: bigint;
};
export type Transaction = {
  id: string;
  kind: string;
  amount_minor: number;
  description: string;
  created_at: string;
  source_id: string | null;
  destination_id: string | null;
};
