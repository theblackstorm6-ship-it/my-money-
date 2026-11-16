import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase/client";
import type { Account, Transaction } from "../types";
type Snapshot = {
  userId: string;
  accounts: Account[];
  transactions: Transaction[];
};
export function useFinance(userId: string | undefined) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0);
  const reload = useCallback(async () => {
    if (!supabase || !userId) return;
    const request = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const [a, t, access] = await Promise.all([
        supabase
          .from("account_balances")
          .select("id,name,kind,balance_minor")
          .order("created_at"),
        supabase
          .from("transactions")
          .select(
            "id,kind,amount_minor,description,created_at,source_id,destination_id",
          )
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.rpc("is_owner"),
      ]);
      if (a.error || t.error || access.error || !access.data) throw new Error();
      if (request === generation.current)
        setSnapshot({
          userId,
          accounts: (a.data ?? []).map((x) => ({
            ...x,
            balance_minor: BigInt(x.balance_minor),
          })),
          transactions: t.data ?? [],
        });
    } catch {
      if (request === generation.current) {
        setSnapshot(null);
        setError(
          "تعذر تحميل البيانات. تحقق من الاتصال وصلاحية الوصول ثم أعد المحاولة.",
        );
      }
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [userId]);
  useEffect(() => {
    setSnapshot(null);
    setError("");
    void reload();
    return () => {
      generation.current++;
    };
  }, [reload]);
  const current = snapshot?.userId === userId ? snapshot : null;
  return {
    accounts: current?.accounts ?? [],
    transactions: current?.transactions ?? [],
    loading: !current && (loading || (!!userId && !error)),
    revision: generation.current,
    error,
    reload,
  };
}
