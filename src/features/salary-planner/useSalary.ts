import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import type { SalarySnapshot } from "./model";
export function useSalary(month: string, revision: number) {
  const [data, setData] = useState<SalarySnapshot | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const g = useRef(0);
  const reload = useCallback(async () => {
    const n = ++g.current;
    setLoading(true);
    setError("");
    try {
      if (!supabase) throw Error();
      const result = await supabase.rpc("salary_snapshot", {
        p_month: month + "-01",
      });
      if (result.error) throw Error();
      if (n === g.current) setData(result.data as SalarySnapshot);
    } catch {
      if (n === g.current) {
        setData(null);
        setError(
          "تعذر تحميل خطة الراتب. تحقق من الاتصال وتحديث قاعدة البيانات إلى الإصدار الجديد.",
        );
      }
    } finally {
      if (n === g.current) setLoading(false);
    }
  }, [month, revision]);
  useEffect(() => {
    void reload();
    return () => {
      g.current++;
    };
  }, [reload]);
  return {
    data: data?.month.slice(0, 7) === month ? data : null,
    error,
    loading,
    reload,
  };
}
