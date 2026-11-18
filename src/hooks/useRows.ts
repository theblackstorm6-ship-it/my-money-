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
      if (error) {
        const known =
          error.code &&
          /^(P0001|23|22|42501|PGRST20)/.test(error.code) &&
          !error.message.includes("Idempotency");
        if (known) {
          finishMutation(uid, pending.current.key);
          pending.current = null;
        }
        const text = error.message.includes("Confirmed history must")
          ? "هذا البند له دفعات مؤكدة. استخدم إلغاء هذا الشهر أو إيقاف المستقبل لحفظ المدفوعات؛ حذف التأكيدات يتطلب عكساً أو تصحيحاً."
          : error.message.includes("Restore the occurrence")
            ? "أعد تفعيل هذه الدفعة أولاً، ثم سجل الدفع. إيقاف المستقبل لا يمنع تصحيح دفعات سابقة."
            : error.message.includes("does not forgive") ||
                error.message.includes("actual debt") ||
                error.message.includes("genuinely cancelled")
              ? "إيقاف الجدول لا يُسقط ديناً قائماً. سجّل السداد أو تصحيح/رد الشراء الفعلي أولاً."
              : error.message.includes("confirmed corrections")
                ? "للعقد تصحيحات مؤكدة. احتفظ بتاريخه وسجل الالتزام البديل منفصلاً بدلاً من محو التصحيحات."
                : error.message.includes("linked payment")
                  ? "هذا القيد مرتبط ببند أو دفعة. صححه من الدخل والراتب أو الميزانية أو البطاقات للحفاظ على التوازن."
                  : error.message.includes("original contract") ||
                      error.message.includes("original payment")
                    ? "فك ربط القسط بالبطاقة أولاً، ثم عدّل العقد أو دفعته الأصلية."
                    : error.message.includes("Settle card")
                      ? "صفِّ رصيد البطاقة وأقساطها أولاً. لا يمكن إغلاقها وهي تحمل التزامات."
                      : error.message.includes("future card plans")
                        ? "ألغِ أو غيّر الخطط والرغبات المرتبطة بالبطاقة قبل إغلاقها."
                        : error.message.includes("Reverse the payment") ||
                            error.message.includes("Reverse confirmed") ||
                            error.message.includes("Paid history")
                          ? "هذا البند له تأكيد مسجل. عدّل التأكيد أو اعكسه من سجل المدفوعات، أو اختر شهراً مستقبلياً."
                          : error.message.includes("Correct card purchase")
                            ? "لتصحيح هذا الشراء افتح العملية في البطاقات. يمكنك عكس الربط من سجل المدفوعات."
                            : error.message.includes("Insufficient")
                              ? "المتاح لا يكفي لهذه العملية."
                              : error.message.includes("Paid history") ||
                                  error.message.includes("paid or prior")
                                ? "التعديل لا يمكن أن يغير مدفوعات أو استحقاقات سابقة. اختر شهراً مستقبلياً."
                                : error.message.includes("dependent refunds")
                                  ? "اعكس الاستردادات المرتبطة أولاً، ثم ألغِ الشراء."
                                  : error.message.includes("exceeds")
                                    ? "المبلغ أكبر من المتبقي المسموح."
                                    : error.message.includes("base salary")
                                      ? "يوجد راتب أساسي بالفعل. عدّله بدلاً من إنشاء راتب مكرر."
                                      : "لم تُحفظ العملية. راجع المبلغ والمواعيد والبيانات ثم أعد المحاولة.";
        throw new Error(text);
      }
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
