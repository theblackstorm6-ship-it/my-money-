import { t as tr } from "../../lib/i18n";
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
          <p>{tr("m028")}</p>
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
                  data.status === "confirmed" ? tr("m029") : tr("m030"),
                );
                await onResolved();
              } catch {
                setMessage(tr("m031"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr("m032")}
          </button>
        </aside>
      )}
    </>
  );
}
