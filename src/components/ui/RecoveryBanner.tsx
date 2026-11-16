import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import {
  readPending,
  finishMutation,
  type PendingMutation,
} from "../../lib/financial/recovery";
export function RecoveryBanner({
  userId,
  onResolved,
}: {
  userId: string;
  onResolved: () => Promise<void>;
}) {
  const [pending, setPending] = useState<PendingMutation | null>(() =>
      readPending(userId),
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    const sync = () => setPending(readPending(userId));
    sync();
    window.addEventListener("money-mutation", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("money-mutation", sync);
      window.removeEventListener("storage", sync);
    };
  }, [userId]);
  return (
    <>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {pending && (
        <aside className="notice">
          <p>
            توجد عملية قيد الإرسال أو لم تتأكد نتيجتها. انتظر اكتمال الحفظ؛ إذا
            توقف الاتصال يمكنك فحص نتيجتها بأمان حتى بعد إعادة الفتح.
          </p>
          <button
            disabled={busy || !navigator.onLine}
            onClick={async () => {
              setBusy(true);
              try {
                const { data, error } = await supabase!.rpc("resolve_request", {
                  p_key: pending.key,
                });
                if (error) throw Error();
                finishMutation(userId, pending.key);
                setMessage(
                  data.status === "confirmed"
                    ? "تأكد الحفظ على الخادم. تم تحديث البيانات."
                    : "لم تُحفظ العملية؛ أُلغي مفتاحها لمنع وصول طلب متأخر. يمكنك إنشاء عملية جديدة.",
                );
                await onResolved();
              } catch {
                setMessage(
                  "تعذر الفحص. أبقِ العملية معلقة وأعد المحاولة عند الاتصال.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            فحص العملية السابقة
          </button>
        </aside>
      )}
    </>
  );
}
