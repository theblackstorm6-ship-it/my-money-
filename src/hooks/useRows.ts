import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase/client";
import { beginMutation, finishMutation } from "../lib/financial/recovery";
export function useRows<T>(table: string) {
  const [rows, setRows] = useState<T[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const g = ++generation.current;
    setLoading(true);
    setError("");
    try {
      if (!supabase) throw Error();
      const { data, error } = await supabase.from(table).select("*");
      if (error) throw Error();
      if (g === generation.current) setRows((data ?? []) as T[]);
    } catch {
      if (g === generation.current) {
        setRows([]);
        setError(
          "تعذر تحميل البيانات. تحقق من الاتصال وتطبيق أحدث migrations.",
        );
      }
    } finally {
      if (g === generation.current) setLoading(false);
    }
  }, [table]);
  useEffect(() => {
    void reload();
    return () => {
      generation.current++;
    };
  }, [reload]);
  return { rows, error, loading, reload };
}
export function useCommand(rpc: string, onDone: () => Promise<void>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<{ key: string; signature: string } | null>(null);
  async function run(action: string, data: Record<string, unknown>) {
    if (busy || !supabase) return false;
    setError("");
    const signature = JSON.stringify([action, data]);
    if (!pending.current || pending.current.signature !== signature)
      pending.current = { key: crypto.randomUUID(), signature };
    setBusy(true);
    try {
      const uid = await beginMutation(pending.current.key, rpc);
      const { error } = await supabase.rpc(rpc, {
        p_key: pending.current.key,
        p_action: action,
        p_data: data,
      });
      if (error) throw Error();
      finishMutation(uid, pending.current.key);
      pending.current = null;
      await onDone();
      return true;
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "تعذر تأكيد العملية. تحقق من المبلغ والرصيد والصلاحيات، ثم أعد المحاولة بنفس البيانات.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error, setError };
}
