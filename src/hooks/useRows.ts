import { creditError } from "../lib/financial/creditErrors";
import { t as tr } from "../lib/i18n";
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
        setError(tr("m577"));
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
  const inFlight = useRef(false);
  async function run(action: string, data: Record<string, unknown>) {
    if (inFlight.current || !supabase) return false;
    inFlight.current = true;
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
      if (error) {
        const known =
          error.code &&
          /^(P0001|23|22|42501|PGRST20)/.test(error.code) &&
          !error.message.includes("Idempotency");
        if (known) {
          finishMutation(uid, pending.current.key);
          pending.current = null;
        }
        const text =
          creditError(error.message, error.code) ??
          (error.message.includes("account do not match")
            ? tr("paymentMismatch")
            : error.message.includes("Confirmed history must")
              ? tr("m578")
              : error.message.includes("Restore the occurrence")
                ? tr("m579")
                : error.message.includes("does not forgive") ||
                    error.message.includes("actual debt") ||
                    error.message.includes("genuinely cancelled")
                  ? tr("m580")
                  : error.message.includes("confirmed corrections")
                    ? tr("m581")
                    : error.message.includes("linked payment")
                      ? tr("m582")
                      : error.message.includes("original contract") ||
                          error.message.includes("original payment")
                        ? tr("m583")
                        : error.message.includes("Settle card")
                          ? tr("m584")
                          : error.message.includes("future card plans")
                            ? tr("m585")
                            : error.message.includes("Reverse the payment") ||
                                error.message.includes("Reverse confirmed") ||
                                error.message.includes("Paid history")
                              ? tr("m586")
                              : error.message.includes("Correct card purchase")
                                ? tr("m587")
                                : error.message.includes("Insufficient")
                                  ? tr("m588")
                                  : error.message.includes("Paid history") ||
                                      error.message.includes("paid or prior")
                                    ? tr("m589")
                                    : error.message.includes(
                                          "dependent refunds",
                                        )
                                      ? tr("m590")
                                      : error.message.includes("exceeds")
                                        ? tr("m591")
                                        : error.message.includes("base salary")
                                          ? tr("m592")
                                          : tr("m593"));
        throw new Error(text);
      }
      finishMutation(uid, pending.current.key);
      pending.current = null;
      try {
        await onDone();
      } catch {
        setError(tr("ccSavedRefresh"));
      }
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tr("m594"));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error, setError };
}
